/**
 * Induzido (armadura) em 3D: eixo, pacote de chapas com canais, coletor (lâminas, mica, ressaltos),
 * escovas e TODAS as bobinas. Porte da geometria de `i3Draw` (HTML:3295-3387).
 *
 * Divergências deliberadas do protótipo:
 * - O modelo contém todas as bobinas; qual aparece (já enroladas, da vez, a enrolar) e o destaque
 *   (cor, halo, espessura maior, ponto animado) são da UI: cada primitiva leva `bobina`, e
 *   `induzido.posto[bobina]` diz a ordem de enrolar.
 * - Quem gira é o modelo inteiro (`camera.giroEixo`), como no protótipo (`IND.spin`); tudo é `rotor`.
 * - Transparência do ferro ("raio X"), cores do cobre/aço/mica/carvão e o quadro em cache ficam
 *   para a UI; cada parte tem uma chave de estilo e uma `intensidade` (os multiplicadores do
 *   protótipo: 0,55 fundo de canal, 0,75 paredes do canal, 1,08 faces das pontas...).
 * - A animação `i3Aim` (calcular o giro para a bobina da vez ficar de frente) está em
 *   `giroParaBobina`; `i3Spin` (suavização no tempo) é da UI.
 * - Caminho do fio e etiquetas da bobina da vez: `caminhoDoFio3D` e `rotulosDaBobina3D`.
 */
import { ResultadoInduzido, posicaoLamina } from '../induzido';
import { DOIS_PI } from '../util';
import { ConstrutorModelo, polar } from './construtor';
import { Modelo3D, RotuloModelo, Vec3 } from './tipos';

/** Luz do induzido (HTML:3318). */
export const LUZ_INDUZIDO: Vec3 = [-0.38, 0.6, 0.7];

/** Índices das primitivas de uma bobina no modelo. */
export interface PrimitivasDaBobina {
  ladoA: number;
  ladoB: number;
  tras: number;
  frente: number;
  /** Pontas ao coletor (só bobina ativa). */
  inicio: number | null;
  fim: number | null;
}

/** Modelo 3D do induzido com os dados para destacar bobinas. */
export interface ModeloInduzido3D extends Modelo3D {
  /** O cálculo do induzido que gerou o modelo. */
  induzido: ResultadoInduzido;
  /** Primitivas de cada bobina (índice = número da bobina). */
  porBobina: PrimitivasDaBobina[];
}

/** Medidas fixas (raio do pacote = 1). */
interface MedidasI3 {
  R: number;
  rC: number;
  rSh: number;
  hl: number;
  Rc: number;
  zc0: number;
  zc1: number;
  zs0: number;
  zs1: number;
  zm: number;
  e: number;
}

function medidas(m: ResultadoInduzido): MedidasI3 {
  const R = 1;
  const hS = 0.27;
  const hl = 0.78;
  const e = 0.14 + 0.3 * Math.min(1, m.passo / (m.ranhuras / 2));
  const zc0 = hl + e + 0.2;
  const zc1 = zc0 + 0.62;
  const zs0 = -hl - e - 0.4;
  const zs1 = zc1 + 0.34;
  return { R, rC: R - hS, rSh: 0.16, hl, Rc: 0.56, zc0, zc1, zs0, zs1, zm: (zs0 + zs1) / 2, e };
}

const near = (p: number, al: number, Z: number): number => p + Z * Math.round((al - p) / Z);

/**
 * Constrói o modelo 3D do induzido a partir do resultado de `calcularInduzido`.
 * Câmera padrão: distância 9 × limite (limite = 1, o raio do pacote), enquadramento pela caixa
 * dos cilindros do eixo (0,9 da largura, 0,84 da altura). Centro em `z = zm`.
 * `meta`: `R`, `raioFundoCanal`, `raioColetor`, `meiaPilha`, `zColetorIni`, `zColetorFim`,
 * `zEixoIni`, `zEixoFim`, `cabeca` (saliência das cabeças das bobinas).
 */
export function construirInduzido3D(m: ResultadoInduzido): ModeloInduzido3D {
  const TP = DOIS_PI;
  const Z = m.ranhuras;
  const K = m.laminas;
  const u = m.bobinasPorCanal;
  const n2 = 2 * u;
  const M = medidas(m);
  const { R, rC, rSh, hl, Rc, zc0, zc1, zs0, zs1, zm, e } = M;
  const rk = (k: number): number => rC + 0.04 + ((k + 0.5) / n2) * (R - 0.06 - rC - 0.04);
  const th = (s: number): number => (-s * TP) / Z;
  const B = new ConstrutorModelo();
  const rot = { rotor: true };
  // eixo
  const NS = 18;
  for (let k = 0; k < NS; k++) {
    const a0 = (k * TP) / NS;
    const a1 = ((k + 1) * TP) / NS;
    const am = (a0 + a1) / 2;
    B.face('eixo', 'corpo', [polar(rSh, a0, zs0), polar(rSh, a1, zs0), polar(rSh, a1, zs1), polar(rSh, a0, zs1)], [Math.cos(am), Math.sin(am), 0], rot);
  }
  {
    const P2: Array<[number, number, number]> = [];
    for (let k = 0; k < NS; k++) P2.push(polar(rSh, (-k * TP) / NS, zs1));
    B.face('eixo', 'tampa', P2, [0, 0, 1], { ...rot, intensidade: 0.95 });
    const P3: Array<[number, number, number]> = [];
    for (let k = 0; k < NS; k++) P3.push(polar(rSh, (k * TP) / NS, zs0));
    B.face('eixo', 'tampa', P3, [0, 0, -1], { ...rot, intensidade: 0.95 });
  }
  // pacote de chapas com canais
  const pw = TP / Z;
  const hw = pw * 0.16;
  const nzS = 4;
  for (let j = 0; j < Z; j++) {
    const tc = th(j);
    const ta = tc - hw;
    const tb = tc + hw;
    const t2 = th(j + 1) + hw;
    const tm = (ta + t2) / 2;
    for (let s = 0; s < nzS; s++) {
      const z0 = -hl + (2 * hl * s) / nzS;
      const z1 = -hl + (2 * hl * (s + 1)) / nzS;
      B.face('ferro', 'dente', [polar(R, ta, z0), polar(R, t2, z0), polar(R, t2, z1), polar(R, ta, z1)], [Math.cos(tm), Math.sin(tm), 0], rot);
      B.face('ranhura', 'fundo-ranhura', [polar(rC, ta, z0), polar(rC, tb, z0), polar(rC, tb, z1), polar(rC, ta, z1)], [Math.cos(tc), Math.sin(tc), 0], { ...rot, intensidade: 0.55 });
      B.face('ranhura', 'parede-interna', [polar(rC, ta, z0), polar(R, ta, z0), polar(R, ta, z1), polar(rC, ta, z1)], [-Math.sin(ta), Math.cos(ta), 0], { ...rot, intensidade: 0.75 });
      B.face('ranhura', 'parede-interna', [polar(rC, tb, z0), polar(R, tb, z0), polar(R, tb, z1), polar(rC, tb, z1)], [Math.sin(tb), -Math.cos(tb), 0], { ...rot, intensidade: 0.75 });
    }
    [hl, -hl].forEach((z) => {
      const sg = z > 0 ? 1 : -1;
      const papel = sg > 0 ? 'face-frontal' : 'face-traseira';
      const o = { ...rot, intensidade: 1.08 };
      B.face('ferro-frente', papel, [polar(rC, ta, z), polar(R, ta, z), polar(R, t2, z), polar(rC, t2, z)], [0, 0, sg], o);
      B.face('ferro-frente', papel, [polar(rSh, tb, z), polar(rC, tb, z), polar(rC, ta, z), polar(rSh, ta, z)], [0, 0, sg], o);
      B.face('ferro-frente', papel, [polar(rSh, ta, z), polar(rC, ta, z), polar(rC, t2, z), polar(rSh, t2, z)], [0, 0, sg], o);
    });
  }
  // coletor: lâminas, mica, ressaltos onde soldam as pontas
  const bw = m.passoLamina * pw * 0.42;
  for (let k = 0; k < K; k++) {
    const bp = posicaoLamina(m, k);
    const tc = th(bp);
    const ta = tc - bw;
    const tb = tc + bw;
    const tg = th(bp + m.passoLamina * 0.5);
    const tm2 = ta - m.passoLamina * pw + 2 * bw;
    B.face('comutador', 'lamina', [polar(Rc, ta, zc0), polar(Rc, tb, zc0), polar(Rc, tb, zc1), polar(Rc, ta, zc1)], [Math.cos(tc), Math.sin(tc), 0], rot);
    B.face('mica', 'lamina', [polar(Rc * 0.985, ta, zc0), polar(Rc * 0.985, tm2, zc0), polar(Rc * 0.985, tm2, zc1), polar(Rc * 0.985, ta, zc1)], [Math.cos(tg), Math.sin(tg), 0], rot);
    B.face('comutador', 'ressalto', [polar(Rc * 1.13, ta, zc0), polar(Rc * 1.13, tb, zc0), polar(Rc * 1.13, tb, zc0 + 0.07), polar(Rc * 1.13, ta, zc0 + 0.07)], [Math.cos(tc), Math.sin(tc), 0], { ...rot, intensidade: 0.9 });
    B.face('comutador', 'ressalto', [polar(Rc, ta, zc0 + 0.07), polar(Rc * 1.13, ta, zc0 + 0.07), polar(Rc * 1.13, tb, zc0 + 0.07), polar(Rc, tb, zc0 + 0.07)], [0, 0, 1], { ...rot, intensidade: 0.85 });
    B.face('comutador', 'tampa', [polar(rSh, tb, zc1), polar(Rc, tb, zc1), polar(Rc, ta, zc1), polar(rSh, ta, zc1)], [0, 0, 1], { ...rot, intensidade: 0.8 });
  }
  {
    const P2: Array<[number, number, number]> = [];
    for (let k = 0; k < 36; k++) P2.push(polar(Rc * 0.98, (-k * TP) / 36, zc1 - 0.001));
    B.face('mica', 'tampa', P2, [0, 0, 1], { ...rot, intensidade: 0.9 });
  }
  // escovas
  const zb = (zc0 + 0.07 + zc1) / 2;
  const bh = Math.min(0.3, (zc1 - zc0 - 0.07) * 0.42);
  for (let k = 0; k < m.polos; k++) {
    const t = th(posicaoLamina(m, 0) + (k * Z) / m.polos);
    const r0 = Rc + 0.01;
    const r1 = Rc + 0.3;
    const dw = 0.11;
    const tx = -Math.sin(t);
    const ty = Math.cos(t);
    const cx0 = Math.cos(t);
    const cy0 = Math.sin(t);
    const P8: Array<[number, number, number]> = [];
    ([[r0, -dw, -bh], [r1, -dw, -bh], [r1, dw, -bh], [r0, dw, -bh], [r0, -dw, bh], [r1, -dw, bh], [r1, dw, bh], [r0, dw, bh]] as number[][]).forEach((vv) =>
      P8.push([cx0 * vv[0] + tx * vv[1], cy0 * vv[0] + ty * vv[1], zb + vv[2]]),
    );
    const F: Array<[number, number, number, number, Vec3]> = [
      [0, 1, 2, 3, [0, 0, -1]],
      [4, 7, 6, 5, [0, 0, 1]],
      [1, 5, 6, 2, [cx0, cy0, 0]],
      [0, 3, 7, 4, [-cx0, -cy0, 0]],
      [0, 4, 5, 1, [-tx, -ty, 0]],
      [3, 2, 6, 7, [tx, ty, 0]],
    ];
    F.forEach((f) => B.face('escova', 'corpo', [P8[f[0]], P8[f[1]], P8[f[2]], P8[f[3]]], f[4], rot));
  }
  // bobinas, na ordem de enrolar (o empate de profundidade segue essa ordem, como no protótipo)
  const porBobina: PrimitivasDaBobina[] = new Array(m.bobinas);
  const optLinha = (q: number, fator: number): Parameters<ConstrutorModelo['linha']>[3] => ({
    ...rot, bobina: q, trecho: 3, viesZ: 0.02, largura: 0.05, larguraMin: 1.4, larguraMax: 4.2, larguraFator: fator,
  });
  m.ordem.forEach((q) => {
    const c = m.lista[q];
    const ra = rk(m.posicaoNoCanal[q * 2]);
    const rb = rk(m.posicaoNoCanal[q * 2 + 1]);
    const ta = th(c.a);
    const tb = th(c.a + m.passo);
    const n = Math.max(8, Math.min(22, Math.round((m.passo * 24) / Z)));
    const bk: Array<[number, number, number]> = [];
    const fr: Array<[number, number, number]> = [];
    for (let i = 0; i <= n; i++) {
      const v = i / n;
      const s1 = Math.sin(Math.PI * v);
      bk.push(polar(ra + (rb - ra) * v + 0.07 * s1, ta + (tb - ta) * v, -hl - e * Math.pow(s1, 0.55)));
      fr.push(polar(rb + (ra - rb) * v + 0.05 * s1, tb + (ta - tb) * v, hl + e * 0.7 * Math.pow(s1, 0.55)));
    }
    const ld = (r0: number, t0: number, s1: number): Array<[number, number, number]> => {
      const P2: Array<[number, number, number]> = [];
      const t1 = th(s1);
      const nn = 10;
      for (let i = 0; i <= nn; i++) {
        const v = i / nn;
        const vv = v * v * (3 - 2 * v);
        P2.push(polar(r0 + (Rc * 1.13 - r0) * vv, t0 + (t1 - t0) * vv, hl + (zc0 + 0.035 - hl) * Math.min(1, v * 1.25)));
      }
      return P2;
    };
    const p: PrimitivasDaBobina = { ladoA: 0, ladoB: 0, tras: 0, frente: 0, inicio: null, fim: null };
    p.ladoA = B.linha('cobre', 'lado-a', [polar(ra, ta, hl), polar(ra, ta, -hl)], optLinha(q, 0.9));
    p.ladoB = B.linha('cobre', 'lado-b', [polar(rb, tb, -hl), polar(rb, tb, hl)], optLinha(q, 0.9));
    p.tras = B.linha('cobre', 'cabeca-tras', bk, optLinha(q, 0.9));
    p.frente = B.linha('cobre', 'cabeca-frente', fr, optLinha(q, 0.9));
    if (c.ativa) {
      const s0 = near(posicaoLamina(m, c.laminaInicio), c.a + m.passo / 2, Z);
      const e0 = s0 + m.passoColetor * m.passoLamina;
      p.inicio = B.linha('cobre', 'ponta-inicio', ld(ra, ta, s0), optLinha(q, 0.72));
      p.fim = B.linha('cobre', 'ponta-fim', ld(rb, tb, e0), optLinha(q, 0.72));
    }
    porBobina[q] = p;
  });
  // enquadramento: cilindros de raio 1,08 nas pontas do eixo
  const pts: number[] = [];
  for (let k = 0; k < 24; k++) {
    const a = (k * TP) / 24;
    [zs0, zs1].forEach((z) => pts.push(1.08 * Math.cos(a), 1.08 * Math.sin(a), z));
  }
  const modelo = B.construir({
    limite: 1,
    centro: [0, 0, zm],
    luzDirecao: LUZ_INDUZIDO,
    distanciaPadrao: 9,
    enquadramento: { tipo: 'caixa', pontos: Float64Array.from(pts), fatorLargura: 0.9, fatorAltura: 0.84 },
    meta: { R, raioFundoCanal: rC, raioColetor: Rc, meiaPilha: hl, zColetorIni: zc0, zColetorFim: zc1, zEixoIni: zs0, zEixoFim: zs1, cabeca: e },
  });
  return Object.assign(modelo, { induzido: m, porBobina });
}

/**
 * Caminho do fio da bobina `q` em 3D (para o ponto animado): ponta ao coletor (de trás para
 * frente) -> lado A -> cabeça de trás -> lado B -> cabeça da frente -> de novo (2 voltas) ->
 * ponta do fim. Os pontos são do modelo: projete-os com `projetarPonto(..., rotor = true)`.
 */
export function caminhoDoFio3D(modelo: ModeloInduzido3D, q: number): Array<[number, number, number]> {
  const pr = modelo.porBobina[q];
  const pts = (ip: number): Array<[number, number, number]> => {
    const p = modelo.primitivas[ip];
    const o: Array<[number, number, number]> = [];
    for (let i = 0; i < p.n; i++) {
      const j = 3 * (p.inicio + i);
      o.push([modelo.vertices[j], modelo.vertices[j + 1], modelo.vertices[j + 2]]);
    }
    return o;
  };
  const out: Array<[number, number, number]> = [];
  if (pr.inicio !== null) pts(pr.inicio).reverse().forEach((p) => out.push(p));
  const volta = (ultima: boolean): void => {
    pts(pr.ladoA).forEach((p) => out.push(p));
    pts(pr.tras).forEach((p) => out.push(p));
    pts(pr.ladoB).forEach((p) => out.push(p));
    if (!ultima) pts(pr.frente).forEach((p) => out.push(p));
  };
  volta(false);
  volta(true);
  if (pr.fim !== null) pts(pr.fim).forEach((p) => out.push(p));
  return out;
}

/** Etiquetas da bobina da vez (canais de entrada/saída e lâminas de começo/fim), em 3D. */
export function rotulosDaBobina3D(modelo: ModeloInduzido3D, q: number): RotuloModelo[] {
  const m = modelo.induzido;
  const c = m.lista[q];
  const Z = m.ranhuras;
  const { R, Rc, hl, zc1 } = medidas(m);
  const th = (s: number): number => (-s * DOIS_PI) / Z;
  const r = (p: [number, number, number], texto: string): RotuloModelo => ({ x: p[0], y: p[1], z: p[2], texto, tipo: 'bobina', fase: -1, grupo: -1, rotor: true });
  const o = [r(polar(R + 0.12, th(c.a), hl + 0.08), 'canal ' + (c.a + 1)), r(polar(R + 0.12, th(c.a + m.passo), hl + 0.08), 'canal ' + (c.b + 1))];
  if (c.ativa) {
    const s0 = near(posicaoLamina(m, c.laminaInicio), c.a + m.passo / 2, Z);
    o.push(r(polar(Rc + 0.14, th(s0), zc1 + 0.05), 'lâm ' + (c.laminaInicio + 1) + ' começo'));
    o.push(r(polar(Rc + 0.14, th(s0 + m.passoColetor * m.passoLamina), zc1 + 0.05), 'lâm ' + (c.laminaFim + 1) + ' fim'));
  }
  return o;
}

/**
 * Giro do eixo (rad) que deixa a bobina `q` de frente para a câmera (`i3Aim` do protótipo),
 * escolhido entre os equivalentes (mais 2π·k) o mais próximo de `giroAtual`.
 */
export function giroParaBobina(m: ResultadoInduzido, q: number, giro: number, inclinacao: number, giroAtual = 0): number {
  const c = m.lista[q];
  const al = (-(c.a + m.passo / 2) * DOIS_PI) / m.ranhuras;
  const sp = Math.sin(inclinacao);
  const cp = Math.cos(inclinacao);
  const be = Math.atan2(sp, -Math.sin(giro) * cp);
  let to = be - al;
  to += DOIS_PI * Math.round((giroAtual - to) / DOIS_PI);
  return to;
}
