/**
 * Esquema circular: o estator visto de frente, ranhuras em círculo, bobinas por fora e pontes
 * entre grupos por dentro. Porte de `circSVG` (HTML:1153-1192) e de `focusUI` (HTML:1262-1277).
 */
import { Bobina, EnrolamentoDesenho } from '../tipos';
import { descricaoFim, etiquetaPonta, ligacaoGrupos, nomesFases, RamoLigacao, semAuxiliar, polosSalientes, RECUO_SALIENTE } from '../ligacao';
import { DOIS_PI, GRAU } from '../util';
import { ComandoCaminho, Desenho, Folha } from './primitivas';
import { espirasDeSombra } from './sombra';

export interface OpcoesCircular {
  /** "Bobinas em mola" (`DRAW.mola`): bobinas onduladas. */
  mola?: boolean;
}

/** O que o `circSVG` calcula para cada grupo e o 3D reaproveita (no protótipo, campos `ord/eA/sB/lo/hi` do grupo). */
export interface InfoGrupoCircular {
  /** Índice em `R.grupos`. */
  indice: number;
  /** "U1", "V2", "P1", "A1"... (numeração só conta grupos com bobina). */
  nome: string;
  /** Grupo sem bobinas: não é desenhado. */
  vazio: boolean;
  /** Bobinas na ordem de enrolar: da mais larga para a mais estreita. */
  ord: Bobina[];
  /** Índices de `ord` em `R.bobinas`. */
  ordIdx: number[];
  /** Ranhura `a` da primeira bobina (onde está o começo "E") e `b` da última (o fim "S"); sem `% Z`. */
  eA: number;
  sB: number;
  /** Menor `a` e maior `b` do grupo (para centrar o rótulo). */
  lo: number;
  hi: number;
}

export interface DesenhoCircular extends Desenho {
  grupos: InfoGrupoCircular[];
  /** Centro do desenho, raio da circunferência das ranhuras e raio de cada ranhura. */
  centro: number;
  raioRanhuras: number;
  raioRanhura: number;
}

/** Texto do cartão "Esquema circular" do protótipo (HTML:1473). */
export const TEXTOS_CIRCULAR = {
  explicacao:
    'Estator visto de frente. As linhas de fora são as bobinas, cada uma entre as suas duas ranhuras. No modo normal elas ficam uma dentro da outra; no imbricado são iguais e se cruzam. A seta mostra o sentido da corrente em cada bobina: grupos vizinhos do mesmo enrolamento têm setas opostas, e é isso que forma os polos norte e sul. As linhas de dentro são as pontes entre grupos e as etiquetas amarelas são os cabos de saída. Bolinha cheia marca o começo do grupo; bolinha vazada, o fim. Cada grupo começa pela primeira bobina (a de fora, nos concêntricos) e termina na última, de onde sai a ponte para o grupo seguinte. Com um grupo isolado aparecem a ordem das bobinas (1ª, 2ª, 3ª) e, em tracejado, a passagem de uma para a outra.',
  tituloTresD: 'O mesmo enrolamento em 3D',
  dicaTresD:
    'Estator visto pelo lado das ligações, com o ferro meio transparente para deixar ver o cobre nas ranhuras. As cores, as pontes entre os grupos e os números dos cabos são os mesmos do esquema de cima.',
  dicaFoco:
    'A lista “Mostrar no desenho” também vale aqui. No computador, Ctrl + rodinha do mouse aproxima; toque duplo volta ao tamanho normal.',
  sequencia: 'Sequência de ligação, grupo a grupo',
  focoVazio: 'Toque em um grupo no desenho, ou escolha na lista, para ver só ele com a entrada, a saída e para onde cada ponta vai.',
} as const;

/**
 * Legenda das cores do cobre: uma entrada por fase. No monofásico, `segundo` diz o que acompanha o principal: o
 * auxiliar, a espira de sombra (polo sombreado) ou nada (a ficha só traz o principal).
 */
export function legendaFases(mono: boolean, segundo: 'auxiliar' | 'sombra' | 'nada' = 'auxiliar'): Array<{ fase: number; rotulo: string }> {
  return mono
    ? [
        { fase: 0, rotulo: 'Principal (trabalho)' },
        ...(segundo === 'nada' ? [] : [{ fase: 1, rotulo: segundo === 'sombra' ? 'Espira de sombra' : 'Auxiliar (partida)' }]),
      ]
    : [
        { fase: 0, rotulo: 'Fase U' },
        { fase: 1, rotulo: 'Fase V' },
        { fase: 2, rotulo: 'Fase W' },
      ];
}

export function desenharCircular(
  R: EnrolamentoDesenho,
  ramos: RamoLigacao[][] = ligacaoGrupos(R),
  opcoes: OpcoesCircular = {},
): DesenhoCircular {
  const Z = R.Z;
  const C = 310;
  const passoGraus = 360 / Z;
  const ang = (i: number): number => (-90 + (i + 0.5) * passoGraus) * GRAU;
  const P = (r: number, t: number): [number, number] => [C + r * Math.cos(t), C + r * Math.sin(t)];
  const saliente = polosSalientes(R);
  const nb = semAuxiliar(R) ? 1 : R.mono ? 2 : 3;
  let nMax = 1;
  R.grupos.forEach((g) => {
    nMax = Math.max(nMax, g.bobinas.length);
  });
  const step = Math.max(3.2, Math.min(9, 76 / (nb * (nMax + 1))));
  const bandW = (nMax + 1) * step;
  const RS = 180;
  const sr = Z > 60 ? 5 : Z > 40 ? 6.2 : 7.4;
  const r0 = RS + sr + 12;
  const occ: Record<number, number> = {};
  R.bobinas.forEach((c) => {
    [c.a % Z, c.b % Z].forEach((s) => {
      occ[s] = (occ[s] || 0) + 1;
    });
  });
  const nm = nomesFases(R.mono);
  const cnt = [0, 0, 0];
  const F = new Folha();
  const infos: InfoGrupoCircular[] = [];

  R.grupos.forEach((g, gi) => {
    if (!g.bobinas.length) {
      infos.push({ indice: gi, nome: '', vazio: true, ord: [], ordIdx: [], eA: 0, sB: 0, lo: 0, hi: 0 });
      return;
    }
    const comIdx = g.bobinas.map((ci) => ({ c: R.bobinas[ci], ci }));
    const ordPar = comIdx.slice().sort((x, y) => y.c.passo - x.c.passo || x.c.a - y.c.a);
    const ord = ordPar.map((p) => p.c);
    cnt[g.fase]++;
    let lo = 1e9;
    let hi = -1e9;
    const info: InfoGrupoCircular = {
      indice: gi,
      nome: nm[g.fase] + cnt[g.fase],
      vazio: false,
      ord,
      ordIdx: ordPar.map((p) => p.ci),
      eA: ord[0].a,
      sB: ord[ord.length - 1].b,
      lo: 0,
      hi: 0,
    };
    comIdx
      .slice()
      .sort((x, y) => x.c.passo - y.c.passo || x.c.a - y.c.a)
      .forEach(({ c, ci }, lv) => {
        const ids = { fase: c.fase, grupo: gi, bobina: ci };
        const rr = r0 + c.fase * bandW + lv * step;
        const d = saliente ? -passoGraus * RECUO_SALIENTE * GRAU : occ[c.a % Z] > 1 || occ[c.b % Z] > 1 ? passoGraus * 0.17 * GRAU : 0;
        const ta = ang(c.a) - d;
        const tb = ang(c.b) + d;
        lo = Math.min(lo, c.a);
        hi = Math.max(hi, c.b);
        const lapG = ord.length > 1 && ord.every((o) => o.passo === ord[0].passo);
        const rb = r0 + c.fase * bandW;
        const rpk = rb + bandW - step;
        const rad = (u: number): number => (lapG ? rb + (rpk - rb) * Math.pow(Math.sin(Math.PI * u), 0.75) : rr);
        {
          const len = (tb - ta) * (lapG ? rpk : rr);
          const nw = Math.max(3, Math.round(len / 11));
          const am = opcoes.mola ? Math.max(1, Math.min(3.4, step * 0.36)) : 0;
          const ns = am ? nw * 6 : Math.max(16, Math.round(len / 6));
          const z = Math.max(0.55, Math.min(1, step / 7));
          const cmds: ComandoCaminho[] = [];
          let q = P(RS + sr, ta);
          cmds.push({ c: 'M', x: q[0], y: q[1] });
          q = P(rad(0), ta);
          cmds.push({ c: 'L', x: q[0], y: q[1] });
          if (!am && !lapG) {
            q = P(rr, tb);
            cmds.push({ c: 'A', rx: rr, ry: rr, rot: 0, grande: tb - ta > Math.PI ? 1 : 0, varrer: 1, x: q[0], y: q[1] });
          } else {
            for (let s = 1; s < ns; s++) {
              const u = s / ns;
              q = P(rad(u) + am * Math.sin(u * nw * DOIS_PI), ta + (tb - ta) * u);
              cmds.push({ c: 'L', x: q[0], y: q[1] });
            }
          }
          q = P(rad(1), tb);
          cmds.push({ c: 'L', x: q[0], y: q[1] });
          q = P(RS + sr, tb);
          cmds.push({ c: 'L', x: q[0], y: q[1] });
          const tm = (ta + tb) / 2;
          const dr = g.sinal > 0 ? 1 : -1;
          const q0 = P(rad(0.5), tm);
          const tx = -Math.sin(tm) * dr * z;
          const ty = Math.cos(tm) * dr * z;
          const nx = Math.cos(tm) * z;
          const ny = Math.sin(tm) * z;
          F.caminho(cmds, 'bobina', ids);
          F.poligono(
            [
              [q0[0] + tx * 7, q0[1] + ty * 7],
              [q0[0] - tx * 4 + nx * 4.6, q0[1] - ty * 4 + ny * 4.6],
              [q0[0] - tx * 4 - nx * 4.6, q0[1] - ty * 4 - ny * 4.6],
            ],
            'seta',
            ids,
          );
        }
        {
          const k = ord.indexOf(c);
          const n = ord.length;
          const q = lapG ? P(rpk + 8, (ta + tb) / 2) : P(rr, ta + (tb - ta) * (0.5 + (k - (n - 1) / 2) * 0.1));
          if (n > 1) F.texto(q[0], q[1] + 3.4, k + 1 + 'ª', 'ordem-bobina', ids);
          if (k < n - 1) {
            const prox = ord[k + 1];
            const rl = RS - sr - 9 - k * 5;
            const t1 = ang(c.b);
            const t2 = ang(prox.a);
            const a1 = P(RS - sr, t1);
            const a2 = P(rl, t1);
            const a3 = P(rl, t2);
            const a4 = P(RS - sr, t2);
            F.caminho(
              [
                { c: 'M', x: a1[0], y: a1[1] },
                { c: 'L', x: a2[0], y: a2[1] },
                { c: 'A', rx: rl, ry: rl, rot: 0, grande: (c.b - prox.a) * passoGraus > 180 ? 1 : 0, varrer: 0, x: a3[0], y: a3[1] },
                { c: 'L', x: a4[0], y: a4[1] },
              ],
              'elo-bobina',
              ids,
            );
          }
        }
      });
    info.lo = lo;
    info.hi = hi;
    infos.push(info);
    if (R.grupos.length <= 48) {
      const q = P(r0 + nb * bandW + 6, (ang(lo) + ang(hi)) / 2);
      F.texto(q[0], q[1] + 3.5, info.nome, 'rotulo-grupo', { fase: g.fase, grupo: gi });
    }
  });

  for (let i = 0; i < Z; i++) {
    const q = P(RS, ang(i));
    F.circulo(q[0], q[1], sr, 'ranhura', { ranhura: i });
    if (Z <= 60 || i % 2 === 0) F.texto(q[0], q[1] + 2.9, i + 1, 'numero-ranhura', { ranhura: i });
  }

  // Espira de sombra: um anel achatado entre as ranhuras e a primeira bobina, no fim de cada polo.
  espirasDeSombra(R).forEach((e) => {
    const t1 = ang(e.ini);
    const t2 = ang(e.fim);
    const [ri, rf] = [RS + sr + 1.5, RS + sr + 7];
    const grande = t2 - t1 > Math.PI ? 1 : 0;
    const p1 = P(rf, t1);
    const p2 = P(rf, t2);
    const p3 = P(ri, t2);
    const p4 = P(ri, t1);
    F.caminho(
      [
        { c: 'M', x: p1[0], y: p1[1] },
        { c: 'A', rx: rf, ry: rf, rot: 0, grande, varrer: 1, x: p2[0], y: p2[1] },
        { c: 'L', x: p3[0], y: p3[1] },
        { c: 'A', rx: ri, ry: ri, rot: 0, grande, varrer: 0, x: p4[0], y: p4[1] },
        { c: 'Z' },
      ],
      'espira-sombra',
      { fase: 1, grupo: e.grupo },
    );
  });

  // Nos polos salientes as pontas ficam em cima dos lados da própria bobina: o vão é largo e leva as de dois polos.
  const off = saliente ? -passoGraus * RECUO_SALIENTE * GRAU : passoGraus * 0.3 * GRAU;
  const daLetra = saliente ? 6 : passoGraus * 0.42;
  const rIn = RS - sr;
  const endT = (gi: number, isE: boolean): number => (isE ? ang(infos[gi].eA) - off : ang(infos[gi].sB) + off);
  let li = 0;
  const etiquetas: number[][] = [];
  const marca = (t: number, fase: number, isE: boolean, gi: number): void => {
    const q = P(rIn - 2.5, t);
    const e = P(rIn - 11, t + (isE ? -1 : 1) * daLetra * GRAU);
    const ids = { fase, grupo: gi };
    F.circulo(q[0], q[1], 2.6, 'marca-ponta', ids, !isE);
    F.texto(e[0], e[1] + 4, isE ? 'E' : 'S', 'letra-ponta', ids);
  };
  ramos.forEach((brs, ph) => {
    let jn = 0;
    brs.forEach((br) =>
      br.passos.forEach((st, k) => {
        const tin = endT(st.grupo, st.entra);
        const tout = endT(st.grupo, !st.entra);
        const ids = { fase: ph, grupo: st.grupo };
        const lead = (t: number, n: string | number): void => {
          let rt = 104 - (li++ % 3) * 18;
          let q = P(rt - 9, t);
          // Duas pontas quase no mesmo ângulo (o Dahlander tem o meio de uma fase ao lado do começo de outra): a
          // etiqueta que cairia em cima de outra vai para o raio livre mais perto.
          const livre = ([x, y]: number[]): boolean => etiquetas.every(([a, b]) => Math.abs(a - x) >= 17 || Math.abs(b - y) >= 15);
          if (!livre(q)) {
            const outro = [104, 86, 68, 50, 122].find((r) => livre(P(r - 9, t)));
            if (outro) {
              rt = outro;
              q = P(rt - 9, t);
            }
          }
          etiquetas.push(q);
          const p1 = P(rIn - 5, t);
          const p2 = P(rt, t);
          F.caminho(
            [
              { c: 'M', x: p1[0], y: p1[1] },
              { c: 'L', x: p2[0], y: p2[1] },
            ],
            'ponte',
            ids,
          );
          F.etiqueta(q[0], q[1], n, ids);
        };
        if (k === 0) lead(tin, br.inicio);
        if (k === br.passos.length - 1) lead(tout, etiquetaPonta(br.fim));
        else {
          const nx = br.passos[k + 1];
          const t2 = endT(nx.grupo, nx.entra);
          const rj = 152 - ph * 15 - (jn++ % 2) * 7;
          let dl = t2 - tout;
          while (dl > Math.PI) dl -= DOIS_PI;
          while (dl < -Math.PI) dl += DOIS_PI;
          const b1 = P(rIn - 5, tout);
          const b2 = P(rj, tout);
          const b3 = P(rj, t2);
          const b4 = P(rIn - 5, t2);
          F.caminho(
            [
              { c: 'M', x: b1[0], y: b1[1] },
              { c: 'L', x: b2[0], y: b2[1] },
              { c: 'A', rx: rj, ry: rj, rot: 0, grande: 0, varrer: dl > 0 ? 1 : 0, x: b3[0], y: b3[1] },
              { c: 'L', x: b4[0], y: b4[1] },
            ],
            'ponte',
            { fase: ph, ponte: [st.grupo, nx.grupo] },
          );
        }
        marca(tin, ph, st.entra, st.grupo);
        marca(tout, ph, !st.entra, st.grupo);
      }),
    );
  });
  const base = F.desenho(620, 620, 'Esquema circular do enrolamento com as pontes entre grupos e os cabos numerados.');
  return { ...base, grupos: infos, centro: C, raioRanhuras: RS, raioRanhura: sr };
}

/* ---------- foco: o que mostrar ao escolher um grupo (HTML:1262-1277) ---------- */

export interface OpcaoFoco {
  /** 'all', 'ph0'.. (só uma fase) ou 'g:U1' (um grupo). */
  chave: string;
  rotulo: string;
}

export interface FocoGrupo {
  chave: string;
  /** "Grupo U1". */
  rotulo: string;
  nome: string;
  /** Índice em `R.grupos`. */
  grupo: number;
  /** Grupos vizinhos na ligação (anterior e próximo do ramo). */
  vizinhos: number[];
  /** Ranhuras (0 a Z-1) usadas pelo grupo, `a` e `b` de cada bobina. */
  ranhuras: number[];
  /** Texto explicativo, uma frase por linha: o grupo, a entrada "E" e a saída "S". */
  linhas: string[];
}

export interface FocoCircular {
  /** Lista do seletor "Mostrar no desenho", na ordem do protótipo (Tudo, fases, grupos). */
  opcoes: OpcaoFoco[];
  /** Detalhe de cada grupo, na ordem de ligação. */
  grupos: FocoGrupo[];
}

/** Dados do seletor "Mostrar no desenho" e do texto de cada grupo; precisa do resultado de {@link desenharCircular}. */
export function focoCircular(
  R: EnrolamentoDesenho,
  ramos: RamoLigacao[][],
  grupos: InfoGrupoCircular[],
): FocoCircular {
  const Z = R.Z;
  const nm = nomesFases(R.mono);
  // Sem auxiliar só há um enrolamento: escolher "só o principal" não muda nada.
  const pn = semAuxiliar(R) ? [] : R.mono ? ['Só o principal (trabalho)', 'Só o auxiliar (partida)'] : ['Só a fase U', 'Só a fase V', 'Só a fase W'];
  const E = (v: boolean): string => (v ? 'E (começo)' : 'S (fim)');
  const opcoes: OpcaoFoco[] = [{ chave: 'all', rotulo: 'Tudo' }];
  pn.forEach((t, i) => opcoes.push({ chave: 'ph' + i, rotulo: t }));
  const lista: FocoGrupo[] = [];
  ramos.forEach((brs, ph) =>
    brs.forEach((br) =>
      br.passos.forEach((st, k) => {
        const g = R.grupos[st.grupo];
        const gi = grupos[st.grupo];
        const name = nm[ph] + st.num;
        const key = 'g:' + name;
        const pv = k ? br.passos[k - 1] : null;
        const nx = k < br.passos.length - 1 ? br.passos[k + 1] : null;
        const other = (o: { grupo: number; num: number; entra: boolean }, isEntry: boolean): string => {
          const og = grupos[o.grupo];
          const oe = isEntry ? o.entra : !o.entra;
          return `ponte para o ${E(oe)} do grupo ${nm[ph] + o.num}, na ranhura ${((oe ? og.eA : og.sB) % Z) + 1}`;
        };
        const conn = (isE: boolean): string =>
          isE === st.entra
            ? pv
              ? other(pv, false)
              : `recebe o cabo ${br.inicio}`
            : nx
              ? other(nx, true)
              : typeof br.fim === 'string'
                ? 'fica ' + descricaoFim(br.fim)
                : `sai no cabo ${br.fim}`;
        opcoes.push({ chave: key, rotulo: 'Grupo ' + name });
        const ranhuras: number[] = [];
        g.bobinas.forEach((ci) => {
          const c = R.bobinas[ci];
          ranhuras.push(c.a % Z, c.b % Z);
        });
        const mais = gi.ord.length > 1;
        lista.push({
          chave: key,
          rotulo: 'Grupo ' + name,
          nome: name,
          grupo: st.grupo,
          vizinhos: [pv, nx].filter((o): o is NonNullable<typeof o> => !!o).map((o) => o.grupo),
          ranhuras,
          linhas: [
            `Grupo ${name}, ${g.bobinas.length} bobina${g.bobinas.length > 1 ? 's, enroladas nesta ordem' : ''}: ${gi.ord
              .map((c, i) => (mais ? i + 1 + 'ª, ' : '') + ((c.a % Z) + 1) + '–' + ((c.b % Z) + 1) + ' (' + c.espiras + ' espiras)')
              .join('; ')}.`,
            `E (começo), ranhura ${(gi.eA % Z) + 1}${mais ? ', na 1ª bobina' : ''}: ${conn(true)}.`,
            `S (fim), ranhura ${(gi.sB % Z) + 1}${mais ? ', na última bobina' : ''}: ${conn(false)}.`,
          ],
        });
      }),
    ),
  );
  return { opcoes, grupos: lista };
}
