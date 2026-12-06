/**
 * Tipos do motor 3D genérico (modelo pré-calculado + projeção por quadro).
 *
 * Ideia central, diferente do protótipo (que recalculava a geometria a cada quadro dentro do
 * `canvas`): o MODELO é construído uma vez a partir das medidas/enrolamento e não depende da
 * câmera. A cada quadro só se chama `projetar(modelo, camera, saida)`, que devolve primitivas 2D
 * já ordenadas de trás para frente, sem as faces voltadas para trás. Nada de cor: cada primitiva
 * traz uma CHAVE DE ESTILO semântica e a UI decide como pintar.
 *
 * Sistema de coordenadas do modelo: x e y no plano da chapa (y para cima), z ao longo do eixo do
 * motor; unidades em mm (estator/enrolamento) ou raio do pacote = 1 (induzido).
 */

/** Ponto ou vetor 3D. */
export type Vec3 = readonly [number, number, number];

/**
 * Chave de estilo semântica. A UI mapeia cada uma para cor/traço (e pode ignorar as que não usar).
 * - Estator: `ferro` (parede externa do pacote), `ranhura` (paredes internas: ranhuras e furo),
 *   `ferro-frente` (anel da face frontal/traseira).
 * - Enrolamento: `fase1`/`fase2`/`fase3` (U, V, W) no trifásico; `principal`/`aux` no monofásico.
 * - Acessórios do monofásico: `capacitor-partida`, `capacitor-permanente`, `chave-aco`,
 *   `chave-contrapeso`, `chave-contato`.
 * - Induzido: `eixo`, `ferro`, `comutador`, `mica`, `escova`, `cobre` (bobinas).
 */
export type EstiloPrimitiva =
  | 'ferro'
  | 'ranhura'
  | 'ferro-frente'
  | 'fase1'
  | 'fase2'
  | 'fase3'
  | 'principal'
  | 'aux'
  | 'neutro'
  | 'capacitor-partida'
  | 'capacitor-permanente'
  | 'chave-aco'
  | 'chave-contrapeso'
  | 'chave-contato'
  | 'eixo'
  | 'comutador'
  | 'mica'
  | 'escova'
  | 'cobre';

/** Papel da primitiva dentro do conjunto (para filtros e destaques da UI). */
export type PapelPrimitiva =
  | 'parede-externa'
  | 'parede-interna'
  | 'face-frontal'
  | 'face-traseira'
  | 'lado-ranhura'
  | 'cabeca-frente'
  | 'cabeca-tras'
  | 'ponte'
  | 'cabo'
  | 'fio-curvo'
  | 'no'
  | 'corpo'
  | 'tampa'
  | 'fundo-ranhura'
  | 'dente'
  | 'lamina'
  | 'ressalto'
  | 'lado-a'
  | 'lado-b'
  | 'ponta-inicio'
  | 'ponta-fim';

/**
 * Forma da primitiva:
 * - `face`: polígono preenchido (quadrilátero ou disco); tem normal e é descartada de costas;
 * - `anel`: dois contornos preenchidos com regra par-ímpar (corte `corte` vértices no primeiro);
 * - `linha`: polilinha (o `projetar` a fatia em trechos para ordenar por profundidade);
 * - `ponto`: um vértice; `larguraMin` é o raio em px.
 */
export type TipoPrimitiva = 'face' | 'anel' | 'linha' | 'ponto';

/** Primitiva do modelo (sem coordenadas: elas ficam no buffer plano `vertices`). */
export interface PrimitivaModelo {
  tipo: TipoPrimitiva;
  estilo: EstiloPrimitiva;
  papel: PapelPrimitiva;
  /** Índice do primeiro vértice no buffer (cada vértice ocupa 3 doubles). */
  inicio: number;
  /** Quantidade de vértices. */
  n: number;
  /** Anel: quantos vértices tem o primeiro contorno. */
  corte: number;
  /**
   * Camada de pintura: ordena ANTES da profundidade. No estator/enrolamento:
   * 0 cobre de trás, 1 ferro externo, 2 ferro interno, 3 anel do ferro, 4 cobre da frente, 5 acessórios.
   */
  camada: number;
  /** Multiplicador estático de sombra (ex.: 0,8 nas paredes internas). Não é cor. */
  intensidade: number;
  /** Fase (0=U/principal, 1=V/aux, 2=W) ou -1. */
  fase: number;
  /** Grupo do enrolamento (índice em `grupos`) ou -1. Em ponte entre grupos é o grupo de saída. */
  grupo: number;
  /** Ponte: grupo de chegada (-1 nos demais). */
  grupoB: number;
  /** Bobina (índice em `bobinas`, ou no induzido) ou -1. */
  bobina: number;
  /** Gira junto com `camera.giroEixo` (rotor/induzido). */
  rotor: boolean;
  /** Linha: passo do fatiamento em trechos (trecho = n+1 vértices a cada n); 0 = não fatia. */
  trecho: number;
  /** Linha: largura no mundo (mm ou unidades do modelo). */
  largura: number;
  /** Largura em px: mínimo e máximo (o máximo cresce com a raiz do zoom se `larguraZoom`). */
  larguraMin: number;
  larguraMax: number;
  larguraZoom: boolean;
  /** Fator aplicado depois do limite (ex.: 0,9). */
  larguraFator: number;
  /** Somado à profundidade na ordenação (as linhas ficam um pouco à frente das faces). */
  viesZ: number;
}

/** Rótulo ancorado num ponto 3D (a UI desenha o texto). */
export interface RotuloModelo {
  /** Ponto no modelo. */
  x: number;
  y: number;
  z: number;
  texto: string;
  /** 'cabo' (número do cabo), 'capacitor', 'chave', ... */
  tipo: string;
  fase: number;
  grupo: number;
  /** O rótulo gira com `camera.giroEixo`. */
  rotor: boolean;
}

/** Como a escala e o centro da tela são obtidos a partir do modelo e da câmera. */
export type Enquadramento =
  | {
      tipo: 'esfera';
      /** sc = fator × min(W, H × fatorAltura) / limite × zoom. */
      fator: number;
      fatorAltura: number;
      /** Fração de H somada ao centro vertical (quando zoom < `deslocYAteZoom`). */
      deslocY: number;
      deslocYAteZoom: number;
    }
  | {
      tipo: 'caixa';
      /** Pontos (x,y,z) cuja caixa projetada (sem giro do eixo) define a escala. */
      pontos: Float64Array;
      fatorLargura: number;
      fatorAltura: number;
    };

/** Modelo 3D pré-calculado. Não muda com a câmera. */
export interface Modelo3D {
  /** Vértices (x,y,z) em buffer plano. */
  vertices: Float64Array;
  /** Normal de cada primitiva (3 doubles; zero nas linhas). */
  normais: Float64Array;
  /** Ponto de referência de cada primitiva (descarte e ordenação); 3 doubles. */
  referencias: Float64Array;
  primitivas: PrimitivaModelo[];
  rotulos: RotuloModelo[];
  /** Raio-limite: base da escala e da distância da câmera. */
  limite: number;
  /** Ponto olhado (o centro da tela); a câmera soma o `alvo` dela. */
  centro: Vec3;
  /** Direção da luz (usada em `luz` de cada primitiva 2D). */
  luzDirecao: Vec3;
  /** Distância da câmera em múltiplos de `limite` quando `camera.distancia` não vem. */
  distanciaPadrao: number;
  enquadramento: Enquadramento;
  /** Medidas úteis para a UI (raios, comprimento do pacote...). */
  meta: Record<string, number>;
}

/** Câmera orbital com perspectiva. */
export interface Camera3D {
  /** Giro em torno do eixo vertical (guinada, rad). */
  giro: number;
  /** Inclinação (arfagem, rad). */
  inclinacao: number;
  /** Múltiplos do raio-limite; padrão: o do modelo (5 no estator e no enrolamento, 9 no induzido). */
  distancia?: number;
  /** Zoom extra multiplicativo (padrão 1). */
  zoom?: number;
  /** Tamanho da área de desenho em px. */
  largura: number;
  altura: number;
  /** Deslocamento em px do centro da tela. */
  panX?: number;
  panY?: number;
  /** Rotação (rad) das primitivas `rotor` em torno do eixo z, antes de girar a câmera. */
  giroEixo?: number;
  /** Soma ao centro do modelo (para "olhar" para um ponto, como no foco do estator). */
  alvo?: Vec3;
}

/** Primitiva já projetada, pronta para pintar. Objetos reaproveitados entre quadros. */
export interface Primitiva2D {
  /** Índice da primitiva no modelo. */
  indice: number;
  /** Número do trecho dentro da polilinha (0 nas demais). */
  trecho: number;
  tipo: TipoPrimitiva;
  estilo: EstiloPrimitiva;
  papel: PapelPrimitiva;
  camada: number;
  intensidade: number;
  fase: number;
  grupo: number;
  grupoB: number;
  bobina: number;
  /** Faixa de vértices em `saida.pontos` (pares x,y): [inicio, inicio + n). */
  inicio: number;
  n: number;
  /** Anel: vértices do primeiro contorno. */
  corte: number;
  /** Profundidade no espaço da câmera (maior = mais perto). */
  profundidade: number;
  /** Luz difusa em [0,1]: max(0, normal·luz) já no espaço da câmera. */
  luz: number;
  /** Fator de perspectiva médio (multiplica a largura da linha, como no protótipo). */
  fator: number;
  /** Largura da linha em px (limite × `larguraFator`), ainda sem o `fator` de perspectiva. */
  larguraPx: number;
}

/** Rótulo projetado. */
export interface Rotulo2D {
  indice: number;
  texto: string;
  tipo: string;
  fase: number;
  grupo: number;
  x: number;
  y: number;
  profundidade: number;
  fator: number;
}

/** Saída reaproveitável de `projetar`: passe a mesma a cada quadro para não alocar. */
export interface SaidaProjecao {
  /** Vértices projetados em px: (x,y) por vértice do modelo, no mesmo índice. */
  pontos: Float64Array;
  /** Profundidade e fator de perspectiva de cada vértice. */
  profundidades: Float64Array;
  fatores: Float64Array;
  /** Primitivas visíveis, ordenadas de trás para frente (camada e depois profundidade). */
  primitivas: Primitiva2D[];
  rotulos: Rotulo2D[];
  /** Escala (px por unidade do modelo, no plano de foco) e centro usados. */
  escala: number;
  centroX: number;
  centroY: number;
  /** Deslocamento do enquadramento em caixa (0 na esfera). */
  deslocX: number;
  deslocY: number;
  /** Distância absoluta da câmera. */
  distancia: number;
  /** Uso interno: reserva de objetos. */
  reserva: Primitiva2D[];
  reservaRotulos: Rotulo2D[];
}

/** Ponto projetado avulso. */
export interface PontoProjetado {
  x: number;
  y: number;
  profundidade: number;
  fator: number;
}
