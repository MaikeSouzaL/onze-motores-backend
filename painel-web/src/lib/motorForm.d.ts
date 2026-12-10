/** Tipos do formulário de motor (motorForm.js: o mesmo arquivo do painel antigo, testado em test/painel.test.js). */

export type Fio = { k: string; awg: string; mm?: number };
export type LinhaPasso = { x: string; e: string };
export type FormMotor = {
  marca: string;
  modelo: string;
  potencia: string;
  rotacao: string;
  voltagem: string;
  frequencia: string;
  fase: 'tri' | 'mono';
  amperagem: string;
  polos: string;
  ranhuras: string;
  diametro: string;
  pacote: string;
  sb: string;
  st: string;
  sh: string;
  camada: string;
  passosTri: string[];
  /** Espiras da primeira bobina (e de todas, quando as outras linhas ficam vazias). */
  espirasTri: string;
  /** Espiras de cada linha de `passosTri` (linha vazia: as da primeira). */
  espirasTriLista: string[];
  fioTri: Fio;
  ligacao: 'D' | 'Y';
  ramos: string;
  pontas: string;
  principal: LinhaPasso[];
  aux: LinhaPasso[];
  fioPrincipal: Fio;
  fioAux: Fio;
  partida: string;
  capacitor: string;
  rede: string;
  saida: string;
  bivolt: boolean;
  /** Trifásico: dir, yd (estrela-triângulo), sp (série-paralelo), pw (enrolamento parcial), soft ou inv. */
  partidaTri: string;
  /** dc/dv (Dahlander), 2e (dois enrolamentos), st (Steinmetz), ps (polo sombreado); vazio: motor comum. */
  especial: string;
  /** Dois enrolamentos: polos da outra velocidade. */
  polos2: string;
  /** Fio de alumínio no lugar do cobre. */
  aluminio: boolean;
  /** Grupos de cada ramo em paralelo ou de cada metade do bivolt: vizinhos ou opostos (de frente). */
  distribuicao: 'vizinhos' | 'opostos';
  ligacaoMono: string;
  observacoes: string;
  /** Link do vídeo do motor no YouTube, como foi digitado. */
  video: string;
  etiquetas: string[];
  etiquetaNova: string;
  fotoPlaca: string | null;
  fotos: string[];
  pdfUrl: string | null;
  pdfNome: string | null;
  pdfId: string | null;
  acervoId: string;
};

export declare const CAMADAS: Array<{ valor: string; texto: string }>;
export declare const NOME_PARTIDA: Record<string, { titulo: string; texto: string }>;
export declare const POLOS: number[];
export declare const PONTAS: string[];
export declare const RAMOS: string[];
export declare const MAX_FOTOS_MOTOR: number;
export declare const MAX_ETIQUETAS: number;
export declare const MAX_LETRAS_ETIQUETA: number;
export declare const CAMPOS_DA_PLACA: string[];
export declare function linkDoYoutube(texto: unknown): string | null;
export declare function numeroDe(t: unknown): number;
export declare function apenasNumero(t: unknown, decimal?: boolean): string;
export declare function semUnidadeNoFim(x: unknown, unidade: string): string;
export declare function rotacaoParaCampo(x: unknown): string;
export declare function potenciaEmCv(t: unknown): number;
export declare function polosDaRotacao(rotacao: unknown, frequencia: unknown): number;
export type LigacaoGrupos = 'serie' | 'paralelo' | 'outro';
export declare function modoDosGrupos(pontas: unknown, ramos: unknown): LigacaoGrupos;
export declare const CABOS_DOS_GRUPOS: Record<'serie' | 'paralelo', { pontas: string; ramos: string }>;
export declare function conferirPolos(polos: unknown, rotacao: unknown, frequencia: unknown, especial?: string | null): { certos: number; rpm: number; texto: string } | null;
export declare function limparEtiquetas(lista: unknown[]): string[];
export declare function codificarExtras(e: Record<string, unknown>): string;
export declare function lerExtras(s: unknown): Record<string, any>;
export declare function formVazio(): FormMotor;
export declare function lerArea(area: unknown): { sb: string; st: string; sh: string };
export declare function formDeMotor(m: any): FormMotor;
export declare function formParaDuplicar(f: FormMotor): FormMotor;
export declare function validar(f: FormMotor): Record<string, string>;
export declare function bobinagemDeForm(f: FormMotor, original?: any): any;
export declare function payloadDeForm(f: FormMotor, original?: any): Record<string, any>;
export declare function mudancasDoMotor(inicial: FormMotor, atual: FormMotor, op?: { original?: any; soPlaca?: boolean }): Record<string, any>;
export declare function resumoEnrolamento(f: FormMotor): string;
export declare function linhasTri(f: Pick<FormMotor, 'passosTri' | 'espirasTri' | 'espirasTriLista'>): LinhaPasso[];
export declare function espirasVariam(l: LinhaPasso[]): boolean;
export declare const PARTIDAS_TRI: string[];
export declare const ESPECIAIS: string[];
export declare function partidasDoForm(f: Pick<FormMotor, 'pontas'>): string[];
export declare function especialDoForm(f: Pick<FormMotor, 'fase' | 'especial'>): string | undefined;
export declare function polos2DoForm(f: Pick<FormMotor, 'fase' | 'especial' | 'polos2'>): number | undefined;
export declare function extrasDeForm(f: FormMotor): { xPartidaTri: string; xEspecial: string; xPolos2: string; xAl: string };
