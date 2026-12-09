import { escapeRegExp, normalizarTexto } from './seguranca.js';

/**
 * Busca pelas medidas do pacote (pedido do dono em 09/12/2026): na bancada a pessoa mede o ferro e digita
 * "90x70" (comprimento do pacote × diâmetro interno, em mm), "90 x 70", "90×70", "90*70" ou "90mm x 70mm".
 * Achar pela potência é mais difícil: motores diferentes têm a mesma potência, e o pacote quase não se repete.
 *
 * - A ordem digitada é comprimento × diâmetro (como os nomes "56H 130x100" do cadastro), mas a de trás para frente
 *   também acha (as fichas do acervo mostram "Ø 70 × 90"): esses vêm depois dos da ordem certa.
 * - Um terceiro número ("90x70x120") é o diâmetro externo: só conta nas fichas que têm essa medida.
 * - Folga de 3% (no mínimo 1 mm), a mesma da folha "Achar pelas medidas" do app: a medida na bancada varia um pouco.
 * - Números abaixo de 10 mm não são medida de pacote: "1x24" (fio) e "2x25" continuam busca de texto.
 */

export const FOLGA_MEDIDA = 0.03;
const MINIMO_MM = 10;
const MAXIMO_MM = 2000;

const NUM = '(\\d+(?:[.,]\\d+)?)';
const SEP = '\\s*(?:mm)?\\s*[x×*]\\s*(?:ø\\s*)?';
const MEDIDAS_NA_BUSCA = new RegExp(`(?:ø\\s*)?${NUM}${SEP}${NUM}(?:${SEP}${NUM})?(?:\\s*mm)?`, 'i');

const numero = (t) => Number(String(t).replace(',', '.'));
const medidaValida = (n) => Number.isFinite(n) && n >= MINIMO_MM && n <= MAXIMO_MM;

/**
 * Tira as medidas do texto da busca. Devolve o resto do texto (para os outros termos) e as medidas
 * ({ comprimento, diametro, externo?, ordemLivre: true, texto }) ou null quando não há medidas.
 */
export function separarMedidas(q) {
  const texto = String(q ?? '');
  const m = texto.match(MEDIDAS_NA_BUSCA);
  if (!m) return { resto: texto, medidas: null };
  const [a, b, c] = [m[1], m[2], m[3]].map((x) => (x === undefined ? undefined : numero(x)));
  if (!medidaValida(a) || !medidaValida(b) || (c !== undefined && !medidaValida(c))) return { resto: texto, medidas: null };
  const resto = `${texto.slice(0, m.index)} ${texto.slice(m.index + m[0].length)}`.replace(/\s+/g, ' ').trim();
  // "Ø70 x 90": o Ø marca o diâmetro, que veio primeiro.
  const diametroPrimeiro = /^ø/i.test(m[0]);
  const [comprimento, diametro] = diametroPrimeiro ? [b, a] : [a, b];
  const escritos = (diametroPrimeiro ? [m[2], m[1]] : [m[1], m[2]]).map((x) => x.replace(',', '.'));
  return { resto, medidas: { comprimento, diametro, ...(c !== undefined ? { externo: c } : {}), ordemLivre: true, texto: escritos } };
}

/** Número de uma medida gravada como texto ("130mm", "130 mm", "99,9mm", "100mm24"); sem número, null. */
export function numeroDaMedida(valor) {
  if (typeof valor === 'number') return valor > 0 ? valor : null;
  const m = String(valor ?? '').match(/\d+(?:[.,]\d+)?/);
  const n = m ? numero(m[0]) : NaN;
  return n > 0 ? n : null;
}

/** Medida (número positivo em mm) vinda da URL (?pacote=90&diametro=70); outra coisa vira null. */
export function medidaDaUrl(v) {
  const n = typeof v === 'string' ? numero(v.trim()) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) && n > 0 && n <= MAXIMO_MM ? n : null;
}

/**
 * As medidas de uma busca: as dos campos da folha "Achar pelas medidas" (pacote e diâmetro, na ordem certa)
 * ou as digitadas na busca. Devolve { resto, medidas }.
 */
export function medidasDosFiltros({ q, comprimento, diametro }) {
  const { resto, medidas } = separarMedidas(q);
  if (comprimento || diametro) {
    return { resto, medidas: { ...(comprimento ? { comprimento } : {}), ...(diametro ? { diametro } : {}), ordemLivre: false } };
  }
  return { resto, medidas };
}

export const folgaDa = (alvo) => Math.max(1, alvo * FOLGA_MEDIDA);
export const confere = (valor, alvo) => typeof valor === 'number' && valor > 0 && Math.abs(valor - alvo) <= folgaDa(alvo);

function distanciaNaOrdem(item, comprimento, diametro, externo) {
  let soma = 0;
  for (const [valor, alvo] of [
    [item.comprimento, comprimento],
    [item.diametro, diametro],
  ]) {
    if (!alvo) continue;
    if (!confere(valor, alvo)) return null;
    soma += Math.abs(valor - alvo) / alvo;
  }
  if (externo && typeof item.externo === 'number' && item.externo > 0) {
    if (!confere(item.externo, externo)) return null;
    soma += Math.abs(item.externo - externo) / externo;
  }
  return soma;
}

/**
 * Quão longe o item ({ comprimento, diametro, externo? } em mm) está das medidas buscadas: 0 é igual, null é fora da
 * folga. A ordem trocada (diâmetro × comprimento) soma 1, para vir depois de toda a ordem certa.
 */
export function distanciaDasMedidas(item, medidas) {
  const certa = distanciaNaOrdem(item, medidas.comprimento, medidas.diametro, medidas.externo);
  if (certa !== null || !medidas.ordemLivre) return certa;
  const trocada = distanciaNaOrdem(item, medidas.diametro, medidas.comprimento, medidas.externo);
  return trocada === null ? null : 1 + trocada;
}

/** Texto para achar "130x100" escrito no nome ou nas observações: "130 × 100" e "130X100" viram "130x100". */
export function textoComMedidas(t) {
  return normalizarTexto(t)
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/[×*]/g, 'x')
    .replace(/(\d|mm)\s*x\s*(?=ø?\s*\d)/g, '$1x')
    .replace(/xø\s*/g, 'x');
}

/** O texto (já em textoComMedidas) traz as medidas escritas, como "56H 130x100"? */
export function medidasEscritas(texto, medidas) {
  if (!medidas.texto) return false;
  const [a, b] = medidas.texto.map(escapeRegExp);
  const par = (x, y) => new RegExp(`(^|[^\\d.,])${x}(?:mm)?x${y}($|[^\\d.,])`).test(texto);
  return par(a, b) || (medidas.ordemLivre && par(b, a));
}

/** Campos das fichas do acervo (números em mm no banco). */
export const CAMPOS_ACERVO = { comprimento: 'comprimento', diametro: 'diametroInterno', externo: 'diametroExterno' };

const faixa = (alvo) => ({ $gte: alvo - folgaDa(alvo), $lte: alvo + folgaDa(alvo) });

/** Condições do Mongo (para o $and) que acham as fichas com as medidas, dentro da folga. */
export function condicoesDasMedidas(medidas, campos = CAMPOS_ACERVO) {
  const naOrdem = (c, d) => ({ ...(c ? { [campos.comprimento]: faixa(c) } : {}), ...(d ? { [campos.diametro]: faixa(d) } : {}) });
  const conds = [medidas.ordemLivre ? { $or: [naOrdem(medidas.comprimento, medidas.diametro), naOrdem(medidas.diametro, medidas.comprimento)] } : naOrdem(medidas.comprimento, medidas.diametro)];
  // O diâmetro externo só conta onde a ficha tem essa medida.
  if (medidas.externo) conds.push({ $or: [{ [campos.externo]: faixa(medidas.externo) }, { [campos.externo]: { $in: [null, 0] } }] });
  return conds;
}

/** Expressão do Mongo com a mesma conta de distanciaDasMedidas (para ordenar as fichas pela medida mais perto). */
export function expressaoDaDistancia(medidas, campos = CAMPOS_ACERVO) {
  const dif = (campo, alvo) => ({ $abs: { $subtract: [`$${campo}`, alvo] } });
  const pares = (c, d) => [...(c ? [[campos.comprimento, c]] : []), ...(d ? [[campos.diametro, d]] : [])];
  const soma = (c, d) => ({ $add: [0, ...pares(c, d).map(([campo, alvo]) => ({ $divide: [dif(campo, alvo), alvo] }))] });
  const certa = soma(medidas.comprimento, medidas.diametro);
  if (!medidas.ordemLivre) return certa;
  // Só fichas que passaram no filtro chegam aqui: na ordem certa dentro da folga, ou então na trocada (+1).
  const naOrdemCerta = { $and: pares(medidas.comprimento, medidas.diametro).map(([campo, alvo]) => ({ $lte: [dif(campo, alvo), folgaDa(alvo)] })) };
  return { $cond: [naOrdemCerta, certa, { $add: [1, soma(medidas.diametro, medidas.comprimento)] }] };
}
