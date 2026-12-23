/**
 * Biblioteca de rebobinagem de motores de indução (cálculo e geometria de desenho), em TypeScript puro.
 * Sem React, DOM, canvas nem APIs do Node. Veja o README.md desta pasta.
 *
 * O 2D (`geometria`) e o 3D (`tres-d`) ficam em subpastas com barril próprio; importe-os por
 * `rebobinagem/geometria` e `rebobinagem/tres-d` para não misturar nomes.
 */
export * from './tipos';
export * from './util';
export * from './awg';
export * from './capacitor';
export * from './enrolamento';
export * from './ligacao';
export * from './ficha';
export * from './acervo';
export * from './referencia';
export * from './nucleo';
export * from './induzido';
export * from './legado';
export * from './analise';

export * as geometria from './geometria';
export * as tresD from './tres-d';
