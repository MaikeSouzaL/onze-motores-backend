/**
 * Ligação entre grupos: cabos de entrada/saída de cada ramo e sequência dos grupos.
 * Porte de `wiring` (HTML:1128-1142) e `seqRows` (HTML:1143-1152).
 *
 * Numeração dos cabos:
 * - mono: principal 1-2 (e 3-4 na segunda metade do bivolt); auxiliar 5-6;
 * - tri: U1=1, V1=2, W1=3, U2=4, V2=5, W2=6; segundo ramo (mais de 6 pontas) soma 6;
 * - 3 pontas: fim em estrela interna (`'Y'`) ou triângulo interno (`'i2'`, `'i3'`, `'i1'`);
 * - 9 pontas: Y ou D (`p9d`).
 */
import { gruposDoRamo } from './enrolamento';
import { EnrolamentoDesenho } from './tipos';

/** Fim de um ramo: número do cabo, 'Y' (ponto estrela interno) ou 'iN' (junto do cabo N). */
export type PontaFim = number | 'Y' | `i${number}`;

export interface PassoRamo {
  /** Índice em `grupos`. */
  grupo: number;
  /** Número do grupo dentro da fase (1, 2, 3...). */
  num: number;
  /** O ramo entra pelo começo do grupo (sentido do grupo)? */
  entra: boolean;
}

export interface RamoLigacao {
  inicio: number;
  fim: PontaFim;
  passos: PassoRamo[];
}

export type EntradaLigacao = Pick<EnrolamentoDesenho, 'mono' | 'grupos' | 'ramos' | 'bivolt' | 'pontas' | 'ligacao' | 'p9d' | 'distribuicao'>;

const VIZINHA = [2, 3, 1];

/** Para cada fase, a lista de ramos com cabo de entrada, cabo de saída e grupos em série. */
export function ligacaoGrupos(R: EntradaLigacao): RamoLigacao[][] {
  const W: RamoLigacao[][] = [];
  const nph = R.mono ? 2 : 3;
  for (let ph = 0; ph < nph; ph++) {
    const gs: number[] = [];
    R.grupos.forEach((g, i) => {
      if (g.fase === ph) gs.push(i);
    });
    const nb = R.mono ? (ph === 0 ? R.ramos : 1) : R.ramos;
    const br: RamoLigacao[] = [];
    for (let b = 0; b < nb; b++) {
      let s: number;
      let e: PontaFim;
      if (R.mono) {
        if (ph === 0) {
          const hf = R.bivolt ? Math.floor(b / (R.ramos / 2)) : 0;
          s = hf ? 3 : 1;
          e = hf ? 4 : 2;
        } else {
          s = 5;
          e = 6;
        }
      } else {
        const k = R.pontas > 6 && b ? 6 : 0;
        s = ph + 1 + k;
        e =
          R.pontas === 3
            ? R.ligacao === 'Y'
              ? 'Y'
              : (('i' + VIZINHA[ph]) as PontaFim)
            : R.pontas === 9 && b
              ? R.p9d
                ? (('i' + VIZINHA[ph]) as PontaFim)
                : 'Y'
              : ph + 4 + k;
      }
      br.push({
        inicio: s,
        fim: e,
        // Grupos vizinhos (1 e 2 | 3 e 4) ou opostos, de frente um para o outro (1 e 3 | 2 e 4).
        passos: gruposDoRamo(gs, nb, b, R.distribuicao).map((gi) => ({ grupo: gi, num: gs.indexOf(gi) + 1, entra: R.grupos[gi].sinal > 0 })),
      });
    }
    W.push(br);
  }
  return W;
}

/** Rótulos das fases: 'P','A' no mono, 'U','V','W' no tri. */
export function nomesFases(mono: boolean): string[] {
  return mono ? ['P', 'A'] : ['U', 'V', 'W'];
}

/** Texto da etiqueta de um cabo de fim: "=2" para 'i2'. */
export function etiquetaPonta(e: PontaFim): string | number {
  return typeof e === 'string' && e[0] === 'i' ? '=' + e.slice(1) : e;
}

/** Descrição do fim do ramo (HTML:1127). */
export function descricaoFim(e: PontaFim): string {
  return e === 'Y' ? 'no ponto estrela, por dentro' : typeof e === 'string' ? 'por dentro, junto do cabo ' + e.slice(1) : 'no cabo ' + e;
}

/** Sequência de ligação, uma linha por ramo, em texto (HTML:1143-1152). */
export function sequenciaLigacao(R: EntradaLigacao, W: RamoLigacao[][]): Array<{ rotulo: string; texto: string }> {
  const nm = nomesFases(R.mono);
  const E = (v: boolean): string => (v ? 'começo' : 'fim');
  const out: Array<{ rotulo: string; texto: string }> = [];
  W.forEach((brs, ph) =>
    brs.forEach((br) => {
      const st = br.passos;
      const n = (x: PassoRamo): string => nm[ph] + x.num;
      let t = `cabo ${br.inicio} no ${E(st[0].entra)} de ${n(st[0])}`;
      for (let k = 0; k < st.length - 1; k++) t += `; ${E(!st[k].entra)} de ${n(st[k])} com ${E(st[k + 1].entra)} de ${n(st[k + 1])}`;
      t += `; ${E(!st[st.length - 1].entra)} de ${n(st[st.length - 1])} ${descricaoFim(br.fim)}.`;
      out.push({ rotulo: R.mono ? (ph ? 'Auxiliar' : 'Principal') : 'Fase ' + nm[ph], texto: t });
    }),
  );
  return out;
}
