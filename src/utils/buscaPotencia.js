import { normalizarTexto } from "./seguranca.js";

const NUMERO = /^(\d+(?:[.,]\d+)?|\d+\/\d+)$/;
const COM_UNIDADE = /^(\d+(?:[.,]\d+)?|\d+\/\d+)(cv|hp)$/;

function numero(t) {
  if (t.includes("/")) {
    const [a, b] = t.split("/").map(Number);
    return a > 0 && b > 0 ? a / b : null;
  }
  const n = Number(t.replace(",", "."));
  return n > 0 ? n : null;
}

/**
 * Busca por potência ("1 cv", "1cv", "1/2 cv", "7,5 hp") vira filtro pelo número. O texto de busca das fichas
 * do acervo não tem a palavra "cv" (então "eberle 1 cv" não achava nada do acervo), e o "1" sozinho casava com
 * qualquer "100", "B112" ou "1720 rpm". Devolve os outros termos, já normalizados, e a potência em cv (ou null).
 */
export function separarPotencia(q) {
  const brutos = normalizarTexto(q).split(/\s+/).filter(Boolean);
  const termos = [];
  let potenciaCv = null;
  for (let i = 0; i < brutos.length; i++) {
    const t = brutos[i];
    if (potenciaCv === null) {
      const junto = t.match(COM_UNIDADE);
      const separado = NUMERO.test(t) && /^(cv|hp)$/.test(brutos[i + 1] || "");
      const valor = junto ? numero(junto[1]) : separado ? numero(t) : null;
      if (valor !== null) {
        potenciaCv = valor;
        if (separado) i++;
        continue;
      }
    }
    termos.push(t);
  }
  return { termos, potenciaCv };
}

/** Folga de 2%: 1/3 cv gravado como 0,33 e 1 hp (1,0139 cv) contam como a mesma potência. */
export const FOLGA_POTENCIA = 0.02;

export function mesmaPotencia(cv, alvo) {
  return typeof cv === "number" && Math.abs(cv - alvo) <= alvo * FOLGA_POTENCIA + 1e-9;
}
