/**
 * O que o servidor usa da biblioteca de cálculo (a cópia do painel, igual à do app): ler a ficha do acervo e o motor
 * salvo, calcular a ficha e o núcleo, e escolher o fio. `npm run ia:rebobinagem` empacota isto em src/ia/rebobinagem.gerado.js.
 */
export { calcularFicha, calcularNucleo, lerMotorSalvo, lerRegistroAcervo, fichaTextoParaEntrada, conferirFaltas, listaTensoes, lerCapacitor, escolherFio, textoFio, ehGerador, ehVentilador } from '../../painel-web/src/rebobinagem/index';
