/**
 * Espira de sombra do motor de polo sombreado: um anel de cobre em curto que abraça mais ou menos um terço de cada
 * polo. Quem faz o motor partir é ela: o motor gira do lado do polo sem espira para o lado com espira.
 */
import type { EnrolamentoDesenho } from '../tipos';
import { polosSalientes, RECUO_SALIENTE, temEspiraDeSombra } from '../ligacao';

export interface EspiraDeSombra {
  /** Índice em `R.grupos` do grupo (o polo) que ela abraça. */
  grupo: number;
  /** Começo e fim, em ranhuras (com casas decimais; pode passar de Z). */
  ini: number;
  fim: number;
}

/** Fração do polo sem espira, contada do lado de onde o motor gira. */
const LIVRE = 0.62;

/** Onde fica a espira de sombra de cada polo. Vazio quando o motor não é de polo sombreado. */
export function espirasDeSombra(R: Pick<EnrolamentoDesenho, 'mono' | 'grupos' | 'bobinas' | 'especial' | 'Z' | 'polos'>): EspiraDeSombra[] {
  if (!temEspiraDeSombra(R)) return [];
  const recuo = polosSalientes(R) ? RECUO_SALIENTE : 0;
  return R.grupos.flatMap((g, grupo) => {
    const l = g.bobinas.map((i) => R.bobinas[i]);
    if (!l.length) return [];
    // As bobinas do mesmo polo podem estar contadas uma volta adiante: todas perto da primeira.
    const c0 = (l[0].a + l[0].b) / 2;
    const lados = l.map((c) => {
      const volta = Math.round((c0 - (c.a + c.b) / 2) / R.Z) * R.Z;
      return [c.a + volta + recuo, c.b + volta - recuo];
    });
    // O miolo do polo: entre os lados de dentro. No imbricado apertado, a bobina mais estreita.
    let a = Math.max(...lados.map((x) => x[0]));
    let b = Math.min(...lados.map((x) => x[1]));
    if (b - a < (recuo ? 0.1 : 1)) [a, b] = lados.reduce((m, x) => (x[1] - x[0] < m[1] - m[0] ? x : m));
    return [{ grupo, ini: a + (b - a) * LIVRE, fim: b - Math.min(0.3, (b - a) * 0.08) }];
  });
}
