/**
 * Referências do acervo para o cálculo pelo núcleo: motores de mesmo núcleo, fios mais
 * comuns de fábrica e proporção do auxiliar.
 * Porte de HTML:1686-1764 do protótipo. O acervo é injetado: sem ele (`Referencias.vazias()`)
 * o cálculo segue só pela física, como o protótipo faz quando o banco não veio junto.
 */
import { TABELA_AWG } from './awg';
import {
  areaFiosAcervo,
  areaIsoladaAcervo,
  EnrolamentoAcervo,
  fichaTextoParaEntrada,
  ehGerador,
  ehVentilador,
  RegistroAcervo,
  registroParaFichaTexto,
} from './acervo';
import { calcularFicha, ResultadoFicha } from './ficha';
import { Fio, Partida } from './tipos';
import { maximo } from './util';

/** Peso de partida por número de fios em mão, para quando o banco não veio junto (HTML:1687). */
const FIO_B = [0, 3, 1.8, 0.8, 0.5, 0.25, 0.2, 0.1, 0.1];

const RANHURAS_USUAIS = [12, 16, 18, 24, 27, 30, 32, 36, 40, 42, 44, 45, 48, 54, 60, 72, 84, 90, 96];

export interface OpcoesReferencias {
  /** `REF.sem`: ignora o acervo por completo. */
  desligar?: boolean;
  /** `REF.off`: acha o motor de referência mas não copia as espiras dele. */
  semCopiar?: boolean;
  /** `REF.par`: [alvo, sigma, teto] da ocupação ao escolher o fio. */
  parametrosFio?: [number, number, number];
  /** `REF.kg`: máximo de fios em mão no ramo automático (4). */
  maxFios?: number;
  /** `REF.gm` e `REF.gt`: tolerância do fluxo (mono 0,12; tri 0,10). */
  toleranciaMono?: number;
  toleranciaTri?: number;
  /** `REF.fora`: exclui motores do acervo da busca. */
  excluir?: (m: RegistroAcervo) => boolean;
}

export interface MotorReferencia {
  R: ResultadoFicha;
  P: EnrolamentoAcervo;
  A: EnrolamentoAcervo | null;
  mista: boolean;
  /** Condutores por ranhura. */
  cond: number;
  /** Área isolada por ranhura (mm²). */
  iso: number;
  /** Cobre por ranhura (mm²). */
  cu: number;
  uni: { k: number; n: number } | null;
  /** Bobinas da fase U. */
  ncp: number;
  aluminio: boolean;
  ambiguo: boolean;
}

export interface Candidato {
  m: RegistroAcervo;
  r: MotorReferencia;
  occ: number | null;
  firme: boolean;
  /** As espiras da ficha servem direto na ligação em cálculo. */
  dir: boolean;
  sc: number;
}

export interface ParametrosBusca {
  mono: boolean;
  Z: number;
  p2: number;
  N: number;
  kw: number;
  Vf: number;
  a: number;
  /** Espaço útil da ranhura (mm²) ou 0. */
  u: number;
  type?: string;
  ncp?: number;
  ncRaw?: number;
}

/** O que a busca precisa saber do cálculo em andamento. */
export interface EntradaBusca {
  D: number;
  L: number;
  f: number;
  PkW: number;
}

type ModaFios = { t: Record<string, number>; m: Record<string, number>; a: Record<string, number> };

export class Referencias {
  readonly opcoes: OpcoesReferencias;
  private readonly acervo: readonly RegistroAcervo[];
  private _moda: ModaFios | null = null;
  private _indice: Record<string, RegistroAcervo[]> | null = null;
  private _chave = '';
  private _geo: RegistroAcervo[] = [];
  private readonly _motor = new Map<RegistroAcervo, MotorReferencia | null>();

  constructor(acervo: readonly RegistroAcervo[], opcoes: OpcoesReferencias = {}) {
    this.acervo = acervo;
    this.opcoes = opcoes;
  }

  /** Sem acervo: nenhuma referência, fios escolhidos só pelos pesos de partida. */
  static vazias(opcoes: OpcoesReferencias = {}): Referencias {
    return new Referencias([], opcoes);
  }

  get temAcervo(): boolean {
    return this.acervo.length > 0;
  }

  /** Quantas vezes cada "k fios da bitola n" aparece no banco, por trifásico, principal e auxiliar (HTML:1689). */
  moda(): ModaFios {
    if (this._moda) return this._moda;
    const T: ModaFios = { t: {}, m: {}, a: {} };
    this.acervo.forEach((m) =>
      (m.e || []).forEach((e) => {
        const f = e.f || [];
        if (f.length !== 1 || (f[0].length > 2 && f[0][2])) return;
        const k = f[0][0];
        const n = f[0][1];
        const c = e.n === 'trif' ? 't' : e.n === 'auxi' ? 'a' : e.n === 'prin' ? 'm' : '';
        if (!c || !(k >= 1 && k <= 8 && n >= 12 && n <= 40)) return;
        T[c][k + 'x' + n] = (T[c][k + 'x' + n] || 0) + 1;
      }),
    );
    this._moda = T;
    return T;
  }

  /** A combinação de fio mais provável: perto do enchimento-alvo e comum nas fichas de fábrica (HTML:1696). */
  escolherFio(cls: 'm' | 't' | 'a', ocupacaoDe: (w: Fio) => number | null, alvo: number, sg: number, teto: number): Fio | null {
    const M = this.moda()[cls] || {};
    let best: { w: Fio; sc: number } | null = null;
    for (let k = 1; k <= 6; k++) {
      for (let i = 0; i < TABELA_AWG.length; i++) {
        const x = TABELA_AWG[i];
        if (x.awg < 17) continue;
        const w: Fio = { fios: k, awg: x.awg, diametro: x.diametro, area: k * x.area, alternativas: [] };
        const o = ocupacaoDe(w);
        if (o == null || !(o > 0) || o > teto) continue;
        const e = Math.log(o / alvo);
        const sc = Math.log((M[k + 'x' + x.awg] || 0) + FIO_B[k]) - (e * e) / (2 * sg * sg);
        if (!best || sc > best.sc) best = { w, sc };
      }
    }
    return best ? best.w : null;
  }

  /** O fio comum mais próximo de uma seção de cobre (HTML:1703). */
  fioPerto(cls: 'm' | 't' | 'a', A: number, sg?: number, kmax?: number): Fio | null {
    const M = this.moda()[cls] || {};
    const s = sg || 0.07;
    let best: { sc: number; w: Fio } | null = null;
    if (!(A > 0)) return null;
    for (let k = 1; k <= (kmax || 3); k++) {
      for (let i = 0; i < TABELA_AWG.length; i++) {
        const x = TABELA_AWG[i];
        if (x.awg < 17) continue;
        const e = Math.log((k * x.area) / A);
        if (Math.abs(e) > 0.3) continue;
        const sc = Math.log((M[k + 'x' + x.awg] || 0) + FIO_B[k]) - (e * e) / (2 * s * s);
        if (!best || sc > best.sc) best = { sc, w: { fios: k, awg: x.awg, diametro: x.diametro, area: k * x.area, alternativas: [] } };
      }
    }
    return best ? best.w : null;
  }

  /** Enrolamento de fábrica de um motor do acervo, montado uma vez só (HTML:1725). */
  motor(m: RegistroAcervo): MotorReferencia | null {
    const cache = this._motor.get(m);
    if (cache !== undefined) return cache;
    let r: MotorReferencia | null = null;
    try {
      const F = fichaTextoParaEntrada(registroParaFichaTexto(m));
      const R = calcularFicha(F);
      if (R.ok && F.diametro > 0 && F.pacote > 0) {
        const ee = m.e || [];
        const P = ee.find((e) => e.n === 'prin') || ee[0];
        const A = R.mono ? ee.find((e) => e.n === 'auxi') || null : null;
        const es = (P && P.es) || [];
        const okF = (e: EnrolamentoAcervo | null | undefined): boolean =>
          !!(e && e.f && e.f.length && e.f.every((x) => x[0] >= 1 && x[0] <= 40 && ((x[1] >= 6 && x[1] <= 40) || (x[2] as number) > 0)) && areaFiosAcervo(e) > 0);
        if (okF(P) && (!R.mono || okF(A))) {
          const Z = R.Z;
          const mT = new Array<number>(Z).fill(0);
          const aT = new Array<number>(Z).fill(0);
          R.bobinas.forEach((c) => {
            const t = R.mono && c.fase ? aT : mT;
            t[c.a % Z] += c.espiras as number;
            t[c.b % Z] += c.espiras as number;
          });
          const mista = !R.mono && (P.cm === 'mista' || new Set(es).size > 1);
          const cond = R.mono ? maximo(mT) : mista ? maximo(es) : R.condRanhura;
          let iso = 0;
          if (R.mono) {
            const im = areaIsoladaAcervo(P);
            const ia = areaIsoladaAcervo(A);
            for (let s = 0; s < Z; s++) iso = Math.max(iso, mT[s] * im + aT[s] * ia);
          } else iso = cond * areaIsoladaAcervo(P);
          const u1 = (P.f as NonNullable<EnrolamentoAcervo['f']>).length === 1 && !((P.f as NonNullable<EnrolamentoAcervo['f']>)[0].length > 2 && (P.f as NonNullable<EnrolamentoAcervo['f']>)[0][2]) && (P.f as NonNullable<EnrolamentoAcervo['f']>)[0][1] >= 6 && (P.f as NonNullable<EnrolamentoAcervo['f']>)[0][1] <= 40;
          const f0 = (P.f as NonNullable<EnrolamentoAcervo['f']>)[0];
          r = {
            R,
            P,
            A,
            mista,
            cond,
            iso,
            cu: cond * areaFiosAcervo(P),
            uni: u1 ? { k: f0[0], n: f0[1] } : null,
            ncp: R.bobinas.filter((c) => c.fase === 0).length,
            aluminio: [P, A].some((e) => !!(e && (e.f as NonNullable<EnrolamentoAcervo['f']>).some((x) => (x as number[])[3]))),
            ambiguo: !R.mono && (mista || R.avisos.some((w) => /não batem|não fecha|ramos/.test(w.texto))),
          };
        }
      }
    } catch (e) {
      r = null;
    }
    this._motor.set(m, r);
    return r;
  }

  private avisosDoRegistro(m: RegistroAcervo): number {
    let n = m.av ? m.av.length : 0;
    // o carregador do protótipo (`bancoDados`) acrescenta um aviso a todo motor com ranhuras incomuns
    if (m.z && RANHURAS_USUAIS.indexOf(m.z) < 0) n += 1;
    return n;
  }

  /**
   * Motores do acervo com o mesmo núcleo do que foi medido: mesmas ranhuras e polos, diâmetro e
   * pacote quase iguais, fluxo parecido e enrolamento que cabe na ranhura medida (HTML:1746).
   */
  buscar(I: EntradaBusca, x: ParametrosBusca): Candidato[] {
    const L = this.acervo;
    if (this.opcoes.desligar || !L.length || !(I.D > 0 && I.L > 0)) return [];
    if (!this._indice) {
      const ix: Record<string, RegistroAcervo[]> = {};
      L.forEach((m) => {
        if ((m.z as number) > 0 && (m.p as number) > 0 && (m.di as number) > 0 && (m.l as number) > 0 && (m.t === 'm' || m.t === 't')) {
          const k = m.t + String(m.z) + '/' + m.p;
          (ix[k] = ix[k] || []).push(m);
        }
      });
      this._indice = ix;
    }
    const key = [x.mono, x.Z, x.p2, I.D, I.L, I.f].join('|');
    if (this._chave !== key) {
      this._chave = key;
      this._geo = (this._indice[(x.mono ? 'm' : 't') + x.Z + '/' + x.p2] || []).filter(
        (m) =>
          Math.abs((m.di as number) - I.D) <= Math.max(1.5, 0.015 * I.D) &&
          Math.abs((m.l as number) - I.L) <= Math.max(3, 0.04 * I.L) &&
          (m.hz || 60) === I.f &&
          !ehGerador(m) &&
          !ehVentilador(m),
      );
    }
    const gt = this.opcoes.toleranciaTri || 0.1;
    const gm = this.opcoes.toleranciaMono || 0.12;
    const out: Candidato[] = [];
    this._geo.forEach((m) => {
      if (this.opcoes.excluir && this.opcoes.excluir(m)) return;
      const r = this.motor(m);
      if (!r || !(r.R.N > 0)) return;
      const er = Math.abs(Math.log((r.R.N * r.R.kw) / r.R.Vf / ((x.N * x.kw) / x.Vf)));
      const ed = !x.mono && (x.ncRaw as number) > 0 && !r.mista && r.R.tipo === x.type && r.ncp === x.ncp ? Math.abs(Math.log(r.R.espirasBobina / (x.ncRaw as number))) : 9;
      const dir = ed <= gt;
      if (!(Math.min(er, ed) <= (x.mono ? gm : gt))) return;
      const occ = x.u > 0 ? r.iso / x.u : null;
      if (occ != null && (occ < 0.5 || occ > 0.88)) return;
      if (I.PkW > 0 && (m.cv as number) > 0 && Math.abs(Math.log(((m.cv as number) * 0.7355) / I.PkW)) > 0.19) return;
      const firme = m.cf !== 'b' && !this.avisosDoRegistro(m) && !r.ambiguo;
      out.push({
        m,
        r,
        occ,
        firme,
        dir,
        sc:
          Math.min(er, ed) +
          (0.5 * Math.abs((m.l as number) - I.L)) / I.L +
          (0.5 * Math.abs((m.di as number) - I.D)) / I.D +
          (firme ? 0 : 0.05) +
          (m.cf === 'a' ? 0 : 0.02) +
          (dir ? -0.03 : Math.abs(r.R.Vf / x.Vf - 1) < 0.02 && r.R.ramos === x.a ? 0 : 0.01) +
          (occ != null ? 0.4 * Math.abs(Math.log(occ / 0.74)) : 0) +
          (I.PkW > 0 && (m.cv as number) > 0 ? 0.3 * Math.abs(Math.log(((m.cv as number) * 0.7355) / I.PkW)) : 0),
      });
    });
    // ordenação estável por pontuação
    return out
      .map((c, i) => ({ c, i }))
      .sort((a, b) => a.c.sc - b.c.sc || a.i - b.i)
      .map((o) => o.c);
  }
}

/**
 * Auxiliar do monofásico: [espiras, seção] em proporção com o principal (HTML:1710).
 * `ref` = motor de referência, se houver.
 */
export function proporcaoAuxiliar(
  I: { partida?: Partida | string; bivolt?: boolean; tensaoExcitacao?: number; tensao: number },
  gerador: boolean,
  ref: Candidato | null | undefined,
): [number, number] {
  if (gerador) return [(I.tensaoExcitacao || 0) > 0 ? (I.tensaoExcitacao as number) / I.tensao : 0.5, 0.3];
  const tab: Record<string, [number, number]> = {
    cp: [I.bivolt ? 1.4 : 1.1, 0.7],
    fd: [0.65, 0.28],
    psc: [1.3, 0.7],
    c2: [1.3, 0.7],
    rev: [1, 1],
  };
  const t: [number, number] = (tab[I.partida as string] || [1.1, 0.7]).slice() as [number, number];
  if (ref && ref.r.A) {
    const q = areaFiosAcervo(ref.r.A) / areaFiosAcervo(ref.r.P);
    if (q > 0.2 && q < 1.6) t[1] = q;
  }
  return t;
}
