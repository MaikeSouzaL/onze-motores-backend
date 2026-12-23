/**
 * Distribuição das bobinas nas ranhuras (trifásico e monofásico), fator de
 * enrolamento e conferências de fases/ramos.
 * Porte de HTML:764-834 e 994-1009 do protótipo.
 */
import { Bobina, Disposicao, DisposicaoMono, Distribuicao, ErroCalculo, Grupo, TipoEnrolamento } from './tipos';
import { DOIS_PI, maximo, nf } from './util';

const FASE_FAIXA = [0, 2, 1, 0, 2, 1];
const SINAL_FAIXA: Array<1 | -1> = [1, -1, 1, -1, 1, -1];

function erro(codigo: string, texto: string): ErroCalculo {
  return { ok: false, codigo, erro: texto };
}

/** Trifásico: `p` é o número de pares de polos, `y` o passo, `irr` o caso irregular (HTML:764-787). */
export function layoutTri(Z: number, p: number, tipo: TipoEnrolamento | string, y: number, irr: boolean): Disposicao {
  const q = Z / (6 * p);
  const bobinas: Bobina[] = [];
  const grupos: Grupo[] = [];
  const grp = (fase: number, sinal: 1 | -1): Grupo => {
    const g: Grupo = { fase, sinal, bobinas: [] };
    grupos.push(g);
    return g;
  };
  const add = (g: Grupo, a: number, b: number, passo: number): void => {
    g.bobinas.push(bobinas.length);
    bobinas.push({ fase: g.fase, a, b, passo, sinal: g.sinal, peso: 1, grupo: grupos.length - 1 });
  };
  const faixas: Array<[number, number]> = [
    [0, 0],
    [1, 2 * q],
    [2, 4 * q],
  ];
  const qInt = Math.abs(q - Math.round(q)) < 1e-9;
  let tp = tipo as string;
  if (tp === 'conc') {
    for (let k = 0; k < p; k++)
      for (const o of faixas) {
        const g = grp(o[0], 1);
        const b0 = k * 6 * q + o[1];
        for (let i = 0; i < q; i++) add(g, b0 + q - 1 - i, b0 + 3 * q + i, 2 * q + 1 + 2 * i);
      }
  } else if (tp === 'imbc' && qInt) {
    for (let k = 0; k < p; k++)
      for (const o of faixas) {
        const g = grp(o[0], 1);
        const b0 = k * 6 * q + o[1];
        for (let i = 0; i < q; i++) add(g, b0 + i, b0 + 3 * q + i, 3 * q);
      }
  } else if (tp === 'imb' && qInt) {
    if (q % 2 !== 0) tp = 'imbc';
    for (let k = 0; k < p; k++)
      for (const o of faixas) {
        if (q % 2 === 0) {
          for (let h = 0; h < 2; h++) {
            const g = grp(o[0], h ? -1 : 1);
            const b0 = k * 6 * q + o[1] + h * 3 * q;
            for (let i = 0; i < q / 2; i++) add(g, b0 + q / 2 + i, b0 + 3 * q + i, 2.5 * q);
          }
        } else {
          const g = grp(o[0], 1);
          const b0 = k * 6 * q + o[1];
          for (let i = 0; i < q; i++) add(g, b0 + i, b0 + 3 * q + i, 3 * q);
        }
      }
  } else if (tp === 'polos') {
    for (let k = 0; k < p; k++)
      for (const o of faixas)
        for (let h = 0; h < 2; h++) {
          const g = grp(o[0], h ? -1 : 1);
          const b0 = k * 6 * q + o[1] + h * 3 * q;
          // Com q ímpar os grupos alternam: em 36 ranhuras e 4 polos, duas bobinas (1:10 e 1:8), uma (1:8), duas, uma.
          for (let i = 0; i < (h ? Math.floor(q / 2) : q / 2); i++) add(g, b0 + q - 1 - i, b0 + 3 * q + i, 2 * q + 1 + 2 * i);
        }
  } else {
    tp = 'dupla';
    let prev = -1;
    let g: Grupo | null = null;
    if (irr) {
      const k3 = Math.round(Z / (2 * p));
      const b = Math.floor(k3 / 3);
      const pat = k3 % 3 === 1 ? [b + 1, b, b] : [b + 1, b + 1, b];
      let s = 0;
      for (let k = 0; k < 6 * p; k++) {
        const gg = grp(FASE_FAIXA[k % 6], SINAL_FAIXA[k % 6]);
        const n = pat[(Math.floor(k / 3) + (k % 3)) % 3];
        for (let i = 0; i < n; i++) add(gg, s + i, s + i + y, y);
        s += n;
      }
      return { bobinas, grupos, tipo: 'dupla' };
    }
    for (let s = 0; s < Z; s++) {
      const th = (((s * p * 360) / Z) % 360 + 360) % 360;
      const belt = Math.floor(th / 60 + 1e-6) % 6;
      if (belt !== prev) {
        g = grp(FASE_FAIXA[belt], SINAL_FAIXA[belt]);
        prev = belt;
      }
      add(g as Grupo, s, s + y, y);
    }
  }
  return { bobinas, grupos, tipo: tp as TipoEnrolamento };
}

/**
 * Monofásico pelo núcleo (HTML:788-807): principal concêntrico `ts-1-2i` e auxiliar
 * "livres" (a 90°) ou "iguais" (deslocado). `nmSel` = bobinas por grupo (0 = automático).
 */
export function layoutMono(
  Z: number,
  p2: number,
  nmSel: number,
  auxMode: string,
  imb: boolean,
): (DisposicaoMono & { modo: 'iguais' | 'livres'; forcado: boolean; iguais: boolean }) | ErroCalculo {
  const ts = Z / p2;
  if (Math.abs(ts - Math.round(ts)) > 1e-9 || ts < 3) {
    return erro(
      'polar_nao_inteiro',
      'Com ' + Z + ' ranhuras e ' + p2 + ' polos o passo polar não fecha em número inteiro (ou é pequeno demais). Confira a contagem de ranhuras e o número de polos.',
    );
  }
  const nm = nmSel > 0 ? Math.min(nmSel, Math.floor(ts / 2)) : Math.max(1, Math.round(ts / 3));
  const fr = ts - 2 * nm;
  const modo: 'iguais' | 'livres' = auxMode === 'iguais' || fr < 1 ? 'iguais' : 'livres';
  const forcado = modo === 'iguais' && auxMode !== 'iguais';
  const spA: number[] = [];
  if (modo === 'livres') {
    for (let j = (fr % 2 === 0 ? fr / 2 : (fr + 1) / 2) - 1; j >= 0; j--) spA.push(2 * nm + 1 + 2 * j);
  } else {
    for (let i = 0; i < nm; i++) spA.push(ts - 1 - 2 * i);
  }
  const sh = Math.floor(ts / 2);
  const na = spA.length;
  const bobinas: Bobina[] = [];
  const grupos: Grupo[] = [];
  const w = (s: number): number => Math.sin(((s / ts) * Math.PI) / 2);
  for (let k = 0; k < p2; k++) {
    const base = k * ts;
    const sinal: 1 | -1 = k % 2 ? -1 : 1;
    const g: Grupo = { fase: 0, sinal, bobinas: [] };
    grupos.push(g);
    for (let i = 0; i < nm; i++) {
      const sp = ts - 1 - 2 * i;
      g.bobinas.push(bobinas.length);
      bobinas.push({ fase: 0, a: base + i, b: base + ts - 1 - i, passo: sp, sinal: g.sinal, peso: w(sp), grupo: grupos.length - 1 });
    }
  }
  const occM: Record<number, boolean> = {};
  bobinas.forEach((c) => {
    occM[c.a % Z] = true;
    occM[c.b % Z] = true;
  });
  for (let k = 0; k < p2; k++) {
    const base = k * ts;
    const sinal: 1 | -1 = k % 2 ? -1 : 1;
    const g: Grupo = { fase: 1, sinal, bobinas: [] };
    grupos.push(g);
    for (let j = 0; j < na; j++) {
      const sp = spA[j];
      const sl = modo === 'iguais' ? base + j + sh : base + ts - (sp + 1) / 2;
      g.bobinas.push(bobinas.length);
      bobinas.push({
        fase: 1,
        a: sl,
        b: sl + sp,
        passo: sp,
        sinal: g.sinal,
        peso: w(sp),
        grupo: grupos.length - 1,
        compartilhada: modo === 'livres' && sp === ts,
        comPrincipal: !!(occM[sl % Z] || occM[(sl + sp) % Z]),
      });
    }
  }
  if (imb) {
    grupos.forEach((g, gi) => {
      const base = (gi % p2) * ts;
      const n = g.bobinas.length;
      g.bobinas.forEach((ci, i) => {
        const c = bobinas[ci];
        if (g.fase === 0) {
          c.a = base + i;
          c.passo = ts - nm;
        } else if (modo === 'iguais') {
          c.a = base + i + sh;
          c.passo = ts - nm;
        } else {
          c.a = base + ts - nm - n + i;
          c.passo = 2 * nm + n;
        }
        c.b = c.a + c.passo;
        c.peso = 1;
        c.compartilhada = false;
        c.comPrincipal = false;
      });
    });
    const oM: Record<number, number> = {};
    const oA: Record<number, number> = {};
    bobinas.forEach((c) => {
      const o = c.fase ? oA : oM;
      o[c.a % Z] = (o[c.a % Z] || 0) + 1;
      o[c.b % Z] = (o[c.b % Z] || 0) + 1;
    });
    bobinas.forEach((c) => {
      if (c.fase === 1) {
        c.comPrincipal = !!(oM[c.a % Z] || oM[c.b % Z]);
        c.compartilhada = oA[c.a % Z] > 1 || oA[c.b % Z] > 1;
      }
    });
  }
  return {
    bobinas,
    grupos,
    ts,
    nm,
    na,
    modo,
    forcado,
    iguais: modo === 'iguais',
    deslocamento: modo === 'livres' ? ts / 2 : sh,
    graus: modo === 'livres' ? 90 : (sh / ts) * 180,
  };
}

/**
 * Dahlander: um enrolamento só para as duas velocidades. `polosBaixa` são os polos da baixa rotação (múltiplo de 4:
 * 4/2, 8/4, 12/6) e a alta tem a metade. Na baixa todos os grupos de uma fase ficam no mesmo sentido, e os polos
 * que faltam aparecem entre eles (polos consequentes); na alta a corrente entra pelo meio da fase, uma metade fica
 * invertida e sobram metade dos polos.
 *
 * - `'dupla'`: camada dupla, faixas de 60° da alta (120° da baixa), todas as bobinas com o passo `y`;
 * - `'conc'` e `'imbc'`: camada única (concêntrica ou de passos iguais), um grupo por par de polos da baixa.
 *
 * `metade` de cada grupo sai da posição dele na alta: os grupos a 0°, 120° e 240° do primeiro da fase U formam uma
 * metade, e os de frente (180°) a outra. Assim as três fases ficam a 120° nas duas velocidades.
 */
export function layoutDahlander(Z: number, polosBaixa: number, tipo: 'dupla' | 'conc' | 'imbc', y: number): Disposicao {
  const pAlta = polosBaixa / 4;
  const l = tipo === 'dupla' ? layoutTri(Z, pAlta, 'dupla', y, false) : layoutTri(Z, polosBaixa / 2, tipo, y, false);
  const centro = (g: Grupo): number => {
    const c = g.bobinas.map((i) => l.bobinas[i]);
    return c.reduce((s, b) => s + (b.a + b.b) / 2, 0) / Math.max(1, c.length);
  };
  const c0 = centro(l.grupos.find((g) => g.fase === 0) as Grupo);
  l.grupos.forEach((g) => {
    g.sinal = 1;
    const graus = ((((centro(g) - c0) * pAlta * 360) / Z) % 360 + 360) % 360;
    g.metade = Math.round(graus / 60) % 2 === 0 ? 0 : 1;
  });
  l.bobinas.forEach((c) => (c.sinal = 1));
  return l;
}

/** As bobinas de um Dahlander com a corrente da alta rotação: a segunda metade de cada fase invertida. */
export function bobinasNaAlta(l: Pick<Disposicao, 'bobinas' | 'grupos'>): Bobina[] {
  return l.bobinas.map((c) => ({ ...c, sinal: l.grupos[c.grupo].metade ? -1 : 1 }));
}

/**
 * Monofásico pela ficha, com os passos reais anotados (HTML:994-1009). `sa` vazio: sem bobina auxiliar (polo
 * sombreado, ou a ficha só traz o principal). `saliente`: aceita uma bobina por polo, em volta do próprio polo
 * (as "ranhuras" são os vãos entre os polos), como no polo sombreado de polos salientes. `consequente`: metade dos
 * grupos (um por par de polos), todos no mesmo sentido; os outros polos nascem entre eles, e o passo pode passar do
 * passo polar (lava roupas e ventiladores de 6 e 8 polos).
 */
export function layoutMonoSpans(Z: number, p2: number, sm: number[], sa: number[], saliente = false, consequente = false): DisposicaoMono | ErroCalculo {
  if (consequente) return layoutMonoConsequente(Z, p2, sm, sa);
  const ts = Z / p2;
  if (Math.abs(ts - Math.round(ts)) > 1e-9 || ts < (saliente ? 1 : 2)) {
    return erro('polar_nao_inteiro', 'Com ' + Z + ' ranhuras e ' + p2 + ' polos o passo polar não fecha em número inteiro. Confira ranhuras e polos.');
  }
  const ruim = (l: number[]): boolean => l.some((s) => (s - l[0]) % 2 !== 0);
  const grande = (l: number[]): boolean => l.some((s) => s < 1 || s > ts);
  if (ruim(sm) || ruim(sa)) {
    return erro('passos_paridade', 'Num grupo concêntrico os passos vão de 2 em 2 (1:9, 1:7, 1:5, por exemplo). Confira os passos anotados.');
  }
  if (grande(sm) || grande(sa)) {
    return erro('passo_maior_polar', 'Há passo maior que o passo polar, que aqui é 1:' + (ts + 1) + '. Confira os passos e o número de polos.');
  }
  const lap = (l: number[]): boolean => l.length > 1 && l.every((s) => s === l[0]);
  const fix = (v: number): number => (v < 0 ? v + Z : v);
  const ctr = (s: number): number => ((s - (ts - 1)) % 2 === 0 ? (ts - 1) / 2 : ts / 2);
  const lapM = lap(sm);
  const oM = lapM
    ? sm.map((s, i) => Math.floor((ts - 1) / 2 - s / 2 - (sm.length - 1) / 2 + 1e-9) + i)
    : sm.map((s) => ctr(sm[0]) - s / 2);
  const cm = lapM ? oM[0] + (sm.length - 1) / 2 + sm[0] / 2 : ctr(sm[0]);
  let oA: number[];
  let ca: number;
  if (!sa.length) {
    oA = [];
    ca = cm + ts / 2;
  } else if (lap(sa)) {
    oA = sa.map((s, i) => Math.floor(cm + ts / 2 - s / 2 - (sa.length - 1) / 2 + 1e-9) + i);
    ca = oA[0] + (sa.length - 1) / 2 + sa[0] / 2;
  } else {
    ca = cm + ts / 2;
    if ((((ca - sa[0] / 2) % 1) + 1) % 1 > 1e-9) ca -= 0.5;
    const cac = ca;
    oA = sa.map((s) => cac - s / 2);
  }
  const bobinas: Bobina[] = [];
  const grupos: Grupo[] = [];
  const sh = ca - cm;
  for (let k = 0; k < p2; k++) {
    const sinal: 1 | -1 = k % 2 ? -1 : 1;
    const g: Grupo = { fase: 0, sinal, bobinas: [] };
    grupos.push(g);
    sm.forEach((s, i) => {
      const a = fix(k * ts + oM[i]);
      g.bobinas.push(bobinas.length);
      bobinas.push({ fase: 0, a, b: a + s, passo: s, sinal: g.sinal, peso: 1, grupo: grupos.length - 1 });
    });
  }
  const occM: Record<number, number> = {};
  const occA: Record<number, number> = {};
  bobinas.forEach((c) => {
    occM[c.a % Z] = 1;
    occM[c.b % Z] = 1;
  });
  for (let k = 0; k < p2 && sa.length > 0; k++) {
    const sinal: 1 | -1 = k % 2 ? -1 : 1;
    const g: Grupo = { fase: 1, sinal, bobinas: [] };
    grupos.push(g);
    sa.forEach((s, i) => {
      const a = fix(k * ts + oA[i]);
      g.bobinas.push(bobinas.length);
      bobinas.push({
        fase: 1,
        a,
        b: a + s,
        passo: s,
        sinal: g.sinal,
        peso: 1,
        grupo: grupos.length - 1,
        comPrincipal: !!(occM[a % Z] || occM[(a + s) % Z]),
      });
      occA[a % Z] = (occA[a % Z] || 0) + 1;
      occA[(a + s) % Z] = (occA[(a + s) % Z] || 0) + 1;
    });
  }
  bobinas.forEach((c) => {
    if (c.fase === 1 && (occA[c.a % Z] > 1 || occA[c.b % Z] > 1)) c.compartilhada = true;
  });
  return { bobinas, grupos, ts, nm: sm.length, na: sa.length, deslocamento: sh, graus: (sh / ts) * 180, imbricadoPrincipal: lapM };
}

/** Monofásico de polos consequentes: um grupo por par de polos em cada enrolamento, todos no mesmo sentido. */
function layoutMonoConsequente(Z: number, p2: number, sm: number[], sa: number[]): DisposicaoMono | ErroCalculo {
  const n = p2 / 2;
  /** Ranhuras de um par de polos: a distância entre um grupo e o seguinte. */
  const T = Z / n;
  if (p2 < 4 || Math.abs(T - Math.round(T)) > 1e-9 || T < 4) {
    return erro('polar_nao_inteiro', 'Com ' + Z + ' ranhuras e ' + p2 + ' polos o passo polar não fecha em número inteiro. Confira ranhuras e polos.');
  }
  if ([sm, sa].some((l) => l.some((s) => (s - l[0]) % 2 !== 0))) {
    return erro('passos_paridade', 'Num grupo concêntrico os passos vão de 2 em 2 (1:9, 1:7, 1:5, por exemplo). Confira os passos anotados.');
  }
  // Até três quartos do par de polos: maior que isso é número de polos errado, não polo consequente.
  if ([...sm, ...sa].some((s) => s < 1 || s > 0.75 * T)) {
    return erro('passo_maior_polar', 'Há passo maior que o passo polar, que aqui é 1:' + (Math.floor(Z / p2) + 1) + '. Confira os passos e o número de polos.');
  }
  const igual = (l: number[]): boolean => l.length > 1 && l.every((s) => s === l[0]);
  /** Começo de cada bobina do grupo, com o meio do grupo o mais perto possível de `meio`. */
  const comecos = (l: number[], meio: number): number[] => {
    if (igual(l)) {
      const a0 = Math.round(meio - l[0] / 2 - (l.length - 1) / 2);
      return l.map((_, i) => a0 + i);
    }
    const a0 = Math.round(meio - l[0] / 2 - 1e-9);
    return l.map((s) => a0 + (l[0] - s) / 2);
  };
  const meioDe = (l: number[], o: number[]): number => (Math.min(...o) + Math.max(...o.map((a, i) => a + l[i]))) / 2;
  const oM = comecos(sm, sm[0] / 2 + (igual(sm) ? (sm.length - 1) / 2 : 0));
  const cm = meioDe(sm, oM);
  const oA = sa.length ? comecos(sa, cm + T / 4) : [];
  const sh = sa.length ? meioDe(sa, oA) - cm : T / 4;
  const bobinas: Bobina[] = [];
  const grupos: Grupo[] = [];
  const usadas = [new Array<number>(Z).fill(0), new Array<number>(Z).fill(0)];
  ([sm, sa] as const).forEach((l, fase) => {
    for (let k = 0; k < n && l.length > 0; k++) {
      const g: Grupo = { fase, sinal: 1, bobinas: [] };
      grupos.push(g);
      l.forEach((s, i) => {
        const a = (((k * T + (fase ? oA : oM)[i]) % Z) + Z) % Z;
        g.bobinas.push(bobinas.length);
        bobinas.push({
          fase,
          a,
          b: a + s,
          passo: s,
          sinal: 1,
          peso: 1,
          grupo: grupos.length - 1,
          ...(fase ? { comPrincipal: !!(usadas[0][a] || usadas[0][(a + s) % Z]) } : {}),
        });
        usadas[fase][a]++;
        usadas[fase][(a + s) % Z]++;
      });
    }
  });
  bobinas.forEach((c) => {
    if (c.fase === 1 && (usadas[1][c.a] > 1 || usadas[1][c.b % Z] > 1)) c.compartilhada = true;
  });
  return { bobinas, grupos, ts: Z / p2, nm: sm.length, na: sa.length, deslocamento: sh, graus: (sh / (Z / p2)) * 180, imbricadoPrincipal: igual(sm) };
}

/** Fator de enrolamento da fase `fase` (HTML:808-813). `p` = pares de polos. */
export function fatorEnrolamento(bobinas: readonly Bobina[], fase: number, Z: number, p: number): number {
  let re = 0;
  let im = 0;
  let sw = 0;
  for (let i = 0; i < bobinas.length; i++) {
    const c = bobinas[i];
    if (c.fase !== fase) continue;
    const ta = (c.a * p * DOIS_PI) / Z;
    const tb = (c.b * p * DOIS_PI) / Z;
    re += c.peso * c.sinal * (Math.cos(ta) - Math.cos(tb));
    im += c.peso * c.sinal * (Math.sin(ta) - Math.sin(tb));
    sw += c.peso;
  }
  return sw ? Math.hypot(re, im) / (2 * sw) : 0;
}

/** Equilíbrio entre as três fases: desvio dos 120° e dispersão do fator (HTML:816-820). */
export function equilibrioFases(bobinas: readonly Bobina[], Z: number, p: number): { desvio: number; dispersao: number } {
  const v = [0, 1, 2].map((h) => {
    let re = 0;
    let im = 0;
    let sw = 0;
    bobinas.forEach((c) => {
      if (c.fase !== h) return;
      const ta = (c.a * p * DOIS_PI) / Z;
      const tb = (c.b * p * DOIS_PI) / Z;
      const t = (c.espiras || 1) * c.sinal;
      re += t * (Math.cos(ta) - Math.cos(tb));
      im += t * (Math.sin(ta) - Math.sin(tb));
      sw += c.espiras || 1;
    });
    return { m: sw ? Math.hypot(re, im) / (2 * sw) : 0, a: (Math.atan2(im, re) * 180) / Math.PI };
  });
  const df = (x: number, y: number): number => ((((x - y) % 360) + 540) % 360) - 180;
  const ds = [df(v[1].a, v[0].a), df(v[2].a, v[1].a), df(v[0].a, v[2].a)];
  const ms = v.map((x) => x.m);
  const mx = maximo(ms);
  return {
    desvio: maximo(ds.map((d) => Math.abs(Math.abs(d) - 120))),
    dispersao: mx ? (mx - Math.min(ms[0], ms[1], ms[2])) / mx : 1,
  };
}

/** Confere o enrolamento irregular: devolve erro ou aviso (HTML:821-825). */
export function conferirIrregular(
  lay: Pick<Disposicao, 'bobinas' | 'grupos'>,
  Z: number,
  p: number,
  p2: number,
): { erro: ErroCalculo } | { aviso: string } {
  const b = equilibrioFases(lay.bobinas, Z, p);
  if (lay.grupos.some((g) => !g.bobinas.length) || b.desvio > 8 || b.dispersao > 0.08) {
    return {
      erro: erro(
        'fases_desiguais',
        'Com ' + Z + ' ranhuras e ' + p2 + ' polos as três fases ficam desiguais demais para o motor funcionar bem. Confira a contagem de ranhuras e o número de polos.',
      ),
    };
  }
  return {
    aviso:
      'Enrolamento irregular: com ' + Z + ' ranhuras e ' + p2 + ' polos os grupos alternam de tamanho e as fases não ficam idênticas (até ' +
      nf(b.desvio, 1) + '° fora dos 120° e ' + nf(b.dispersao * 100, 1) + ' % de diferença entre elas). É o que essa combinação permite.',
  };
}

/**
 * Os grupos de uma fase (na ordem em volta do estator) que vão no ramo `b` de `ramos`: vizinhos (um bloco
 * seguido) ou opostos (um a cada `ramos`, os que ficam de frente).
 */
export function gruposDoRamo<T>(grupos: readonly T[], ramos: number, b: number, distribuicao: Distribuicao = 'vizinhos'): T[] {
  if (distribuicao === 'opostos') return grupos.filter((_, i) => i % ramos === b);
  const por = grupos.length / ramos;
  return grupos.slice(b * por, (b + 1) * por);
}

/** Os `a` ramos em paralelo de cada fase têm a mesma tensão induzida (tolerância de 2 %)? (HTML:826-834) */
export function ramosEquilibrados(L: Pick<Disposicao, 'bobinas' | 'grupos'>, a: number, Z: number, p: number, distribuicao: Distribuicao = 'vizinhos'): boolean {
  for (let h = 0; h < 3; h++) {
    const gs = L.grupos.filter((g) => g.fase === h);
    if (!gs.length) continue;
    if (gs.length % a) return false;
    const bs: Array<[number, number]> = [];
    for (let b = 0; b < a; b++) {
      let re = 0;
      let im = 0;
      gruposDoRamo(gs, a, b, distribuicao).forEach((g) =>
        g.bobinas.forEach((ci) => {
          const c = L.bobinas[ci];
          const ta = (c.a * p * DOIS_PI) / Z;
          const tb = (c.b * p * DOIS_PI) / Z;
          re += g.sinal * (Math.cos(ta) - Math.cos(tb));
          im += g.sinal * (Math.sin(ta) - Math.sin(tb));
        }),
      );
      bs.push([re, im]);
    }
    const m0 = Math.hypot(bs[0][0], bs[0][1]);
    if (bs.some((v) => Math.hypot(v[0] - bs[0][0], v[1] - bs[0][1]) > m0 * 0.02)) return false;
  }
  return true;
}
