/**
 * Miniatura da lista de motores (pedido do dono em 09/12/2026): a lista mostra uma foto do motor em si, nunca a do
 * selo colado na carcaça. A IA olha as fotos do motor e diz qual mostra melhor o motor e quais não mostram o motor.
 * Aqui ficam o pedido à IA e a leitura da resposta; a regra da miniatura fica em motorNormalizacao.js (miniaturaDoMotor).
 */

/** Quantas fotos do motor a IA olha de uma vez (as primeiras). */
export const MAX_FOTOS_PARA_MINIATURA = 8;

export const INSTRUCAO_MINIATURA = `Você escolhe a foto de capa de um motor elétrico cadastrado por um rebobinador de motores no Brasil.
Cada foto vem com um número. A capa aparece pequena na lista de motores e tem de mostrar o motor em si: o motor, a motobomba, o compressor ou a máquina com o motor, de preferência inteiro e por fora, como numa foto de catálogo. O motor aberto, o estator ou o enrolamento também servem, se não houver foto melhor.
NÃO serve de capa a foto em que o principal é: o selo ou a placa de dados colada na carcaça, uma etiqueta, papel, caderno, ficha, anotação, quadro branco, tela de celular ou computador, desenho ou esquema, uma pessoa, um logotipo, a capa de um vídeo com letreiro grande, ou foto escura ou borrada em que não dá para ver o motor.
Responda SÓ com um objeto JSON, sem nenhum texto antes ou depois:
{"capa": número da foto que mostra melhor o motor, ou null se nenhuma mostra o motor,
 "semMotor": [números das fotos que não mostram o motor]}`;

export const TEXTO_MINIATURA = 'Escolha a foto de capa deste motor e devolva o JSON.';

/**
 * Lê a resposta da IA. `numeros` = os números das fotos enviadas. Devolve { capa: número | null, semMotor: número[] }.
 * Número fora da lista é ignorado. Se a IA disser que a capa não mostra o motor, vale o "não mostra": nunca vai para a
 * lista uma foto que pode ser o selo.
 */
export function lerEscolhaDaMiniatura(obj, numeros) {
  const validos = new Set(numeros);
  const numero = (v) => {
    const n = typeof v === 'string' ? Number(v.trim()) : v;
    return Number.isInteger(n) && validos.has(n) ? n : null;
  };
  const semMotor = [...new Set((Array.isArray(obj?.semMotor) ? obj.semMotor : []).map(numero).filter((n) => n !== null))];
  const capa = numero(obj?.capa);
  return { capa: capa !== null && !semMotor.includes(capa) ? capa : null, semMotor };
}
