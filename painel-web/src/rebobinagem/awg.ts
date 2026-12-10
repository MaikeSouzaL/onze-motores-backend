/**
 * Fios AWG, ocupação da ranhura e rendimento típico.
 * Porte de HTML:726-761 do protótipo. Esta é a FONTE ÚNICA da tabela de fios:
 * o diâmetro vem da fórmula d = 0,127 · 92^((36 − n)/39) mm.
 */
import { Fio, RanhuraUtil } from './tipos';
import { nf } from './util';

export interface FioAwg {
  /** Número AWG (6 a 40 na tabela de cálculo). */
  awg: number;
  /** Diâmetro do cobre, mm. */
  diametro: number;
  /** Seção do cobre, mm². */
  area: number;
}

export const AWG_MIN = 6;
export const AWG_MAX = 40;

/** Diâmetro do cobre pela fórmula do protótipo (vale para qualquer n, inclusive 0000 = -3). */
export function diametroAwg(n: number): number {
  return 0.127 * Math.pow(92, (36 - n) / 39);
}

export function areaAwg(n: number): number {
  const d = diametroAwg(n);
  return (Math.PI * d * d) / 4;
}

/** Tabela de cálculo (AWG 6 a 40), do mais grosso ao mais fino. Índice = awg − 6. */
export const TABELA_AWG: readonly FioAwg[] = (() => {
  const t: FioAwg[] = [];
  for (let n = AWG_MIN; n <= AWG_MAX; n++) {
    const d = diametroAwg(n);
    t.push({ awg: n, diametro: d, area: (Math.PI * d * d) / 4 });
  }
  return t;
})();

/** Linha da tabela para um AWG inteiro de 6 a 40, ou null. */
export function fioAwg(n: number): FioAwg | null {
  return n >= AWG_MIN && n <= AWG_MAX && Math.floor(n) === n ? TABELA_AWG[n - AWG_MIN] : null;
}

/** Diâmetro do cobre em mm de um AWG (6 a 40); fora da faixa devolve 0 (como `(AWG[x-6]||{}).d||0`). */
export function diametroDe(n: number): number {
  const f = fioAwg(n);
  return f ? f.diametro : 0;
}

/** AWG da tabela de cálculo mais próximo de um diâmetro (HTML:739). */
export function awgMaisProximo(d: number): FioAwg {
  let b = TABELA_AWG[0];
  for (let i = 0; i < TABELA_AWG.length; i++) {
    const w = TABELA_AWG[i];
    if (Math.abs(w.diametro - d) < Math.abs(b.diametro - d)) b = w;
  }
  return b;
}

/** Fio mais fino que, em `k` fios em mão, ainda dá 96 % da seção `A` (HTML:728). */
function maisFino(A: number, k: number): FioAwg | null {
  let best: FioAwg | null = null;
  for (let i = 0; i < TABELA_AWG.length; i++) {
    const w = TABELA_AWG[i];
    if (k * w.area >= A * 0.96) best = w;
    else break;
  }
  return best;
}

function novoFio(fios: number, w: FioAwg): Fio {
  return { fios, awg: w.awg, diametro: w.diametro, area: fios * w.area, alternativas: [] };
}

/**
 * Escolhe o fio para uma seção de cobre `A` (mm²) (HTML:729-736).
 * Prefere AWG 17 ou mais fino; devolve até 2 alternativas com outro número de fios.
 */
export function escolherFio(A: number): Fio {
  const opts: Fio[] = [];
  const ks = [1, 2, 3, 4, 6];
  for (let i = 0; i < ks.length; i++) {
    const w = maisFino(A, ks[i]);
    if (w) opts.push(novoFio(ks[i], w));
  }
  if (!opts.length) {
    const w = TABELA_AWG[0];
    const f = novoFio(6, w);
    f.muitoGrosso = true;
    return f;
  }
  let main = opts.find((o) => o.awg >= 17) || opts[opts.length - 1];
  if (main.fios === 1 && main.awg === 40 && A < TABELA_AWG[TABELA_AWG.length - 1].area * 0.6) {
    main = { ...main, muitoFino: true };
  }
  const alts = opts
    .filter((o) => o !== main && o.fios <= 4 && o.awg >= 12 && o.awg <= 30 && o.fios !== main.fios)
    .slice(0, 2);
  return { ...main, alternativas: alts };
}

/** "2 × AWG 19" (HTML:737). */
export function textoFio(w: Pick<Fio, 'fios' | 'awg' | 'texto'>): string {
  return w.texto || (w.fios > 1 ? w.fios + ' × ' : '') + 'AWG ' + w.awg;
}

/** Diâmetro do fio com o esmalte (grau 2), ou com a capa do fio de poço (HTML:742). */
export function diametroIsolado(d: number, capaPE = 0): number {
  return capaPE > 0 ? d + 2 * capaPE : d + 0.022 + 0.047 * Math.sqrt(d);
}

export function textoOcupacao(o: number): string {
  return o > 0.8 ? 'não cabe' : o > 0.78 ? 'apertado' : o > 0.66 ? 'folga normal' : 'bastante folga';
}

export function limiteOcupacao(o: number): number {
  return o >= 0.75 ? 0.8 : o >= 0.69 ? 0.76 : 0.66;
}

export interface MedidasRanhura {
  /** Fundo, boca e profundidade da ranhura, mm. */
  sb: number;
  st: number;
  sh: number;
  /** Espessura do isolante de ranhura (mm); 0 = automática. */
  tiso: number;
}

/** Espaço útil da ranhura para o cobre (HTML:744-749). `area` em mm². */
export function ranhuraUtil(I: Partial<MedidasRanhura>, area: number): RanhuraUtil | null {
  if (!(area > 0)) return null;
  const tiso = I.tiso || 0;
  const t = tiso > 0 ? tiso : area < 90 ? 0.25 : area < 220 ? 0.3 : 0.35;
  const sb = I.sb || 0;
  const st = I.st || 0;
  const sh = I.sh || 0;
  let u: number;
  if (sb > 0 && st > 0 && sh > 0) {
    u = area * 0.95 - t * (sb + 2 * Math.hypot(sh, (sb - st) / 2)) - st * (area < 220 ? 2 : 2.5);
  } else u = area * 0.75;
  return { area, isolante: t, util: Math.max(u, area * 0.45) };
}

/** Rendimento e fator de potência típicos por potência em kW (HTML:757-761). */
export function rendimentoFp(kW: number, mono: boolean): { eta: number; pf: number } {
  const T = mono ? TIPICOS_MONO : TIPICOS_TRI;
  for (let i = 0; i < T.length; i++) if (kW <= T[i][0]) return { eta: T[i][1], pf: T[i][2] };
  return { eta: T[T.length - 1][1], pf: T[T.length - 1][2] };
}
const TIPICOS_MONO: ReadonlyArray<readonly [number, number, number]> = [
  [0.19, 0.52, 0.6],
  [0.37, 0.58, 0.64],
  [0.75, 0.64, 0.68],
  [1.5, 0.7, 0.74],
  [3, 0.74, 0.78],
  [1e9, 0.76, 0.8],
];
const TIPICOS_TRI: ReadonlyArray<readonly [number, number, number]> = [
  [0.19, 0.62, 0.66],
  [0.37, 0.68, 0.7],
  [0.75, 0.74, 0.74],
  [1.5, 0.79, 0.78],
  [3, 0.82, 0.8],
  [7.5, 0.86, 0.82],
  [15, 0.88, 0.84],
  [1e9, 0.9, 0.85],
];

/* ---------- cv / kW ---------- */

/** O protótipo usa 0,7355 kW por cv (HTML:2143). */
export const KW_POR_CV = 0.7355;
export const cvParaKW = (cv: number): number => cv * KW_POR_CV;
export const kwParaCV = (kW: number): number => kW / KW_POR_CV;

/** Seção (mm²) → texto "0,65 mm²". */
export function textoSecao(a: number): string {
  return nf(a, 2) + ' mm²';
}

/* ---------- tabela exportada (derivada da fórmula) ---------- */

export interface LinhaTabelaFio {
  /** Rótulo: '0000', '000', '00', '0', '1', ... */
  rotulo: string;
  awg: number;
  /** Diâmetro do cobre, mm (fórmula). */
  diametro: number;
  /** Diâmetro com esmalte grau 2, mm (`diametroIsolado`). */
  diametroEsmaltado: number;
  /** Seção, mm². */
  secao: number;
  /** Massa do cobre, kg/km (8,89 g/cm³). */
  massaKgKm: number;
  /** Resistência a 20 °C, Ω/km (ρ = 1/58 Ω·mm²/m). */
  resistenciaOhmKm: number;
  /** Corrente nominal na densidade padrão da ficha (5,5 A/mm²), A. */
  correnteNominal: number;
}

export const DENSIDADE_PADRAO = 5.5;

const ROTULOS_ZEROS: Record<number, string> = { [-3]: '0000', [-2]: '000', [-1]: '00' };

/** Linha da tabela exportada para qualquer AWG (-3 = 0000 até 46). */
export function linhaTabela(n: number): LinhaTabelaFio {
  const d = diametroAwg(n);
  const a = (Math.PI * d * d) / 4;
  return {
    rotulo: ROTULOS_ZEROS[n] || String(n),
    awg: n,
    diametro: d,
    diametroEsmaltado: diametroIsolado(d),
    secao: a,
    massaKgKm: a * 8.89,
    resistenciaOhmKm: 1000 / (58 * a),
    correnteNominal: a * DENSIDADE_PADRAO,
  };
}

/** Tabela completa 0000 a 46, derivada da fórmula do protótipo (fonte única). */
export const TABELA_FIOS: readonly LinhaTabelaFio[] = (() => {
  const t: LinhaTabelaFio[] = [];
  for (let n = -3; n <= 46; n++) t.push(linhaTabela(n));
  return t;
})();

/** AWG da tabela exportada mais próximo de um diâmetro de cobre (mm). */
export function buscarAwgPorDiametro(d: number): LinhaTabelaFio {
  let b = TABELA_FIOS[0];
  for (let i = 1; i < TABELA_FIOS.length; i++) {
    if (Math.abs(TABELA_FIOS[i].diametro - d) < Math.abs(b.diametro - d)) b = TABELA_FIOS[i];
  }
  return b;
}

/* ---------- alumínio ↔ cobre ---------- */

export type Metal = 'cobre' | 'aluminio';

/** Resistividade a 20 °C, Ω·mm²/m: cobre recozido (IACS) e alumínio de fio de enrolamento. */
export const RESISTIVIDADE: Record<Metal, number> = { cobre: 0.01724, aluminio: 0.02826 };

export interface OpcaoMetal {
  fios: number;
  awg: number;
  /** Seção somada dos fios, mm². */
  area: number;
  /** Contra a seção que precisa (0,03 = 3 % a mais). */
  dif: number;
}

export interface TrocaMetal {
  de: Metal;
  para: Metal;
  /** Seção que está no motor (todos os fios da mão), mm². */
  areaAtual: number;
  /** Seção do outro metal com a mesma resistência (mesmas espiras, mesmo comprimento), mm². */
  areaNova: number;
  /** areaNova / areaAtual: 0,61 do alumínio para o cobre, 1,64 do cobre para o alumínio. */
  fator: number;
  /** Primeiro com os mesmos fios na mão; depois outras juntas de 1 a 4 fios que ficam de 10 % abaixo a 20 % acima. */
  opcoes: OpcaoMetal[];
}

/**
 * Trocar o metal do fio (pedido do dono em 10/12/2026: motor enrolado em alumínio que vai ser refeito em cobre).
 * Com as mesmas espiras o motor fica igual se a resistência do enrolamento ficar a mesma: a seção muda na razão das
 * resistividades. Do alumínio para o cobre a seção cai para 61 % (uns 2 números AWG acima, fio mais fino: alumínio
 * 19 → cobre 21); do cobre para o alumínio sobe 64 % (uns 2 números abaixo, fio mais grosso).
 */
export function trocarMetal(awg: number, fios: number, de: Metal, para: Metal): TrocaMetal | null {
  if (!fioAwg(awg) || !Number.isInteger(fios) || fios < 1 || fios > 12 || de === para) return null;
  const fator = RESISTIVIDADE[para] / RESISTIVIDADE[de];
  const areaAtual = fios * areaAwg(awg);
  const areaNova = areaAtual * fator;
  const com = (k: number): OpcaoMetal => {
    let w = TABELA_AWG[0];
    for (const x of TABELA_AWG) if (Math.abs(k * x.area - areaNova) < Math.abs(k * w.area - areaNova)) w = x;
    return { fios: k, awg: w.awg, area: k * w.area, dif: (k * w.area) / areaNova - 1 };
  };
  const mesma = com(fios);
  const outras = [1, 2, 3, 4]
    .filter((k) => k !== fios)
    .map(com)
    .filter((o) => o.dif >= -0.1 && o.dif <= 0.2)
    .sort((a, b) => Math.abs(a.dif) - Math.abs(b.dif));
  return { de, para, areaAtual, areaNova, fator, opcoes: [mesma, ...outras].slice(0, 4) };
}
