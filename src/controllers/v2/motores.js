import mongoose from "mongoose";
import Motor from "../../models/Motor.js";
import Favorite from "../../models/Favorite.js";
import FavoritoAcervo from "../../models/FavoritoAcervo.js";
import AcervoMotor from "../../models/AcervoMotor.js";
import { validar, motorCriarSchema, motorAtualizarSchema } from "../../validators/v2.validator.js";
import { negarSemPermissao, negarLimiteMotores, negarRecursoPago } from "../../services/plano.service.js";
import { paraItemV2, EXPR_TEM_DESENHO_ANTIGO } from "../../utils/motorNormalizacao.js";
import { docParaItemAcervo } from "../../utils/acervoNormalizacao.js";
import { regexContem, normalizarTexto, inteiroLimitado } from "../../utils/seguranca.js";
import { montarFiltroAcervo, paginaDoAcervo } from "./acervo.js";
import { separarPotencia, mesmaPotencia } from "../../utils/buscaPotencia.js";
import { distanciaDasMedidas, medidaDaUrl, medidasDosFiltros, medidasEscritas, numeroDaMedida, textoComMedidas } from "../../utils/buscaMedidas.js";
import { uidsEmExclusao } from "../../services/exclusaoAgendada.service.js";
import { pedirMiniatura } from "../../services/miniaturaMotor.service.js";

const MAX_MEUS_EM_MEMORIA = 5000;

function erro(res, status, codigo, message, extra = {}) {
  return res.status(status).json({ success: false, codigo, message, ...extra });
}

function idValido(id) {
  return typeof id === "string" && mongoose.isValidObjectId(id) && /^[0-9a-fA-F]{24}$/.test(id);
}

/**
 * Quem pode ver os motores cadastrados por todas as contas: o admin e os planos em que o admin desligou
 * "Vê apenas os próprios motores" (canOnlySeeOwnMotors = false), a mesma regra do app antigo.
 */
function veMotoresDeTodos(req) {
  return req.ctx?.permissoes?.soMeusMotores === false;
}

/** Marca se o motor é de quem pede. De outra conta, o uid do dono não sai na resposta. */
function paraLeitor(item, uid) {
  if (item.uid === uid) return { ...item, seu: true };
  const { uid: _dono, ...resto } = item;
  return { ...resto, seu: false };
}

/**
 * Lê os motores cadastrados SEM esquemaLigacao, já com o indicador de desenho antigo.
 * `deTodos`: traz também os das outras contas (catálogo); senão, só os de `uid`.
 */
async function lerMotoresCadastrados(uid, deTodos) {
  const docs = await Motor.aggregate([
    // Conta com exclusão pedida some do catálogo na hora (os 30 dias para voltar atrás).
    { $match: deTodos ? { uid: { $nin: await uidsEmExclusao() } } : { uid } },
    { $addFields: { temDesenhoAntigo: EXPR_TEM_DESENHO_ANTIGO } },
    { $project: { esquemaLigacao: 0, servicoImagem: 0 } },
    { $sort: { updatedAt: -1 } },
    { $limit: MAX_MEUS_EM_MEMORIA },
  ]);
  return docs.map((d) => {
    const { temDesenhoAntigo, ...resto } = d;
    return paraLeitor(paraItemV2({ ...resto, createdAt: d.createdAt, updatedAt: d.updatedAt }, temDesenhoAntigo), uid);
  });
}

// "×" e "*" viram "x": "1x24" acha o fio anotado como "1×24", e "130x100" acha o "56H 130×100" do nome.
function textoBusca(item) {
  return textoComMedidas(
    [item.marca, item.modelo, item.potencia, item.voltagem, item.rotacao, item.observacoes, ...(item.tags || [])]
      .filter(Boolean)
      .join(" ")
  );
}

/**
 * Busca pelas medidas do pacote num motor cadastrado (pacote e diâmetro são texto, como "130mm"): a distância
 * (0 = igual; ordem trocada soma 1), ou 3 quando as medidas só aparecem escritas no nome ou nas observações; null
 * quando não confere.
 */
function distanciaDoMotor(m, medidas) {
  const d = distanciaDasMedidas({ comprimento: numeroDaMedida(m.pacote), diametro: numeroDaMedida(m.diametro) }, medidas);
  if (d !== null) return d;
  return medidasEscritas(textoBusca(m), medidas) ? 3 : null;
}

function ordenarMeus(itens, ordem) {
  const cmpTxt = (a, b) => normalizarTexto(a).localeCompare(normalizarTexto(b), "pt-BR");
  if (ordem === "marca") {
    return itens.sort((a, b) => cmpTxt(a.marca || "", b.marca || "") || cmpTxt(a.modelo || "", b.modelo || ""));
  }
  if (ordem === "potencia") {
    return itens.sort((a, b) => (a.potenciaCv ?? Infinity) - (b.potenciaCv ?? Infinity));
  }
  return itens; // recentes: já vem por updatedAt desc
}

/**
 * GET /api/v2/motores
 * ?q=&mostrar=todos|meus|acervo&fase=&polos=&ranhuras=&marca=&favoritos=1&ordem=&pagina=&limite=
 */
export async function listarMotores(req, res) {
  const ctx = req.ctx;
  if (negarSemPermissao(res, ctx, "verMotores")) return;
  const uid = req.user.uid;
  const qs = req.query;

  const mostrar = ["todos", "meus", "acervo"].includes(qs.mostrar) ? qs.mostrar : "todos";
  const ordem = ["recentes", "marca", "potencia"].includes(qs.ordem) ? qs.ordem : "recentes";
  const pagina = inteiroLimitado(qs.pagina, 1, 1, 100000);
  const limite = inteiroLimitado(qs.limite, 30, 1, 100);
  const filtros = {
    q: typeof qs.q === "string" ? qs.q.slice(0, 80) : "",
    marca: typeof qs.marca === "string" ? qs.marca.slice(0, 60) : "",
    fase: [1, 3].includes(Number(qs.fase)) ? Number(qs.fase) : null,
    polos: Number.isInteger(Number(qs.polos)) && Number(qs.polos) > 0 ? Number(qs.polos) : null,
    ranhuras: Number.isInteger(Number(qs.ranhuras)) && Number(qs.ranhuras) > 0 ? Number(qs.ranhuras) : null,
    // Medidas do pacote em mm (folha "Achar pelas medidas"): ?pacote=90&diametro=70. Na busca: "90x70".
    comprimento: medidaDaUrl(qs.pacote),
    diametro: medidaDaUrl(qs.diametro),
  };
  const soFavoritos = qs.favoritos === "1" || qs.favoritos === "true";

  const resposta = {
    meus: { total: 0, itens: [] },
    acervo: { total: 0, itens: [] },
    pagina,
    limite,
  };

  let favMotores = null;
  let favAcervo = null;
  if (soFavoritos) {
    favMotores = new Set((await Favorite.find({ uid }).select("motorId").lean()).map((f) => String(f.motorId)));
    favAcervo = (await FavoritoAcervo.find({ uid }).select("acervoId").lean()).map((f) => f.acervoId);
  }
  const marcadores = soFavoritos ? null : { motores: await idsFavoritos(uid), acervo: null };

  // ---- cadastrados (os seus; no catálogo, também os das outras contas) ----
  if (mostrar !== "acervo") {
    const deTodos = veMotoresDeTodos(req) && mostrar !== "meus";
    let itens = await lerMotoresCadastrados(uid, deTodos);
    const { resto, medidas } = medidasDosFiltros(filtros);
    const { termos: termosBrutos, potenciaCv } = separarPotencia(resto);
    const termos = termosBrutos.map(textoComMedidas);
    const marcaN = normalizarTexto(filtros.marca);
    const distancia = new Map();
    itens = itens.filter((m) => {
      if (filtros.fase && m.fase !== filtros.fase) return false;
      if (filtros.polos && m.polos !== filtros.polos) return false;
      if (filtros.ranhuras && m.ranhuras !== filtros.ranhuras) return false;
      if (marcaN && !normalizarTexto(m.marca).includes(marcaN)) return false;
      if (termos.length && !termos.every((t) => textoBusca(m).includes(t))) return false;
      if (potenciaCv && !mesmaPotencia(m.potenciaCv, potenciaCv)) return false;
      if (favMotores && !favMotores.has(m.id)) return false;
      if (medidas) {
        const d = distanciaDoMotor(m, medidas);
        if (d === null) return false;
        distancia.set(m.id, d);
      }
      return true;
    });
    // Busca por medidas sem ordem escolhida: a medida mais perto primeiro (empate fica na ordem de alteração).
    if (medidas && ordem === "recentes") itens.sort((a, b) => distancia.get(a.id) - distancia.get(b.id));
    else ordenarMeus(itens, ordem);
    resposta.meus.total = itens.length;
    // O app troca "Seus motores" por "Motores cadastrados" e mostra quantos são seus.
    resposta.meus.deTodos = deTodos;
    resposta.meus.seus = itens.filter((m) => m.seu).length;
    resposta.meus.itens = itens
      .slice((pagina - 1) * limite, pagina * limite)
      .map((m) => ({ ...m, favorito: marcadores ? marcadores.motores.has(m.id) : true }));
  }

  // ---- acervo ----
  if (mostrar !== "meus") {
    const filtro = montarFiltroAcervo(filtros, soFavoritos ? favAcervo : null);
    const [total, docs] = await Promise.all([
      AcervoMotor.countDocuments(filtro),
      paginaDoAcervo(filtro, { filtros, ordemEscolhida: ordem === "recentes" ? null : ordem, ordem, pular: (pagina - 1) * limite, limite }),
    ]);
    const favs = soFavoritos
      ? new Set(favAcervo)
      : new Set(
          (await FavoritoAcervo.find({ uid, acervoId: { $in: docs.map((d) => d.chave) } }).select("acervoId").lean()).map(
            (f) => f.acervoId
          )
        );
    resposta.acervo.total = total;
    resposta.acervo.itens = docs.map((d) => ({ ...docParaItemAcervo(d), favorito: favs.has(d.chave) }));
  }

  return res.status(200).json(resposta);
}

async function idsFavoritos(uid) {
  return new Set((await Favorite.find({ uid }).select("motorId").lean()).map((f) => String(f.motorId)));
}

/**
 * Carrega o motor completo e confere dono/admin. Retorna { motor } ou responde erro.
 * `leitura`: só para ver; vale também para quem vê o catálogo de todos.
 */
async function carregarMotorDoDono(req, res, { leitura = false } = {}) {
  const { id } = req.params;
  if (!idValido(id)) {
    erro(res, 400, "ID_INVALIDO", "ID inválido.");
    return null;
  }
  const motor = await Motor.findById(id);
  if (!motor) {
    erro(res, 404, "NAO_ENCONTRADO", "Motor não encontrado.");
    return null;
  }
  if (motor.uid !== req.user.uid && req.user.role !== "admin" && !(leitura && veMotoresDeTodos(req))) {
    erro(res, 403, "SEM_PERMISSAO", "Este motor é de outra conta.");
    return null;
  }
  return motor;
}

function motorParaResposta(motorDoc) {
  const obj = motorDoc.toObject ? motorDoc.toObject({ virtuals: false }) : motorDoc;
  const { esquemaLigacao } = obj;
  const temDesenho =
    obj.temEsquema === true ||
    ["paths", "textos", "symbols"].some((k) => Array.isArray(esquemaLigacao?.[k]) && esquemaLigacao[k].length > 0);
  return paraItemV2({ ...obj, _id: obj._id || obj.id }, temDesenho);
}

/** GET /api/v2/motores/:id */
export async function obterMotor(req, res) {
  if (negarSemPermissao(res, req.ctx, "verMotores")) return;
  const motor = await carregarMotorDoDono(req, res, { leitura: true });
  if (!motor) return;
  const favorito = !!(await Favorite.exists({ uid: req.user.uid, motorId: motor._id }));
  return res.status(200).json({ motor: { ...paraLeitor(motorParaResposta(motor), req.user.uid), favorito } });
}

/** POST /api/v2/motores */
export async function criarMotor(req, res) {
  const ctx = req.ctx;
  if (negarSemPermissao(res, ctx, "cadastrarMotores")) return;

  const { valor, erro: e } = validar(motorCriarSchema, req.body);
  if (e) return erro(res, 400, "DADOS_INVALIDOS", "Dados inválidos", { campos: e });

  // O limite é conferido de novo no momento da gravação (o contador do contexto pode estar velho)
  const atuais = await Motor.countDocuments({ uid: req.user.uid });
  ctx.limites.motores.usados = atuais;
  ctx.limites.motores.podeAdicionar =
    ctx.limites.motores.maximo === null || atuais < ctx.limites.motores.maximo;
  if (negarLimiteMotores(res, ctx)) return;

  const dados = { ...valor, uid: req.user.uid };
  if (dados.bobinagem === null) delete dados.bobinagem;
  if (Array.isArray(dados.fotosMotorUrls) || dados.fotoPlacaUrl) {
    dados.totalFotos = (dados.fotosMotorUrls?.length || 0) + (dados.fotoPlacaUrl ? 1 : 0);
  }
  const motor = await Motor.create(dados);
  // A IA escolhe, em segundo plano, a foto que mostra o motor para a miniatura da lista.
  if (motor.fotosMotorUrls?.length) pedirMiniatura(motor._id);
  return res.status(201).json({ motor: motorParaResposta(motor) });
}

const CAMPOS_DE_FOTO = ["fotosMotorUrls", "fotoPlacaUrl"];

/** PUT /api/v2/motores/:id  (parcial; nunca toca em uid nem em esquemaLigacao) */
export async function atualizarMotor(req, res) {
  const { valor, erro: e } = validar(motorAtualizarSchema, req.body);
  if (e) return erro(res, 400, "DADOS_INVALIDOS", "Dados inválidos", { campos: e });
  // Só fotos: vale a função "Fotos do motor" (o admin pode deixar pôr fotos sem deixar editar).
  const soFotos = Object.keys(valor).length > 0 && Object.keys(valor).every((k) => CAMPOS_DE_FOTO.includes(k));
  if (soFotos ? negarRecursoPago(res, req.ctx, "fotosMotor") : negarSemPermissao(res, req.ctx, "editarMotores")) return;
  const existente = await carregarMotorDoDono(req, res);
  if (!existente) return;

  const $set = { ...valor };
  const $unset = {};
  for (const k of Object.keys($set)) {
    if ($set[k] === null) {
      $unset[k] = "";
      delete $set[k];
    }
  }
  if ($set.fotosMotorUrls || $set.fotoPlacaUrl !== undefined) {
    const placa = $set.fotoPlacaUrl !== undefined ? $set.fotoPlacaUrl : existente.fotoPlacaUrl;
    const outras = $set.fotosMotorUrls || existente.fotosMotorUrls || [];
    $set.totalFotos = outras.length + (placa ? 1 : 0);
  }
  const update = { $inc: { versao: 1 } };
  if (Object.keys($set).length) update.$set = $set;
  if (Object.keys($unset).length) update.$unset = $unset;

  const motor = await Motor.findByIdAndUpdate(existente._id, update, { new: true, runValidators: true });
  // Fotos do motor mudaram: a IA olha de novo para escolher a miniatura.
  const mudaram = $set.fotosMotorUrls && JSON.stringify($set.fotosMotorUrls) !== JSON.stringify(existente.fotosMotorUrls ?? []);
  if (mudaram && $set.fotosMotorUrls.length) pedirMiniatura(motor._id);
  return res.status(200).json({ motor: motorParaResposta(motor) });
}

/** DELETE /api/v2/motores/:id */
export async function excluirMotor(req, res) {
  if (negarSemPermissao(res, req.ctx, "excluirMotores")) return;
  const motor = await carregarMotorDoDono(req, res);
  if (!motor) return;
  await Motor.deleteOne({ _id: motor._id });
  await Favorite.deleteMany({ motorId: motor._id });
  return res.status(200).json({ success: true });
}
