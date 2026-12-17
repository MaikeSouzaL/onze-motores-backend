import zlib from "node:zlib";
import AcervoMotor from "../../models/AcervoMotor.js";
import FavoritoAcervo from "../../models/FavoritoAcervo.js";
import { negarSemPermissao } from "../../services/plano.service.js";
import { docParaItemAcervo } from "../../utils/acervoNormalizacao.js";
import { regexContem, escapeRegExp, inteiroLimitado } from "../../utils/seguranca.js";
import { separarPotencia, FOLGA_POTENCIA } from "../../utils/buscaPotencia.js";
import { condicoesDasMedidas, expressaoDaDistancia, medidaDaUrl, medidasDosFiltros } from "../../utils/buscaMedidas.js";

function erro(res, status, codigo, message, extra = {}) {
  return res.status(status).json({ success: false, codigo, message, ...extra });
}

/**
 * Filtro do Mongo para o acervo a partir dos filtros já saneados. Medidas do pacote ("90x70" na busca, ou
 * comprimento e diâmetro da folha "Achar pelas medidas") viram faixas com 3% de folga (utils/buscaMedidas.js).
 */
export function montarFiltroAcervo({ q, marca, fase, polos, ranhuras, comprimento, diametro }, favoritosIds = null) {
  const filtro = {};
  if (fase) filtro.fase = fase;
  if (polos) filtro.polos = polos;
  if (ranhuras) filtro.ranhuras = ranhuras;
  if (marca) filtro.marca = regexContem(marca, 60);
  const { resto, medidas } = medidasDosFiltros({ q: q || "", comprimento, diametro });
  const { termos: todos, potenciaCv } = separarPotencia(resto);
  const termos = todos.slice(0, 6);
  const e = termos.map((t) => ({ busca: new RegExp(escapeRegExp(t.slice(0, 40))) }));
  if (medidas) e.push(...condicoesDasMedidas(medidas));
  if (e.length) filtro.$and = e;
  if (potenciaCv) filtro.potenciaCv = { $gte: potenciaCv * (1 - FOLGA_POTENCIA), $lte: potenciaCv * (1 + FOLGA_POTENCIA) };
  if (favoritosIds) filtro.chave = { $in: favoritosIds };
  return filtro;
}

export function ordenacaoAcervo(ordem) {
  if (ordem === "potencia") return { potenciaCv: 1, marca: 1, chave: 1 };
  return { marca: 1, potenciaCv: 1, chave: 1 }; // "marca" e "recentes" (acervo não tem recência)
}

export function lerFiltros(qs) {
  const inteiro = (v) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null);
  return {
    q: typeof qs.q === "string" ? qs.q.slice(0, 80) : "",
    marca: typeof qs.marca === "string" ? qs.marca.slice(0, 60) : "",
    fase: [1, 3].includes(Number(qs.fase)) ? Number(qs.fase) : null,
    polos: inteiro(qs.polos),
    ranhuras: inteiro(qs.ranhuras),
    // Medidas do pacote em mm (folha "Achar pelas medidas"): ?pacote=90&diametro=70.
    comprimento: medidaDaUrl(qs.pacote),
    diametro: medidaDaUrl(qs.diametro),
  };
}

/**
 * Uma página de fichas. Com medidas do pacote na busca e sem ordem escolhida (marca ou potência), a ficha de
 * medida mais perto vem primeiro.
 */
export function paginaDoAcervo(filtro, { filtros, ordemEscolhida, ordem, pular, limite }) {
  const { medidas } = medidasDosFiltros({ q: filtros.q || "", comprimento: filtros.comprimento, diametro: filtros.diametro });
  if (!medidas || ordemEscolhida === "marca" || ordemEscolhida === "potencia") {
    return AcervoMotor.find(filtro).select("-busca -textoOcr").sort(ordenacaoAcervo(ordem)).skip(pular).limit(limite).lean();
  }
  return AcervoMotor.aggregate([
    { $match: filtro },
    { $addFields: { _distancia: expressaoDaDistancia(medidas) } },
    { $sort: { _distancia: 1, marca: 1, potenciaCv: 1, chave: 1 } },
    { $skip: pular },
    { $limit: limite },
    { $project: { busca: 0, textoOcr: 0, _distancia: 0 } },
  ]);
}

/** GET /api/v2/acervo?q=&fase=&polos=&ranhuras=&marca=&favoritos=1&ordem=&pagina=&limite= */
export async function listarAcervo(req, res) {
  if (negarSemPermissao(res, req.ctx, "verMotores")) return;
  const qs = req.query;
  const pagina = inteiroLimitado(qs.pagina, 1, 1, 100000);
  const limite = inteiroLimitado(qs.limite, 30, 1, 100);
  const ordem = ["recentes", "marca", "potencia"].includes(qs.ordem) ? qs.ordem : "marca";
  const uid = req.user.uid;

  let favIds = null;
  if (qs.favoritos === "1" || qs.favoritos === "true") {
    favIds = (await FavoritoAcervo.find({ uid }).select("acervoId").lean()).map((f) => f.acervoId);
  }
  const filtros = lerFiltros(qs);
  const filtro = montarFiltroAcervo(filtros, favIds);

  const [total, docs] = await Promise.all([
    AcervoMotor.countDocuments(filtro),
    paginaDoAcervo(filtro, { filtros, ordemEscolhida: qs.ordem, ordem, pular: (pagina - 1) * limite, limite }),
  ]);
  const favs = new Set(
    (await FavoritoAcervo.find({ uid, acervoId: { $in: docs.map((d) => d.chave) } }).select("acervoId").lean()).map(
      (f) => f.acervoId
    )
  );
  return res.status(200).json({
    total,
    pagina,
    limite,
    itens: docs.map((d) => ({ ...docParaItemAcervo(d), favorito: favs.has(d.chave) })),
  });
}

/** GET /api/v2/acervo/:id */
export async function obterAcervo(req, res) {
  if (negarSemPermissao(res, req.ctx, "verMotores")) return;
  const id = String(req.params.id || "");
  if (!/^a_[0-9a-f]{16}(-\d+)?$/.test(id)) return erro(res, 400, "ID_INVALIDO", "ID inválido.");
  const doc = await AcervoMotor.findOne({ chave: id }).select("-busca").lean();
  if (!doc) return erro(res, 404, "NAO_ENCONTRADO", "Item do acervo não encontrado.");
  const favorito = !!(await FavoritoAcervo.exists({ uid: req.user.uid, acervoId: id }));
  return res.status(200).json({ motor: { ...docParaItemAcervo(doc), textoOcr: doc.textoOcr ?? null, favorito } });
}

// ---- pacote offline ----
let cachePacote = { versao: null, json: null, gzip: null };

export async function versaoAtual() {
  const [r] = await AcervoMotor.aggregate([
    {
      $group: {
        _id: null,
        total: { $sum: 1 },
        seed: { $max: "$seedVersao" },
        fotos: { $max: "$fotoVersao" },
        edicao: { $max: "$editadoEm" },
        garimpo: { $max: "$aprovadoEm" },
        fotosGarimpo: { $max: "$fotosEm" },
      },
    },
  ]);
  const total = r?.total || 0;
  // Com fotos, a versão do lote entra na versão: o app que já tem o pacote baixa de novo e recebe o campo `foto`.
  // Com fichas corrigidas no painel, a última correção também entra: o app baixa de novo e o cachePacote (abaixo,
  // que é guardado pela versão) se refaz sozinho.
  const edicao = r?.edicao ? `:e${new Date(r.edicao).getTime()}` : "";
  // Fichas aprovadas no garimpo do YouTube: a última aprovação também entra (aprovar uma e recusar outra no mesmo dia
  // não deixa o total igual com conteúdo diferente).
  const garimpo = r?.garimpo ? `:g${new Date(r.garimpo).getTime()}` : "";
  // As fotos que o garimpo pôs depois numa ficha também (o app baixa de novo e recebe a `foto` dela)
  const fotosGarimpo = r?.fotosGarimpo ? `:p${new Date(r.fotosGarimpo).getTime()}` : "";
  // ":o1": as fichas do garimpo deixaram de mandar a origem (17/12/2026); o app que já tem o pacote baixa de novo.
  return { total, versao: `${r?.seed || "vazio"}:${total}${r?.fotos ? `:f${r.fotos}` : ""}${edicao}${garimpo}${fotosGarimpo}:o1` };
}

/** GET /api/v2/acervo/pacote/versao -> { versao, total } (consulta barata) */
export async function versaoDoPacote(req, res) {
  const { total, versao } = await versaoAtual();
  return res.status(200).json({ versao, total });
}

/**
 * GET /api/v2/acervo/pacote
 * Acervo inteiro para uso offline. ETag = versão ("<gerado>:<total>"); se o app mandar
 * If-None-Match igual, responde 304 sem corpo. Resposta em gzip quando aceito.
 */
export async function pacoteAcervo(req, res) {
  if (negarSemPermissao(res, req.ctx, "verMotores")) return;
  const { total, versao } = await versaoAtual();
  const etag = `"${versao}"`;
  res.setHeader("ETag", etag);
  res.setHeader("X-Acervo-Versao", versao);
  res.setHeader("Cache-Control", "private, no-cache");

  const inm = req.headers["if-none-match"];
  if (inm && inm.split(",").map((s) => s.trim().replace(/^W\//, "")).includes(etag)) {
    return res.status(304).end();
  }

  if (cachePacote.versao !== versao) {
    const docs = await AcervoMotor.find({}).select("-busca -textoOcr").sort({ _id: 1 }).lean();
    const json = Buffer.from(
      JSON.stringify({ versao, total, motores: docs.map(docParaItemAcervo) })
    );
    cachePacote = { versao, json, gzip: zlib.gzipSync(json, { level: 6 }) };
  }

  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Vary", "Accept-Encoding");
  if (/\bgzip\b/.test(req.headers["accept-encoding"] || "")) {
    res.setHeader("Content-Encoding", "gzip");
    return res.status(200).end(cachePacote.gzip);
  }
  return res.status(200).end(cachePacote.json);
}
