/**
 * Os outros tipos de ligação, além de fechar os cabos para a tensão da rede (pedido do dono em 10/12/2026, depois
 * de pesquisa em material da WEG, USP, IFRN, UNIFOA e Eaton):
 * - partidas do trifásico: direta, estrela-triângulo, série-paralelo, enrolamento parcial (part winding),
 *   soft-starter e inversor de frequência;
 * - motores de duas velocidades: Dahlander (triângulo / dupla estrela, de conjugado constante, ou estrela / dupla
 *   estrela, de conjugado variável) e dois enrolamentos independentes;
 * - trifásico em rede monofásica com capacitor (Steinmetz);
 * - monofásico de polo sombreado (espira de sombra, sem bobina auxiliar).
 *
 * As partidas usam as mesmas tabelas de cabos do motor (`opcoesFechamentoTri`): estrela-triângulo é a estrela e o
 * triângulo da mesma tensão; série-paralelo é a série e o paralelo do mesmo fechamento; o enrolamento parcial é o
 * paralelo com uma metade de cada vez. Nada de numeração nova para os motores de uma velocidade.
 */
import type { EnrolamentoDesenho, PartidaTri, TipoLigacaoEspecial } from '../tipos';
import { nf } from '../util';
import { opcoesFechamentoTri, tensaoNominal } from './fechamento';
import type { OpcaoFechamentoTri } from './esquemas';

export const NOME_PARTIDA_TRI: Record<PartidaTri, { titulo: string; curto: string; texto: string }> = {
  dir: { titulo: 'Partida direta', curto: 'Direta', texto: 'Liga direto na tensão da rede. A corrente de partida fica de 6 a 8 vezes a nominal.' },
  yd: {
    titulo: 'Estrela-triângulo',
    curto: 'Estrela-triângulo',
    texto: 'Parte em estrela e, depois de embalar, passa para triângulo. A corrente e o conjugado da partida caem para cerca de um terço.',
  },
  sp: {
    titulo: 'Série-paralelo',
    curto: 'Série-paralelo',
    texto: 'Parte com as metades em série e, depois de embalar, passa para paralelo. A corrente e o conjugado da partida caem para cerca de um quarto.',
  },
  pw: {
    titulo: 'Enrolamento parcial (part winding)',
    curto: 'Enrolamento parcial',
    texto: 'Parte só com uma metade do enrolamento e logo liga a outra. A corrente da partida cai para cerca de dois terços e o conjugado para cerca da metade.',
  },
  soft: { titulo: 'Soft-starter', curto: 'Soft-starter', texto: 'A chave eletrônica sobe a tensão aos poucos. Os cabos ficam como na ligação da tensão da rede.' },
  inv: {
    titulo: 'Inversor de frequência',
    curto: 'Inversor',
    texto: 'O inversor parte e controla a rotação. Os cabos ficam como na ligação da tensão de saída do inversor.',
  },
};

export const NOME_ESPECIAL: Record<TipoLigacaoEspecial, { titulo: string; curto: string; texto: string }> = {
  dc: {
    titulo: 'Dahlander triângulo / dupla estrela',
    curto: 'Dahlander Δ/YY',
    texto: 'Duas velocidades num enrolamento só (uma o dobro da outra), conjugado constante: talhas, esteiras, máquinas.',
  },
  dv: {
    titulo: 'Dahlander estrela / dupla estrela',
    curto: 'Dahlander Y/YY',
    texto: 'Duas velocidades num enrolamento só (uma o dobro da outra), conjugado variável: ventiladores, exaustores e bombas.',
  },
  '2e': {
    titulo: 'Dois enrolamentos (duas velocidades)',
    curto: 'Dois enrolamentos',
    texto: 'Dois enrolamentos independentes nas mesmas ranhuras, cada um com os seus polos (6 e 8, 4 e 6...).',
  },
  st: {
    titulo: 'Trifásico em rede monofásica (Steinmetz)',
    curto: 'Steinmetz',
    texto: 'O trifásico ligado em triângulo numa rede monofásica, com um capacitor no terceiro cabo.',
  },
  ps: {
    titulo: 'Polo sombreado',
    curto: 'Polo sombreado',
    texto: 'Monofásico sem bobina auxiliar: a espira de cobre em curto (espira de sombra) em cada polo faz o motor girar.',
  },
};

/** Os especiais de cada tipo de motor, na ordem das escolhas. */
export const ESPECIAIS_TRI: TipoLigacaoEspecial[] = ['dc', 'dv', '2e', 'st'];
export const ESPECIAIS_MONO: TipoLigacaoEspecial[] = ['ps'];

/** Duas velocidades e polo sombreado mudam o enrolamento: o desenho automático não serve. */
export function especialSemDesenho(e: TipoLigacaoEspecial | undefined | null): string | null {
  if (e === 'dc' || e === 'dv') return 'Dahlander';
  if (e === 'ps') return 'Motor de polo sombreado';
  return null;
}

/** Um passo de como ligar: o que vai em cada fase da rede e o que unir. */
export type PassoLigacao = { titulo: string; r: string; s: string; t: string; unir: string };
export type ComoLigar = { titulo: string; passos: PassoLigacao[]; nota: string };

const passo = (titulo: string, o: Pick<OpcaoFechamentoTri, 'r' | 's' | 't' | 'unir'>): PassoLigacao => ({ titulo, r: o.r, s: o.s, t: o.t, unir: o.unir });
const rede = (o: OpcaoFechamentoTri) => `Rede de ${nf(tensaoNominal(o.tensao))} V`;

/** As partidas que fecham com os cabos deste motor (direta, soft-starter e inversor servem sempre). */
export function partidasPossiveis(R: EnrolamentoDesenho): PartidaTri[] {
  if (R.mono) return [];
  const ops = opcoesFechamentoTri(R);
  const yd = ops.some((d) => d.modo === 'D' && ops.some((y) => y.modo === 'Y' && y.arranjo === d.arranjo));
  const duas = ops.some((o) => o.arranjo === 'P') && ops.some((o) => o.arranjo === 'S');
  return ['dir', ...(yd ? (['yd'] as PartidaTri[]) : []), ...(duas ? (['sp', 'pw'] as PartidaTri[]) : []), 'soft', 'inv'];
}

/** Os números de um texto de cabos ("1, 6, 7 e 12" → [1, 6, 7, 12]). */
const numeros = (t: string) => (t.match(/\d+/g) ?? []).map(Number);
const juntar = (l: number[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} e ${l[l.length - 1]}`);

/**
 * O paralelo com só a primeira metade (cabos 1 a 6): o começo do enrolamento parcial. Os fechos de estrela (4, 5 e 6;
 * 10, 11 e 12) não vão à rede e já ficam feitos; os cabos da segunda metade que vão à rede esperam o segundo contator.
 */
function primeiraMetade(o: OpcaoFechamentoTri): PassoLigacao {
  const so = (t: string) => juntar(numeros(t).filter((n) => n <= 6));
  const fora = [...new Set([o.r, o.s, o.t].flatMap(numeros).filter((n) => n > 6))].sort((a, b) => a - b);
  return { titulo: '1. Partida só com a primeira metade', r: so(o.r), s: so(o.s), t: so(o.t), unir: [o.unir, fora.length ? `${juntar(fora)} ainda desligados` : ''].filter(Boolean).join('; ') };
}

/**
 * Como ligar para partir: um quadro por tensão de rede possível, com os passos (partida e depois funcionamento).
 * Vazio quando a partida não tem troca de cabos (direta, soft-starter, inversor) ou não fecha com este motor.
 */
export function comoPartir(R: EnrolamentoDesenho, partida: PartidaTri): ComoLigar[] {
  if (R.mono || !partidasPossiveis(R).includes(partida)) return [];
  const ops = opcoesFechamentoTri(R);
  if (partida === 'yd') {
    return ops
      .filter((d) => d.modo === 'D')
      .flatMap((d) => {
        const y = ops.find((o) => o.modo === 'Y' && o.arranjo === d.arranjo);
        if (!y) return [];
        return [
          {
            titulo: rede(d),
            passos: [passo('1. Partida em estrela', y), passo('2. Depois de embalar, em triângulo', d)],
            nota: `A chave estrela-triângulo só serve na rede de ${nf(tensaoNominal(d.tensao))} V, a tensão do triângulo.`,
          },
        ];
      });
  }
  if (partida === 'sp') {
    return ops
      .filter((p) => p.arranjo === 'P')
      .flatMap((p) => {
        const s = ops.find((o) => o.modo === p.modo && o.arranjo === 'S');
        if (!s) return [];
        return [
          {
            titulo: rede(p),
            passos: [passo(`1. Partida em série (${s.titulo.toLowerCase()})`, s), passo(`2. Depois de embalar, em paralelo (${p.titulo.toLowerCase()})`, p)],
            nota: `Na partida cada metade fica com metade da tensão. Só serve na rede de ${nf(tensaoNominal(p.tensao))} V, a tensão do paralelo.`,
          },
        ];
      });
  }
  if (partida === 'pw') {
    return ops
      .filter((p) => p.arranjo === 'P')
      .map((p) => ({
        titulo: rede(p),
        passos: [primeiraMetade(p), passo(`2. Logo depois, as duas metades (${p.titulo.toLowerCase()})`, p)],
        nota: 'A segunda metade entra em 1 a 2 segundos, com o motor ainda embalando. Não deixe o motor trabalhar só com uma metade.',
      }));
  }
  return [];
}

/**
 * Motores de duas velocidades e o de polo sombreado: como ligar cada velocidade (numeração da placa nova; a antiga
 * vem na nota). `'dahlander'`: o motor foi reconhecido pelo nome, sem dizer se é triângulo ou estrela por dentro
 * (por fora os dois ligam igual).
 */
export function duasVelocidades(e: TipoLigacaoEspecial | 'dahlander' | undefined | null, polos?: number, polos2?: number): ComoLigar | null {
  const antiga = 'Na numeração antiga, 1U, 1V e 1W são 1, 2 e 3; 2U, 2V e 2W são 4, 5 e 6.';
  const sentido = 'Confira o sentido nas duas velocidades: se inverter, troque duas fases dessa velocidade.';
  if (e === 'dc' || e === 'dv' || e === 'dahlander') {
    const baixa = e === 'dc' ? ' (triângulo)' : e === 'dv' ? ' (estrela)' : '';
    const texto =
      e === 'dahlander' ? 'Duas velocidades num enrolamento só, uma o dobro da outra. Por fora, o triângulo / dupla estrela e o estrela / dupla estrela ligam igual.' : NOME_ESPECIAL[e].texto;
    return {
      titulo: e === 'dahlander' ? 'Dahlander (duas velocidades)' : NOME_ESPECIAL[e].titulo,
      passos: [
        { titulo: `Baixa rotação${baixa}`, r: '1U', s: '1V', t: '1W', unir: '2U, 2V e 2W soltos e isolados' },
        { titulo: 'Alta rotação (dupla estrela)', r: '2U', s: '2V', t: '2W', unir: '1U, 1V e 1W juntos' },
      ],
      nota: `${texto} A alta é o dobro da baixa. ${antiga} ${sentido}`,
    };
  }
  if (e === 'ps') {
    return {
      titulo: NOME_ESPECIAL.ps.titulo,
      passos: [{ titulo: 'Os dois cabos na rede', r: '1 (fase)', s: '2 (neutro ou a outra fase)', t: '', unir: 'sem capacitor e sem chave de partida' }],
      nota: 'O sentido de giro vem do lado da espira de sombra: para inverter, desmonte e vire o estator (ou o pacote) de lado. Não dá para inverter trocando cabos.',
    };
  }
  if (e === '2e') {
    const p1 = polos ? ` (${polos} polos)` : '';
    const p2 = polos2 ? ` (${polos2} polos)` : '';
    return {
      titulo: NOME_ESPECIAL[e].titulo,
      passos: [
        { titulo: `Primeiro enrolamento${p1}`, r: '1U', s: '1V', t: '1W', unir: '2U, 2V e 2W soltos e isolados' },
        { titulo: `Segundo enrolamento${p2}`, r: '2U', s: '2V', t: '2W', unir: '1U, 1V e 1W soltos e isolados' },
      ],
      nota: `${NOME_ESPECIAL[e].texto} O enrolamento parado fica sempre isolado. ${antiga} ${sentido}`,
    };
  }
  return null;
}

/** Capacitor de trabalho do Steinmetz: 60 a 80 µF por kW (DIN 48501, 230 V), de 450 V. */
export function capacitorSteinmetz(kW: number): { min: number; max: number } | null {
  if (!(kW > 0)) return null;
  return { min: Math.round(kW * 60), max: Math.round(kW * 80) };
}

/** Trifásico numa rede monofásica (Steinmetz): o triângulo da menor tensão, a rede em dois cabos e o capacitor no terceiro. */
export function steinmetz(R: EnrolamentoDesenho, kW?: number | null): ComoLigar | null {
  if (R.mono) return null;
  const d = opcoesFechamentoTri(R)
    .filter((o) => o.modo === 'D')
    .sort((a, b) => a.tensao - b.tensao)[0];
  if (!d) return null;
  const c = capacitorSteinmetz(kW ?? 0);
  const V = nf(tensaoNominal(d.tensao));
  return {
    titulo: `Rede monofásica de ${V} V`,
    passos: [
      {
        titulo: `Em ${d.titulo.toLowerCase()}: a rede nos cabos do R e do S`,
        r: `${d.r} (fase)`,
        s: `${d.s} (a outra fase ou o neutro)`,
        t: `${d.t} (só no capacitor)`,
        unir: [d.unir, `capacitor entre o T e o R${c ? ` (${c.min} a ${c.max} µF, 450 V)` : ' (cerca de 70 µF por kW, 450 V)'}; para inverter o sentido, passe o capacitor para entre o T e o S`]
          .filter(Boolean)
          .join('; '),
      },
    ],
    nota: `O motor fica com uns dois terços da potência e pouca força na partida: serve para motores pequenos (até uns 2 cv) que partem sem carga pesada. A rede tem que ser de ${V} V, a tensão do triângulo.`,
  };
}
