/**
 * Acervo de motores do protótipo (8216 registros): registro → ficha → entrada do cálculo,
 * fios do acervo e "modificar motor" (polos, tensão, frequência, potência).
 * Porte de HTML:1717-1724, 2115-2166, 2168-2241 e 1958 do protótipo.
 */
import { AWG_MAX, AWG_MIN, diametroDe, diametroIsolado, escolherFio, TABELA_AWG } from './awg';
import { calcularFicha, FichaEntrada, paresTri, ResultadoFicha } from './ficha';
import { Aviso, ErroCalculo, Fio, Ligacao, Partida, PartidaTri, Rede, TipoLigacaoEspecial } from './tipos';
import { lerCapacitor } from './capacitor';
import { maximo, nf, normalizarTexto } from './util';

/** Fio de um enrolamento do acervo: [fios, awg] ou [fios, awg, diâmetro mm, alumínio]. */
export type FioAcervo = [number, number] | [number, number, number] | [number, number, number, number];

export interface EnrolamentoAcervo {
  /** 'prin' principal, 'auxi' auxiliar, 'trif' trifásico, 'enro', 'exci' excitação. */
  n?: string;
  f?: FioAcervo[];
  /** Espiras por bobina. */
  es?: number[];
  /** O "x" de cada passo "1:x". */
  ps?: number[];
  pt?: string;
  pg?: number[][];
  eg?: number[][];
  /** Camada: unica, dupla, mista. */
  cm?: string;
  /** Ligação em texto livre. */
  lg?: string;
  bg?: number;
  gf?: number;
  r?: unknown;
}

/** Registro do acervo embutido no protótipo (`#rbdados`, HTML:716). */
export interface RegistroAcervo {
  m?: string;
  /** 'm' mono, 't' tri, '?' desconhecido. */
  t?: string;
  a?: string;
  cv?: number;
  cvt?: string;
  kw?: number;
  p?: number;
  v?: string;
  hz?: number;
  c?: string;
  z?: number;
  di?: number;
  de?: number;
  dr?: number;
  l?: number;
  cap?: string;
  cod?: string;
  esq?: string;
  in?: number;
  io?: number;
  rpm?: number;
  cab?: Record<string, string>;
  /** Confiabilidade: a ficha de fábrica, m conferir, b OCR de tabela, t técnico. */
  cf?: string;
  nom?: unknown;
  av?: string[];
  tt?: string;
  arq?: string;
  pag?: number;
  ds?: unknown;
  th?: string;
  e?: EnrolamentoAcervo[];
  vid?: string;
  /** Preenchidos pelo carregador do protótipo (`bancoDados`); a biblioteca calcula sob demanda. */
  ze?: number;
  i?: number;
  h?: string;
}

export const ehGerador = (m: Pick<RegistroAcervo, 'a'>): boolean => /gerador|alternador/i.test(m.a || '');
export const ehVentilador = (m: Pick<RegistroAcervo, 'a'>): boolean => /ventilador dom/i.test(m.a || '');
export const videoValido = (v: unknown): v is string => typeof v === 'string' && v.length <= 300 && /^https?:\/\/[^\s<>"']+$/i.test(v);

/** Ranhuras estimadas de um mono sem `z`: polos × maior passo do principal (HTML:1930). 0 se não der. */
export function ranhurasEstimadas(m: RegistroAcervo): number {
  const e0 = m.e && m.e[0];
  if (!m.z && m.t === 'm' && m.p && e0 && e0.ps && e0.ps.length) return m.p * maximo(e0.ps);
  return 0;
}

/* ---------- fios do acervo ---------- */

const diametroFioAcervo = (x: FioAcervo): number => (x.length > 2 && x[2] ? (x[2] as number) : diametroDe(x[1]));
const soma = (l: FioAcervo[], g: (x: FioAcervo) => number): number => l.reduce((s, x) => s + g(x), 0);

/** Seção total de cobre do enrolamento (mm²), HTML:2148. */
export function areaFiosAcervo(e: EnrolamentoAcervo | null | undefined): number {
  return soma((e && e.f) || [], (x) => x[0] * Math.PI * diametroFioAcervo(x) * diametroFioAcervo(x) / 4);
}

/** Área isolada total (HTML:2149). */
export function areaIsoladaAcervo(e: EnrolamentoAcervo | null | undefined): number {
  return soma((e && e.f) || [], (x) => {
    const d = diametroFioAcervo(x);
    return d ? x[0] * diametroIsolado(d) * diametroIsolado(d) : 0;
  });
}

/** Total de fios em mão, de 1 a 48 (HTML:2150). */
export function fiosEmMaoAcervo(e: EnrolamentoAcervo | null | undefined): number {
  return Math.max(1, Math.min(48, soma((e && e.f) || [], (x) => x[0]) || 1));
}

/** Fio equivalente a uma seção `A`, perto de `k0` fios em mão (HTML:2151-2157). */
export function fioParaSecao(A: number, k0: number, e: EnrolamentoAcervo | null | undefined, orcamento: number): Fio | null {
  if (e && e.f && Math.abs(A / areaFiosAcervo(e) - 1) < 0.03) {
    let g = e.f[0];
    for (let i = 1; i < e.f.length; i++) if (e.f[i][0] > g[0]) g = e.f[i];
    return {
      original: true,
      fios: fiosEmMaoAcervo(e),
      awg: g[1],
      diametro: diametroFioAcervo(g),
      area: areaFiosAcervo(e),
      areaIsolada: areaIsoladaAcervo(e),
      alternativas: [],
    };
  }
  let melhor: Fio | null = null;
  let melhorSc = Infinity;
  const pontua = (o: Fio): number =>
    Math.abs(o.area / A - 1) * 3 +
    (orcamento && (o.areaIsolada as number) > orcamento ? ((o.areaIsolada as number) / orcamento - 1) * 20 : 0) +
    (o.fios !== k0 ? 0.04 + Math.abs(Math.log(o.fios / k0)) * 0.05 : 0) +
    (o.fios - 1) * 0.004;
  const ks = [1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 30, 36, 40, 48];
  let achou = false;
  for (let ik = 0; ik < ks.length; ik++) {
    const k = ks[ik];
    for (let j = 0; j < TABELA_AWG.length; j++) {
      const x = TABELA_AWG[j];
      if (x.awg < 12 || k * x.area < A * 0.9 || k * x.area > A * 1.12) continue;
      achou = true;
      const o: Fio = {
        fios: k,
        awg: x.awg,
        diametro: x.diametro,
        area: k * x.area,
        areaIsolada: k * diametroIsolado(x.diametro) * diametroIsolado(x.diametro),
        alternativas: [],
      };
      const sc = pontua(o);
      if (sc < melhorSc) {
        melhorSc = sc;
        melhor = o;
      }
    }
  }
  if (!achou) {
    const w = escolherFio(A);
    return w && !w.muitoGrosso ? { ...w, areaIsolada: w.fios * diametroIsolado(w.diametro) * diametroIsolado(w.diametro) } : null;
  }
  return melhor;
}

/** O fio de um enrolamento do acervo como `Fio`; bitolas misturadas ficam como estão (HTML:1717-1723). */
export function fioDoAcervo(e: EnrolamentoAcervo | null | undefined): Fio | null {
  const f = (e && e.f) || [];
  if (
    !f.length ||
    f.some((x) => !(x[0] >= 1) || !(x[1] >= AWG_MIN && x[1] <= AWG_MAX) || ((x[2] as number) > 0 && Math.abs(diametroDe(x[1]) / (x[2] as number) - 1) > 0.045))
  ) {
    return null;
  }
  const g: Record<number, number> = {};
  f.forEach((x) => {
    g[x[1]] = (g[x[1]] || 0) + x[0];
  });
  const ns = Object.keys(g)
    .map(Number)
    .sort((a, b) => a - b);
  let k = 0;
  let A = 0;
  let iso = 0;
  ns.forEach((n) => {
    const x = TABELA_AWG[n - AWG_MIN];
    k += g[n];
    A += g[n] * x.area;
    iso += g[n] * diametroIsolado(x.diametro) * diametroIsolado(x.diametro);
  });
  const dom = ns.slice().sort((a, b) => g[b] - g[a] || a - b)[0];
  const x = TABELA_AWG[dom - AWG_MIN];
  if (ns.length === 1) return { fios: k, awg: x.awg, diametro: x.diametro, area: A, alternativas: [] };
  return {
    fios: k,
    awg: x.awg,
    diametro: x.diametro,
    area: A,
    areaIsolada: iso,
    alternativas: [],
    misto: ns.map((n) => [g[n], n] as [number, number]),
    texto: ns.map((n) => (g[n] > 1 ? g[n] + ' × ' : '') + 'AWG ' + n).join(' + '),
  };
}

/* ---------- ficha em texto (compatível com as fichas salvas do protótipo) ---------- */

/** Campos de texto da ficha, com as mesmas chaves do protótipo (`XF`, HTML:2454). */
export interface FichaTexto {
  xtipo: 'mono' | 'tri';
  xBivolt?: boolean;
  xNome?: string;
  xObs?: string;
  xVid?: string;
  xCap?: string;
  xsb?: string;
  xst?: string;
  xsh?: string;
  xZ?: string;
  xPolos?: string;
  xV?: string;
  xf?: string;
  xP?: string;
  xI?: string;
  xD?: string;
  xL?: string;
  xMp?: string;
  xMe?: string;
  xMawg?: string;
  xMk?: string;
  xAp?: string;
  xAe?: string;
  xAawg?: string;
  xAk?: string;
  xPartida?: string;
  xRede?: string;
  xSaida?: string;
  xTp?: string;
  xTe?: string;
  xTawg?: string;
  xTk?: string;
  xTcam?: string;
  xTa?: string;
  xLig?: string;
  xPontas?: string;
  /** Grupos de cada ramo em paralelo (ou metade do bivolt): 'opostos' (de frente) ou vazio (vizinhos). */
  xDist?: string;
  /** Trifásico: partida (yd, sp, pw, soft, inv; vazio = direta). */
  xPartidaTri?: string;
  /** Duas velocidades (dc, dv, 2e), Steinmetz (st) ou polo sombreado (ps). */
  xEspecial?: string;
  /** Dois enrolamentos: polos da outra velocidade. */
  xPolos2?: string;
  /** '1': fio de alumínio. */
  xAl?: string;
}

/** Passos em texto → spans: remove "1:", ignora ≤ 1 e subtrai 1 (HTML:2142). */
export function lerPassosTexto(t: unknown): number[] {
  const m = String(t || '')
    .replace(/\b1\s*[:\-\/]\s*(?=\d)/g, ' ')
    .match(/\d+/g);
  return m ? m.map(Number).filter((x) => x > 1).map((x) => x - 1) : [];
}

/** Lista de inteiros de um texto (HTML:2142). */
export function lerInteiros(t: unknown): number[] {
  const m = String(t || '').match(/\d+/g);
  return m ? m.map(Number) : [];
}

function num(x: unknown): number {
  const v = parseFloat(String(x == null ? '' : x).replace(',', '.'));
  return isFinite(v) ? v : 0;
}

/**
 * Passos e espiras do trifásico em texto: "30" vale para todas as bobinas; "30, 28, 26" com três passos dá as
 * espiras de cada bobina, na ordem em que os passos foram escritos.
 */
function paresTriTexto(tp: number[], xTe: unknown) {
  const es = lerInteiros(xTe);
  return paresTri(tp, tp.length > 1 && es.length === tp.length ? es : [Math.round(num(xTe))]);
}

/** Converte a ficha em texto para a entrada numérica de `calcularFicha` (`fichaF`/`readFicha`). */
export function fichaTextoParaEntrada(o: FichaTexto): FichaEntrada {
  const tp = lerPassosTexto(o.xTp);
  return {
    nome: String(o.xNome || '').trim(),
    obs: String(o.xObs || '').trim(),
    vid: String(o.xVid || '').trim(),
    cap: String(o.xCap || '').trim(),
    tipo: o.xtipo === 'tri' ? 'tri' : 'mono',
    ranhuras: Math.round(num(o.xZ)),
    polos: +(o.xPolos as string),
    tensao: num(o.xV),
    frequencia: +(o.xf || 60),
    potenciaKW: num(o.xP) * 0.7355,
    corrente: num(o.xI),
    diametro: num(o.xD),
    pacote: num(o.xL),
    ranhuraFundo: num(o.xsb),
    ranhuraBoca: num(o.xst),
    ranhuraAltura: num(o.xsh),
    passosPrincipal: lerPassosTexto(o.xMp),
    espirasPrincipal: lerInteiros(o.xMe),
    awgPrincipal: Math.round(num(o.xMawg)),
    fiosPrincipal: +(o.xMk || 1),
    passosAux: lerPassosTexto(o.xAp),
    espirasAux: lerInteiros(o.xAe),
    awgAux: Math.round(num(o.xAawg)),
    fiosAux: +(o.xAk || 1),
    partida: (o.xPartida || 'cp') as Partida,
    bivolt: !!o.xBivolt,
    rede: (o.xRede || 'fn') as Rede,
    saida: +(o.xSaida || 6),
    ...paresTriTexto(tp, o.xTe),
    awgTri: Math.round(num(o.xTawg)),
    fiosTri: +(o.xTk || 1),
    camada: (o.xTcam || 'auto') as FichaEntrada['camada'],
    ramos: +(o.xTa || 1),
    ligacao: (o.xLig || 'D') as Ligacao,
    pontas: +(o.xPontas || 6),
    ...(o.xDist === 'opostos' ? { distribuicao: 'opostos' as const } : {}),
    ...(o.xtipo === 'tri' && ['yd', 'sp', 'pw', 'soft', 'inv'].includes(String(o.xPartidaTri)) ? { partidaTri: o.xPartidaTri as PartidaTri } : {}),
    ...(['dc', 'dv', '2e', 'st', 'ps'].includes(String(o.xEspecial)) ? { especial: o.xEspecial as TipoLigacaoEspecial } : {}),
    ...(o.xEspecial === '2e' && +(o.xPolos2 || 0) >= 2 ? { polos2: Math.round(+(o.xPolos2 as string)) } : {}),
    ...(o.xAl === '1' ? { aluminio: true } : {}),
  };
}

/** Lista de tensões (números de 2 a 4 dígitos) de um texto como "110/220V" (HTML:2158). */
export function listaTensoes(v: unknown): number[] {
  return (String(v || '').match(/\d{2,4}/g) || []).map(Number);
}

export interface SuposicoesAcervo {
  polos: boolean;
  tensao: boolean;
  frequencia: boolean;
  ranhurasEstimadas: boolean;
}

/**
 * Registro do acervo → ficha em texto (`bancoFicha`, HTML:2115-2133).
 * Atenção: força polos = 4 quando faltam/ inválidos, tensão 220 (tri) ou 127 (mono) quando
 * faltam e frequência 60 quando não é 50; use `lerRegistroAcervo` para saber o que foi suposto.
 */
export function registroParaFichaTexto(m: RegistroAcervo): FichaTexto {
  const ee = m.e || [];
  const P: EnrolamentoAcervo = ee.find((e) => e.n === 'prin') || ee[0] || {};
  const A: EnrolamentoAcervo | undefined = ee.find((e) => e.n === 'auxi') || (m.t === 'm' ? ee.find((e) => e.n === 'exci') : undefined);
  const tri = m.t === 't' || (!A && m.t !== 'm');
  const v = listaTensoes(m.v);
  const fio = (e: EnrolamentoAcervo | undefined): [number | null, number] => {
    const f = (e && e.f) || [];
    if (!f.length) return [null, 1];
    const k = f.reduce((s, x) => s + x[0], 0);
    let aw = f[0];
    for (let i = 1; i < f.length; i++) if (f[i][0] > aw[0]) aw = f[i];
    return [aw[1], Math.max(1, Math.min(48, k))];
  };
  const fp = fio(P);
  const fa = fio(A);
  const fTxt = (e: EnrolamentoAcervo | undefined): string =>
    ((e && e.f) || []).map((x) => x[0] + 'x' + (x.length > 2 ? (x as number[])[2] + ' mm' : x[1])).join('+');
  const ps = (e: EnrolamentoAcervo | undefined): string => ((e && e.ps) || []).map((x) => '1:' + x).join(', ');
  const cvTxt = (): string => nf(m.cv as number, (m.cv as number) < 1 ? 2 : 1);
  const obs = [
    ehGerador(m)
      ? 'GERADOR: o desenho vale para a bobina principal' + (m.t === 'm' ? '; o auxiliar é a excitação (vai ao regulador)' : '') + '. Ignore capacitor e rede'
      : 'Do banco de motores' + (m.cod ? ', código ' + m.cod : ''),
    'fio original ' + fTxt(P) + (A ? ' / aux. ' + fTxt(A) : ''),
    m.cap && 'capacitor ' + m.cap,
  ]
    .filter(Boolean)
    .join('; ');
  const nomePot = (m.cvt || (m.cv && cvTxt())) && (m.cvt && /hp|cv|kva|kw/i.test(m.cvt) ? m.cvt : (m.cvt || cvTxt()) + ' cv');
  const o: FichaTexto = {
    xtipo: tri ? 'tri' : 'mono',
    xNome: [m.m, nomePot, m.p && m.p + ' polos', m.c].filter(Boolean).join(' '),
    xObs: obs.slice(0, 160),
    xZ: String(m.z || m.ze || ranhurasEstimadas(m) || ''),
    xPolos: String([2, 4, 6, 8, 10, 12].indexOf(m.p as number) >= 0 ? m.p : 4),
    xV: String(v[0] || (tri ? 220 : 127)),
    xf: m.hz === 50 ? '50' : '60',
    xP: m.cv ? String(m.cv) : '',
    xI: '',
    xD: m.di ? String(m.di) : '',
    xL: m.l ? String(m.l) : '',
    xVid: videoValido(m.vid) ? m.vid : '',
    xsb: '',
    xst: '',
    xsh: '',
    xCap: !tri && m.cap ? String(m.cap).slice(0, 80) : '',
  };
  if (tri) {
    const lg = String(P.lg || '');
    const np = (lg.match(/(\d+)\s*(?:x|ramos)/) || [])[1];
    Object.assign(o, {
      xTp: ps(P),
      xTe: String((P.es || [])[0] || ''),
      xTawg: fp[0] ? String(fp[0]) : '',
      xTk: String(fp[1]),
      xTcam: P.cm === 'dupla' ? 'dupla' : 'auto',
      xTa: np ? String(np) : /paral/.test(lg) ? '2' : '1',
      xLig: /^estrela/.test(lg) && v.length === 1 ? 'Y' : 'D',
      xPontas: v.length >= 3 ? '12' : '6',
    });
  } else {
    const cap = String(m.cap || '');
    const apl = normalizarTexto(m.a);
    Object.assign(o, {
      xMp: ps(P),
      xMe: (P.es || []).join(', '),
      xMawg: fp[0] ? String(fp[0]) : '',
      xMk: String(fp[1]),
      xAp: ps(A),
      xAe: A ? (A.es || []).join(', ') : '',
      xAawg: fa[0] ? String(fa[0]) : '',
      xAk: String(fa[1]),
      xPartida: /perman/.test(apl) ? 'psc' : !cap || /^sem/i.test(cap) ? 'fd' : (lerCapacitor(cap, 0) || { dois: false }).dois ? 'c2' : 'cp',
      xRede: 'fn',
      xSaida: v.length > 1 ? '6' : '4',
      xBivolt: v.length > 1,
    });
  }
  return o;
}

/* ---------- modificar um motor do acervo ---------- */

export interface ConsultaModificacao {
  /** Novos polos (0/ausente = mesmos). */
  polos?: number;
  frequencia?: number;
  tensao?: number;
  /** Potência desejada em cv (0 = a do motor). */
  cv?: number;
  /** Ligação desejada no trifásico ('D' por padrão). */
  ligacao?: Ligacao;
}

export interface ResultadoModificacao {
  ok: true;
  /** Ficha original e ficha modificada, em texto (carregam direto no formulário). */
  original: FichaTexto;
  modificada: FichaTexto;
  R1: ResultadoFicha;
  R2: ResultadoFicha;
  F1: FichaEntrada;
  mono: boolean;
  polos1: number;
  polos2: number;
  tensao1: number;
  tensao2: number;
  freq1: number;
  freq2: number;
  ligacao2: Ligacao | null;
  cvOriginal: number;
  cv2: number;
  fioPrincipal: Fio;
  fioAux: Fio | null;
  /** Ocupação do fio novo em relação ao original (1 = igual). */
  ocupacao: number;
  ocupacaoAux: number | null;
  espirasPrincipal: string;
  espirasAux: string;
  espirasTri: string;
  avisos: Aviso[];
  /** Razão de espiras por tensão/frequência. */
  razao: number;
  mudancas: string[];
}

function ordenarPares(sp: number[], es: number[]): [number[], number[]] {
  const l = sp.map((x, i) => [x, es.length === 1 ? es[0] : es[i]] as [number, number]).map((x, i) => ({ x, i }));
  l.sort((a, b) => b.x[0] - a.x[0] || a.i - b.i);
  return [l.map((o) => o.x[0]), l.map((o) => o.x[1])];
}

function modSpans(sp: number[], ts1: number, ts2: number): number[] {
  if (!sp.length) return [];
  const d = ts1 - sp[0];
  let mx = ts2 - d;
  if (mx > ts2) mx = ts2;
  if (mx < 1) mx = 1;
  const mn = ts2 >= 4 ? 2 : 1;
  const out: number[] = [];
  for (let s = mx; s >= mn && out.length < sp.length; s -= 2) out.push(s);
  return out;
}

function modTurns(orig: number[], spOld: number[], spNew: number[], ts2: number): number[] {
  const tot = orig.length === 1 ? orig[0] * spOld.length : orig.reduce((a, b) => a + b, 0);
  if (spNew.length === spOld.length) return orig.length === 1 ? spNew.map(() => orig[0]) : orig.slice();
  const w = spNew.map((s) => Math.sin((Math.PI * (s + 1)) / (2 * ts2)));
  const sw = w.reduce((a, b) => a + b, 0);
  return w.map((x) => (tot * x) / sw);
}

const erroMod = (codigo: string, erro: string): ErroCalculo => ({ ok: false, codigo, erro });

/** Troca polos, tensão, frequência e potência de um motor do acervo (HTML:2168-2241). */
export function modificarMotor(m: RegistroAcervo, q: ConsultaModificacao): ResultadoModificacao | ErroCalculo {
  const o1 = registroParaFichaTexto(m);
  const F1 = fichaTextoParaEntrada(o1);
  const R1 = calcularFicha(F1);
  if (!R1.ok) {
    return erroMod('modificar_sem_ficha', 'Os dados deste motor no banco não fecham um enrolamento completo, então não dá para modificar a partir deles. ' + R1.erro);
  }
  const mono = F1.tipo === 'mono';
  const ee = m.e || [];
  const P = ee.find((e) => e.n === 'prin') || ee[0];
  const AX = ee.find((e) => e.n === 'auxi');
  const av: Aviso[] = [];
  const aviso = (codigo: string, texto: string): void => {
    av.push({ codigo, texto });
  };
  const o2: FichaTexto = { ...o1 };
  const p1 = F1.polos;
  const p2 = q.polos || p1;
  const Z = F1.ranhuras;
  const f1 = F1.frequencia;
  const f2 = q.frequencia || f1;
  const V1 = F1.tensao;
  const V2 = (q.tensao || 0) > 0 ? (q.tensao as number) : V1;
  const A1 = areaFiosAcervo(P);
  const Aa1 = mono ? areaFiosAcervo(AX) : 0;
  if (!(A1 > 0)) return erroMod('modificar_sem_fio', 'A ficha deste motor não traz o fio do enrolamento, então não dá para calcular o fio novo.');
  const pj = (l: number[]): string => l.map((x) => '1:' + (x + 1)).join(', ');
  const F1m = { mp: F1.passosPrincipal, me: F1.espirasPrincipal, ap: F1.passosAux, ae: F1.espirasAux };
  if (mono) {
    [F1m.mp, F1m.me] = ordenarPares(F1m.mp, F1m.me);
    [F1m.ap, F1m.ae] = ordenarPares(F1m.ap, F1m.ae);
    o2.xMp = pj(F1m.mp);
    o2.xAp = pj(F1m.ap);
  }
  let te = F1.espirasTri;
  let me = F1m.me.slice();
  let ae = F1m.ae.slice();
  // 1) rotação: troca de polos com o mesmo fluxo no entreferro
  if (p2 !== p1) {
    o2.xPolos = String(p2);
    if (mono) {
      const ts1 = Z / p1;
      const ts2 = Z / p2;
      if (Math.abs(ts2 - Math.round(ts2)) > 1e-9 || ts2 < 3) {
        return erroMod('modificar_polos_mono', 'Com ' + Z + ' ranhuras não dá para montar ' + p2 + ' polos num monofásico: o passo polar (' + nf(ts2, 1) + ' ranhuras) não fecha em número inteiro.');
      }
      const sm = modSpans(F1m.mp, ts1, ts2);
      const sa = modSpans(F1m.ap, ts1, ts2);
      if (!sm.length || !sa.length) return erroMod('modificar_polos_sem_espaco', 'Com ' + p2 + ' polos não sobra espaço para montar o principal e o auxiliar nestas ' + Z + ' ranhuras.');
      me = modTurns(F1m.me, F1m.mp, sm, ts2);
      ae = modTurns(F1m.ae, F1m.ap, sa, ts2);
      o2.xMp = sm.map((x) => '1:' + (x + 1)).join(', ');
      o2.xAp = sa.map((x) => '1:' + (x + 1)).join(', ');
      o2.xMe = me.map((x) => Math.max(1, Math.round(x))).join(', ');
      o2.xAe = ae.map((x) => Math.max(1, Math.round(x))).join(', ');
      const Rt = calcularFicha(fichaTextoParaEntrada(o2));
      if (!Rt.ok) return erroMod(Rt.codigo, 'Com ' + p2 + ' polos: ' + Rt.erro);
      const kwM = R1.kw / Rt.kw;
      const kwA = R1.kwAux && Rt.kwAux ? R1.kwAux / Rt.kwAux : 1;
      me = me.map((x) => x * kwM);
      ae = ae.map((x) => x * kwA);
    } else {
      o2.xTp = '';
      o2.xTcam = 'auto';
      o2.xTe = '1';
      const Rt = calcularFicha(fichaTextoParaEntrada(o2));
      if (!Rt.ok) return erroMod(Rt.codigo, 'Com ' + p2 + ' polos: ' + Rt.erro);
      te = (R1.N * (p2 / p1) * (R1.kw / Rt.kw)) / Rt.N;
      const yy = Rt.passoY;
      if (yy) o2.xTp = '1:' + (yy + 1);
    }
  }
  // 2) tensão e frequência: espiras na proporção de V/f na bobina
  let r = 1;
  let lig2: Ligacao | null = null;
  let religa: string | null = null;
  const vl = listaTensoes(m.v);
  if (mono) {
    r = (V2 / V1) * (f1 / f2);
    if (Math.abs(V2 - V1) / V1 > 0.03 && vl.some((v) => Math.abs(v - V2) / V2 < 0.03) && f1 === f2 && p1 === p2) {
      religa = 'Este motor já trabalha em ' + nf(V2) + ' V: basta fechar a ligação dessa tensão, sem rebobinar.';
    }
  } else {
    lig2 = q.ligacao || 'D';
    const vf = (V: number, l: Ligacao): number => (l === 'Y' ? V / Math.sqrt(3) : V);
    r = (vf(V2, lig2) / R1.Vf) * (f1 / f2);
    const rOut = (vf(V2, lig2 === 'Y' ? 'D' : 'Y') / R1.Vf) * (f1 / f2);
    if (f1 === f2 && p1 === p2 && !(Math.abs(V2 - V1) / V1 < 0.03 && lig2 === R1.ligacao)) {
      if (Math.abs(r - 1) < 0.03) religa = 'Na ligação em ' + (lig2 === 'Y' ? 'estrela' : 'triângulo') + ' este enrolamento já trabalha em ' + nf(V2) + ' V: basta religar, sem rebobinar.';
      else if (Math.abs(rOut - 1) < 0.03) religa = 'Não precisa rebobinar: fechando em ' + (lig2 === 'Y' ? 'triângulo' : 'estrela') + ', este enrolamento já trabalha em ' + nf(V2) + ' V.';
    }
    o2.xLig = lig2;
    if (o2.xPontas === '12' && lig2 === 'Y') o2.xPontas = '6';
  }
  o2.xV = String(V2);
  o2.xf = String(f2);
  me = me.map((x) => x * r);
  ae = ae.map((x) => x * r);
  te = te * r;
  // 3) potência
  const cvOrig = m.cv || 0;
  const cvRef = cvOrig ? (p2 > p1 ? (cvOrig * p1) / p2 : cvOrig) : 0;
  const cv2 = (q.cv || 0) > 0 ? (q.cv as number) : cvRef;
  let rp = 1;
  if (cvRef && cv2) {
    rp = cv2 / cvRef;
    if (rp > 1.15) {
      return erroMod(
        'modificar_potencia_alta',
        'Neste núcleo dá para chegar a uns ' + nf(cvRef * 1.15, cvRef * 1.15 < 1 ? 2 : 1) + ' cv no máximo' + (p2 !== p1 ? ' com ' + p2 + ' polos' : '') +
          '. Para ' + nf(cv2, cv2 < 1 ? 2 : 1) + ' cv o ferro e a ranhura não comportam: use um motor maior.',
      );
    }
  }
  if (cv2) o2.xP = String(+cv2.toFixed(2));
  // espiras arredondadas e fio novo, mantendo o cobre que cabia na ranhura
  if (mono) {
    o2.xMe = me.map((x) => Math.max(1, Math.round(x))).join(', ');
    o2.xAe = ae.map((x) => Math.max(1, Math.round(x))).join(', ');
  } else if (F1.espirasTriLista && p2 === p1) {
    // Cada bobina com as suas espiras: todas na mesma proporção (passos em ordem decrescente, como a lista).
    const k = te / F1.espirasTri;
    o2.xTp = F1.passosTri.map((s) => '1:' + (s + 1)).join(', ');
    o2.xTe = F1.espirasTriLista.map((x) => Math.max(1, Math.round(x * k))).join(', ');
  } else o2.xTe = String(Math.max(1, Math.round(te)));
  let R2 = calcularFicha(fichaTextoParaEntrada(o2));
  if (!R2.ok) return R2;
  const cs1 = R1.condRanhura;
  const cs2 = R2.condRanhura;
  const Am2 = A1 * (cs1 / cs2) * rp;
  const wM = fioParaSecao(Am2, fiosEmMaoAcervo(P), P, (cs1 * areaIsoladaAcervo(P)) / cs2);
  if (!wM) return erroMod('modificar_fio_fora', 'O fio necessário saiu fora da tabela AWG. Confira os dados escolhidos.');
  if (!wM.original) {
    if (mono) {
      o2.xMawg = String(wM.awg);
      o2.xMk = String(wM.fios);
    } else {
      o2.xTawg = String(wM.awg);
      o2.xTk = String(wM.fios);
    }
  }
  let wA: Fio | null = null;
  let occA: number | null = null;
  if (mono && Aa1 > 0) {
    const ca1 = maximo(F1m.ae);
    const ca2 = maximo((o2.xAe as string).split(',').map(Number));
    wA = fioParaSecao(Aa1 * (ca1 / ca2) * rp, fiosEmMaoAcervo(AX), AX, (ca1 * areaIsoladaAcervo(AX)) / ca2);
    if (wA) {
      if (!wA.original) {
        o2.xAawg = String(wA.awg);
        o2.xAk = String(wA.fios);
      }
      occA = (ca2 * (wA.areaIsolada as number)) / (ca1 * areaIsoladaAcervo(AX));
    }
  }
  const R2b = calcularFicha(fichaTextoParaEntrada(o2));
  if (!R2b.ok) return R2b;
  R2 = R2b;
  const occ = (cs2 * (wM.areaIsolada as number)) / (cs1 * areaIsoladaAcervo(P));
  // avisos
  if (religa) aviso('religar', religa);
  if (p2 < p1) aviso('menos_polos', 'Com menos polos o fluxo de cada polo fica ' + nf(p1 / p2, 1) + ' vezes maior e passa todo pela coroa (o ferro atrás das ranhuras). Na maioria dos motores a coroa satura e a corrente a vazio dispara. Só vale a pena se a coroa for alta; e o rotor, os rolamentos e a ventoinha vão girar mais rápido.');
  if (p2 > p1) aviso('mais_polos', 'Com mais polos o motor fica mais lento e perde força: a potência cai mais ou menos na mesma proporção da rotação' + (cvRef ? ', para uns ' + nf(cvRef, cvRef < 1 ? 2 : 1) + ' cv.' : '.') + (mono ? ' A chave centrífuga e o capacitor foram feitos para a rotação antiga: confira se a chave desliga na rotação nova.' : ''));
  if (f2 !== f1) aviso('frequencia', 'Em ' + f2 + ' Hz a rotação muda na mesma proporção da frequência (' + nf((120 * f2) / p2) + ' rpm síncrona).');
  if (rp < 0.999) aviso('potencia_menor', 'Potência menor: as espiras ficam iguais e só o fio afina, porque a corrente cai junto com a potência.');
  if (rp > 1.001) aviso('potencia_maior', 'Potência acima da original: o fio engrossa e só entra se a ranhura original tinha folga. Confira a ocupação abaixo e meça a temperatura depois de uma hora de trabalho.');
  if (occ > 1.04 || (occA && occA > 1.06)) aviso('fio_ocupa_mais', 'O fio novo ocupa mais espaço que o original na ranhura. Se não entrar com folga, use um número AWG acima (mais fino) ou divida em mais fios em mão com a mesma seção.');
  if (p2 !== p1) aviso('troca_polos', 'Troca de polos é a conta menos garantida: faça o teste a vazio com tensão reduzida antes de amarrar e envernizar.');
  const w1 = R1.avisos.map((w) => w.texto.slice(0, 30));
  R2.avisos.forEach((w) => {
    if (!av.some((x) => x.texto === w.texto) && w1.indexOf(w.texto.slice(0, 30)) < 0) av.push(w);
  });
  const mud = [
    p2 !== p1 && p2 + ' polos',
    (V2 !== V1 || lig2) && nf(V2) + ' V' + (lig2 ? (lig2 === 'Y' ? ' estrela' : ' triângulo') : ''),
    f2 !== f1 && f2 + ' Hz',
    cv2 && Math.abs(cv2 - cvRef) > 0.001 && nf(cv2, cv2 < 1 ? 2 : 1) + ' cv',
  ].filter(Boolean) as string[];
  o2.xNome = ((o1.xNome || '') + ' modificado').slice(0, 80);
  o2.xObs = ('Modificado (' + (mud.join(', ') || 'mesmos dados') + '). Original: ' + p1 + ' polos, ' + nf(V1) + ' V, ' + (mono ? 'principal ' + F1m.me.join('/') + ' esp.' : F1.espirasTri + ' esp./bobina')).slice(0, 160);
  return {
    ok: true,
    original: o1,
    modificada: o2,
    R1,
    R2,
    F1,
    mono,
    polos1: p1,
    polos2: p2,
    tensao1: V1,
    tensao2: V2,
    freq1: f1,
    freq2: f2,
    ligacao2: lig2,
    cvOriginal: cvOrig,
    cv2,
    fioPrincipal: wM,
    fioAux: wA,
    ocupacao: occ,
    ocupacaoAux: occA,
    espirasPrincipal: o2.xMe as string,
    espirasAux: o2.xAe as string,
    espirasTri: o2.xTe as string,
    avisos: av,
    razao: r,
    mudancas: mud,
  };
}
