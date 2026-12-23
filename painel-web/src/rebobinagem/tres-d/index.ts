/** Motor 3D genérico: modelo pré-calculado + projeção por quadro (estator, enrolamento, induzido). */
export * from './tipos';
export { ConstrutorModelo, polar } from './construtor';
export type { OpcoesPrimitiva } from './construtor';
export { projetar, projetarPonto, criarSaidaProjecao } from './projecao';
export { medidasEstator3D, geometriaEstator, construirEstator3D, adicionarFerro, LUZ_ESTATOR } from './estator';
export type { MedidasEstator3D, EntradaMedidasEstator, MedidasPresentes, GeometriaEstator } from './estator';
export { construirEnrolamento3D, informacaoDosGrupos, medidasFerroEnrolamento, estiloDaFase } from './enrolamento';
export type { EntradaEnrolamento3D, FerroEntrada, InfoGrupo } from './enrolamento';
export { construirInduzido3D, caminhoDoFio3D, rotulosDaBobina3D, giroParaBobina, LUZ_INDUZIDO } from './induzido';
export type { ModeloInduzido3D, PrimitivasDaBobina } from './induzido';
export { calcularPinca, cameraDaPinca } from './gestos';
export type { CameraPinca, Pinca, Ponto } from './gestos';
