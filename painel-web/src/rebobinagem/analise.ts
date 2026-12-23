/**
 * O que dá para desenhar com uma ficha: a mesma decisão no app e no painel. Ninguém aqui lança exceção: o resultado
 * diz em qual dos três estados o desenho está (pronto, faltam dados, dado inconsistente).
 *
 * Regra do dono (22/12/2026): motor com os dados sempre tem desenho. O nome e as marcas da ficha (Dahlander, polo
 * sombreado, ventilador, bifásico) nunca impedem o desenho: no máximo entram como aviso. E o que falta só impede
 * quando o desenho depende dele (ranhuras, polos, passos do principal): voltagem, espiras e fio não mudam o desenho,
 * e sem o auxiliar sai o principal.
 */
import { AWG_MAX, AWG_MIN } from './awg';
import { calcularFicha, comPolosSalientes, type FichaEntrada, type ResultadoFicha } from './ficha';
import { CODIGOS_DE_FALTA, conferirFaltas, type Faltante, type LeituraMotor, type Suposicao } from './legado';
import type { Aviso, TipoLigacaoEspecial } from './tipos';

/* ---------- polos pela rotação ---------- */

const numero = (t: string | number | null | undefined): number => {
  const v = parseFloat(String(t ?? '').replace(',', '.'));
  return Number.isFinite(v) ? v : 0;
};

/** Polos de um motor de indução pela rotação (3535 rpm a 60 Hz = 2; 1750 = 4; 1150 = 6). 0 sem rotação. */
export function polosDaRotacao(rotacao: string | number | null | undefined, frequencia?: string | number | null): number {
  const rpm = numero(rotacao);
  const f = numero(frequencia) || 60;
  return rpm > 0 ? Math.max(2, 2 * Math.floor((60 * f) / rpm)) : 0;
}

/** Os polos de cada velocidade quando a placa traz duas rotações ("1730/3500", "880 e 1760"); vazio com uma só. */
export function polosDasRotacoes(rotacao: string | number | null | undefined, frequencia?: string | number | null): number[] {
  const rpms = (String(rotacao ?? '').match(/\d[\d.]*/g) ?? []).map((x) => Number(x.replace(/\./g, ''))).filter((x) => x >= 200 && x <= 3700);
  const polos = rpms.map((x) => polosDaRotacao(x, frequencia)).filter((p, i, l) => l.indexOf(p) === i);
  return polos.length === 2 ? polos : [];
}

/* ---------- a ficha incompleta ---------- */

/** Valores só para desenhar: não aparecem em lugar nenhum (o desenho não mostra tensão, espiras nem fio). */
const TENSAO_DA_PREVIA = 220;
const AWG_DA_PREVIA = 20;

const bitola = (n: number) => n >= AWG_MIN && n <= AWG_MAX;

/** Espiras de cada bobina; faltando alguma, todas entram com 1 (o desenho não depende delas). */
function espirasDe(passos: number[], espiras: number[]): number[] {
  const completas = espiras.length > 0 && (espiras.length === 1 || espiras.length === passos.length) && espiras.every((x) => x > 0);
  return completas ? espiras : passos.map(() => 1);
}

export type FichaDaPrevia = {
  /** A ficha pronta para desenhar (com os valores só da prévia no lugar do que falta e não muda o desenho). */
  F: FichaEntrada;
  /** Tudo o que falta para a ficha ficar completa (como no cadastro). */
  aindaFaltam: Faltante[];
  /** O que falta para o desenho sair: ranhuras, polos (rotação) ou passos. */
  faltamParaDesenhar: Faltante[];
  /** Entrou valor só da prévia: as contas de corrente, canal e indução não valem, e as espiras não são as do motor. */
  supostos: { tensao: boolean; espiras: boolean; fio: boolean };
};

/** Avisos que dependem de voltagem, espiras ou fio: com valor só da prévia no lugar deles, não valem nada. */
export const AVISOS_DE_ESPIRAS_E_FIO: readonly string[] = ['densidade_alta', 'inducao_fora', 'canal_nao_cabe', 'canal_apertado', 'espiras_sem_passo'];

/** Os avisos que a prévia mostra: os do desenho (passos, polos, ramos) ficam; os de corrente e canal só com os dados de verdade. */
export function avisosDaPrevia<T extends { codigo: string }>(avisos: T[], supostos: FichaDaPrevia['supostos']): T[] {
  if (!supostos.tensao && !supostos.espiras && !supostos.fio) return avisos;
  return avisos.filter((x) => !AVISOS_DE_ESPIRAS_E_FIO.includes(x.codigo));
}

export function fichaDaPrevia(bruta: FichaEntrada): FichaDaPrevia {
  const aindaFaltam = conferirFaltas(bruta);
  const F: FichaEntrada = { ...comPolosSalientes(bruta) };
  const supostos = { tensao: false, espiras: false, fio: false };
  if (!(F.tensao > 0)) {
    F.tensao = TENSAO_DA_PREVIA;
    supostos.tensao = true;
  }
  if (F.tipo === 'mono') {
    const ep = F.passosPrincipal.length ? espirasDe(F.passosPrincipal, F.espirasPrincipal) : F.espirasPrincipal;
    const ea = F.passosAux.length ? espirasDe(F.passosAux, F.espirasAux) : F.espirasAux;
    supostos.espiras = ep !== F.espirasPrincipal || ea !== F.espirasAux;
    F.espirasPrincipal = ep;
    F.espirasAux = ea;
    // O fio do auxiliar só conta quando há auxiliar (o polo sombreado não tem).
    if (!bitola(F.awgPrincipal) || (F.passosAux.length > 0 && !bitola(F.awgAux))) supostos.fio = true;
    if (!bitola(F.awgPrincipal)) F.awgPrincipal = AWG_DA_PREVIA;
    if (!bitola(F.awgAux)) F.awgAux = AWG_DA_PREVIA;
    if (!(F.fiosPrincipal >= 1)) F.fiosPrincipal = 1;
    if (!(F.fiosAux >= 1)) F.fiosAux = 1;
  } else {
    if (!(F.espirasTri > 0)) {
      F.espirasTri = 1;
      supostos.espiras = true;
    }
    if (F.espirasTriLista && !F.espirasTriLista.every((x) => x > 0)) {
      F.espirasTriLista = undefined;
      supostos.espiras = true;
    }
    if (!bitola(F.awgTri)) {
      F.awgTri = AWG_DA_PREVIA;
      supostos.fio = true;
    }
    if (!(F.fiosTri >= 1)) F.fiosTri = 1;
  }
  return { F, aindaFaltam, faltamParaDesenhar: conferirFaltas(F), supostos };
}

/** "ranhuras", "rotação ou polos", "passos do principal"...: o que falta para desenhar, dito curto para a faixa da prévia. */
export function nomeDaFalta(f: Faltante): string {
  if (f.campo === 'canal') return 'ranhuras';
  if (f.campo === 'rotacao') return 'rotação ou polos';
  if (f.campo === 'passe') return 'passos do principal';
  if (f.campo === 'auxiliar.passe') return 'passos do auxiliar';
  if (f.campo === 'voltagem') return 'voltagem';
  if (f.campo === 'bitolaFio') return 'fio';
  return 'espiras';
}

/** "ranhuras e rotação ou polos", "ranhuras, polos e passos": a lista curta, sem repetir. */
export function listaDeFaltas(l: Faltante[]): string {
  const nomes = [...new Set(l.map(nomeDaFalta))];
  if (nomes.length <= 1) return nomes[0] ?? '';
  return `${nomes.slice(0, -1).join(', ')} e ${nomes[nomes.length - 1]}`;
}

/* ---------- a análise ---------- */

export type EstadoDesenho = 'pronto' | 'faltam' | 'inconsistente';

export type Analise = {
  estado: EstadoDesenho;
  leitura: LeituraMotor;
  /** Ficha numérica pronta para calcular (null quando faltam dados). */
  F: FichaEntrada | null;
  /** Ficha mesmo incompleta, para preencher o cadastro. */
  fichaBruta: FichaEntrada;
  R: ResultadoFicha | null;
  /**
   * O desenho saiu com a ficha ainda incompleta (`faltando` diz o quê): voltagem, espiras ou fio entraram com um valor
   * qualquer, só para desenhar. As contas (corrente, densidade, canal) e as espiras de `R` não valem.
   */
  soDesenho: boolean;
  /** O tipo que valeu para o cálculo: o da ficha ou o que o nome do motor diz. */
  especial?: TipoLigacaoEspecial;
  /** Mensagem do cálculo quando o dado é inconsistente. */
  erro: string | null;
  codigoErro: string | null;
  faltando: Faltante[];
  suposicoes: Suposicao[];
};

/** Calcula uma ficha já lida. Também usado quando a tela muda uma opção (ex.: cabos de saída). */
export function calcularLeitura(leitura: LeituraMotor, fichaBruta: FichaEntrada, suposicoesExtra?: Suposicao[]): Analise {
  const faltando = leitura.faltando;
  const suposicoes = suposicoesExtra ?? leitura.suposicoes;
  const base = { leitura, fichaBruta, suposicoes, faltando, soDesenho: false, especial: (leitura.ficha ?? fichaBruta).especial };
  // Ficha incompleta: o que falta e não muda o desenho entra com um valor qualquer; sem o auxiliar, sai o principal.
  const previa = leitura.ficha ? null : fichaDaPrevia(fichaBruta);
  const semAuxiliar = !!previa && previa.faltamParaDesenhar.length > 0 && previa.faltamParaDesenhar.every((f) => f.campo.startsWith('auxiliar.'));
  if (previa && previa.faltamParaDesenhar.length && !semAuxiliar) return { ...base, estado: 'faltam', F: null, R: null, erro: null, codigoErro: null };
  let F: FichaEntrada = leitura.ficha ?? { ...(previa as NonNullable<typeof previa>).F, ...(semAuxiliar ? { semAuxiliar } : {}) };
  let R = calcularFicha(F);
  if (R.ok === false && podeSerConsequente(F, R.codigo, leitura.resumo)) {
    const Fc: FichaEntrada = { ...F, consequente: true };
    const Rc = calcularFicha(Fc);
    if (Rc.ok) [F, R] = [Fc, Rc];
  }
  if (R.ok === false) {
    if (CODIGOS_DE_FALTA.includes(R.codigo)) return { ...base, estado: 'faltam', F: null, R: null, erro: R.erro, codigoErro: R.codigo };
    const certas = R.codigo === 'polar_nao_inteiro' ? ranhurasProvaveis(F.ranhuras, F.polos) : null;
    const erro = certas ? `${R.erro} O comum é ${certas} ranhuras: conte de novo.` : R.erro;
    return { ...base, estado: 'inconsistente', F, R: null, erro, codigoErro: R.codigo };
  }
  const semPassos = avisoSemPassos(F, R);
  if (!previa) return { ...base, estado: 'pronto', F, R: semPassos ? { ...R, avisos: [semPassos, ...R.avisos] } : R, erro: null, codigoErro: null };
  const soDesenho = previa.supostos.tensao || previa.supostos.espiras || previa.supostos.fio;
  return { ...base, estado: 'pronto', soDesenho, F, R: { ...R, avisos: avisosDaFichaIncompleta(R, previa.supostos, faltando, semPassos) }, erro: null, codigoErro: null };
}

/**
 * Monofásico em que o passo passa de um polo, ou em que o polo não dá ranhura inteira: pode ser de polos consequentes
 * (metade dos grupos, todos no mesmo sentido), como os WEG de lava roupas e de ventilador, de 6 e 8 polos. Se a ficha
 * diz que há um grupo por polo, ou se a rotação da placa pede outros polos, o erro é outro.
 */
function podeSerConsequente(F: FichaEntrada, codigo: string, resumo: LeituraMotor['resumo']): boolean {
  if (F.tipo !== 'mono' || F.consequente || F.especial === 'ps' || !(F.polos >= 4)) return false;
  if (codigo !== 'passo_maior_polar' && codigo !== 'polar_nao_inteiro') return false;
  if (resumo.gruposPorFase && resumo.gruposPorFase !== F.polos / 2) return false;
  return !resumo.polosDaPlaca || resumo.polosDaPlaca === F.polos;
}

/** Ranhuras dos estatores que existem de verdade nos motores pequenos e médios. */
const RANHURAS_COMUNS = [12, 16, 18, 20, 24, 28, 30, 32, 36, 40, 42, 44, 48, 54, 60, 72];

/**
 * A contagem de ranhuras parece errada (23, 25, 33...): a mais perto que existe e fecha com os polos, até 2 de
 * diferença. Null quando a anotada existe ou quando não dá para saber.
 */
export function ranhurasProvaveis(ranhuras: number, polos: number): number | null {
  if (!(ranhuras > 0) || !(polos >= 2) || RANHURAS_COMUNS.includes(ranhuras)) return null;
  const l = RANHURAS_COMUNS.filter((z) => z % polos === 0 && Math.abs(z - ranhuras) <= 2).sort((a, b) => Math.abs(a - ranhuras) - Math.abs(b - ranhuras));
  return l.length && !(l.length > 1 && Math.abs(l[0] - ranhuras) === Math.abs(l[1] - ranhuras)) ? l[0] : null;
}

/**
 * Motor já salvo com a contagem de ranhuras errada: `refazer` analisa o mesmo motor com a contagem provável, e se tudo
 * fechar o desenho sai com ela, com o aviso na frente. A ficha do cadastro continua com o número que a pessoa anotou.
 */
export function comRanhurasProvaveis(a: Analise, refazer: (ranhuras: number) => Analise): Analise {
  const [anotadas, polos] = [a.F?.ranhuras ?? 0, a.F?.polos ?? 0];
  const certas = a.estado === 'inconsistente' && a.codigoErro === 'polar_nao_inteiro' ? ranhurasProvaveis(anotadas, polos) : null;
  const b = certas ? refazer(certas) : null;
  if (!certas || !b?.R || b.F?.consequente) return a;
  const aviso = {
    codigo: 'ranhuras_nao_fecham',
    texto: `A ficha diz ${anotadas} ranhuras, e com ${polos} polos isso não fecha. Desenhei com ${certas}, que é o comum e bate com os passos. Conte as ranhuras no estator e corrija a ficha.`,
  };
  return { ...b, fichaBruta: a.fichaBruta, R: { ...b.R, avisos: [aviso, ...b.R.avisos] } };
}

/**
 * Trifásico sem os passos na ficha: ranhuras e polos já dão o enrolamento mais comum, e é ele que sai no desenho. Mas é
 * suposto, então o aviso vem na frente. (No monofásico não dá para supor: sem os passos do principal falta dado.)
 */
function avisoSemPassos(F: FichaEntrada, R: ResultadoFicha): Aviso | null {
  if (F.tipo !== 'tri' || F.passosTri.length) return null;
  const passos = [...new Set(R.bobinas.filter((b) => b.fase === 0).map((b) => b.passo))].sort((x, y) => y - x);
  return {
    codigo: 'passos_supostos',
    texto: `A ficha não traz os passos: desenhei o enrolamento mais comum para ${R.Z} ranhuras e ${R.polos} polos (${passos
      .map((x) => `1:${x + 1}`)
      .join(', ')}). Confira no motor antes de rebobinar.`,
  };
}

/** Os avisos do desenho de uma ficha incompleta: o que falta vem primeiro (a tela mostra só o primeiro). */
function avisosDaFichaIncompleta(R: ResultadoFicha, supostos: Parameters<typeof avisosDaPrevia>[1], faltando: Faltante[], semPassos: Aviso | null): Aviso[] {
  const avisos = avisosDaPrevia(R.avisos, supostos);
  const outras = faltando.filter((f) => f.campo !== 'auxiliar.passe');
  const falta = semPassos ?? avisos.find((x) => x.codigo === 'falta_auxiliar');
  const resto = avisos.filter((x) => x !== falta);
  if (!outras.length) return falta ? [falta, ...resto] : resto;
  const texto = falta
    ? `${falta.texto} Falta também: ${listaDeFaltas(outras)}.`
    : `A ficha ainda está sem ${listaDeFaltas(outras)}. O desenho é este mesmo; corrente e ocupação da ranhura só com a ficha completa.`;
  return [{ codigo: falta ? falta.codigo : 'ficha_incompleta', texto }, ...resto];
}

/* ---------- o que o nome do motor diz ---------- */

const NOME_DAHLANDER = /dahlander|dupla velocidade|duas velocidades/i;
const NOME_SOMBREADO = /p[oó]los? sombread|sombra/i;

/** Uma leitura com outra ficha (o tipo que o nome do motor diz, a outra velocidade...). */
export function leituraCom(leitura: LeituraMotor, F: FichaEntrada, suposicao?: Suposicao): LeituraMotor {
  const faltando = conferirFaltas(F);
  return { ...leitura, ficha: faltando.length ? null : F, faltando, suposicoes: suposicao ? [...leitura.suposicoes, suposicao] : leitura.suposicoes };
}

/**
 * O cálculo com o tipo que o nome do motor diz, quando a ficha não marca nenhum: "Dahlander" no trifásico e "polo
 * sombreado" no monofásico sem auxiliar. Vira valor suposto, para conferir; se os dados não fecharem assim, vale o
 * enrolamento comum.
 */
export function calcularComNome(leitura: LeituraMotor, F: FichaEntrada, nome: string): Analise {
  const comTipo = (especial: TipoLigacaoEspecial, suposicao: Suposicao): Analise => {
    const Fe: FichaEntrada = { ...F, especial };
    // A ficha que vai para o cadastro continua como estava: o tipo é só um palpite.
    return { ...calcularLeitura(leituraCom(leitura, Fe, suposicao), Fe), fichaBruta: F };
  };
  if (!F.especial && F.tipo === 'tri' && NOME_DAHLANDER.test(nome)) {
    const a = comTipo('dc', {
      campo: 'ligacao',
      codigo: 'dahlander_pelo_nome',
      texto: 'O nome diz duas velocidades: desenhei como Dahlander, com o triângulo por dentro. Confirme em “Tipo de motor” na ficha.',
    });
    if (a.estado !== 'inconsistente' && !a.R?.avisos.some((x) => x.codigo === 'passos_nao_batem')) return a;
    const comum = calcularLeitura(leitura, F);
    if (!comum.R) return comum;
    const aviso = { codigo: 'dahlander_nao_fecha', texto: 'O nome diz duas velocidades, mas estes dados não fecham um Dahlander: desenhei o enrolamento comum. Confira ranhuras, polos e passos.' };
    return { ...comum, R: { ...comum.R, avisos: [aviso, ...comum.R.avisos] } };
  }
  if (!F.especial && F.tipo === 'mono' && !F.passosAux.length && NOME_SOMBREADO.test(nome)) {
    return comTipo('ps', {
      campo: 'partida',
      codigo: 'sombreado_pelo_nome',
      texto: 'O nome diz polo sombreado e a ficha não tem auxiliar: desenhei com a espira de sombra. Confirme em “Partida e cabos” na ficha.',
    });
  }
  return calcularLeitura(leitura, F);
}

/** Duas velocidades com as duas rotações na placa ("1730/3500") e sem os polos da outra: saem das rotações. */
export function comOutraVelocidade(F: FichaEntrada, rotacao: string | number | null | undefined, frequencia?: string | number | null): FichaEntrada {
  if (F.polos2 || (F.especial !== 'dc' && F.especial !== 'dv' && F.especial !== '2e')) return F;
  const polos = polosDasRotacoes(rotacao, frequencia);
  if (polos.length !== 2) return F;
  if (!polos.includes(F.polos)) return F.polos >= 2 ? F : { ...F, polos: polos[0], polos2: polos[1] };
  return { ...F, polos2: polos[0] === F.polos ? polos[1] : polos[0] };
}
