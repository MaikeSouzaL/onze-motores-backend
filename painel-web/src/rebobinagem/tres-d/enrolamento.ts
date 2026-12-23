/**
 * Enrolamento do estator em 3D: bobinas (lados na ranhura e cabeças), pontes entre grupos,
 * cabos de saída numerados e, no monofásico, capacitores e chave centrífuga.
 * Porte de `w3Draw` (HTML:2708-2802) e do `grupoInfo` calculado em `circSVG` (HTML:1160).
 *
 * Nomes do protótipo -> biblioteca: coil.ph -> fase; sign -> sinal; span -> passo; grp -> grupo;
 * a/b iguais; group.ph -> fase; group.coils -> bobinas; R.p2 -> polos; R.type -> tipo;
 * R.maq -> maquina; R.lig -> ligacao.
 *
 * Divergências deliberadas do protótipo:
 * - O que depende da câmera ou da tela (espessura em px, foco/transparência por fase ou grupo,
 *   halos, transparência do ferro, curva dos fios do capacitor, posição das etiquetas) fica para a
 *   UI. O modelo traz `largura` no mundo + limites em px, e cada primitiva leva `fase`, `grupo`
 *   (e `grupoB` nas pontes) para a UI aplicar o foco do protótipo (`lvl`).
 * - Os fios dos capacitores são polilinhas de 2 pontos com papel `fio-curvo` (a UI desenha a
 *   barriga de 14 px do protótipo).
 * - Os textos de legenda dos capacitores/chave são `rotulos` com tipo `capacitor`/`chave`.
 */
import { ConjuntoCapacitores, conjuntoCapacitores } from '../capacitor';
import { espirasDeSombra } from '../geometria/sombra';
import { ligacaoGrupos, etiquetaPonta, polosSalientes, RECUO_SALIENTE, semAuxiliar } from '../ligacao';
import { Bobina, EnrolamentoDesenho } from '../tipos';
import { DOIS_PI } from '../util';
import { ConstrutorModelo, polar } from './construtor';
import { adicionarFerro, geometriaEstator, LUZ_ESTATOR, MedidasEstator3D } from './estator';
import { EstiloPrimitiva, Modelo3D, Vec3 } from './tipos';

/** Medidas do ferro que o técnico tem (0/ausente = usar proporção comum, como na ficha anotada). */
export interface FerroEntrada {
  diametro?: number;
  pacote?: number;
  ranhuraAltura?: number;
  ranhuraBoca?: number;
  ranhuraFundo?: number;
  alturaCoroa?: number;
  larguraDente?: number;
}

/** Parte do enrolamento resolvido que o 3D usa. */
export type EntradaEnrolamento3D = Pick<
  EnrolamentoDesenho,
  'mono' | 'tipo' | 'Z' | 'polos' | 'bobinas' | 'grupos' | 'ramos' | 'ligacao' | 'bivolt' | 'pontas' | 'p9d' | 'partida' | 'tensao' | 'capacitor' | 'maquina' | 'especial'
>;

/** Informação de um grupo: bobinas em ordem de cabeça, ranhura de entrada (eA) e de saída (sB). */
export interface InfoGrupo {
  /** Índices de `bobinas` ordenados por passo decrescente e depois ranhura de saída (`ord`). */
  ordem: number[];
  /** Ranhura de saída da primeira bobina da ordem ("entrada" do grupo, `eA`). */
  eA: number;
  /** Ranhura de chegada da última bobina da ordem (`sB`). */
  sB: number;
}

/**
 * `grupoInfo` do protótipo (`g.ord`, `g.eA`, `g.sB`, calculado em `circSVG`): índices das bobinas
 * de cada grupo ordenados por `passo` decrescente e depois `a`; `eA` = `a` da primeira, `sB` = `b`
 * da última. Grupo sem bobina vale null.
 */
export function informacaoDosGrupos(R: Pick<EnrolamentoDesenho, 'bobinas' | 'grupos'>): Array<InfoGrupo | null> {
  return R.grupos.map((g) => {
    if (!g.bobinas.length) return null;
    const ord = g.bobinas.slice().sort((x, y) => R.bobinas[y].passo - R.bobinas[x].passo || R.bobinas[x].a - R.bobinas[y].a);
    return { ordem: ord, eA: R.bobinas[ord[0]].a, sB: R.bobinas[ord[ord.length - 1]].b };
  });
}

/** Medidas do ferro com as proporções de reserva do protótipo (HTML:2712). */
export function medidasFerroEnrolamento(Z: number, I: FerroEntrada): MedidasEstator3D {
  const TP = DOIS_PI;
  const p = (x: number | undefined): number => (x !== undefined && isFinite(x) && x > 0 ? x : 0);
  const D = p(I.diametro) > 0 ? p(I.diametro) : Math.max(60, Z * 2.8);
  const L = p(I.pacote) > 0 ? p(I.pacote) : D * 0.9;
  const sh = p(I.ranhuraAltura) > 0 ? p(I.ranhuraAltura) : D * 0.17;
  const st0 = ((Math.PI * D) / Z) * 0.5;
  const st = p(I.ranhuraBoca) > 0 ? p(I.ranhuraBoca) : st0;
  const sb = p(I.ranhuraFundo) > 0 ? p(I.ranhuraFundo) : st + ((TP * sh) / Z) * 0.8;
  const hy = p(I.alturaCoroa) > 0 ? p(I.alturaCoroa) : D * 0.15;
  const bt = p(I.larguraDente) > 0 ? p(I.larguraDente) : st0;
  return {
    ranhuras: Z,
    diametro: D,
    pacote: L,
    larguraDente: bt,
    alturaCoroa: hy,
    ranhuraAltura: sh,
    ranhuraBoca: Math.min(st, (TP * (D / 2 + sh * 0.15)) / Z * 0.86),
    ranhuraFundo: Math.min(sb, (TP * (D / 2 + sh)) / Z * 0.88),
  };
}

/** Estilo da fase: U/V/W no trifásico, principal/auxiliar no monofásico. */
export function estiloDaFase(mono: boolean, fase: number): EstiloPrimitiva {
  if (mono) return fase ? 'aux' : 'principal';
  return fase === 1 ? 'fase2' : fase === 2 ? 'fase3' : 'fase1';
}

const arco = (dl: number): number => {
  while (dl > Math.PI) dl -= DOIS_PI;
  while (dl < -Math.PI) dl += DOIS_PI;
  return dl;
};

/**
 * Constrói o modelo 3D do enrolamento (ferro + bobinas + pontes + cabos + capacitores/chave).
 *
 * - Câmera padrão: distância 5 × limite, escala `0,43·min(W, 1,1·H)/limite`, centro deslocado
 *   (`centro.z`) para o motor ficar enquadrado com os cabos.
 * - `meta`: `raioInterno`, `raioExterno`, `comprimento`, `zCabos`, `diametro`.
 * - Rótulos `tipo: 'cabo'`: número do cabo na ponta de cada ligação (`fase`, `grupo`).
 */
export function construirEnrolamento3D(R: EntradaEnrolamento3D, ferro: FerroEntrada = {}): Modelo3D {
  const Z = R.Z;
  const pp = DOIS_PI / Z;
  const p2 = R.polos || 2;
  const v = medidasFerroEnrolamento(Z, ferro);
  const D = v.diametro;
  const L = v.pacote;
  const sh = v.ranhuraAltura;
  const hy = v.alturaCoroa;
  const G = geometriaEstator(v, Math.PI / 2 - pp / 2);
  const Ri = G.raioInterno;
  const Ro = G.raioExterno;
  const hl = L / 2;
  const ts = Z / p2;
  const tmm = (Math.PI * (D + sh)) / p2;
  const eOf = (sp: number): number => Math.min(D * 0.5, tmm * (0.13 + (0.25 * sp) / ts));
  let eMax = 0;
  R.bobinas.forEach((c) => {
    eMax = Math.max(eMax, eOf(c.passo));
  });
  const zt = hl + eMax + D * 0.05;
  const dz = D * 0.04;
  const nph = R.mono ? 2 : 3;
  const zLead = zt + nph * dz + D * 0.2;
  const CAPS: ConjuntoCapacitores | null = conjuntoCapacitores(R);
  const ehChave = !!R.mono && !semAuxiliar(R) && R.maquina !== 'ger' && /^(cp|fd|c2)$/.test(R.partida || '');
  const capR = (CAPS && CAPS.latas.length) || ehChave ? Ro + D * 0.21 : 0;
  const bound = Math.hypot(Math.max(Ro * 1.02, capR), zLead * 0.86);
  const zc = (zLead - hl) * 0.3;

  const th = (i: number): number => Math.PI / 2 - ((i % Z) + 0.5) * pp;
  const rSide = (c: Bobina, b: number): number => Ri + sh * (R.mono ? (c.fase ? 0.36 : 0.68) : R.tipo === 'dupla' ? (b ? 0.36 : 0.7) : 0.55);

  const B = new ConstrutorModelo();
  adicionarFerro(B, G, L, 0.8);
  const estilo = (ph: number): EstiloPrimitiva => estiloDaFase(R.mono, ph);
  // largura do traço: min(dente, fundo) × 0,42 no mundo, entre 1,6 e 5,5 px (cresce com √zoom)
  const larguraMundo = Math.min(v.ranhuraBoca, v.ranhuraFundo) * 0.42;
  const optCobre = (ph: number, gi: number, bi: number, camada: number): Parameters<ConstrutorModelo['linha']>[3] => ({
    camada, fase: ph, grupo: gi, bobina: bi, trecho: 4, largura: larguraMundo, larguraMin: 1.6, larguraMax: 5.5, larguraZoom: true,
  });
  // ponte/cabo: 0,55 da largura, entre 1,3 e 3,025 px
  const optPonte = (ph: number, gi: number, gj: number): Parameters<ConstrutorModelo['linha']>[3] => ({
    camada: 4, fase: ph, grupo: gi, grupoB: gj, trecho: 4, largura: larguraMundo * 0.55, larguraMin: 1.3, larguraMax: 3.025, larguraZoom: true,
  });

  // Polos salientes: cada lado encosta no próprio polo (o vão leva os lados de duas bobinas).
  const recuo = polosSalientes(R) ? RECUO_SALIENTE * pp : 0;
  R.bobinas.forEach((c, bi) => {
    const ta = th(c.a) - recuo;
    const tb = th(c.a) - c.passo * pp + recuo;
    const ra = rSide(c, 0);
    const rb = rSide(c, 1);
    const e = eOf(c.passo) * (R.mono && c.fase ? 1.08 : 1);
    const fl = sh * 0.3;
    const n = Math.max(8, Math.min(18, Math.round((c.passo * pp) / (Math.PI / 30))));
    const est = estilo(c.fase);
    B.linha(est, 'lado-ranhura', [polar(ra, ta, -hl), polar(ra, ta, hl)], optCobre(c.fase, c.grupo, bi, 0));
    B.linha(est, 'lado-ranhura', [polar(rb, tb, -hl), polar(rb, tb, hl)], optCobre(c.fase, c.grupo, bi, 0));
    [1, -1].forEach((sg) => {
      const P: Array<[number, number, number]> = [];
      for (let k = 0; k <= n; k++) {
        const u = k / n;
        const s1 = Math.sin(Math.PI * u);
        P.push(polar(ra + (rb - ra) * u + fl * s1, ta + (tb - ta) * u, sg * (hl + e * Math.pow(s1, 0.55))));
      }
      B.linha(est, sg > 0 ? 'cabeca-frente' : 'cabeca-tras', P, optCobre(c.fase, c.grupo, bi, sg > 0 ? 4 : 0));
    });
  });

  // polo sombreado: o anel de cobre em curto de cada polo, na boca das ranhuras
  espirasDeSombra(R).forEach((e) => {
    const r = Ri + sh * 0.3;
    const [t1, t2] = [e.ini, e.fim].map((i) => Math.PI / 2 - (i + 0.5) * pp);
    const zf = hl + D * 0.03;
    const n = Math.max(4, Math.ceil(Math.abs(t2 - t1) / (Math.PI / 30)));
    const ponta = (sg: number): Array<[number, number, number]> => Array.from({ length: n + 1 }, (_, k) => polar(r, t1 + ((t2 - t1) * k) / n, sg * zf));
    const opt = (camada: number): Parameters<ConstrutorModelo['linha']>[3] => ({ ...optCobre(1, e.grupo, -1, camada), largura: larguraMundo * 1.5 });
    [t1, t2].forEach((t) => B.linha(estilo(1), 'lado-ranhura', [polar(r, t, -zf), polar(r, t, zf)], opt(0)));
    B.linha(estilo(1), 'cabeca-frente', ponta(1), opt(4));
    B.linha(estilo(1), 'cabeca-tras', ponta(-1), opt(0));
  });

  // pontes entre grupos e cabos de saída, no lado da frente
  const info = informacaoDosGrupos(R);
  const rj = Ri + sh * 0.5;
  const folga = recuo ? -recuo : pp * 0.3;
  const endT = (g: InfoGrupo, isE: boolean): number => (isE ? th(g.eA) + folga : th(g.sB) - folga);
  const base = (g: InfoGrupo, isE: boolean): [number, number, number] => {
    const c = R.bobinas[isE ? g.ordem[0] : g.ordem[g.ordem.length - 1]];
    return polar(rSide(c, isE ? 0 : 1), isE ? th(g.eA) - recuo : th(g.sB) + recuo, hl);
  };
  const leads: Array<{ p: [number, number, number]; n: string | number; ph: number; gi: number }> = [];
  ligacaoGrupos(R).forEach((brs, ph) =>
    brs.forEach((br) =>
      br.passos.forEach((s, k) => {
        const gr = info[s.grupo];
        if (!gr) return;
        const zj = zt + ph * dz;
        const tin = endT(gr, s.entra);
        const tout = endT(gr, !s.entra);
        const lead = (t: number, isE: boolean, nCabo: number | string): void => {
          const tip = polar(Ri + sh + hy * 0.55, t, zLead);
          B.linha(estilo(ph), 'cabo', [base(gr, isE), polar(rj, t, zj), tip], optPonte(ph, s.grupo, -1));
          leads.push({ p: tip, n: nCabo, ph, gi: s.grupo });
        };
        if (k === 0) lead(tin, s.entra, etiquetaPonta(br.inicio));
        if (k === br.passos.length - 1) lead(tout, !s.entra, etiquetaPonta(br.fim));
        else {
          const nx = br.passos[k + 1];
          const g2 = info[nx.grupo];
          if (!g2) return;
          const t2 = endT(g2, nx.entra);
          const dl = arco(t2 - tout);
          const n = Math.max(2, Math.ceil(Math.abs(dl) / (Math.PI / 24)));
          const P: Array<[number, number, number]> = [base(gr, !s.entra)];
          for (let q = 0; q <= n; q++) P.push(polar(rj, tout + (dl * q) / n, zj));
          P.push(base(g2, nx.entra));
          B.linha(estilo(ph), 'ponte', P, optPonte(ph, s.grupo, nx.grupo));
        }
      }),
    ),
  );
  leads.forEach((l) => B.rotulo({ x: l.p[0], y: l.p[1], z: l.p[2], texto: String(l.n), tipo: 'cabo', fase: l.ph, grupo: l.gi }));

  // chave centrífuga e capacitores, presos por fora da carcaça, do lado do cabo de entrada do auxiliar
  const latas = CAPS ? CAPS.latas : [];
  if ((latas.length || ehChave) && leads.length) {
    acessoriosMonofasico(B, { D, hl, Ro, zt, latas, ehChave, CAPS, leads, larguraMundo });
  }

  return B.construir({
    limite: bound,
    centro: [0, 0, zc],
    luzDirecao: LUZ_ESTATOR,
    distanciaPadrao: 5,
    enquadramento: { tipo: 'esfera', fator: 0.43, fatorAltura: 1.1, deslocY: 0.02, deslocYAteZoom: Infinity },
    meta: { raioInterno: Ri, raioExterno: Ro, comprimento: L, zCabos: zLead, diametro: D, ranhuras: Z },
  });
}

interface ParamAcessorios {
  D: number;
  hl: number;
  Ro: number;
  zt: number;
  latas: Array<{ k: 'p' | 'r' }>;
  ehChave: boolean;
  CAPS: ConjuntoCapacitores | null;
  leads: Array<{ p: [number, number, number]; n: string | number; ph: number; gi: number }>;
  larguraMundo: number;
}

/** Capacitores (latas), chave centrífuga e fios entre eles. */
function acessoriosMonofasico(B: ConstrutorModelo, a: ParamAcessorios): void {
  const { D, hl, Ro, zt, latas, ehChave, CAPS, leads } = a;
  const TP = DOIS_PI;
  const auxL = leads.filter((l) => l.ph === 1);
  const l0 = auxL.find((l) => String(l.n) === '5') || auxL[0] || leads[0];
  const t0 = Math.atan2(l0.p[1], l0.p[0]);
  const rc = D * 0.09;
  const lc = D * 0.34;
  const rr = Ro + rc * 1.15;
  const z0 = hl - lc * 0.3;
  const dt = (2.5 * rc) / rr;
  const NF = 18;
  const off = (k: number): number => (k - (latas.length - 1) / 2) * dt;
  const tops: Array<[number, number, number]> = [];
  const camada = 5;
  latas.forEach((cn, k) => {
    const t = t0 + off(k);
    const cxx = rr * Math.cos(t);
    const cyy2 = rr * Math.sin(t);
    const est: EstiloPrimitiva = cn.k === 'p' ? 'capacitor-partida' : 'capacitor-permanente';
    for (let j = 0; j < NF; j++) {
      const a0 = (j * TP) / NF;
      const a1 = ((j + 1) * TP) / NF;
      const am = (a0 + a1) / 2;
      B.face(
        est,
        'corpo',
        [
          [cxx + rc * Math.cos(a0), cyy2 + rc * Math.sin(a0), z0],
          [cxx + rc * Math.cos(a1), cyy2 + rc * Math.sin(a1), z0],
          [cxx + rc * Math.cos(a1), cyy2 + rc * Math.sin(a1), z0 + lc],
          [cxx + rc * Math.cos(a0), cyy2 + rc * Math.sin(a0), z0 + lc],
        ],
        [Math.cos(am), Math.sin(am), 0],
        { camada, referencia: [cxx + rc * Math.cos(am), cyy2 + rc * Math.sin(am), z0 + lc / 2] },
      );
    }
    const top: Array<[number, number, number]> = [];
    for (let j = 0; j < NF; j++) {
      const ang = (j * TP) / NF;
      top.push([cxx + rc * Math.cos(ang), cyy2 + rc * Math.sin(ang), z0 + lc]);
    }
    B.face(est, 'tampa', top, [0, 0, 1], { camada, viesZ: 0.001, referencia: [cxx, cyy2, z0 + lc] });
    tops.push([cxx, cyy2, z0 + lc]);
  });
  let swP: [number, number, number] | null = null;
  const caixa = (cx0: number, cy0: number, zc0: number, ux: number, uy: number, hr: number, ht: number, hz: number, est: EstiloPrimitiva): void => {
    const vx = -uy;
    const vy = ux;
    const Pt = (a1: number, b1: number, c1: number): [number, number, number] => [cx0 + ux * a1 + vx * b1, cy0 + uy * a1 + vy * b1, zc0 + c1];
    const C8 = [Pt(-hr, -ht, -hz), Pt(hr, -ht, -hz), Pt(hr, ht, -hz), Pt(-hr, ht, -hz), Pt(-hr, -ht, hz), Pt(hr, -ht, hz), Pt(hr, ht, hz), Pt(-hr, ht, hz)];
    const F: Array<[number, number, number, number, Vec3]> = [
      [0, 1, 2, 3, [0, 0, -1]],
      [4, 7, 6, 5, [0, 0, 1]],
      [1, 5, 6, 2, [ux, uy, 0]],
      [0, 3, 7, 4, [-ux, -uy, 0]],
      [0, 4, 5, 1, [-vx, -vy, 0]],
      [3, 2, 6, 7, [vx, vy, 0]],
    ];
    F.forEach((f) => B.face(est, 'corpo', [C8[f[0]], C8[f[1]], C8[f[2]], C8[f[3]]], f[4], { camada }));
  };
  if (ehChave) {
    const zs = zt + D * 0.07;
    const rsh = D * 0.085;
    const rd = D * 0.23;
    const th2 = D * 0.028;
    const NS = 16;
    const cil = (r: number, z1: number, z2: number): void => {
      for (let j = 0; j < NS; j++) {
        const a0 = (j * TP) / NS;
        const a1 = ((j + 1) * TP) / NS;
        const am = (a0 + a1) / 2;
        B.face(
          'chave-aco',
          'corpo',
          [
            [r * Math.cos(a0), r * Math.sin(a0), z1],
            [r * Math.cos(a1), r * Math.sin(a1), z1],
            [r * Math.cos(a1), r * Math.sin(a1), z2],
            [r * Math.cos(a0), r * Math.sin(a0), z2],
          ],
          [Math.cos(am), Math.sin(am), 0],
          { camada, referencia: [r * Math.cos(am), r * Math.sin(am), (z1 + z2) / 2] },
        );
      }
      const P: Array<[number, number, number]> = [];
      for (let j = 0; j < NS; j++) {
        const ang = (j * TP) / NS;
        P.push([r * Math.cos(ang), r * Math.sin(ang), z2]);
      }
      B.face('chave-aco', 'tampa', P, [0, 0, 1], { camada, viesZ: 0.001, referencia: [0, 0, z2] });
    };
    cil(rsh, hl, zs + D * 0.15);
    cil(rd, zs - th2, zs);
    [0, Math.PI].forEach((ang0) => {
      const ang = t0 + Math.PI / 2 + ang0;
      caixa(rd * 0.7 * Math.cos(ang), rd * 0.7 * Math.sin(ang), zs - th2 * 1.9, Math.cos(ang), Math.sin(ang), D * 0.035, D * 0.055, th2 * 0.8, 'chave-contrapeso');
    });
    const ux = Math.cos(t0);
    const uy = Math.sin(t0);
    const rp = rd * 0.98;
    caixa(rp * ux, rp * uy, zs + D * 0.024, ux, uy, D * 0.06, D * 0.095, D * 0.022, 'chave-contato');
    swP = [(rp + D * 0.05) * ux, (rp + D * 0.05) * uy, zs + D * 0.046];
  }
  // fios (a UI desenha a barriga) e os pontos de ligação
  const wmin = { camada, larguraMin: 1.3, larguraMax: 3.025, larguraZoom: true, largura: a.larguraMundo * 0.55, fase: 1 };
  const fio = (A: ArrayLike<number>, Bp: ArrayLike<number>): void => {
    B.linha('aux', 'fio-curvo', [A, Bp], wmin);
  };
  const nS = CAPS && CAPS.partida ? CAPS.partida.n : 0;
  if (swP) {
    fio(l0.p, swP);
    if (nS) fio(swP, tops[0]);
  } else if (nS) fio(l0.p, tops[0]);
  for (let k = 1; k < nS; k++) fio(tops[k - 1], tops[k]);
  if (tops.length > nS) {
    fio(l0.p, tops[nS]);
    for (let k = nS + 1; k < tops.length; k++) fio(tops[k - 1], tops[k]);
  }
  tops.concat(swP ? [swP] : []).forEach((p) => B.ponto('aux', 'no', p, { camada, fase: 1, larguraMin: 2.6, larguraMax: 2.6 }));
  // legendas
  const lab = (p: ArrayLike<number>, texto: string, tipo: string): void => B.rotulo({ x: p[0], y: p[1], z: p[2], texto, tipo, fase: 1, grupo: -1 });
  const nomeCap = (g: { n: number; rotulo: string } | null, nome: string): string => nome + (g && g.rotulo ? ' ' + (g.n > 1 ? g.n + ' × ' : '') + g.rotulo : '');
  if (CAPS && CAPS.partida) lab(tops[0], nomeCap(CAPS.partida, 'Capacitor de partida'), 'capacitor');
  if (CAPS && CAPS.permanente) lab(tops[nS], nomeCap(CAPS.permanente, 'Capacitor permanente'), 'capacitor');
  if (swP) lab(swP, 'Chave centrífuga: contato na tampa, contrapesos no eixo', 'chave');
}
