/**
 * Diagrama no estilo da placa do motor: bornes numerados numa grade, barras unindo os que ficam
 * emendados e fios da rede (L1, L2, L3). Porte de `plateSVG` (HTML:1362-1376) e `triPlate` (HTML:1378-1393).
 */
import { Desenho, Folha } from './primitivas';
import { Tradutor } from './texto-gerador';

/** Grade de bornes: cada linha é uma fileira de cabos (de cima para baixo). */
export type GradePlaca = number[][];

/** Um grupo de bornes emendados e, se for o caso, o fio da rede que chega nele ("L1"). */
export type LigacaoPlaca = [cabos: number[], rede?: string];

export interface PlacaMotor {
  /** "220 V" ou "Triângulo paralelo, 220 V". */
  titulo: string;
  grade: GradePlaca;
  ligacoes: LigacaoPlaca[];
  desenho: Desenho;
}

export const TEXTOS_PLACA = {
  titulo: 'Como aparece na placa do motor',
  dica: 'Cada círculo é um cabo numerado. Os que estão ligados pela barra amarela ficam emendados entre si. L1, L2 e L3 são os fios da rede.',
} as const;

/** Desenha uma placa de bornes. */
export function desenharPlaca(grade: GradePlaca, ligacoes: LigacaoPlaca[], traduz?: Tradutor): Desenho {
  const cols = grade[0].length;
  const rows = grade.length;
  const dx = 52;
  const dy = 46;
  const mx = 30;
  const my = 44;
  const W = mx * 2 + (cols - 1) * dx;
  const H = my * 2 + (rows - 1) * dy;
  const pos: Record<number, [number, number, number]> = {};
  grade.forEach((r, j) => r.forEach((n, i) => (pos[n] = [mx + i * dx, my + j * dy, j])));
  const F = new Folha(traduz);
  const hastes: Array<() => void> = [];
  ligacoes.forEach((g) => {
    const pts = g[0]
      .map((n) => pos[n])
      .filter(Boolean)
      .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    if (!pts.length) return;
    if (pts.length > 1) {
      F.caminho(
        pts.map((p, k) => ({ c: k ? ('L' as const) : ('M' as const), x: p[0], y: p[1] })),
        'barra-placa',
      );
    }
    if (g[1]) {
      const p = pos[Math.min(...g[0])] || pts[0];
      const baixo = p[2] !== 0;
      hastes.push(() => {
        F.caminho(
          [
            { c: 'M', x: p[0], y: p[1] },
            { c: 'L', x: p[0], y: baixo ? p[1] + 26 : p[1] - 26 },
          ],
          'fio',
        );
        F.texto(p[0], baixo ? p[1] + 40 : p[1] - 30, g[1] as string, 'nota');
      });
    }
  });
  hastes.forEach((f) => f());
  Object.keys(pos)
    .map(Number)
    .sort((a, b) => a - b)
    .forEach((n) => {
      const p = pos[n];
      F.circulo(p[0], p[1], 12, 'borne');
      F.texto(p[0], p[1] + 4, n, 'numero-borne');
    });
  return F.desenho(W, H, F.frase('Diagrama de ligação no estilo da placa do motor.'));
}

/**
 * Grade e ligações da placa de um fechamento trifásico (`triPlate`).
 * `pontas` é 3, 6, 9, 12 ou 90 (9 pontas em triângulo); `i` é a opção, na ordem de `opcoesFechamentoTri`.
 */
export function placaTri(pontas: number, i: number): { grade: GradePlaca; ligacoes: LigacaoPlaca[] } | undefined {
  const A = 'L1';
  const B = 'L2';
  const C = 'L3';
  const par = (o: { g: GradePlaca; gr: LigacaoPlaca[] }[]): { grade: GradePlaca; ligacoes: LigacaoPlaca[] } | undefined =>
    o[i] ? { grade: o[i].g, ligacoes: o[i].gr } : undefined;
  if (pontas === 3) return par([{ g: [[1, 2, 3]], gr: [[[1], A], [[2], B], [[3], C]] }]);
  if (pontas === 90)
    return par([
      { g: [[6, 4, 5], [7, 8, 9], [1, 2, 3]], gr: [[[1, 7, 6], A], [[2, 8, 4], B], [[3, 9, 5], C]] },
      { g: [[4, 5, 6], [7, 8, 9], [1, 2, 3]], gr: [[[1], A], [[2], B], [[3], C], [[4, 7]], [[5, 8]], [[6, 9]]] },
    ]);
  if (pontas === 12)
    return par([
      { g: [[6, 4, 5], [12, 10, 11], [7, 8, 9], [1, 2, 3]], gr: [[[1, 7, 12, 6], A], [[2, 8, 10, 4], B], [[3, 9, 11, 5], C]] },
      { g: [[4, 5, 6], [10, 11, 12], [7, 8, 9], [1, 2, 3]], gr: [[[1, 7], A], [[2, 8], B], [[3, 9], C], [[4, 5, 6]], [[10, 11, 12]]] },
      { g: [[4, 5, 6], [7, 8, 9], [12, 10, 11], [1, 2, 3]], gr: [[[1, 12], A], [[2, 10], B], [[3, 11], C], [[4, 7]], [[5, 8]], [[6, 9]]] },
      { g: [[10, 11, 12], [4, 5, 6], [7, 8, 9], [1, 2, 3]], gr: [[[1], A], [[2], B], [[3], C], [[4, 7]], [[5, 8]], [[6, 9]], [[10, 11, 12]]] },
    ]);
  if (pontas === 9)
    return par([
      { g: [[4, 5, 6], [7, 8, 9], [1, 2, 3]], gr: [[[1, 7], A], [[2, 8], B], [[3, 9], C], [[4, 5, 6]]] },
      { g: [[4, 5, 6], [7, 8, 9], [1, 2, 3]], gr: [[[1], A], [[2], B], [[3], C], [[4, 7]], [[5, 8]], [[6, 9]]] },
    ]);
  return par([
    { g: [[6, 4, 5], [1, 2, 3]], gr: [[[1, 6], A], [[2, 4], B], [[3, 5], C]] },
    { g: [[6, 4, 5], [1, 2, 3]], gr: [[[1], A], [[2], B], [[3], C], [[6, 4, 5]]] },
  ]);
}
