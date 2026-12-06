/**
 * Estator em 3D: pacote de chapas com ranhuras. Porte de `e3Vals` e `e3Geo` (HTML:2580-2602) e da
 * geometria de `e3Draw` (HTML:2632-2664).
 *
 * Divergências deliberadas do protótipo:
 * - As medidas vêm de um objeto (o protótipo as lia dos campos da tela via `num('Z')` etc.).
 * - O desenho (sombra no chão, cotas do passo a passo, chapas empilhadas, cores) não faz parte do
 *   modelo: a UI usa `projetarPonto` e `modelo.meta` (`comprimento`, `raioInterno`...).
 * - Além da face da frente (única no protótipo) há também a de trás (`face-traseira`), descartada
 *   quando o pacote é visto pela frente.
 */
import { DOIS_PI } from '../util';
import { ConstrutorModelo } from './construtor';
import { Modelo3D } from './tipos';

/** Medidas do estator em mm, já completas (nada faltando). Mesmos nomes de `EntradaNucleo`. */
export interface MedidasEstator3D {
  /** Quantidade de ranhuras (0 = furo liso, sem ranhuras). */
  ranhuras: number;
  /** Diâmetro do furo (mm). */
  diametro: number;
  /** Comprimento do pacote (mm). */
  pacote: number;
  /** Largura do dente (mm). */
  larguraDente: number;
  /** Altura da coroa (mm). */
  alturaCoroa: number;
  /** Largura do fundo da ranhura (mm). */
  ranhuraFundo: number;
  /** Largura da boca da ranhura (mm). */
  ranhuraBoca: number;
  /** Profundidade da ranhura (mm). */
  ranhuraAltura: number;
}

/** O que o técnico já digitou (0/undefined = ainda falta). */
export interface EntradaMedidasEstator {
  ranhuras?: number;
  diametro?: number;
  /** Diâmetro externo da chapa: serve para deduzir a coroa quando ela não foi medida. */
  diametroExterno?: number;
  pacote?: number;
  larguraDente?: number;
  alturaCoroa?: number;
  ranhuraFundo?: number;
  ranhuraBoca?: number;
  ranhuraAltura?: number;
}

/** Quais medidas foram realmente informadas (as que faltam entram "pequenas" no desenho). */
export interface MedidasPresentes {
  ranhuras: boolean;
  diametro: boolean;
  pacote: boolean;
  larguraDente: boolean;
  alturaCoroa: boolean;
  ranhuraFundo: boolean;
  ranhuraBoca: boolean;
  ranhuraAltura: boolean;
}

const pos = (x: number | undefined): number => (x !== undefined && isFinite(x) && x > 0 ? x : 0);

/**
 * Completa as medidas que faltam com proporções do diâmetro (porte de `e3Vals`): o que falta
 * entra pequeno e cresce quando o técnico preencher. Limita ranhuras a 144.
 */
export function medidasEstator3D(E: EntradaMedidasEstator): { presentes: MedidasPresentes; medidas: MedidasEstator3D } {
  const sh0 = pos(E.ranhuraAltura);
  const De = pos(E.diametroExterno);
  const Dn = pos(E.diametro);
  const hyD = De > Dn && sh0 > 0 ? (De - Dn) / 2 - sh0 : 0;
  const Zr = Math.round(E.ranhuras && isFinite(E.ranhuras) ? E.ranhuras : 0);
  const k: MedidasPresentes = {
    ranhuras: Zr >= 6,
    diametro: Dn > 0,
    pacote: pos(E.pacote) > 0,
    larguraDente: pos(E.larguraDente) > 0,
    alturaCoroa: pos(E.alturaCoroa) > 0 || hyD > 0,
    ranhuraFundo: pos(E.ranhuraFundo) > 0,
    ranhuraBoca: pos(E.ranhuraBoca) > 0,
    ranhuraAltura: sh0 > 0,
  };
  const Z = k.ranhuras ? Math.min(144, Zr) : 0;
  const D = k.diametro ? Dn : 100;
  const p = Z ? (Math.PI * D) / Z : 0;
  let sh = k.ranhuraAltura ? sh0 : D * 0.07;
  let L = k.pacote ? pos(E.pacote) : D * 0.04;
  let hy = k.alturaCoroa ? (pos(E.alturaCoroa) > 0 ? pos(E.alturaCoroa) : hyD) : D * 0.06;
  const bt = k.larguraDente ? pos(E.larguraDente) : p * 0.5;
  let st = k.ranhuraBoca ? pos(E.ranhuraBoca) : Math.max(p - bt, p * 0.22);
  let sb = k.ranhuraFundo ? pos(E.ranhuraFundo) : st + (Z ? ((2 * Math.PI * sh) / Z) * 0.8 : 0);
  sh = Math.min(sh, D * 1.2);
  hy = Math.min(hy, D * 1.5);
  L = Math.min(L, D * 6);
  if (Z) {
    st = Math.min(st, ((2 * Math.PI * (D / 2 + sh * 0.15)) / Z) * 0.86);
    sb = Math.min(sb, ((2 * Math.PI * (D / 2 + sh)) / Z) * 0.88);
  }
  return {
    presentes: k,
    medidas: { ranhuras: Z, diametro: D, pacote: L, larguraDente: bt, alturaCoroa: hy, ranhuraFundo: sb, ranhuraBoca: st, ranhuraAltura: sh },
  };
}

/** Contorno 2D (em mm) do estator. */
export interface GeometriaEstator {
  /** Raio do furo e raio externo. */
  raioInterno: number;
  raioExterno: number;
  /** Contorno externo (96 pontos). */
  externo: Array<[number, number]>;
  /** Contorno interno: furo com as ranhuras (circular, sem ranhuras, se `ranhuras` = 0 ou ranhura rasa). */
  interno: Array<[number, number]>;
  /** Perfil de meia ranhura em (u, h): u = deslocamento lateral, h = profundidade; null sem ranhuras. */
  perfil: Array<[number, number]> | null;
  /** Cotas do perfil (largura da abertura, alturas do ressalto e do chanfro). Só com ranhuras. */
  w0?: number;
  h0?: number;
  h1?: number;
  c?: number;
}

/**
 * Contornos do estator (porte de `e3Geo`). `anguloBase` é o ângulo (rad) da ranhura 0; padrão π/2
 * (ranhura 0 no topo). O enrolamento usa `π/2 - passo/2` para o "meio" da ranhura 1 cair no topo.
 */
export function geometriaEstator(v: MedidasEstator3D, anguloBase?: number): GeometriaEstator {
  const Ri = v.diametro / 2;
  const Ro = Ri + v.ranhuraAltura + v.alturaCoroa;
  const Z = v.ranhuras;
  const out: Array<[number, number]> = [];
  const inn: Array<[number, number]> = [];
  const N = 96;
  const TP = DOIS_PI;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * TP;
    out.push([Ro * Math.cos(a), Ro * Math.sin(a)]);
  }
  if (!Z || v.ranhuraAltura < 0.05) {
    for (let i = 0; i < N; i++) {
      const a = (i / N) * TP;
      inn.push([Ri * Math.cos(a), Ri * Math.sin(a)]);
    }
    return { raioInterno: Ri, raioExterno: Ro, externo: out, interno: inn, perfil: null };
  }
  const sh = v.ranhuraAltura;
  const st = v.ranhuraBoca;
  const sb = v.ranhuraFundo;
  const w0 = Math.min(st * 0.55, Math.max(st * 0.32, 1.2));
  const h0 = Math.min(sh * 0.06 + 0.3, sh * 0.2);
  const h1 = Math.min(sh * 0.1, sh * 0.25);
  const c = Math.min(sb * 0.2, sh * 0.2);
  const prof: Array<[number, number]> = [
    [w0 / 2, 0],
    [w0 / 2, h0],
    [st / 2, h0 + h1],
    [sb / 2, sh - c],
    [sb / 2 - c, sh],
  ];
  const da = Math.atan2(w0 / 2, Ri);
  const seg = Math.max(1, Math.ceil((TP / Z - 2 * da) / (Math.PI / 36)));
  for (let s = 0; s < Z; s++) {
    const a = (anguloBase === undefined ? Math.PI / 2 : anguloBase) + (s * TP) / Z;
    const cs = Math.cos(a);
    const sn = Math.sin(a);
    const P = (u: number, h: number): [number, number] => [(Ri + h) * cs - u * sn, (Ri + h) * sn + u * cs];
    for (let j = 0; j < prof.length; j++) inn.push(P(-prof[j][0], prof[j][1]));
    for (let j = prof.length - 1; j >= 0; j--) inn.push(P(prof[j][0], prof[j][1]));
    const a0 = a + da;
    const a1 = a + TP / Z - da;
    for (let j = 1; j < seg; j++) {
      const t = a0 + ((a1 - a0) * j) / seg;
      inn.push([Ri * Math.cos(t), Ri * Math.sin(t)]);
    }
  }
  return { raioInterno: Ri, raioExterno: Ro, externo: out, interno: inn, perfil: prof, w0, h0, h1, c };
}

/**
 * Acrescenta ao construtor o ferro (paredes externas, paredes internas e anéis das faces) de uma
 * geometria de estator com comprimento `L`. Camadas: 1 externo, 2 interno, 3 anel.
 * Uso interno e do enrolamento; devolve o raio-limite do pacote (hipotenusa de Ro e L/2).
 */
export function adicionarFerro(b: ConstrutorModelo, G: GeometriaEstator, L: number, intensidadeInterna = 0.8): void {
  const hl = L / 2;
  const paredes = (P: Array<[number, number]>, sinal: number, interna: boolean): void => {
    const n = P.length;
    for (let i = 0; i < n; i++) {
      const A = P[i];
      const B = P[(i + 1) % n];
      const dx = B[0] - A[0];
      const dy = B[1] - A[1];
      const l = Math.hypot(dx, dy) || 1;
      b.face(
        interna ? 'ranhura' : 'ferro',
        interna ? 'parede-interna' : 'parede-externa',
        [
          [A[0], A[1], hl],
          [B[0], B[1], hl],
          [B[0], B[1], -hl],
          [A[0], A[1], -hl],
        ],
        [(sinal * dy) / l, (-sinal * dx) / l, 0],
        { camada: interna ? 2 : 1, intensidade: interna ? intensidadeInterna : 1 },
      );
    }
  };
  paredes(G.externo, 1, false);
  paredes(G.interno, -1, true);
  const anel = (z: number, nz: number, papel: 'face-frontal' | 'face-traseira'): void => {
    b.anel(
      'ferro-frente',
      papel,
      G.externo.map((q) => [q[0], q[1], z]),
      G.interno.map((q) => [q[0], q[1], z]),
      [0, 0, nz],
      { camada: 3 },
    );
  };
  anel(hl, 1, 'face-frontal');
  anel(-hl, -1, 'face-traseira');
}

/** Luz do protótipo para estator e enrolamento (HTML:2644). */
export const LUZ_ESTATOR: readonly [number, number, number] = [-0.42, 0.62, 0.66];

/**
 * Constrói o modelo 3D do estator (pacote de chapas com as ranhuras) a partir de medidas
 * completas (use `medidasEstator3D` se alguma faltar). Câmera padrão: distância 5 × raio-limite,
 * escala `0,4·min(W, 1,25·H)/limite`.
 * `meta`: `raioInterno`, `raioExterno`, `comprimento`, `ranhuras`.
 */
export function construirEstator3D(medidas: MedidasEstator3D, anguloBase?: number): Modelo3D {
  const G = geometriaEstator(medidas, anguloBase);
  const b = new ConstrutorModelo();
  adicionarFerro(b, G, medidas.pacote, 0.8);
  return b.construir({
    limite: Math.hypot(G.raioExterno, medidas.pacote / 2),
    luzDirecao: LUZ_ESTATOR,
    distanciaPadrao: 5,
    enquadramento: { tipo: 'esfera', fator: 0.4, fatorAltura: 1.25, deslocY: 0.01, deslocYAteZoom: 1.2 },
    meta: { raioInterno: G.raioInterno, raioExterno: G.raioExterno, comprimento: medidas.pacote, ranhuras: medidas.ranhuras },
  });
}
