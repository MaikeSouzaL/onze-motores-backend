/**
 * Tipos públicos da biblioteca de rebobinagem.
 *
 * Convenções (iguais às do protótipo HTML, em pt-BR):
 * - Ranhuras e bobinas usam índices a partir de 0. `b` pode passar de Z (o desenho usa `% Z`).
 * - Fase: no trifásico 0=U, 1=V, 2=W; no monofásico 0=principal, 1=auxiliar.
 * - Passo (`passo`) é o "span" do protótipo: o notado na ficha como "1:x" vale `x - 1`.
 */

/** Falha de cálculo: nunca lançamos exceção por dado ruim. */
export interface ErroCalculo {
  ok: false;
  /** Código estável para a UI decidir o que mostrar. */
  codigo: string;
  /** Mensagem em pt-BR (a mesma do protótipo). */
  erro: string;
}

/** Aviso não bloqueante do cálculo. */
export interface Aviso {
  codigo: string;
  texto: string;
}

export type Partida = 'cp' | 'fd' | 'psc' | 'c2' | 'rev';
/**
 * Partida do trifásico (como o motor é ligado para arrancar): direta, estrela-triângulo, série-paralelo,
 * enrolamento parcial (part winding), soft-starter ou inversor de frequência.
 */
export type PartidaTri = 'dir' | 'yd' | 'sp' | 'pw' | 'soft' | 'inv';
/**
 * Motores que não são o de uma velocidade comum: Dahlander de conjugado constante (triângulo / dupla estrela) ou
 * variável (estrela / dupla estrela), dois enrolamentos independentes (duas velocidades), trifásico ligado em rede
 * monofásica com capacitor (Steinmetz) e monofásico de polo sombreado (espira de sombra, sem auxiliar).
 */
export type TipoLigacaoEspecial = 'dc' | 'dv' | '2e' | 'st' | 'ps';
export type Rede = 'fn' | 'ff';
export type TipoEnrolamento = 'mono' | 'conc' | 'polos' | 'imb' | 'imbc' | 'dupla';
export type CamadaFicha = 'auto' | 'imb' | 'imbc' | 'polos' | 'conc' | 'dupla';
export type Ligacao = 'D' | 'Y';
/**
 * Quais grupos de uma fase vão em cada ramo em paralelo (ou em cada metade do bivolt e das 9/12 pontas):
 * - 'vizinhos': grupos lado a lado (1 e 2 num ramo, 3 e 4 no outro);
 * - 'opostos': grupos de frente um para o outro (1 e 3 num ramo, 2 e 4 no outro). Cada ramo fica com polos
 *   espalhados pela volta toda, e a força no rotor fica igual dos dois lados.
 */
export type Distribuicao = 'vizinhos' | 'opostos';
export type Maquina = 'motor' | 'sub' | 'ger';

/** Lado de uma bobina: cada bobina vai da ranhura `a` à ranhura `b`. */
export interface Bobina {
  fase: number;
  a: number;
  b: number;
  passo: number;
  sinal: 1 | -1;
  /** Peso para o fator de enrolamento (espiras, ou seno do passo no cálculo pelo núcleo). */
  peso: number;
  /** Índice do grupo em `grupos`. */
  grupo: number;
  espiras?: number;
  /** Auxiliar dividindo ranhura com outra bobina do auxiliar. */
  compartilhada?: boolean;
  /** Auxiliar dividindo ranhura com o principal. */
  comPrincipal?: boolean;
}

export interface Grupo {
  fase: number;
  sinal: 1 | -1;
  /** Índices em `bobinas`. */
  bobinas: number[];
  /** Dahlander: a metade da fase em que o grupo entra (0: do cabo 1, 2 ou 3 ao meio; 1: do meio ao fim). */
  metade?: 0 | 1;
}

/** Resultado de `layoutTri`/`layoutMonoSpans`/`layoutMono`. */
export interface Disposicao {
  bobinas: Bobina[];
  grupos: Grupo[];
  tipo: TipoEnrolamento;
}

export interface DisposicaoMono {
  bobinas: Bobina[];
  grupos: Grupo[];
  /** Passo polar em ranhuras. */
  ts: number;
  /** Bobinas por grupo do principal / do auxiliar. */
  nm: number;
  na: number;
  /** Deslocamento do auxiliar em ranhuras e em graus elétricos. */
  deslocamento: number;
  graus: number;
  /** Principal imbricado (todos os passos iguais). */
  imbricadoPrincipal?: boolean;
  /** Só no cálculo pelo núcleo. */
  modo?: 'iguais' | 'livres';
  forcado?: boolean;
  iguais?: boolean;
}

/** Fio: `fios` condutores em mão, da bitola `awg`. */
export interface Fio {
  fios: number;
  awg: number;
  /** Diâmetro do cobre em mm (do condutor dominante, se misto). */
  diametro: number;
  /** Seção total de cobre em mm². */
  area: number;
  alternativas: Fio[];
  /** Seção pedida passa de 6 fios AWG 6. */
  muitoGrosso?: boolean;
  /** Saiu mais fino que AWG 40. */
  muitoFino?: boolean;
  /** Combinação de bitolas: [fios, awg][]. */
  misto?: Array<[number, number]>;
  /** Texto pronto ("2 × AWG 19"). */
  texto?: string;
  /** Área isolada: soma de fios × (diâmetro com esmalte)². */
  areaIsolada?: number;
  /** Veio do enrolamento original. */
  original?: boolean;
}

/** Espaço útil da ranhura (HTML:744). */
export interface RanhuraUtil {
  area: number;
  isolante: number;
  util: number;
}

export type BaseCorrente = 'placa' | 'potencia' | 'fio' | 'ranhura';

/** Enrolamento resolvido: o que os desenhos, a ligação e o 3D precisam. */
export interface EnrolamentoDesenho {
  mono: boolean;
  tipo: TipoEnrolamento;
  ramos: number;
  Z: number;
  polos: number;
  bobinas: Bobina[];
  grupos: Grupo[];
  ligacao: Ligacao | null;
  /** Grupos de cada ramo em paralelo: vizinhos (padrão) ou opostos. */
  distribuicao?: Distribuicao;
  /** Trifásico: como ele parte (sem: direta). */
  partidaTri?: PartidaTri;
  /** Duas velocidades, Steinmetz ou polo sombreado (sem: motor comum). */
  especial?: TipoLigacaoEspecial;
  /** Os polos da outra velocidade: dois enrolamentos, ou a alta rotação do Dahlander (`polos` é a baixa). */
  polos2?: number;
  /** Fio de alumínio no lugar do cobre. */
  aluminio?: boolean;
  bivolt: boolean;
  partida?: Partida;
  pontas: number;
  p9d: boolean;
  rede?: Rede;
  saida?: number;
  tensao: number;
  /** Texto do capacitor, como veio da ficha/placa. */
  capacitor?: string;
  maquina?: Maquina;
}

/** Campos comuns às respostas de `calcularFicha` e `calcularNucleo`. */
export interface ResultadoEnrolamento extends EnrolamentoDesenho {
  ok: true;
  avisos: Aviso[];
  origem: string;
  /** Fator de enrolamento do principal (ou da fase U). */
  kw: number;
  passoY: number;
  /** Tensão de fase. */
  Vf: number;
  frequencia: number;
  /** Espiras em série por fase. */
  N: number;
  condRanhura: number;
  /** Indução no entreferro (T), ou null se faltar diâmetro/pacote. */
  Bg: number | null;
  /** Fluxo por polo (Wb). */
  fluxo: number;
  Bt: number | null;
  By: number | null;
  areaRanhura: number;
  ranhuraUtil?: RanhuraUtil | null;
  ocupacao?: number | null;
  enchimento?: number | null;
  fio: Fio | null;
  fioAux?: Fio | null;
  /** Corrente de linha, de fase e por ramo (A). */
  IL?: number | null;
  If?: number;
  Ip?: number;
  kW?: number | null;
  base?: BaseCorrente | null;
  /** Densidade de corrente (A/mm²). */
  J?: number;
  /** Mono: bobinas do principal e do auxiliar. */
  principal?: Bobina[];
  auxiliar?: Bobina[];
  nm?: number;
  na?: number;
  modoAux?: string;
  imbricado?: boolean;
  iguais?: boolean;
  ts?: number;
  deslocamento?: number;
  graus?: number;
  kwAux?: number;
  /** Dahlander: fator de enrolamento na alta rotação (`kw` é o da baixa). */
  kwAlta?: number;
  /** Tri: espiras por bobina (as da bobina maior, quando cada bobina do grupo tem as suas). */
  espirasBobina: number;
  /** Tri: espiras de cada bobina do grupo, da maior para a menor, quando não são todas iguais. */
  espirasLista?: number[];
}

export const POLOS_VALIDOS = [2, 4, 6, 8, 10, 12];
