import Arquivo from "../../models/Arquivo.js";
import Motor from "../../models/Motor.js";
import Empresa from "../../models/Empresa.js";
import Client from "../../models/Client.js";
import { escapeRegExp } from "../../utils/seguranca.js";
import { validar, arquivoSchema } from "../../validators/v2.validator.js";
import { detectarMime, obterProvedorArmazenamento, urlDoArquivo } from "../../services/armazenamento.service.js";
import { negarSemPermissao } from "../../services/plano.service.js";

const LIMITE_IMAGEM = 6 * 1024 * 1024;
const LIMITE_PDF = 15 * 1024 * 1024;

const EXTENSAO = { "image/jpeg": "jpg", "image/png": "png", "application/pdf": "pdf" };
const FINALIDADES_SO_IMAGEM = ["motor-placa", "motor-foto", "cliente-foto", "logo", "assinatura"];

/** Tipo real pelo conteúdo (magic bytes); fica no serviço de armazenamento. */
export { detectarMime };

function nomeSeguro(nome, mime) {
  const base = String(nome)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\.[A-Za-z0-9]{1,5}$/, "")
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/^[._-]+/, "")
    .slice(0, 80) || "arquivo";
  return `${base}.${EXTENSAO[mime]}`;
}

function erro(res, status, codigo, message, extra = {}) {
  return res.status(status).json({ success: false, codigo, message, ...extra });
}

/** Permissão de plano por finalidade (só onde já existe uma regra no sistema). */
function chavePermissao(finalidade, ctx) {
  if (["motor-placa", "motor-foto", "motor-pdf"].includes(finalidade)) {
    // precisa poder cadastrar ou editar motores, ou pôr fotos (função própria desde a lista completa)
    const fotos = finalidade !== "motor-pdf" && (ctx.admin || ctx.usaPago || ctx.recursos?.fotosMotor?.modo !== "pago");
    return ctx.permissoes.cadastrarMotores || ctx.permissoes.editarMotores || fotos ? null : "editarMotores";
  }
  // Termo de entrada e de saída: sem o plano pago de PDF desde 08/12/2026 (decisão do dono); os outros documentos pedem.
  if (finalidade === "documento") return ["entrada", "saida"].includes(ctx.tipoDocumento) ? null : "gerarPdf";
  return null; // logo, assinatura, cliente-foto: sem regra
}

/** POST /api/v2/arquivos */
export async function enviarArquivo(req, res) {
  const { valor, erro: e } = validar(arquivoSchema, req.body);
  if (e) return erro(res, 400, "DADOS_INVALIDOS", "Dados inválidos", { campos: e });

  const provedor = obterProvedorArmazenamento();
  if (!provedor.disponivel()) {
    return erro(res, 503, "ARMAZENAMENTO_INDISPONIVEL", "Armazenamento de arquivos indisponível no momento.");
  }

  const { finalidade, mime } = valor;
  const ctx = req.ctx;
  const chave = chavePermissao(finalidade, { ...ctx, tipoDocumento: valor.tipoDocumento });
  if (chave && negarSemPermissao(res, ctx, chave)) return;
  if (finalidade === "motor-pdf" && mime !== "application/pdf") {
    return erro(res, 400, "MIME_INVALIDO", "motor-pdf aceita apenas application/pdf.");
  }
  if (FINALIDADES_SO_IMAGEM.includes(finalidade) && mime === "application/pdf") {
    return erro(res, 400, "MIME_INVALIDO", "Esta finalidade aceita apenas imagens.");
  }

  // base64 (aceita prefixo data:...;base64,)
  const limpo = valor.base64.replace(/^data:[^;]+;base64,/, "").replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(limpo) || limpo.length < 8) {
    return erro(res, 400, "BASE64_INVALIDO", "Conteúdo base64 inválido.");
  }
  const limiteMax = mime === "application/pdf" ? LIMITE_PDF : LIMITE_IMAGEM;
  // tamanho estimado antes de decodificar (evita alocar buffers enormes)
  if (Math.floor((limpo.length * 3) / 4) > limiteMax + 3) {
    return erro(res, 413, "ARQUIVO_GRANDE", "Arquivo acima do limite permitido.", { limiteBytes: limiteMax });
  }
  const buffer = Buffer.from(limpo, "base64");
  if (buffer.length > limiteMax) {
    return erro(res, 413, "ARQUIVO_GRANDE", "Arquivo acima do limite permitido.", { limiteBytes: limiteMax });
  }

  const real = detectarMime(buffer);
  if (!real || real !== mime) {
    return erro(res, 415, "MIME_NAO_CONFERE", "O conteúdo do arquivo não corresponde ao tipo informado.");
  }

  const nome = `${Date.now()}_${nomeSeguro(valor.nome, mime)}`;
  let id;
  try {
    ({ id } = await provedor.enviar({ buffer, mime, nome }));
  } catch (err) {
    console.error("[ARQUIVOS] falha no armazenamento:", err.message);
    return erro(res, 502, "FALHA_ARMAZENAMENTO", "Não foi possível salvar o arquivo. Tente novamente.");
  }

  const url = urlDoArquivo(id);
  await Arquivo.create({
    uid: req.user.uid,
    driveId: id,
    url,
    finalidade,
    mime,
    tamanho: buffer.length,
    nome,
  });
  return res.status(201).json({ id, url });
}

/** O arquivo (pelo id da URL) é referenciado por algum documento do usuário? (arquivos sem registro, do app antigo) */
async function referenciadoPeloUsuario(uid, driveId) {
  const rx = new RegExp(`[?&]id=${escapeRegExp(driveId)}(?:[&#]|$)`);
  const [motor, empresa, cliente] = await Promise.all([
    Motor.exists({ uid, $or: [{ fotoPlacaUrl: rx }, { fotosMotorUrls: rx }, { pdfMotorUrl: rx }, { pdfMotorId: driveId }] }),
    Empresa.exists({ uid, logo: rx }),
    Client.exists({ uid, fotos: rx }),
  ]);
  return !!(motor || empresa || cliente);
}

/**
 * DELETE /api/v2/arquivos/:id
 * :id = id do arquivo (o mesmo do "?id=" da URL, do banco ou do Drive antigo) ou o _id do registro Arquivo.
 * Resposta: { ok: true }
 */
export async function apagarArquivo(req, res) {
  const id = String(req.params.id || "");
  if (!/^[A-Za-z0-9_-]{5,200}$/.test(id)) return erro(res, 400, "ID_INVALIDO", "ID inválido.");

  const ehAdmin = req.user.role === "admin";
  let arquivo = await Arquivo.findOne({ driveId: id });
  if (!arquivo && /^[0-9a-fA-F]{24}$/.test(id)) arquivo = await Arquivo.findById(id);
  const driveId = arquivo ? arquivo.driveId : id;

  if (arquivo) {
    if (arquivo.uid !== req.user.uid && !ehAdmin) {
      return erro(res, 403, "SEM_PERMISSAO", "Este arquivo é de outra conta.");
    }
  } else if (!ehAdmin && !(await referenciadoPeloUsuario(req.user.uid, driveId))) {
    // arquivo do app antigo (sem registro): só se algum documento do usuário o referencia
    return erro(res, 403, "SEM_PERMISSAO", "Este arquivo é de outra conta.");
  }

  const provedor = obterProvedorArmazenamento();
  if (!provedor.disponivel()) {
    return erro(res, 503, "ARMAZENAMENTO_INDISPONIVEL", "Armazenamento de arquivos indisponível no momento.");
  }
  try {
    await provedor.apagar(driveId);
  } catch (err) {
    // já apagado não impede remover o registro
    if (!/not found|404/i.test(String(err.message))) {
      console.error("[ARQUIVOS] falha ao apagar:", err.message);
      return erro(res, 502, "FALHA_ARMAZENAMENTO", "Não foi possível apagar o arquivo.");
    }
  }
  if (arquivo) await Arquivo.deleteOne({ _id: arquivo._id });
  return res.status(200).json({ ok: true });
}
