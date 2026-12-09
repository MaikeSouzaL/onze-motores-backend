/**
 * Normalização dos campos de TEXTO LIVRE legados do Motor em valores numéricos
 * (a API v2 devolve os dois: os campos crus intactos e os normalizados).
 */

const FATOR_KW_POR_CV = 0.7355;

/** Converte "1.750", "1750", "3,5" em número. Retorna null se não houver número. */
export function lerNumero(texto) {
  if (texto === null || texto === undefined) return null;
  const m = String(texto).match(/\d[\d.,]*/);
  if (!m) return null;
  let t = m[0].replace(/[.,]+$/, "");
  if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, ""); // milhar com ponto
  else t = t.replace(",", ".");
  const n = Number.parseFloat(t);
  return Number.isFinite(n) ? n : null;
}

/** Polos a partir da rotação: 2*floor(3600/rpm) para 300–3700 rpm, senão null. */
export function polosDeRotacao(rotacao) {
  const rpm = lerNumero(rotacao);
  if (rpm === null || rpm < 300 || rpm > 3700) return null;
  return 2 * Math.max(1, Math.floor(3600 / rpm));
}

/** Ranhuras: inteiro de "canal" (ex.: "36"). */
export function ranhurasDeCanal(canal) {
  const n = lerNumero(canal);
  if (n === null) return null;
  const i = Math.trunc(n);
  return i > 0 && i <= 400 ? i : null;
}

/** Fase 1|3 a partir do texto ("Monofásico", "Trifásico", "1", "3", "3F"). */
export function faseDeTexto(fase) {
  if (fase === null || fase === undefined) return null;
  const t = String(fase)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
  if (!t) return null;
  if (/mono|^1\s*(f|fase)?$|1\s*ph/.test(t)) return 1;
  if (/tri|^3\s*(f|fase)?$|3\s*ph/.test(t)) return 3;
  return null;
}

/**
 * Potência: "3 CV", "5,0 cv", "1/3 cv", "3/4", "20cv", "20", "1 1/2 cv", "15,0 kva", "0,75 kW".
 * Retorna { potenciaCv, potenciaKw, potenciaKva, tipo } (campos ausentes = null).
 * Sem unidade assume CV. kVA => tipo "gerador".
 */
export function lerPotencia(texto) {
  const vazio = { potenciaCv: null, potenciaKw: null, potenciaKva: null, tipo: "motor" };
  if (texto === null || texto === undefined) return vazio;
  const t = String(texto).toLowerCase().replace(/\s+/g, " ").trim();
  if (!t) return vazio;

  let valor = null;
  const misto = t.match(/(\d+)\s+(\d+)\s*\/\s*(\d+)/); // 1 1/2
  const fracao = t.match(/(\d+)\s*\/\s*(\d+)/); // 1/3
  if (misto && Number(misto[3]) !== 0) valor = Number(misto[1]) + Number(misto[2]) / Number(misto[3]);
  else if (fracao && Number(fracao[2]) !== 0) valor = Number(fracao[1]) / Number(fracao[2]);
  else valor = lerNumero(t);
  if (valor === null || !Number.isFinite(valor)) return vazio;

  const arred = (n) => Math.round(n * 1000) / 1000;
  if (/kva/.test(t)) return { potenciaCv: null, potenciaKw: null, potenciaKva: arred(valor), tipo: "gerador" };
  if (/kw/.test(t)) return { potenciaCv: arred(valor / FATOR_KW_POR_CV), potenciaKw: arred(valor), potenciaKva: null, tipo: "motor" };
  if (/hp/.test(t)) return { potenciaCv: arred(valor * 1.0139), potenciaKw: null, potenciaKva: null, tipo: "motor" };
  return { potenciaCv: arred(valor), potenciaKw: arred(valor * FATOR_KW_POR_CV), potenciaKva: null, tipo: "motor" };
}

/** Fotos: placa primeiro, depois as demais, sem vazias nem repetidas. */
export function juntarFotos(motor) {
  // A miniatura primeiro, as fotos que a IA viu sem o motor depois das outras e a placa por último: o app (também as
  // versões antigas) usa a primeira como miniatura da lista.
  const outras = Array.isArray(motor.fotosMotorUrls) ? motor.fotosMotorUrls : [];
  const semMotor = new Set(Array.isArray(motor.fotosSemMotor) ? motor.fotosSemMotor : []);
  const lista = [miniaturaDoMotor(motor), ...outras.filter((u) => !semMotor.has(u)), ...outras.filter((u) => semMotor.has(u)), motor.fotoPlacaUrl];
  return [...new Set(lista.filter((u) => typeof u === "string" && u.trim()))];
}

/**
 * Miniatura da lista de motores (pedido do dono em 09/12/2026): uma foto do motor em si, nunca a do selo (fotoPlacaUrl).
 * Vale a que a IA escolheu, se ainda está entre as fotos; senão, a primeira foto que a IA não marcou como sem motor (foto
 * nova, que a IA ainda não viu, conta como do motor). Sem nenhuma: null, e a lista mostra o ícone.
 */
export function miniaturaDoMotor(motor) {
  const fotos = (Array.isArray(motor?.fotosMotorUrls) ? motor.fotosMotorUrls : []).filter((u) => typeof u === "string" && u.trim());
  if (motor?.miniaturaUrl && fotos.includes(motor.miniaturaUrl)) return motor.miniaturaUrl;
  const semMotor = new Set(Array.isArray(motor?.fotosSemMotor) ? motor.fotosSemMotor : []);
  return fotos.find((u) => !semMotor.has(u)) ?? null;
}

/**
 * Item de motor para a API v2. `doc` = objeto simples (lean/toObject), SEM esquemaLigacao.
 * `temDesenhoAntigo` deve ser calculado pelo chamador (precisa olhar o esquemaLigacao).
 * Conflito de nome: `fase` normalizada (1|3) substitui a crua, que sai em `faseTexto`.
 */
export function paraItemV2(doc, temDesenhoAntigo) {
  // A escolha da miniatura é interna: sai só o resultado, em `miniatura`.
  const { _id, __v, esquemaLigacao, servicoImagem, miniaturaUrl, miniaturaEm, fotosSemMotor, ...resto } = doc;
  const pot = lerPotencia(doc.potencia);
  const id = String(doc.id || _id);
  return {
    ...resto,
    id,
    origem: "meu",
    faseTexto: doc.fase ?? null,
    fase: faseDeTexto(doc.fase) ?? doc.bobinagem?.fases ?? null,
    polos: polosDeRotacao(doc.rotacao) ?? doc.bobinagem?.polos ?? null,
    ranhuras: ranhurasDeCanal(doc.canal) ?? doc.bobinagem?.ranhuras ?? null,
    potenciaCv: pot.potenciaCv,
    potenciaKw: pot.potenciaKw,
    potenciaKva: pot.potenciaKva,
    tipo: pot.tipo,
    fotos: juntarFotos(doc),
    miniatura: miniaturaDoMotor(doc),
    temDesenhoAntigo: !!temDesenhoAntigo,
  };
}

/** Expressão de agregação: o motor tem desenho antigo? */
export const EXPR_TEM_DESENHO_ANTIGO = (() => {
  const tamanho = (campo) => ({
    $size: { $cond: [{ $isArray: campo }, campo, []] },
  });
  return {
    $or: [
      { $eq: ["$temEsquema", true] },
      { $gt: [tamanho("$esquemaLigacao.paths"), 0] },
      { $gt: [tamanho("$esquemaLigacao.textos"), 0] },
      { $gt: [tamanho("$esquemaLigacao.symbols"), 0] },
    ],
  };
})();
