/**
 * Fechamento dos cabos: como ligar as pontas na rede, com os esquemas, as placas e as frases.
 * Porte de `fechTri` (HTML:1418-1427), `triConn` (HTML:1278-1296), `parOpts` (HTML:1394), `fechTriOld`
 * (HTML:1193-1207), `fechMono` (HTML:1295-1314), `fechMono6` (HTML:1428-1444) e `fechGer` (HTML:1516-1521).
 *
 * No protótipo as opções vivem em estado de tela (`FECH.sel`, `FECH.inv`, `DRAW.show`); aqui são parâmetros.
 * Sempre devolve tudo (esquema elétrico, esquema interno e placa): quem usa decide o que mostrar.
 */
import { EnrolamentoDesenho } from '../tipos';
import { ramosEquilibrados } from '../enrolamento';
import { fraseCapacitor } from '../capacitor';
import { dahlander, semAuxiliar, temEspiraDeSombra } from '../ligacao';
import { nf } from '../util';
import {
  desenharCircuitoMono,
  desenharCircuitoReversivel,
  desenharFechamentoTri,
  desenharFechamentoTriSimples,
  desenharInternoMono,
  desenharLigacaoInterna,
  OpcaoFechamentoTri,
} from './esquemas';
import { desenharDahlander, opcoesDahlander, placaDahlander } from './dahlander';
import { desenharPlaca, GradePlaca, LigacaoPlaca, placaTri, PlacaMotor, TEXTOS_PLACA } from './placa';
import { Desenho } from './primitivas';
import { Tradutor, tradutorDe } from './texto-gerador';

/** Tensão alta de um bivolt (o dobro, e 220 V para 105 a 130 V): `hiV` (HTML:1190). */
export function tensaoAlta(v: number): number {
  return v >= 105 && v <= 130 ? 220 : v * 2;
}

/** Tensão comercial mais próxima (2 %), senão a arredondada: `nomV` (HTML:1191). */
export function tensaoNominal(v: number): number {
  for (const x of [110, 127, 220, 380, 440, 660, 760]) if (Math.abs(v - x) / x < 0.02) return x;
  return Math.round(v);
}

export const TEXTOS_FECHAMENTO = {
  legendaEsquema: 'Cada caixinha é um grupo de bobinas, com o número dele dentro da fase. A bolinha marca o começo do grupo.',
  tituloMetades: 'Por dentro de cada metade',
  tituloInternoMono: 'Por dentro do motor',
  legendaInternoMono: 'Cada caixinha é um grupo de bobinas, com o número dele. A bolinha marca o começo do grupo.',
  inverterTri: 'Para inverter o sentido de rotação, troque duas fases quaisquer entre si.',
} as const;

/* ---------- trifásico ---------- */

/** As formas de fechar o trifásico para o número de pontas (`triConn`). */
export function opcoesFechamentoTri(R: EnrolamentoDesenho): OpcaoFechamentoTri[] {
  if (dahlander(R)) return opcoesDahlander(R);
  const vD = R.ligacao === 'D' ? R.tensao : R.tensao / Math.sqrt(3);
  const vY = vD * Math.sqrt(3);
  if (R.pontas === 3) {
    return [
      {
        titulo: R.ligacao === 'Y' ? 'Estrela fechada por dentro' : 'Triângulo fechado por dentro',
        tensao: R.tensao,
        metades: 1,
        modo: R.ligacao === 'Y' ? 'Y' : 'D',
        r: '1',
        s: '2',
        t: '3',
        unir: '',
        fechadoPorDentro: true,
      },
    ];
  }
  if (R.pontas === 9 && R.p9d) {
    return [
      { titulo: 'Triângulo paralelo', tensao: vD, metades: 2, modo: 'D', arranjo: 'P', finaisInternos: true, r: '1, 6 e 7', s: '2, 4 e 8', t: '3, 5 e 9', unir: '' },
      { titulo: 'Triângulo série', tensao: 2 * vD, metades: 2, modo: 'D', arranjo: 'S', finaisInternos: true, r: '1', s: '2', t: '3', unir: '4 com 7; 5 com 8; 6 com 9' },
    ];
  }
  if (R.pontas === 12) {
    return [
      { titulo: 'Triângulo paralelo', tensao: vD, metades: 2, modo: 'D', arranjo: 'P', r: '1, 6, 7 e 12', s: '2, 4, 8 e 10', t: '3, 5, 9 e 11', unir: '' },
      { titulo: 'Estrela paralela', tensao: vY, metades: 2, modo: 'Y', arranjo: 'P', r: '1 e 7', s: '2 e 8', t: '3 e 9', unir: '4, 5 e 6 juntos; 10, 11 e 12 juntos' },
      { titulo: 'Triângulo série', tensao: 2 * vD, metades: 2, modo: 'D', arranjo: 'S', r: '1 e 12', s: '2 e 10', t: '3 e 11', unir: '4 com 7; 5 com 8; 6 com 9' },
      { titulo: 'Estrela série', tensao: 2 * vY, metades: 2, modo: 'Y', arranjo: 'S', r: '1', s: '2', t: '3', unir: '4 com 7; 5 com 8; 6 com 9; 10, 11 e 12 juntos' },
    ];
  }
  if (R.pontas === 9) {
    return [
      { titulo: 'Estrela paralela', tensao: vY, metades: 2, modo: 'Y', arranjo: 'P', finaisInternos: true, r: '1 e 7', s: '2 e 8', t: '3 e 9', unir: '4, 5 e 6 juntos' },
      { titulo: 'Estrela série', tensao: 2 * vY, metades: 2, modo: 'Y', arranjo: 'S', finaisInternos: true, r: '1', s: '2', t: '3', unir: '4 com 7; 5 com 8; 6 com 9' },
    ];
  }
  return [
    { titulo: 'Triângulo', tensao: vD, metades: 1, modo: 'D', r: '1 e 6', s: '2 e 4', t: '3 e 5', unir: '' },
    { titulo: 'Estrela', tensao: vY, metades: 1, modo: 'Y', r: '1', s: '2', t: '3', unir: '4, 5 e 6 juntos' },
  ];
}

/** Rótulo do botão de uma opção: "Triângulo paralelo, 220 V". */
export function rotuloOpcaoTri(o: OpcaoFechamentoTri): string {
  if (o.velocidade) return `${o.titulo}, ${o.polos} polos`;
  return o.titulo + ', ' + nf(tensaoNominal(o.tensao)) + ' V';
}

/**
 * Quantos ramos em paralelo cada fase aceita (`parOpts`): só em 3 e 6 pontas, e só os que dividem os grupos
 * e dão ramos com a mesma tensão. Vazio quando só há uma opção (série).
 */
export function ramosPossiveis(R: EnrolamentoDesenho): number[] {
  if (dahlander(R)) return [];
  if (R.pontas !== 6 && R.pontas !== 3) return [];
  const gp = R.grupos.filter((g) => g.fase === 0).length;
  const ok = [1, 2, 3, 4, 5, 6, 8, 10, 12].filter((n) => gp % n === 0 && (n === 1 || ramosEquilibrados(R, n, R.Z, R.polos / 2, R.distribuicao)));
  return ok.length < 2 ? [] : ok;
}

export interface FechamentoTri {
  opcoes: OpcaoFechamentoTri[];
  /** Rótulo de cada opção ("Estrela, 380 V"), na mesma ordem. */
  rotulos: string[];
  selecionada: number;
  /** Ramos em paralelo possíveis; vazio se não há o que escolher. */
  ramosPossiveis: number[];
  /** Esquema elétrico: o fechamento (9 e 12 pontas) ou as ligações por dentro com o fechamento (3 e 6 pontas). */
  esquema: Desenho;
  /** Só em 9 e 12 pontas: as ligações por dentro de cada metade. */
  metades: { titulo: string; desenho: Desenho } | null;
  legendaEsquema: string;
  /** "Triângulo paralelo, 220 V." */
  titulo: string;
  /** "R em 1, 6, 7 e 12; S em ...". */
  texto: string;
  /** Inverter a rotação, estrela-triângulo etc. */
  dicas: string;
  /** Placa de bornes de cada opção. */
  placas: PlacaMotor[];
  textosPlaca: typeof TEXTOS_PLACA;
}

export interface OpcoesFechamento {
  /** Opção escolhida (índice em `opcoesFechamentoTri`); padrão 0. */
  opcao?: number;
  /** Monofásico de 6 cabos: sentido invertido (5 e 6 trocados). */
  invertido?: boolean;
  /** Gerador com bobina de excitação trifásica (`R.excTri` do protótipo). */
  excitacaoTrifasica?: boolean;
}

export function fechamentoTri(R: EnrolamentoDesenho, opcoes: OpcoesFechamento = {}): FechamentoTri {
  const tr = tradutorDe(R);
  const ops = opcoesFechamentoTri(R);
  const sel = opcoes.opcao !== undefined && opcoes.opcao >= 0 && opcoes.opcao < ops.length ? opcoes.opcao : 0;
  const o = ops[sel];
  if (o.velocidade) return fechamentoDahlander(R, ops, sel, tr);
  const gp = R.grupos.filter((g) => g.fase === 0).length;
  const seis = R.pontas === 6 || R.pontas === 3;
  const esquema = seis ? desenharLigacaoInterna(R, o) : desenharFechamentoTri(o);
  const metades = seis ? null : { titulo: tr(TEXTOS_FECHAMENTO.tituloMetades), desenho: desenharLigacaoInterna(R, null) };
  const texto =
    `R em ${o.r}; S em ${o.s}; T em ${o.t}.` +
    (o.unir ? ' Unir e isolar: ' + o.unir + '.' : '') +
    (o.finaisInternos
      ? o.modo === 'D'
        ? ' Os finais das segundas metades já vêm ligados por dentro aos cabos 2, 3 e 1.'
        : ' Os finais 10, 11 e 12 já vêm unidos por dentro.'
      : '') +
    (o.fechadoPorDentro ? ' O fechamento é feito por dentro: só saem 3 cabos e a tensão não pode ser mudada.' : '') +
    (seis
      ? ` Por dentro, cada fase tem ${R.ramos > 1 ? R.ramos + ' ramos em paralelo' : 'um ramo só'}, com ${gp / R.ramos} grupo${gp / R.ramos > 1 ? 's' : ''} em série${R.ramos > 1 ? ' em cada ramo' : ''}.`
      : '');
  const dicas =
    TEXTOS_FECHAMENTO.inverterTri +
    (R.pontas === 6
      ? ` Chave estrela-triângulo só serve em rede de ${nf(tensaoNominal(ops[0].tensao))} V, que é a tensão do triângulo; na partida o conjugado cai para cerca de um terço.`
      : '') +
    (o.arranjo === 'S' && o.modo === 'Y' && R.pontas === 12 ? ' A estrela em série costuma servir só para a partida.' : '') +
    (R.pontas === 6 && R.ramos > 1 ? ` Os ${R.ramos} ramos de cada fase já ficam unidos por dentro: saem só 6 cabos.` : '');
  const placas: PlacaMotor[] = [];
  ops.forEach((p, i) => {
    const q = placaTri(R.p9d ? 90 : R.pontas, i);
    if (!q) return;
    placas.push({ titulo: rotuloOpcaoTri(p), grade: q.grade, ligacoes: q.ligacoes, desenho: desenharPlaca(q.grade, q.ligacoes, tr) });
  });
  return {
    opcoes: ops,
    rotulos: ops.map(rotuloOpcaoTri),
    selecionada: sel,
    ramosPossiveis: ramosPossiveis(R),
    esquema,
    metades,
    legendaEsquema: tr(TEXTOS_FECHAMENTO.legendaEsquema),
    titulo: tr(`${o.titulo}, ${nf(tensaoNominal(o.tensao))} V.`),
    texto: tr(texto),
    dicas: tr(dicas),
    placas,
    textosPlaca: TEXTOS_PLACA,
  };
}

/** Dahlander: as opções são as duas velocidades, na mesma tensão da rede. */
function fechamentoDahlander(R: EnrolamentoDesenho, ops: OpcaoFechamentoTri[], sel: number, tr: Tradutor): FechamentoTri {
  const o = ops[sel];
  const V = nf(tensaoNominal(R.tensao));
  const texto =
    o.velocidade === 'baixa'
      ? `R em 1; S em 2; T em 3. Os cabos 4, 5 e 6 ficam soltos, cada um isolado. Por dentro, as duas metades de cada fase ficam em série, em ${o.modo === 'D' ? 'triângulo' : 'estrela'}: ${o.polos} polos.`
      : `R em 4; S em 5; T em 6. Unir e isolar: 1, 2 e 3 juntos. A rede entra pelo meio de cada fase e as duas metades ficam em paralelo (dupla estrela): ${o.polos} polos, o dobro da rotação da baixa.`;
  return {
    opcoes: ops,
    rotulos: ops.map(rotuloOpcaoTri),
    selecionada: sel,
    ramosPossiveis: [],
    esquema: desenharDahlander(R, o.velocidade as 'baixa' | 'alta'),
    metades: null,
    legendaEsquema: tr(TEXTOS_FECHAMENTO.legendaEsquema),
    titulo: tr(`${rotuloOpcaoTri(o)}, ${V} V.`),
    texto: tr(texto),
    dicas: tr(
      `Na placa nova, 1, 2 e 3 são 1U, 1V e 1W; 4, 5 e 6 são 2U, 2V e 2W. A rede é a mesma (${V} V) nas duas velocidades. Tire a rede de uma velocidade antes de ligar a outra: o 1, 2 e 3 só podem ser unidos sem rede neles. Confira o sentido nas duas; se uma girar ao contrário, troque duas fases só dela.`,
    ),
    placas: ops.map((p, i) => {
      const q = placaDahlander(i);
      return { titulo: rotuloOpcaoTri(p), grade: q.grade, ligacoes: q.ligacoes, desenho: desenharPlaca(q.grade, q.ligacoes, tr) };
    }),
    textosPlaca: TEXTOS_PLACA,
  };
}

/* ---------- trifásico, versão resumida (fechTriOld) ---------- */

export interface TabelaFechamento {
  colunas: string[];
  linhas: string[][];
}

export interface FechamentoTriSimples {
  introducao: string;
  /** 9 e 12 pontas: tensão, fechamento, cabos de R, S e T e o que unir. */
  tabela: TabelaFechamento | null;
  /** 6 e 3 pontas: um desenho para o triângulo e outro para a estrela. */
  desenhos: Array<{ titulo: string; legenda: string; desenho: Desenho }>;
  dicas: string[];
}

/** Resumo do fechamento do trifásico em tabela (9 e 12 pontas) ou em dois desenhos (`fechTriOld`). */
export function fechamentoTriSimples(R: EnrolamentoDesenho): FechamentoTriSimples {
  const vD = R.ligacao === 'D' ? R.tensao : R.tensao / Math.sqrt(3);
  const vY = vD * Math.sqrt(3);
  const colunas = ['Tensão', 'Fechamento', 'R', 'S', 'T', 'Unir e isolar'];
  const V = (v: number): string => nf(tensaoNominal(v)) + ' V';
  const inverter = TEXTOS_FECHAMENTO.inverterTri;
  if (R.pontas === 9) {
    return {
      introducao:
        'Cada fase sai em duas metades: 1–4 e 7 na fase U, 2–5 e 8 na V, 3–6 e 9 na W. Os finais das segundas metades ficam unidos por dentro, no ponto estrela, por isso saem só 9 cabos.',
      tabela: {
        colunas,
        linhas: [
          [V(vY), 'Estrela em paralelo', '1, 7', '2, 8', '3, 9', '4, 5 e 6 juntos'],
          [V(2 * vY), 'Estrela em série', '1', '2', '3', '4 com 7; 5 com 8; 6 com 9'],
        ],
      },
      desenhos: [],
      dicas: ['Para inverter o sentido de rotação, troque duas fases quaisquer entre si.'],
    };
  }
  if (R.pontas === 12) {
    return {
      introducao:
        'Cada fase sai em duas metades: 1–4 e 7–10 na fase U, 2–5 e 8–11 na V, 3–6 e 9–12 na W. Com os 12 cabos dá para fechar em quatro tensões.',
      tabela: {
        colunas,
        linhas: [
          [V(vD), 'Triângulo em paralelo', '1, 6, 7, 12', '2, 4, 8, 10', '3, 5, 9, 11', 'nada'],
          [V(vY), 'Estrela em paralelo', '1, 7', '2, 8', '3, 9', '4, 5 e 6 juntos; 10, 11 e 12 juntos'],
          [V(2 * vD), 'Triângulo em série', '1, 12', '2, 10', '3, 11', '4 com 7; 5 com 8; 6 com 9'],
          [V(2 * vY), 'Estrela em série', '1', '2', '3', '4 com 7; 5 com 8; 6 com 9; 10, 11 e 12 juntos'],
        ],
      },
      desenhos: [],
      dicas: ['A estrela em série costuma servir só para a partida. ' + inverter],
    };
  }
  return {
    introducao: '',
    tabela: null,
    desenhos: [
      { titulo: `Triângulo, ${V(vD)}.`, legenda: 'R em 1 e 6, S em 2 e 4, T em 3 e 5.', desenho: desenharFechamentoTriSimples('D') },
      { titulo: `Estrela, ${V(vY)}.`, legenda: 'R em 1, S em 2, T em 3. Una 4, 5 e 6 e isole.', desenho: desenharFechamentoTriSimples('Y') },
    ],
    dicas: [
      ...(R.ramos > 1 ? [`Os ${R.ramos} ramos de cada fase já ficam unidos por dentro: saem só 6 cabos.`] : []),
      `${inverter} Chave estrela-triângulo só serve em rede de ${V(vD)}, que é a tensão do triângulo; na partida o conjugado cai para cerca de um terço.`,
    ],
  };
}

/* ---------- monofásico ---------- */

export type VarianteMono = 'reversivel' | 'seis-cabos' | 'quatro-cabos' | 'dois-cabos' | 'sem-auxiliar';

export interface FechamentoMono {
  variante: VarianteMono;
  /** Em 6 cabos e sem auxiliar: paralelo (tensão baixa) e, no bivolt, série (tensão alta). */
  opcoes: Array<{ chave: 'P' | 'S'; rotulo: string }>;
  selecionada: number;
  invertido: boolean;
  /** Circuito do motor com os cabos numerados (e, em 6 cabos, a rede). */
  esquema: Desenho;
  /** Primeira frase em destaque ("220 V, em paralelo." / "2 cabos, 127 V."); vazia se não houver. */
  titulo: string;
  texto: string;
  /** Capacitores e chave centrífuga (`capFrase`): vazio se não houver. */
  fraseCapacitor: string;
  /** "Por dentro do motor": grupos de cada circuito (não vem no reversível). */
  interno: { titulo: string; desenho: Desenho; legenda: string } | null;
  placas: PlacaMotor[];
  textosPlaca: typeof TEXTOS_PLACA;
}

function placaMono(titulo: string, grade: GradePlaca, ligacoes: LigacaoPlaca[], tr: Tradutor): PlacaMotor {
  return { titulo, grade, ligacoes, desenho: desenharPlaca(grade, ligacoes, tr) };
}

/** Fechamento do monofásico: reversível, 6, 4 ou 2 cabos (`fechMono` e `fechMono6`). */
export function fechamentoMono(R: EnrolamentoDesenho, opcoes: OpcoesFechamento = {}): FechamentoMono {
  const tr = tradutorDe(R);
  const ff = R.rede === 'ff';
  const A = ff ? 'uma fase' : 'a fase';
  const B = ff ? 'a outra fase' : 'o neutro';
  const V = nf(R.tensao);
  const V2 = nf(tensaoAlta(R.tensao));
  const dj = ff ? ' Como são duas fases, use disjuntor bipolar, que desliga as duas juntas.' : '';
  const frase = fraseCapacitor(R);
  const interno = (): FechamentoMono['interno'] => ({
    titulo: tr(TEXTOS_FECHAMENTO.tituloInternoMono),
    desenho: desenharInternoMono(R),
    legenda: tr(TEXTOS_FECHAMENTO.legendaInternoMono),
  });
  const base = { textosPlaca: TEXTOS_PLACA, opcoes: [] as FechamentoMono['opcoes'], selecionada: 0, invertido: false };
  if (semAuxiliar(R)) {
    const biv = R.bivolt;
    const ops: FechamentoMono['opcoes'] = biv
      ? [
          { chave: 'P', rotulo: V + ' V, em paralelo' },
          { chave: 'S', rotulo: V2 + ' V, em série' },
        ]
      : [{ chave: 'P', rotulo: V + ' V' }];
    const sel = opcoes.opcao !== undefined && opcoes.opcao >= 0 && opcoes.opcao < ops.length ? opcoes.opcao : 0;
    const k = ops[sel].chave;
    const cabos = k === 'S' ? 'Um fio da rede em 1; o outro em 4. Una 2 e 3 entre si e isole.' : `${ff ? 'Uma fase' : 'A fase'} em 1${biv ? ' e 3' : ''}; ${B} em 2${biv ? ' e 4' : ''}.`;
    const resto = temEspiraDeSombra(R)
      ? ' Não tem auxiliar, capacitor nem chave: quem faz o motor partir é a espira de sombra. Ele gira do lado do polo sem espira para o lado com espira. Trocar os cabos não inverte o sentido: para inverter, vire o estator de lado.'
      : ' O auxiliar não está na ficha, então aqui está só o principal. Complete os passos e as espiras do auxiliar para ver a partida (cabos 5 e 6).';
    return {
      ...base,
      variante: 'sem-auxiliar',
      opcoes: ops,
      selecionada: sel,
      esquema: desenharCircuitoMono(R, { rede: { arranjo: k, duasFases: ff } }),
      titulo: `${ops[sel].rotulo}.`,
      texto: tr(cabos + resto + dj),
      fraseCapacitor: '',
      interno: interno(),
      placas: biv
        ? [
            placaMono(V + ' V', [[1, 3], [2, 4]], [[[1, 3], 'L1'], [[2, 4], 'L2']], tr),
            placaMono(V2 + ' V', [[1, 3], [2, 4]], [[[1], 'L1'], [[2, 3]], [[4], 'L2']], tr),
          ]
        : [placaMono(V + ' V', [[1, 2]], [[[1], 'L1'], [[2], 'L2']], tr)],
    };
  }
  if (R.partida === 'rev') {
    return {
      ...base,
      variante: 'reversivel',
      esquema: desenharCircuitoReversivel(R),
      titulo: `Reversível de 3 fios, ${V} V.`,
      texto: tr(
        `Os dois enrolamentos são iguais e têm um lado em comum (C). O capacitor permanente fica entre as outras duas pontas (A e F). ${ff ? 'Uma fase' : 'O neutro'} vai sempre no C; ${ff ? 'a outra fase' : 'a fase'} vai em A para girar num sentido e em F para girar no outro. No esquema circular, C é a emenda dos cabos 2 e 6, A é o cabo 1 e F é o cabo 5.${dj}`,
      ),
      fraseCapacitor: frase,
      interno: null,
      placas: [],
    };
  }
  const saida = R.saida;
  if ((saida !== 2 && saida !== 4) || (saida === 4 && !R.bivolt)) {
    const biv = R.bivolt;
    const ops: Array<{ chave: 'P' | 'S'; rotulo: string }> = biv
      ? [
          { chave: 'P', rotulo: V + ' V, em paralelo' },
          { chave: 'S', rotulo: V2 + ' V, em série' },
        ]
      : [{ chave: 'P', rotulo: V + ' V' }];
    const sel = opcoes.opcao !== undefined && opcoes.opcao >= 0 && opcoes.opcao < ops.length ? opcoes.opcao : 0;
    const inv = !!opcoes.invertido;
    const k = ops[sel].chave;
    const a = inv ? 6 : 5;
    const b = inv ? 5 : 6;
    const txt =
      k === 'P'
        ? biv
          ? `${ff ? 'Uma fase' : 'A fase'} em 1, 3 e ${a}; ${ff ? 'a outra fase' : 'o neutro'} em 2, 4 e ${b}.`
          : `${ff ? 'Uma fase' : 'A fase'} em 1 e ${a}; ${ff ? 'a outra fase' : 'o neutro'} em 2 e ${b}.`
        : `Um fio da rede em 1; o outro em 4 e ${b}. Una 2, 3 e ${a} entre si e isole.`;
    const placas = biv
      ? [
          placaMono(V + ' V', [[1, 3, 5], [2, 4, 6]], [[[1, 3, a], 'L1'], [[2, 4, b], 'L2']], tr),
          placaMono(V2 + ' V', [[1, 3, 5], [2, 4, 6]], [[[1], 'L1'], [[2, 3, a]], [[4, b], 'L2']], tr),
        ]
      : [placaMono(V + ' V', [[1, 5], [2, 6]], [[[1, a], 'L1'], [[2, b], 'L2']], tr)];
    return {
      ...base,
      variante: 'seis-cabos',
      opcoes: ops,
      selecionada: sel,
      invertido: inv,
      esquema: desenharCircuitoMono(R, { invertido: inv, rede: { arranjo: k, duasFases: ff } }),
      titulo: `${ops[sel].rotulo}${inv ? ', sentido invertido' : ''}.`,
      texto: tr(`${txt}${inv ? ' O 5 e o 6 trocaram de lugar; faça essa troca sempre com o motor parado.' : ''}${dj}`),
      fraseCapacitor: frase,
      interno: interno(),
      placas,
    };
  }
  // As emendas de dentro do motor aparecem tracejadas no esquema (antes só o texto falava delas).
  const esquema = desenharCircuitoMono(R, { emendas: saida === 2 ? [[5, 1], [6, 2]] : [[5, 3], [6, 4]] });
  if (saida === 2) {
    return {
      ...base,
      variante: 'dois-cabos',
      esquema,
      titulo: `2 cabos, ${V} V.`,
      texto: tr(
        `Por dentro, o 5 fica emendado no 1 e o 6 no 2. Saem só dois cabos: ${A} em 1 e ${B} em 2. Para inverter o sentido é preciso abrir o motor e trocar o 5 com o 6.${dj}`,
      ),
      fraseCapacitor: frase,
      interno: interno(),
      placas: [],
    };
  }
  return {
    ...base,
    variante: 'quatro-cabos',
    esquema,
    titulo: '4 cabos.',
    texto: tr(
      `Por dentro, o 5 fica emendado no 3 e o 6 no 4. ${V} V: ${A} em 1 e 3; ${B} em 2 e 4. ${V2} V: um fio da rede em 1; o outro em 4; una 2 e 3 e isole. Não dá para inverter o sentido sem abrir o motor.${dj}`,
    ),
    fraseCapacitor: frase,
    interno: interno(),
    placas: [
      placaMono(V + ' V', [[1, 3], [2, 4]], [[[1, 3], 'L1'], [[2, 4], 'L2']], tr),
      placaMono(V2 + ' V', [[1, 3], [2, 4]], [[[1], 'L1'], [[2, 3]], [[4], 'L2']], tr),
    ],
  };
}

/* ---------- gerador ---------- */

export interface FechamentoGerador {
  /** Trifásico: o texto sobre "rede" e "saída" e o fechamento comum. Monofásico: `null` (só as linhas). */
  tri: FechamentoTri | null;
  /** Primeira frase em destaque. */
  titulo: string;
  /** Texto de introdução (trifásico) ou de fechamento (monofásico). */
  texto: string;
  /** Monofásico: pares (como ligar, o que fazer). */
  linhas: Array<{ titulo: string; valor: string }>;
}

/** Fechamento do gerador (`fechGer`): no trifásico "a rede" é a saída; no monofásico a saída vai em 1 e 2. */
export function fechamentoGerador(R: EnrolamentoDesenho, opcoes: OpcoesFechamento = {}): FechamentoGerador {
  if (!R.mono) {
    return {
      tri: fechamentoTri(R, opcoes),
      titulo: 'No gerador, “a rede” é a saída.',
      texto:
        'Em estrela, as pontas 4, 5 e 6 unidas formam o neutro; 1, 2 e 3 são as fases de saída. Em triângulo não há neutro.' +
        (opcoes.excitacaoTrifasica ? ' Os 3 cabos da excitação (em estrela, sem neutro) vão ao regulador.' : '') +
        ' Leia o desenho abaixo trocando “rede” por “saída”.',
      linhas: [],
    };
  }
  const V = nf(R.tensao);
  const V2 = nf(tensaoAlta(R.tensao));
  const linhas = R.bivolt
    ? [
        { titulo: 'Saída em ' + V + ' V', valor: 'una 1 com 3 e 2 com 4: saída entre (1+3) e (2+4)' },
        { titulo: 'Saída em ' + V2 + ' V', valor: 'una 2 com 3 e isole: saída entre 1 e 4; o meio (2+3) dá ' + V + ' V para cada lado' },
      ]
    : [{ titulo: 'Saída ' + V + ' V', valor: '1 e 2' }];
  linhas.push({ titulo: 'Bobina de excitação', valor: '5 e 6 vão ao regulador (AVR), que alimenta o rotor pelas escovas' });
  return {
    tri: null,
    titulo: '',
    texto:
      'A chave seletora do gerador faz essa troca de série e paralelo. Confira as cores dos cabos com o esquema elétrico do modelo antes de soldar.',
    linhas,
  };
}

/** Resultado de {@link desenharFechamento}: o tipo certo para a máquina. */
export type Fechamento =
  | { tipo: 'trifasico'; fechamento: FechamentoTri }
  | { tipo: 'monofasico'; fechamento: FechamentoMono }
  | { tipo: 'gerador'; fechamento: FechamentoGerador };

/** Escolhe o fechamento pela máquina e pelo tipo de enrolamento, como `drawCards` (HTML:1473). */
export function desenharFechamento(R: EnrolamentoDesenho, opcoes: OpcoesFechamento = {}): Fechamento {
  if (R.maquina === 'ger') return { tipo: 'gerador', fechamento: fechamentoGerador(R, opcoes) };
  if (R.mono) return { tipo: 'monofasico', fechamento: fechamentoMono(R, opcoes) };
  return { tipo: 'trifasico', fechamento: fechamentoTri(R, opcoes) };
}
