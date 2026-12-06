/**
 * POST /api/v2/motores/ler-anotacao  { base64, mime }
 * Cadastro de motor pela foto (pedido do dono em 06/12/2026): o usuário tira a foto da anotação do caderno, a IA
 * (opencode.ai ou DeepSeek, ver leituraIA.service.js) lê e devolve os campos do motor. Não grava nada: o app abre o cadastro já preenchido para a pessoa conferir
 * e salvar (os motores aparecem para todo mundo, então um número lido errado não pode entrar sem ninguém ver).
 *
 * Regras: precisa poder cadastrar motores e ter espaço no plano; a função "Cadastrar motor por foto" (motorPorFoto)
 * segue o que o admin escolheu em Funções do plano pago (paga, N por dia ou livre). Leitura que falha por culpa da IA
 * devolve o acesso do dia. A foto não é guardada.
 */
import Motor from "../../models/Motor.js";
import { negarSemPermissao, negarLimiteMotores, negarRecursoPago } from "../../services/plano.service.js";
import { detectarMime } from "../../services/armazenamento.service.js";
import { ErroLeituraIA, iaLigada, lerImagemComIA } from "../../services/leituraIA.service.js";
import { INSTRUCAO_SISTEMA, TEXTO_PEDIDO, motorDaLeitura } from "../../utils/leituraMotor.js";
import { paraItemV2 } from "../../utils/motorNormalizacao.js";
import { contarUsoDoDia, devolverUsoDoDia } from "./uso.js";

const RECURSO = "motorPorFoto";
const LIMITE_FOTO = 8 * 1024 * 1024;
const MIMES = ["image/jpeg", "image/png", "image/webp"];

function erro(res, status, codigo, message, extra = {}) {
  return res.status(status).json({ success: false, codigo, message, ...extra });
}

export async function lerAnotacaoMotor(req, res) {
  const ctx = req.ctx;
  if (negarSemPermissao(res, ctx, "cadastrarMotores")) return;

  const atuais = await Motor.countDocuments({ uid: req.user.uid });
  ctx.limites.motores.usados = atuais;
  ctx.limites.motores.podeAdicionar = ctx.limites.motores.maximo === null || atuais < ctx.limites.motores.maximo;
  if (negarLimiteMotores(res, ctx)) return;
  if (negarRecursoPago(res, ctx, RECURSO)) return;

  const { base64, mime } = req.body ?? {};
  if (typeof base64 !== "string" || !MIMES.includes(mime)) {
    return erro(res, 400, "DADOS_INVALIDOS", "Mande a foto em JPEG, PNG ou WebP.");
  }
  const limpo = base64.replace(/^data:[^;]+;base64,/, "").replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(limpo) || limpo.length < 8) return erro(res, 400, "BASE64_INVALIDO", "A foto chegou com defeito. Tente de novo.");
  if (Math.floor((limpo.length * 3) / 4) > LIMITE_FOTO + 3) return erro(res, 413, "ARQUIVO_GRANDE", "A foto é grande demais (máximo 8 MB).", { limiteBytes: LIMITE_FOTO });
  const real = detectarMime(Buffer.from(limpo.slice(0, 64), "base64"));
  if (!real || real !== mime) return erro(res, 415, "MIME_NAO_CONFERE", "O arquivo não é uma foto válida.");

  if (!iaLigada()) return erro(res, 503, "IA_DESLIGADA", "A leitura por foto ainda não foi ligada. Tente mais tarde.");

  // Acessos por dia de quem não paga: conta antes de chamar a IA (não deixa passar do limite com pedidos juntos).
  const estado = ctx.recursos?.[RECURSO] ?? { modo: "livre" };
  const conta = !ctx.admin && !ctx.usaPago && estado.modo === "limite";
  let uso = null;
  if (conta) {
    const r = await contarUsoDoDia({ uid: req.user.uid, chave: RECURSO, limite: estado.porDia });
    if (!r.ok) {
      return erro(res, 403, "LIMITE_DIARIO", "O limite de hoje do plano gratuito acabou.", { recurso: RECURSO, limite: estado.porDia, usados: r.usados });
    }
    uso = { limite: estado.porDia, usados: r.usados };
  }

  let lido;
  try {
    lido = await lerImagemComIA({ sistema: INSTRUCAO_SISTEMA, texto: TEXTO_PEDIDO, imagemDataUrl: `data:${real};base64,${limpo}` });
  } catch (e) {
    if (conta) await devolverUsoDoDia({ uid: req.user.uid, chave: RECURSO });
    if (e instanceof ErroLeituraIA) {
      const codigo = e.codigo === "ia-desligada" ? "IA_DESLIGADA" : e.codigo === "nao-entendi" ? "FOTO_NAO_ENTENDIDA" : "IA_FALHOU";
      return erro(res, e.status, codigo, e.message);
    }
    throw e;
  }

  const r = motorDaLeitura(lido);
  if (r.naoEMotor || !Object.keys(r.motor).length) {
    if (conta) await devolverUsoDoDia({ uid: req.user.uid, chave: RECURSO });
    return erro(
      res,
      422,
      "FOTO_SEM_MOTOR",
      r.naoEMotor ? "Não achei anotação de motor nesta foto." : "Não consegui ler os dados do motor. Tente uma foto mais nítida, de perto e com boa luz.",
    );
  }
  // No formato de um motor da API (com fase, polos, ranhuras e potência já lidos), para o app abrir o cadastro igual ao editar.
  const motor = paraItemV2({ ...r.motor, id: "lido-da-foto" }, false);
  return res.status(200).json({ success: true, motor, duvidas: r.duvidas, maisDeUmMotor: r.maisDeUmMotor, ...(uso ? { uso } : {}) });
}
