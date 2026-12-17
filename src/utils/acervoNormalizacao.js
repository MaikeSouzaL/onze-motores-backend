/**
 * Conversão do registro bruto do protótipo (chaves curtas) para o AcervoMotor
 * e do documento para o item exposto pela API v2.
 */
import crypto from "node:crypto";
import { normalizarTexto } from "./seguranca.js";

/** O aviso das fichas tiradas de vídeo (o vídeo fica na ficha, com o botão "Assistir ao vídeo"). */
export const AVISO_FICHA_DO_VIDEO = "Dados tirados do vídeo deste motor. Confira no motor antes de rebobinar.";

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const txt = (v) => (typeof v === "string" && v.trim() ? v : undefined);
const lista = (v) => (Array.isArray(v) && v.length ? v : undefined);
/** "Outros dados" da ficha curta ([{ n, v, u }]) no formato do banco ([{ nome, valor, unidade }]). */
const extrasDe = (v) => {
  const l = (Array.isArray(v) ? v : [])
    .filter((x) => x && txt(x.n) && txt(String(x.v ?? "")))
    .slice(0, 40)
    .map((x) => ({ nome: x.n.trim().slice(0, 60), valor: String(x.v).trim().slice(0, 200), ...(txt(x.u) ? { unidade: x.u.trim().slice(0, 20) } : {}) }));
  return l.length ? l : undefined;
};

/** Chave estável: hash do registro; repetições idênticas ganham sufixo -1, -2… (ordem do arquivo). */
export function gerarChaves(registros) {
  const vistos = new Map();
  return registros.map((r) => {
    const h = crypto.createHash("sha1").update(JSON.stringify(r)).digest("hex").slice(0, 16);
    const n = vistos.get(h) || 0;
    vistos.set(h, n + 1);
    return n === 0 ? `a_${h}` : `a_${h}-${n}`;
  });
}

export function registroParaDoc(r, chave, seedVersao) {
  const fase = r.t === "m" ? 1 : r.t === "t" ? 3 : null;
  const doc = {
    chave,
    seedVersao,
    marca: txt(r.m),
    tipo: txt(r.t),
    fase,
    aplicacao: txt(r.a),
    potenciaCv: num(r.cv),
    potenciaCvTexto: txt(r.cvt),
    potenciaKw: num(r.kw),
    polos: num(r.p),
    tensao: txt(r.v),
    frequencia: num(r.hz),
    carcaca: txt(r.c),
    ranhuras: num(r.z),
    diametroInterno: num(r.di),
    diametroExterno: num(r.de),
    diametroRotor: num(r.dr),
    comprimento: num(r.l),
    capacitor: txt(r.cap),
    codigo: txt(r.cod),
    esquemaCodigo: txt(r.esq),
    correnteNominal: num(r.in),
    correnteVazio: num(r.io),
    rpm: num(r.rpm),
    cabos: r.cab && typeof r.cab === "object" ? r.cab : undefined,
    confiabilidade: txt(r.cf),
    estimados: lista(r.nom),
    avisos: lista(r.av),
    textoOcr: txt(r.tt),
    arquivoOrigem: txt(r.arq),
    pagina: num(r.pag),
    relacionados: lista(r.ds),
    hashOrigem: txt(r.th),
    enrolamentos: Array.isArray(r.e) ? r.e : [],
    extras: extrasDe(r.ex),
  };
  doc.busca = textoDeBuscaAcervo(doc);
  for (const k of Object.keys(doc)) if (doc[k] === undefined) delete doc[k];
  return doc;
}

/** Texto normalizado da busca "contém" (o mesmo no seed e na edição pelo painel). */
export function textoDeBuscaAcervo(doc) {
  return normalizarTexto(
    [doc.marca, doc.aplicacao, doc.carcaca, doc.codigo, doc.esquemaCodigo, doc.tensao, doc.potenciaCvTexto, doc.potenciaCv, doc.polos && `${doc.polos}p`]
      .filter((x) => x !== undefined && x !== null)
      .join(" ")
  );
}

/** Item público do acervo (API v2). */
export function docParaItemAcervo(d) {
  return {
    id: d.chave,
    origem: "acervo",
    marca: d.marca ?? null,
    tipo: d.tipo ?? null,
    fase: d.fase ?? null,
    aplicacao: d.aplicacao ?? null,
    potenciaCv: d.potenciaCv ?? null,
    potenciaCvTexto: d.potenciaCvTexto ?? null,
    potenciaKw: d.potenciaKw ?? null,
    polos: d.polos ?? null,
    tensao: d.tensao ?? null,
    frequencia: d.frequencia ?? null,
    carcaca: d.carcaca ?? null,
    ranhuras: d.ranhuras ?? null,
    diametroInterno: d.diametroInterno ?? null,
    diametroExterno: d.diametroExterno ?? null,
    diametroRotor: d.diametroRotor ?? null,
    comprimento: d.comprimento ?? null,
    capacitor: d.capacitor ?? null,
    codigo: d.codigo ?? null,
    esquemaCodigo: d.esquemaCodigo ?? null,
    correnteNominal: d.correnteNominal ?? null,
    correnteVazio: d.correnteVazio ?? null,
    rpm: d.rpm ?? null,
    cabos: d.cabos ?? null,
    confiabilidade: d.confiabilidade ?? null,
    estimados: d.estimados ?? [],
    // As primeiras fichas do garimpo citavam o canal no aviso ("Tirado do vídeo ... do canal X no YouTube"): sai neutro
    avisos: d.origem === "youtube" ? (d.avisos ?? []).map((a) => (/^Tirado do vídeo /.test(a) ? AVISO_FICHA_DO_VIDEO : a)) : (d.avisos ?? []),
    // A ficha do garimpo é do acervo de fábrica como as outras (pedido do dono, 17/12/2026: "não vai mencionar que é
    // de garimpo"): a origem ("YouTube · <canal>") fica só no banco.
    arquivoOrigem: d.origem === "youtube" ? null : (d.arquivoOrigem ?? null),
    pagina: d.origem === "youtube" ? null : (d.pagina ?? null),
    enrolamentos: d.enrolamentos ?? [],
    /** Link do vídeo do motor no YouTube ("Assistir ao vídeo"). null = sem vídeo. */
    video: d.video ?? null,
    // "Outros dados": o que foi dito do motor e não tem campo na ficha (só vai quando tem, para o pacote não crescer)
    ...(d.extras?.length ? { extras: d.extras.map((x) => ({ nome: x.nome, valor: x.valor, ...(x.unidade ? { unidade: x.unidade } : {}) })) } : {}),
    /** Id da foto: o app abre /api/v2/midia/acervo/<foto>.jpg (ou -mini.jpg). null = sem foto própria. */
    foto: d.foto ?? null,
    // Ficha do garimpo: as imagens do vídeo que mostram o motor e o selo ([{ id, tipo }]); só quando há
    ...(d.fotos?.length ? { fotos: d.fotos.map((f) => ({ id: f.id, tipo: f.tipo })) } : {}),
  };
}
