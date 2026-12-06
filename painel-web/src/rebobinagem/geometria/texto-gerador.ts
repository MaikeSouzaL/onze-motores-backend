/**
 * No gerador o protótipo troca palavras do texto final da página (`gerTxt`, HTML:1492-1507):
 * "rede" vira "saída", o auxiliar vira "excitação" etc. Aqui a mesma troca vale para os textos
 * dos desenhos e dos fechamentos, só nas frases que eles produzem (a versão em texto puro, sem tags).
 */

/** Função que ajusta um texto; para máquina que não é gerador, devolve o texto como veio. */
export type Tradutor = (t: string) => string;

const IDENTIDADE: Tradutor = (t) => t;

/** Troca todas as ocorrências de um trecho (equivale ao `split().join()` do protótipo). */
function trocar(t: string, de: string, para: string): string {
  return t.split(de).join(para);
}

export function traduzirParaGerador(t: string, mono: boolean): string {
  let h = t;
  h = trocar(h, 'placa do motor', 'placa do gerador');
  h = trocar(h, 'Placa do motor', 'Placa do gerador');
  h = trocar(h, 'L1, L2 e L3 são os fios da rede', 'L1, L2 e L3 são as fases de saída do gerador');
  h = h.replace(/ Chave estrela-triângulo só serve em rede de [^;<]*; na partida o conjugado cai para cerca de um terço\./g, '');
  h = trocar(
    h,
    'Para inverter o sentido de rotação, troque duas fases quaisquer entre si.',
    'Para inverter a sequência das fases na saída, troque duas fases quaisquer entre si.',
  );
  if (!mono) return h;
  h = h.replace(/O auxiliar fica em um circuito só, para [\d.,]+ V\./g, 'A excitação fica em um circuito só e vai ao regulador (AVR).');
  h = trocar(h, ' Para passos iguais nos dois, mude a opção “Passos do auxiliar”.', '');
  h = trocar(h, 'por isso os passos dele são diferentes', 'por isso os passos dela são diferentes');
  h = trocar(h, 'Auxiliar (partida)', 'Excitação (AVR)');
  h = trocar(h, 'auxiliar (partida)', 'auxiliar');
  h = trocar(h, 'Principal (trabalho)', 'Principal (força)');
  h = trocar(h, 'principal (trabalho)', 'principal (força)');
  return h
    .replace(/\bFio do auxiliar\b/g, 'Fio da excitação')
    .replace(/\b([Dd])o auxiliar\b/g, '$1a excitação')
    .replace(/\b([Nn])o auxiliar\b/g, '$1a excitação')
    .replace(/\bao auxiliar\b/g, 'à excitação')
    .replace(/\bO auxiliar\b/g, 'A excitação')
    .replace(/\bo auxiliar\b/g, 'a excitação')
    .replace(/\bAuxiliar\b/g, 'Excitação')
    .replace(/\bauxiliar\b/g, 'excitação');
}

/** O tradutor certo para o enrolamento: troca palavras só se a máquina for gerador. */
export function tradutorDe(R: { mono: boolean; maquina?: string }): Tradutor {
  return R.maquina === 'ger' ? (t) => traduzirParaGerador(t, R.mono) : IDENTIDADE;
}
