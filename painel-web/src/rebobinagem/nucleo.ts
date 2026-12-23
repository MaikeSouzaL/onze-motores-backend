/**
 * Cálculo pelo núcleo: a partir das medidas do estator (ranhuras, polos, diâmetro, pacote,
 * dente, coroa, ranhura) e da tensão, descobre espiras, fio e ligação.
 * Porte de `calcCore` e `calcCore0` (HTML:847-1010), de `gerAux`/`auxEff` (HTML:835-845)
 * e do ajuste de bancada `calFor` (HTML:1913).
 *
 * Diferenças deliberadas em relação ao protótipo:
 * - função pura: a capa plástica do fio de poço (`ISO_PE`) é um parâmetro, não uma global;
 * - o acervo entra por `Referencias` (injetado); sem ele o cálculo segue só pela física;
 * - código morto do protótipo (`capped`, `fitWire`) não foi portado;
 * - cada aviso tem um `codigo` estável, e o texto é o mesmo do protótipo.
 */
import {
  areaFiosAcervo,
  fioDoAcervo,
  fioParaSecao,
  fiosEmMaoAcervo,
} from './acervo';
import {
  diametroIsolado,
  escolherFio,
  fioAwg,
  limiteOcupacao,
  ranhuraUtil,
  rendimentoFp,
  textoFio,
  AWG_MAX,
  AWG_MIN,
} from './awg';
import {
  conferirIrregular,
  fatorEnrolamento,
  layoutMono,
  layoutMonoSpans,
  layoutTri,
  ramosEquilibrados,
} from './enrolamento';
import { Candidato, proporcaoAuxiliar, Referencias } from './referencia';
import {
  Aviso,
  Bobina,
  BaseCorrente,
  CamadaFicha,
  ErroCalculo,
  Fio,
  Grupo,
  Ligacao,
  Maquina,
  Partida,
  Rede,
  ResultadoEnrolamento,
  TipoEnrolamento,
} from './tipos';
import { maximo, mdc, nf } from './util';

/* ------------------------------------------------------------------ */
/* Tipos                                                              */
/* ------------------------------------------------------------------ */

/** Ajuste de bancada para uma fonte de indução: `k` = razão média original/estimado, `n` = motores. */
export interface AjusteInducao {
  k: number;
  n: number;
}

/** Entrada de `calcularNucleo`. Zero ou ausente significa "não informado". */
export interface EntradaNucleo {
  tipo: 'mono' | 'tri';
  maquina?: Maquina;
  ranhuras: number;
  polos: number;
  /** Diâmetro interno do estator e comprimento do pacote (mm). */
  diametro: number;
  pacote: number;
  /** Tensão de linha (V). */
  tensao: number;
  frequencia: number;

  /* trifásico */
  ligacao?: Ligacao;
  /** Ramos em paralelo. 0 ou ausente = escolher automaticamente. */
  ramos?: number;
  /** 3, 6, 9, 90 (9 pontas em triângulo) ou 12. */
  pontas?: number;
  p9d?: boolean;
  camada?: CamadaFicha;
  /** Passo (ranhuras) das bobinas do trifásico; 0 = 5/6 do polar. */
  passo?: number;

  /* monofásico */
  ramosMono?: number;
  bivolt?: boolean;
  partida?: Partida;
  /** Bobinas por grupo do principal; 0 = automático. */
  bobinasPrincipal?: number;
  /** 'iguais' ou 'livres'. */
  modoAux?: string;
  saida?: number;
  imbricado?: boolean;
  rede?: Rede;
  capacitor?: string;
  /** Gerador: tensão de excitação (V). */
  tensaoExcitacao?: number;

  /* medidas do ferro */
  inducaoManual?: number;
  larguraDente?: number;
  alturaCoroa?: number;
  ajuste?: Record<string, AjusteInducao>;
  /* ranhura */
  areaRanhura?: number;
  ranhuraFundo?: number;
  ranhuraBoca?: number;
  ranhuraAltura?: number;
  isolanteRanhura?: number;
  /** Ocupação-alvo da ranhura (0,66 a 0,8). */
  ocupacao?: number;
  /** Bomba submersa: fio com capa plástica (fio de poço) de espessura `espessuraCapa` (mm). */
  fioComCapa?: boolean;
  espessuraCapa?: number;

  /* enrolamento original */
  espirasOriginais?: number[];
  usarOriginal?: boolean;

  /* carga */
  corrente?: number;
  potenciaKVA?: number;
  potenciaKW?: number;
  /** Densidade de corrente de projeto (A/mm²); 5,5 = padrão (8 no mono e 6 no tri). */
  densidade?: number;

  /* fio escolhido à mão */
  awgManual?: number;
  fiosManual?: number;
}

export interface ComparacaoOriginal {
  espiras: number[];
  erro?: string;
  /** Fator de enrolamento do original. */
  kwOriginal?: number;
  /** Espiras em série do original. */
  espirasSerie?: number;
  /** Original dividido pela estimativa sem ajuste, e com ajuste. */
  razao?: number;
  razaoAjustada?: number;
  ok?: boolean;
  inducaoOriginal?: number;
  inducaoDenteOriginal?: number | null;
}

export interface ReferenciaUsada {
  lista: Candidato[];
  /** Tri: espiras por bobina calculadas sem a ficha de fábrica. */
  nc0?: number;
  /** Ficha de fábrica copiada. */
  snap?: Candidato;
  exato?: boolean;
  /** Ficha que poderia ser copiada (opção `semCopiar`). */
  pode?: Candidato;
}

export interface ExcitacaoTri {
  espiras: number;
  tensao: number;
  tensaoReal?: number;
}

export interface ResultadoNucleo extends ResultadoEnrolamento {
  origem: 'nucleo';
  /** Fonte da indução: 'manual' | 'medido' | 'parcial' | 'tipico' | 'original'. */
  fonteInducao: string;
  fonteInducaoBruta: string;
  /** Indução antes do ajuste de bancada. */
  inducaoBruta: number;
  ajusteN: number;
  ajusteK: number;
  comparacao: ComparacaoOriginal | null;
  forcado: boolean;
  queriaOriginal: boolean;
  /** Espiras estimadas (por bobina do principal no mono, `[nc]` no tri), com e sem ajuste. */
  estimativa: number[];
  estimativaBruta: number[];
  referencia?: ReferenciaUsada;
  /** Ramos escolhidos pela busca automática. */
  ramosAutomaticos?: boolean;
  /* ferro e ranhura */
  ocupacaoAlvo: number;
  /** Fio calculado antes da escolha manual. */
  fioAuto: Fio | null;
  /** 'fab', 'fabEq', 'nucleo', 'ranhura' ou ''. */
  origemFio: string;
  fioManual: boolean;
  /** Fio que enche a ranhura (o recomendado). */
  fioRecomendado: Fio | null;
  /** Seção de cobre por ramo exigida pela corrente (mm²). */
  secaoNecessaria?: number;
  capaPE: number;
  /* mono */
  espirasAux?: number;
  areaAux?: number;
  /** Gerador */
  espirasPorVoltAux?: number;
  excitacaoPendente?: boolean;
  tensaoExcitacaoReal?: number;
  espirasPorVolt?: number;
  excitacaoTri?: ExcitacaoTri;
  tensaoExcitacao?: number;
}

/* ------------------------------------------------------------------ */
/* Ajuste de bancada                                                  */
/* ------------------------------------------------------------------ */

/** Um motor original conferido: `razao` = espiras originais / espiras estimadas (HTML:1913). */
export interface AmostraAjuste {
  tipo: 'mono' | 'tri';
  fonte: string;
  razao: number;
}

/** Média geométrica das razões por fonte de indução, para um tipo de motor. */
export function ajusteDeBancada(amostras: readonly AmostraAjuste[], tipo: 'mono' | 'tri'): Record<string, AjusteInducao> {
  const acc: Record<string, { l: number; n: number }> = {};
  amostras.forEach((x) => {
    if (x.tipo !== tipo) return;
    const g = acc[x.fonte] || (acc[x.fonte] = { l: 0, n: 0 });
    g.l += Math.log(x.razao);
    g.n++;
  });
  const out: Record<string, AjusteInducao> = {};
  Object.keys(acc).forEach((k) => {
    out[k] = { k: Math.exp(acc[k].l / acc[k].n), n: acc[k].n };
  });
  return out;
}

/* ------------------------------------------------------------------ */
/* Gerador: excitação com espiras inteiras                            */
/* ------------------------------------------------------------------ */

type Lay = {
  bobinas: Bobina[];
  grupos: Grupo[];
  tipo?: TipoEnrolamento;
  ts?: number;
  nm?: number;
  na?: number;
  deslocamento?: number;
  graus?: number;
  imbricadoPrincipal?: boolean;
  modo?: 'iguais' | 'livres';
  iguais?: boolean;
  forcado?: boolean;
};

function excitacaoEfetiva(lay: Lay, Z: number, p: number, t: number[]): number {
  const tmp = lay.bobinas.map((c) => ({ ...c }));
  let n = 0;
  lay.grupos.forEach((g) => {
    if (g.fase === 1) {
      g.bobinas.forEach((ci, j) => {
        tmp[ci].peso = t[j];
        n += t[j];
      });
    }
  });
  return fatorEnrolamento(tmp, 1, Z, p) * n;
}

/** Espiras inteiras da excitação o mais perto possível da tensão pedida (HTML:836-844). */
function ajustarExcitacao(lay: Lay, Z: number, p: number, t0: number[], alvo: number): number[] {
  const n = t0.length;
  if (n > 7) return t0;
  let best = t0;
  let be = Math.abs(excitacaoEfetiva(lay, Z, p, t0) - alvo);
  let bc = 0;
  const tot = Math.pow(3, n);
  for (let k = 1; k < tot; k++) {
    const t: number[] = [];
    let q = k;
    let c = 0;
    let ok = true;
    for (let j = 0; j < n; j++) {
      const d = (q % 3) - 1;
      q = Math.floor(q / 3);
      const v = t0[j] + d;
      if (v < 1) {
        ok = false;
        break;
      }
      t.push(v);
      c += Math.abs(d);
    }
    if (!ok || !c) continue;
    const e = Math.abs(excitacaoEfetiva(lay, Z, p, t) - alvo);
    if (e < be - 1e-9 || (Math.abs(e - be) < 1e-9 && c < bc)) {
      best = t;
      be = e;
      bc = c;
    }
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* Cálculo                                                            */
/* ------------------------------------------------------------------ */

function falha(codigo: string, erro: string): ErroCalculo {
  return { ok: false, codigo, erro };
}

const soma = (l: readonly number[]): number => l.reduce((x, y) => x + y, 0);

function calcularNucleo0(entrada: EntradaNucleo, refs: Referencias): ResultadoNucleo | ErroCalculo {
  let I: EntradaNucleo = entrada;
  const gerador0 = I.maquina === 'ger';
  if (gerador0 && I.tipo === 'mono') I = { ...I, partida: 'cp', modoAux: 'livres', saida: 6 };
  if (I.tipo === 'tri' && I.pontas === 12) I = { ...I, ramos: 2, ligacao: 'D' };
  if (I.tipo === 'tri' && I.pontas === 9) I = { ...I, ramos: 2, ligacao: 'Y' };
  if (I.tipo === 'tri' && I.pontas === 90) I = { ...I, ramos: 2, ligacao: 'D', pontas: 9, p9d: true };
  if (I.tipo === 'mono' && (I.partida === 'rev' || I.saida === 2)) {
    I = { ...I, bivolt: false, ...(I.partida === 'rev' ? { modoAux: 'iguais' } : {}) };
  }
  const mono = I.tipo === 'mono';
  const p2 = I.polos;
  const p = p2 / 2;
  const Z = I.ranhuras;
  const KFE = 0.95;
  const avisos: Aviso[] = [];
  const av = (codigo: string, texto: string): void => {
    avisos.push({ codigo, texto });
  };
  const GER = I.maquina === 'ger';
  const isoPE = I.maquina === 'sub' && I.fioComCapa && (I.espessuraCapa as number) > 0 ? (I.espessuraCapa as number) : 0;
  const dIso = (d: number): number => diametroIsolado(d, isoPE);
  const num = (x: number | undefined): number => (x as number) > 0 ? (x as number) : 0;
  const Vexc = num(I.tensaoExcitacao);
  const frequencia = I.frequencia;

  if (!(Z > 0 && I.diametro > 0 && I.pacote > 0 && I.tensao > 0)) {
    return falha('faltam_dados_basicos', 'Preencha pelo menos a tensão, o número de ranhuras, o diâmetro interno e o comprimento do pacote.');
  }
  if (!(p2 >= 2) || p2 % 2 !== 0 || Math.floor(p2) !== p2 || Math.floor(Z) !== Z || !(frequencia > 0)) {
    return falha('faltam_dados_basicos', 'Preencha pelo menos a tensão, o número de ranhuras, o diâmetro interno e o comprimento do pacote.');
  }
  const D = I.diametro / 1000;
  const L = I.pacote / 1000;
  const tau = (Math.PI * D) / p2;
  const tsm = (Math.PI * I.diametro) / Z;

  /* ---------- enrolamento ---------- */
  let lay: Lay;
  let tipo: TipoEnrolamento = 'mono';
  let a: number = mono ? (num(I.ramosMono) > 0 ? (I.ramosMono as number) : I.bivolt ? 2 : 1) : (I.ramos as number) || 0;
  let yv = 0;
  if (mono) {
    const l = layoutMono(Z, p2, I.bobinasPrincipal || 0, I.modoAux || '', !!I.imbricado);
    if ('erro' in l) return l;
    lay = l;
    if (l.forcado) {
      av('sem_ranhura_livre', 'Com ' + l.nm + ' bobinas por polo no principal não sobra ranhura livre, então o auxiliar foi calculado dividindo ranhuras com ele.');
    }
    if (p2 % a !== 0 || (I.bivolt && a % 2)) {
      av('ramos_mono_nao_dividem', 'Com ' + p2 + ' polos' + (I.bivolt ? ' e ligação bivolt' : '') + ' não dá para dividir o principal em ' + a + ' ramos iguais. Usei ' + (I.bivolt ? 2 : 1) + '.');
      a = I.bivolt ? 2 : 1;
    }
    if (Math.abs(l.graus - 90) > 12) {
      av(
        'aux_longe_90',
        'Com ' + l.ts + ' ranhuras por polo, passos iguais deixam o auxiliar a ' + nf(l.graus) + '° do principal, longe dos 90°, e a partida perde força. Prefira a opção de passos diferentes.',
      );
    }
  } else {
    const irr = Z % 3 === 0 && (Z / mdc(Z, p)) % 3 !== 0 && Math.abs(Z / (2 * p) - Math.round(Z / (2 * p))) < 1e-9;
    if (Z % 3 !== 0 || ((Z / mdc(Z, p)) % 3 !== 0 && !irr)) {
      return falha('tres_fases_impossivel', 'Com ' + Z + ' ranhuras e ' + p2 + ' polos não dá para montar três fases iguais. Confira a contagem de ranhuras e o número de polos.');
    }
    const q = Z / (6 * p);
    const qi = Math.abs(q - Math.round(q)) < 1e-9;
    const qr = Math.round(q);
    let t: string = I.camada || 'auto';
    if (t === 'auto') t = qi ? (qr % 2 === 0 ? 'polos' : 'conc') : 'dupla';
    if (t === 'polos' && !(qi && qr % 2 === 0)) {
      av('camada_unica_polos', 'Camada única por polos exige número par de ranhuras por polo e fase. Usei outro tipo.');
      t = qi ? 'conc' : 'dupla';
    }
    if (t === 'conc' && !qi) {
      av('conc_fracionario', 'Com ranhuras por polo e fase fracionárias só dá camada dupla.');
      t = 'dupla';
    }
    const tsl = Z / p2;
    yv = num(I.passo) > 0 ? (I.passo as number) : Math.max(1, Math.round((tsl * 5) / 6));
    if (yv > Math.floor(tsl)) yv = Math.max(1, Math.floor(tsl));
    const l = layoutTri(Z, p, t, yv, irr);
    lay = l;
    tipo = l.tipo || (t as TipoEnrolamento);
    // Antes o passo era trocado em silêncio (QA D-014: 20 com 36 ranhuras e 4 polos virava 9 sem aviso). Fora da camada dupla o
    // passo nem entra na conta: esse caso tem o aviso próprio no fim.
    if (tipo === 'dupla' && num(I.passo) > Math.floor(tsl)) av('passo_maior_polar', 'O passo ' + I.passo + ' passa do passo polar (' + Math.floor(tsl) + ' ranhuras). Usei ' + yv + '.');
    if (irr) {
      const im = conferirIrregular(l, Z, p, p2);
      if ('erro' in im) return im.erro;
      av('irregular', im.aviso);
    }
    const cnt = [0, 1, 2].map((h) => l.bobinas.filter((c) => c.fase === h).length);
    if (cnt[0] !== cnt[1] || cnt[1] !== cnt[2]) {
      return falha('fases_nao_fecham', 'A distribuição das fases não fecha por igual com essa combinação de ranhuras e polos.');
    }
    const gp = l.grupos.filter((g) => g.fase === 0).length;
    if (gp % a !== 0) {
      av('ramos_nao_dividem', 'Com ' + gp + ' grupos por fase não dá para dividir em ' + a + ' ramos iguais. Calculei com 1 ramo.');
      a = 1;
    } else if (a > 1 && !ramosEquilibrados(l, a, Z, p)) {
      av(
        'ramos_desequilibrados',
        'Com esse enrolamento, ' + a + ' ramos em paralelo ficariam com tensões diferentes e haveria corrente circulando entre eles. Calculei com 1 ramo' + ((I.pontas as number) > 6 ? ' e 6 pontas' : '') + '.',
      );
      a = 1;
    }
  }

  /* ---------- indução no entreferro ---------- */
  const Bdef = ({ 2: 0.62, 4: 0.72, 6: 0.76, 8: 0.78 } as Record<number, number>)[p2] || 0.75;
  let Bg: number;
  let src: string;
  const bt = num(I.larguraDente);
  const hy = num(I.alturaCoroa);
  if (num(I.inducaoManual) > 0) {
    Bg = I.inducaoManual as number;
    src = 'manual';
  } else {
    let b = 0.88;
    let n = 0;
    if (bt > 0) {
      b = Math.min(b, (1.6 * bt * KFE) / tsm);
      n++;
    }
    if (hy > 0) {
      b = Math.min(b, (1.45 * Math.PI * (hy / 1000) * KFE) / tau);
      n++;
    }
    if (n === 2) {
      Bg = Math.max(0.35, b);
      src = 'medido';
    } else if (n === 1) {
      Bg = Math.max(0.35, Math.min(b, Bdef));
      src = 'parcial';
    } else {
      Bg = Bdef;
      src = 'tipico';
    }
  }
  const BgRaw = Bg;
  const src0 = src;
  let calN = 0;
  let calK = 1;
  const cal = I.ajuste;
  if (src !== 'manual' && cal && cal[src] && cal[src].k > 0) {
    calK = Math.max(0.8, Math.min(1.25, cal[src].k));
    calN = cal[src].n;
    Bg = Math.min(1, Bg / calK);
  }
  const phi = (Bg * D * L) / p;
  const Vf = mono ? I.tensao : I.ligacao === 'Y' ? I.tensao / Math.sqrt(3) : I.tensao;
  const E = Vf * (GER ? 1 : mono ? 0.9 : 0.96);
  const kw = fatorEnrolamento(lay.bobinas, 0, Z, p);
  if (!(kw > 0.2)) return falha('kw_baixo', 'Não consegui fechar o enrolamento com esses números. Confira ranhuras e polos.');
  const Ncalc = E / (4.44 * frequencia * kw * phi);
  const NcalcRaw = (Ncalc * Bg) / BgRaw;
  const usaRef = !GER && !isoPE && !(num(I.inducaoManual) > 0);
  const As = num(I.areaRanhura);
  const medidasRanhura = { sb: num(I.ranhuraFundo), st: num(I.ranhuraBoca), sh: num(I.ranhuraAltura), tiso: num(I.isolanteRanhura) };
  const uRef = usaRef && As > 0 ? (ranhuraUtil(medidasRanhura, As) || { util: 0 }).util || 0 : 0;

  /* ---------- enrolamento original: comparar, calcular em cima dele, ajuste de bancada ---------- */
  let cmp: ComparacaoOriginal | null = null;
  let force: ComparacaoOriginal | null = null;
  const og = (I.espirasOriginais || []).filter((x) => x > 0);
  if (og.length) {
    const c: ComparacaoOriginal = { espiras: og };
    cmp = c;
    if (mono) {
      const g0 = lay.grupos[0].bobinas;
      const bb = (n: number): string => n + (n > 1 ? ' bobinas' : ' bobina');
      if (og.length !== g0.length) {
        c.erro =
          'Você digitou as espiras de ' + bb(og.length) + ', mas neste cálculo cada grupo do principal tem ' + bb(g0.length) +
          '. Escolha ' + bb(og.length) + ' por grupo logo abaixo, ou digite as espiras de todas as bobinas do grupo, da maior para a menor.';
      } else {
        const tmp = lay.bobinas.map((x) => ({ ...x }));
        lay.grupos.forEach((g) => {
          if (g.fase === 0) g.bobinas.forEach((ci, j) => (tmp[ci].peso = og[j]));
        });
        c.kwOriginal = fatorEnrolamento(tmp, 0, Z, p);
        c.espirasSerie = (soma(og) * p2) / a;
        c.razao = (c.espirasSerie * c.kwOriginal) / (NcalcRaw * kw);
      }
    } else {
      c.kwOriginal = kw;
      c.espirasSerie = (og[0] * lay.bobinas.filter((x) => x.fase === 0).length) / a;
      c.razao = c.espirasSerie / NcalcRaw;
    }
    if (!c.erro) {
      const r = c.razao as number;
      c.razaoAjustada = (r * NcalcRaw) / Ncalc;
      c.ok = r > 0.7 && r < 1.45;
      c.inducaoOriginal = BgRaw / r;
      c.inducaoDenteOriginal = bt > 0 ? (c.inducaoOriginal * tsm) / (bt * KFE) : null;
      if (I.usarOriginal && c.ok) force = c;
    }
  }

  /* ---------- espiras ---------- */
  let kwU = force ? (force.kwOriginal as number) : kw;
  let coils = lay.bobinas;
  let groups = lay.grupos;
  let condSlot: number;
  let Nreal: number;
  let mT: number[] = [];
  let aT: number[] = [];
  let referencia: ReferenciaUsada | undefined;
  let estimativa: number[];
  let estimativaBruta: number[];
  let nc = 0;
  let principal: Bobina[] | undefined;
  let auxiliar: Bobina[] | undefined;
  let kwa = 0;
  let rt: [number, number] = [0, 0];
  let espirasAux: number | undefined;
  let areaAux: number | undefined;
  let modoAux: string | undefined;
  let iguais: boolean | undefined;
  let imbricado: boolean | undefined;
  let espirasPorVoltAux: number | undefined;
  let excitacaoPendente: boolean | undefined;
  let espirasPorVolt: number | undefined;
  let excitacaoTri: ExcitacaoTri | undefined;
  let nmR: number | undefined;
  let naR: number | undefined;

  if (mono) {
    const dist = (tot: number, ph: number): number[] => {
      const g0 = lay.grupos.find((g) => g.fase === ph) as Grupo;
      const ws = g0.bobinas.map((i) => lay.bobinas[i].peso);
      const s = soma(ws);
      return ws.map((w) => Math.max(1, Math.round((tot * w) / s)));
    };
    let rfM: Candidato | null = null;
    let snM: { t2: number[]; a2: number[] } | null = null;
    if (usaRef && !force) {
      const rf = refs.buscar(
        { D: I.diametro, L: I.pacote, f: frequencia, PkW: num(I.potenciaKW) },
        { mono: true, Z, p2, N: Ncalc, kw, Vf, a, u: uRef },
      );
      if (rf.length) {
        referencia = { lista: rf };
        rfM = rf[0];
        const c = rf.find(
          (c) =>
            c.firme &&
            (!(num(I.bobinasPrincipal) > 0) || I.bobinasPrincipal === (c.r.R.principal as Bobina[]).length) &&
            a === c.r.R.ramos &&
            Math.abs(Math.log(Vf / c.r.R.Vf)) < 0.16,
        );
        if (c) {
          const F = c.r.R;
          const pr = F.principal as Bobina[];
          const ax = F.auxiliar as Bobina[];
          const t2 = pr.map((x) => x.espiras as number);
          const a2 = ax.map((x) => x.espiras as number);
          const l2 = layoutMonoSpans(Z, p2, pr.map((x) => x.passo), ax.map((x) => x.passo));
          if (!('erro' in l2)) {
            rfM = c;
            if (refs.opcoes.semCopiar) referencia.pode = c;
            else {
              l2.grupos.forEach((g) =>
                g.bobinas.forEach((ci, j) => {
                  const t = (g.fase ? a2 : t2)[j];
                  l2.bobinas[ci].espiras = t;
                  l2.bobinas[ci].peso = t;
                }),
              );
              lay = l2;
              coils = l2.bobinas;
              groups = l2.grupos;
              kwU = fatorEnrolamento(l2.bobinas, 0, Z, p);
              snM = { t2, a2 };
              referencia.snap = c;
              referencia.exato = true;
            }
          }
        }
      }
    }
    const tmE = dist((Ncalc * a) / p2, 0);
    const tm = snM ? snM.t2 : force ? og.slice() : tmE;
    kwa = fatorEnrolamento(lay.bobinas, 1, Z, p);
    rt = proporcaoAuxiliar({ partida: I.partida, bivolt: I.bivolt, tensaoExcitacao: Vexc, tensao: I.tensao }, GER, rfM);
    const Naux = (rt[0] * (force ? (force.espirasSerie as number) * kwU : Ncalc * kw)) / kwa;
    const ta = snM
      ? snM.a2
      : GER
        ? ajustarExcitacao(lay, Z, p, dist(Naux / p2, 1), Naux * kwa)
        : dist(Naux / p2, 1);
    estimativa = tmE;
    estimativaBruta = dist((NcalcRaw * a) / p2, 0);
    lay.grupos.forEach((g) =>
      g.bobinas.forEach((ci, j) => {
        lay.bobinas[ci].espiras = (g.fase ? ta : tm)[j];
      }),
    );
    Nreal = (soma(tm) * p2) / a;
    const eq = new Array<number>(Z).fill(0);
    lay.bobinas.forEach((c) => {
      const t = (c.espiras as number) * (c.fase ? rt[1] : 1);
      eq[c.a % Z] += t;
      eq[c.b % Z] += t;
    });
    condSlot = maximo(eq);
    mT = new Array<number>(Z).fill(0);
    aT = new Array<number>(Z).fill(0);
    lay.bobinas.forEach((c) => {
      const t = c.fase ? aT : mT;
      t[c.a % Z] += c.espiras as number;
      t[c.b % Z] += c.espiras as number;
    });
    principal = lay.grupos[0].bobinas.map((i) => lay.bobinas[i]);
    auxiliar = (lay.grupos.find((g) => g.fase === 1) as Grupo).bobinas.map((i) => lay.bobinas[i]);
    if (GER) {
      espirasPorVoltAux = 1 / (4.44 * frequencia * kwa * phi);
      excitacaoPendente = !(Vexc > 0);
    }
    espirasAux = soma(ta) * p2;
    areaAux = rt[1];
    nmR = lay.nm;
    naR = lay.na;
    modoAux = snM ? 'ficha' : lay.modo;
    iguais = snM ? false : lay.iguais;
    imbricado = snM ? !!lay.imbricadoPrincipal : !!I.imbricado;
  } else {
    const ncp = lay.bobinas.filter((c) => c.fase === 0).length;
    const ncE = Math.max(1, Math.round((Ncalc * a) / ncp));
    nc = force ? og[0] : ncE;
    if (usaRef && !force) {
      const rf = refs.buscar(
        { D: I.diametro, L: I.pacote, f: frequencia, PkW: num(I.potenciaKW) },
        { mono: false, Z, p2, N: Ncalc, kw, Vf, a, u: uRef, type: tipo, ncp, ncRaw: (Ncalc * a) / ncp },
      );
      if (rf.length) {
        referencia = { lista: rf, nc0: ncE };
        const ok = (c: Candidato): boolean => c.firme && c.r.R.tipo === tipo && c.r.ncp === ncp;
        const sn = rf.find((c) => ok(c) && c.dir) || rf.find((c) => ok(c) && Math.abs(Math.log(Vf / c.r.R.Vf)) < 0.06);
        if (sn) {
          const mesmaV = Math.abs(Math.log(Vf / sn.r.R.Vf)) < 0.06;
          const ncx = sn.dir ? sn.r.R.espirasBobina : sn.r.R.espirasBobina * (a / sn.r.R.ramos);
          const nr = Math.max(1, Math.round(ncx));
          if ((sn.dir || mesmaV) && ncx >= 0.6 && Math.abs(nr / ncx - 1) <= 0.035) {
            if (refs.opcoes.semCopiar) referencia.pode = sn;
            else {
              nc = nr;
              referencia.snap = sn;
              referencia.exato = sn.dir || a === sn.r.R.ramos;
            }
          }
        }
      }
    }
    estimativa = [ncE];
    estimativaBruta = [Math.max(1, Math.round((NcalcRaw * a) / ncp))];
    lay.bobinas.forEach((c) => {
      c.espiras = nc;
    });
    Nreal = (nc * ncp) / a;
    condSlot = tipo === 'dupla' ? 2 * nc : nc;
    if (GER) {
      const tpv = 1 / (4.44 * frequencia * kw * phi);
      espirasPorVolt = tpv;
      if (Vexc > 0) {
        const ne = Math.max(1, Math.round(((Vexc / Math.sqrt(3)) * tpv) / ncp));
        excitacaoTri = { espiras: ne, tensao: Vexc };
      }
    }
    if (nc < 5) {
      av(
        'poucas_espiras',
        'Saíram só ' + nc + ' espiras por bobina: cada espira a mais ou a menos muda muito a tensão. Uma tensão de fase maior (estrela, ou menos ramos em paralelo) dá mais folga.',
      );
    }
  }
  const pontasR = !mono && (I.pontas === 12 || I.pontas === 9) && a === 2 ? (I.pontas as number) : !mono && I.pontas === 3 ? 3 : 6;
  const p9d = !!(I.p9d && pontasR === 9);
  const BgR = (Bg * Ncalc * kw) / (Nreal * kwU);
  const phiR = (phi * Ncalc * kw) / (Nreal * kwU);
  let tensaoExcitacaoReal: number | undefined;
  if (GER && mono) {
    tensaoExcitacaoReal = 4.44 * frequencia * phiR * excitacaoEfetiva(lay, Z, p, (auxiliar as Bobina[]).map((c) => c.espiras as number));
    if (Vexc > 0 && Math.abs(tensaoExcitacaoReal / Vexc - 1) > 0.1) {
      av(
        'excitacao_mono_distante',
        'A excitação de ' + nf(Vexc) + ' V pede tão poucas espiras neste ferro que, com espiras inteiras, ela fica em cerca de ' + nf(tensaoExcitacaoReal) +
          ' V. Para chegar mais perto, use menos bobinas na excitação: em “Grupos e bobinas por grupo”, escolha mais bobinas no principal. Ou confira a tensão informada.',
      );
    }
  }
  if (GER && excitacaoTri) {
    excitacaoTri.tensaoReal = Math.sqrt(3) * 4.44 * frequencia * phiR * kw * excitacaoTri.espiras * lay.bobinas.filter((c) => c.fase === 0).length;
    if (Math.abs(excitacaoTri.tensaoReal / excitacaoTri.tensao - 1) > 0.1) {
      av(
        'excitacao_tri_distante',
        'A excitação de ' + nf(excitacaoTri.tensao) + ' V pede tão poucas espiras neste ferro que, com espiras inteiras, ela fica em cerca de ' + nf(excitacaoTri.tensaoReal) +
          ' V. Confira a tensão informada ou use o enrolamento de excitação do original.',
      );
    }
  }
  const Bt = bt > 0 ? (BgR * tsm) / (bt * KFE) : null;
  const By = hy > 0 ? phiR / (2 * (hy / 1000) * L * KFE) : null;

  /* ---------- corrente, potência e fio ---------- */
  const k3 = mono ? 1 : Math.sqrt(3);
  const lig = mono ? null : (I.ligacao as Ligacao);
  const paraLinha = (x: number): number => (mono ? x : lig === 'D' ? x * Math.sqrt(3) : x);
  const paraFase = (x: number): number => (mono ? x : lig === 'D' ? x / Math.sqrt(3) : x);
  const estimarKW = (i: number): number => {
    let e = { eta: 0.75, pf: 0.75 };
    let k = 0;
    for (let j = 0; j < 3; j++) {
      k = (k3 * I.tensao * i * e.eta * e.pf) / 1000;
      e = rendimentoFp(k, mono);
    }
    return k;
  };
  let IL: number | null = null;
  let kW: number | null = null;
  let basis: BaseCorrente | null = null;
  const Su = ranhuraUtil(medidasRanhura, As);
  const occT = limiteOcupacao(num(I.ocupacao) > 0 ? (I.ocupacao as number) : 0.7);
  if (Su && excitacaoTri) Su.util *= 0.85;
  const sn = referencia && referencia.snap;
  const auxFab: Fio | null =
    mono && sn && sn.r.A
      ? fioDoAcervo(sn.r.A) || fioParaSecao(areaFiosAcervo(sn.r.A), fiosEmMaoAcervo(sn.r.A), null, 0)
      : null;
  const sq = (w: Fio): number => w.areaIsolada || w.fios * dIso(w.diametro) * dIso(w.diametro);
  const auxOf = (w: Fio): Fio => auxFab || refs.fioPerto('a', w.area * (areaAux as number)) || escolherFio(w.area * (areaAux as number));
  const occ1 = (w: Fio | null): number | null => {
    if (!Su || !w) return null;
    if (!mono) return (condSlot * sq(w)) / Su.util;
    const wa = auxOf(w);
    let mx = 0;
    for (let s = 0; s < Z; s++) mx = Math.max(mx, (mT[s] * sq(w) + aT[s] * sq(wa)) / Su.util);
    return mx;
  };
  /* fio recomendado: o que enche a ranhura como um enrolamento de fábrica (alvo de 74 % de ocupação), na
     combinação de fios que as fábricas mais usam; com motor de mesmo núcleo no acervo, o alvo passa a ser o
     cobre que ele leva de fábrica. A potência informada confere, não escolhe. */
  const cls = mono ? 'm' : 't';
  const dens = num(I.densidade) > 0 ? (I.densidade as number) : 5.5;
  const Jn = dens === 5.5 ? (mono ? 8 : 6) : dens;
  let rec: Fio | null = null;
  let recPor = '';
  if (Su) {
    const rm = mono && referencia ? referencia.lista[0] : null;
    if (sn) {
      const At = mono ? areaFiosAcervo(sn.r.P) : sn.r.cu / condSlot;
      const x = fioDoAcervo(sn.r.P);
      if (x && Math.abs(Math.log(x.area / At)) < 0.03) {
        rec = x;
        recPor = 'fab';
      } else {
        rec = fioParaSecao(At, fiosEmMaoAcervo(sn.r.P), null, 0);
        if (rec) {
          rec.alternativas = [];
          recPor = 'fabEq';
        }
      }
      if (rec && (occ1(rec) as number) > 0.88) {
        rec = null;
        recPor = '';
      }
    } else if (rm) {
      rec = refs.escolherFio(cls, occ1, Math.min(0.78, Math.max(0.6, rm.r.iso / Su.util)), 0.045, 0.79);
      if (rec) recPor = 'nucleo';
    }
    if (!rec) {
      const fp = refs.opcoes.parametrosFio || [0.74, 0.07, 0.78];
      rec = refs.escolherFio(cls, occ1, fp[0], fp[1], fp[2]) || refs.escolherFio(cls, occ1, 0.74, 0.07, 0.8);
      if (rec) recPor = 'ranhura';
    }
  }
  const fit = rec;
  const Ipl = num(I.corrente);
  const kva = num(I.potenciaKVA);
  const PkW = num(I.potenciaKW);
  if (Ipl > 0) {
    IL = Ipl;
    basis = 'placa';
    kW = PkW > 0 ? PkW : estimarKW(IL);
  } else if (kva > 0) {
    IL = (kva * 1000) / (k3 * I.tensao);
    kW = kva * (mono ? 1 : 0.8);
    basis = 'potencia';
  } else if (PkW > 0) {
    kW = PkW;
    const e = GER ? { eta: 1, pf: mono ? 1 : 0.8 } : rendimentoFp(kW, mono);
    IL = (kW * 1000) / (k3 * I.tensao * e.eta * e.pf);
    basis = 'potencia';
  } else if (Su) {
    if (rec) basis = 'ranhura';
    else {
      av(
        'fio_nao_cabe_ranhura',
        'Nem o fio mais fino cabe: são ' + nf(condSlot) + ' condutores por ranhura para ' + nf(Su.util) + ' mm² de espaço útil. Confira as medidas da ranhura.',
      );
    }
  }
  let wire: Fio | null = null;
  let need: number | undefined;
  if (rec) {
    wire = rec;
    if (basis !== 'ranhura' && IL != null) need = paraFase(IL) / a / Jn;
  } else if (basis && basis !== 'ranhura') {
    need = paraFase(IL as number) / a / Jn;
    wire = escolherFio(need);
  }
  const fioAuto = wire;
  let wsel = false;
  const awgManual = num(I.awgManual);
  if (wire && awgManual >= AWG_MIN && awgManual <= AWG_MAX && (wire.misto || awgManual !== wire.awg || (num(I.fiosManual) > 0 && I.fiosManual !== wire.fios))) {
    const w = fioAwg(awgManual) as NonNullable<ReturnType<typeof fioAwg>>;
    const k = num(I.fiosManual) > 0 ? (I.fiosManual as number) : wire.fios;
    wire = { fios: k, awg: w.awg, diametro: w.diametro, area: k * w.area, alternativas: [] };
    wsel = true;
  }
  if (basis === 'ranhura') {
    IL = paraLinha(Jn * (wire as Fio).area * a);
    kW = estimarKW(IL);
  }
  let If: number | undefined;
  let Ip: number | undefined;
  let J: number | undefined;
  let ocupacao: number | null | undefined;
  let enchimento: number | null | undefined;
  let fioAux: Fio | null | undefined;
  if (IL != null) {
    const w = wire as Fio;
    Ip = paraFase(IL) / a;
    If = paraFase(IL);
    J = Ip / w.area;
    if (Su) {
      ocupacao = occ1(w);
      enchimento = (condSlot * w.area) / As;
      const occ = ocupacao as number;
      const oc = nf(occ * 100) + ' %';
      if (occ > 0.8) {
        av(
          'ocupacao_nao_cabe',
          wsel
            ? 'O ' + textoFio(w) + ' que você escolheu ocuparia ' + oc + ' da ranhura: não cabe. Escolha um fio mais fino.'
            : recPor === 'fab'
              ? 'O ' + textoFio(w) + ' é o fio de fábrica deste núcleo, mas na ranhura que você mediu ele ocuparia ' + oc + '. Confira as medidas da ranhura.'
              : 'O fio calculado ocuparia ' + oc + ' da ranhura: não cabe. Confira as medidas da ranhura.',
        );
      } else if (occ > 0.78) {
        av('ranhura_apertada', 'Ranhura apertada: ' + oc + ' ocupada. Dá para colocar, mas exige capricho e isolante fino.');
      } else if (occ < 0.55 && !wsel && w.fios === 6 && w.awg === 17) {
        av(
          'ranhura_folgada',
          'Mesmo com 6 fios AWG 17 em mão a ranhura fica só ' + oc + ' ocupada. Para aproveitar o núcleo, use mais ramos em paralelo, ou confira as medidas da ranhura.',
        );
      }
      if (basis !== 'ranhura' && J > (mono ? 16 : 10)) {
        av(
          'densidade_muito_alta',
          wsel
            ? 'Com o ' + textoFio(w) + ' a densidade de corrente vai a ' + nf(J, 1) + ' A/mm², acima do usual: o motor trabalha quente na potência informada.'
            : 'Pela potência informada, o fio que cabe nesta ranhura trabalharia a ' + nf(J, 1) +
              ' A/mm², acima do usual. O núcleo parece pequeno para essa potência, ou a ranhura foi medida menor do que é. Apague a potência para ver quanto este núcleo entrega.',
        );
      } else if (basis !== 'ranhura' && !wsel && J < (mono ? 3.5 : 2.5)) {
        av(
          'densidade_muito_baixa',
          'Pela potência informada sobra cobre: o fio que enche a ranhura trabalharia a só ' + nf(J, 1) +
            ' A/mm². O núcleo parece ser de um motor mais forte, ou a ranhura foi medida maior do que é.',
        );
      }
    }
    if (isoPE > 0 && w.diametro < 0.4) {
      av(
        'capa_fio_fino',
        'Com capa de ' + nf(isoPE, 2) + ' mm de cada lado, o fio que cabe nesta ranhura ficou fino demais (' + nf(w.diametro, 2) +
          ' mm de cobre). Confira a espessura da capa e as medidas da ranhura. Se este motor usava fio esmaltado (motor a óleo ou encapsulado), desmarque a opção de capa plástica.',
      );
    }
    if (w.muitoGrosso) {
      av('fio_muito_grosso', 'A seção de cobre pedida passa de 6 fios AWG 6 em mão. Divida o enrolamento em ramos em paralelo ou confira a potência informada.');
    }
    if (w.muitoFino) {
      av('fio_muito_fino', 'O fio saiu mais fino que AWG 40: frágil demais para enrolar à mão. Uma tensão de fase menor (triângulo, ou ramos em paralelo) engrossa o fio.');
    }
    if (mono) fioAux = auxOf(w);
  }
  if (Bt != null && Bt > 1.8) {
    av('dente_saturado', 'Dente saturado (' + nf(Bt, 2) + ' T). A corrente a vazio vai subir muito: reduza a indução ou confira a largura do dente.');
  }
  if (By != null && By > 1.65) {
    av('coroa_saturada', 'Coroa saturada (' + nf(By, 2) + ' T). Reduza a indução ou confira a altura da coroa.');
  }

  // O passo digitado só entra na camada dupla do trifásico; nos outros esquemas os passos saem do próprio enrolamento (QA D-014).
  if (num(I.passo) > 0 && tipo !== 'dupla') {
    av(
      'passo_ignorado',
      'O passo ' + I.passo + ' que você digitou só vale na camada dupla. Neste enrolamento os passos saem do próprio esquema; para escolher o passo, troque para camada dupla na aba Montagem.',
    );
  }

  const R: ResultadoNucleo = {
    ok: true,
    origem: 'nucleo',
    mono,
    tipo,
    ramos: a,
    Z,
    polos: p2,
    avisos,
    fonteInducao: force ? 'original' : src,
    fonteInducaoBruta: src0,
    inducaoBruta: BgRaw,
    ajusteN: calN,
    ajusteK: calK,
    comparacao: cmp,
    forcado: !!force,
    queriaOriginal: !!I.usarOriginal,
    kw: kwU,
    bobinas: coils,
    grupos: groups,
    passoY: yv,
    Vf,
    tensao: I.tensao,
    ligacao: lig,
    frequencia,
    bivolt: mono && !!I.bivolt,
    partida: I.partida,
    pontas: pontasR,
    p9d,
    rede: I.rede,
    saida: I.saida,
    N: Nreal,
    condRanhura: condSlot,
    Bg: BgR,
    fluxo: phiR,
    Bt,
    By,
    areaRanhura: As,
    ranhuraUtil: Su,
    ocupacao: ocupacao == null ? null : ocupacao,
    enchimento: enchimento == null ? null : enchimento,
    fio: IL != null ? (wire as Fio) : null,
    fioAux: fioAux == null ? undefined : fioAux,
    espirasBobina: nc,
    estimativa,
    estimativaBruta,
    ocupacaoAlvo: occT,
    fioAuto,
    origemFio: recPor,
    fioManual: wsel,
    fioRecomendado: fit,
    capaPE: isoPE,
    maquina: I.maquina,
    capacitor: I.capacitor || '',
    base: basis,
  };
  if (IL != null) {
    R.IL = IL;
    R.If = If;
    R.Ip = Ip;
    R.kW = kW;
    R.J = J;
  }
  if (need !== undefined) R.secaoNecessaria = need;
  if (referencia) R.referencia = referencia;
  if (mono) {
    R.principal = principal;
    R.auxiliar = auxiliar;
    R.nm = nmR;
    R.na = naR;
    R.modoAux = modoAux;
    R.iguais = iguais;
    R.imbricado = imbricado;
    R.ts = lay.ts;
    R.deslocamento = lay.deslocamento;
    R.graus = lay.graus;
    R.kwAux = kwa;
    R.espirasAux = espirasAux;
    R.areaAux = areaAux;
    if (GER) {
      R.espirasPorVoltAux = espirasPorVoltAux;
      R.excitacaoPendente = excitacaoPendente;
      R.tensaoExcitacaoReal = tensaoExcitacaoReal;
    }
  } else if (GER) {
    R.espirasPorVolt = espirasPorVolt;
    if (excitacaoTri) R.excitacaoTri = excitacaoTri;
  }
  if (Vexc > 0 || GER) R.tensaoExcitacao = Vexc;
  return R;
}

/** Ramos em paralelo testados quando o trifásico não fixa o número (HTML:850). */
const RAMOS_TESTADOS = [1, 2, 3, 4, 5, 6, 8, 10, 12];

export interface OpcoesNucleo {
  /** Acervo de referência; sem ele o cálculo segue só pela física. */
  referencias?: Referencias;
}

/**
 * Calcula o enrolamento pelo núcleo. No trifásico com `ramos` = 0 (e ligações de 6 pontas ou 3 pontas)
 * escolhe o menor número de ramos em paralelo que deixa o fio em até 4 fios AWG 17 em mão.
 * Nunca lança exceção por dado ruim.
 */
export function calcularNucleo(I: EntradaNucleo, opcoes: OpcoesNucleo = {}): ResultadoNucleo | ErroCalculo {
  const refs = opcoes.referencias || Referencias.vazias();
  if (I.tipo !== 'tri' || (I.ramos as number) > 0 || I.pontas === 12 || I.pontas === 9 || I.pontas === 90) return calcularNucleo0(I, refs);
  // a escolha não depende do fio que o técnico trocou à mão
  const J: EntradaNucleo = I.awgManual ? { ...I, awgManual: 0, fiosManual: 0 } : I;
  type Cand = { R: ResultadoNucleo; good: boolean; k: number };
  const ok: Cand[] = [];
  const maxFios = refs.opcoes.maxFios || 4;
  for (let i = 0; i < RAMOS_TESTADOS.length; i++) {
    const a = RAMOS_TESTADOS[i];
    const R = calcularNucleo0({ ...J, ramos: a }, refs);
    if (!R.ok) {
      if (a === 1) return R;
      continue;
    }
    if (R.ramos !== a) continue;
    const w = R.fioAuto;
    ok.push({ R, good: !w || (w.fios <= maxFios && w.awg >= 17 && !w.muitoGrosso && !w.muitoFino), k: w ? w.fios + (w.muitoGrosso ? 9 : 0) : 0 });
  }
  let pick: Cand | undefined = ok.find((o) => o.good && o.R.espirasBobina >= 6) || ok.find((o) => o.good);
  if (!pick) {
    let melhor = ok[0];
    ok.forEach((o) => {
      if (o.k < melhor.k) melhor = o;
    });
    pick = melhor;
  }
  // sem potência o fio sai pela ranhura: fica a ligação que põe mais cobre nela (a menor, se der quase no mesmo)
  if (ok[0].R.ranhuraUtil) {
    const f = ok.filter((o) => o.R.ocupacao != null);
    const l = [f.filter((o) => o.good && o.R.espirasBobina >= 6), f.filter((o) => o.good), f].find((x) => x.length);
    const l0 = l && l.find((o) => (o.R.ocupacao as number) >= 0.66);
    if (l) {
      let esc: Cand = l0 || l[0];
      if (!l0) {
        l.forEach((o) => {
          if ((o.R.ocupacao as number) > (esc.R.ocupacao as number) + 0.03) esc = o;
        });
      }
      pick = esc;
    }
  }
  const ex = ok.find((o) => o.R.referencia && o.R.referencia.exato);
  if (ex) pick = ex;
  const escolhido = pick as Cand;
  const R = I.awgManual ? calcularNucleo0({ ...I, ramos: escolhido.R.ramos }, refs) : escolhido.R;
  if (R.ok) R.ramosAutomaticos = true;
  return R;
}
