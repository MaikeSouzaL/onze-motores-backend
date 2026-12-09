/**
 * Cadastro por PDF (pedido do dono em 09/12/2026): a pessoa manda um PDF com dados de rebobinagem (tabela de
 * fabricante, fichas, catálogo, anotação escaneada) e o servidor, com a IA, cadastra todos os motores do documento.
 * Aqui ficam o pedido à IA, a leitura da resposta (cada motor passa pela mesma validação da leitura por foto) e a regra
 * de "a conta já tem este motor" (mesma marca e mesmo modelo).
 */
import { CAMPOS_PARA_IA, motorDaLeitura } from './leituraMotor.js';
import { normalizarTexto } from './seguranca.js';

/** No máximo tantos motores por PDF (o resto fica de fora e a tela avisa). */
export const MAX_MOTORES_POR_PDF = 100;

/** Estados de uma leitura que ainda anda. */
export const ESTADOS_ATIVOS_PDF = ['na-fila', 'lendo', 'cadastrando'];

export const INSTRUCAO_PDF = `Você lê documentos em PDF com dados de motores elétricos usados por rebobinadores no Brasil (tabela de dados de bobinagem de um fabricante, fichas, catálogo, anotação escaneada) e devolve TODOS os motores do documento em JSON.
Regras:
- Um item por motor: cada linha de tabela, cada ficha. Não junte motores diferentes e não repita o mesmo motor.
- Copie o que está escrito. Não invente valores. Campo que não aparece no documento: deixe de fora.
- O que vale para todos os motores (título, cabeçalho, legenda ou nota da tabela: marca, polos, frequência, tensão, grau de proteção) entra em cada motor.
- O código ou a referência do motor vai em "modelo".
- Quando o documento traz mais de uma opção de bobinagem para o mesmo motor (por exemplo o fio de alumínio original e o fio de cobre), use a de cobre nos campos e conte a outra em "observacoes", com os fios, as espiras e a ligação dela.
- Dado do motor que não cabe nos campos (código do esquema de ligação, camada, tipo de capacitor) vai em "observacoes".
- No máximo ${MAX_MOTORES_POR_PDF} motores.
Responda SÓ com um objeto JSON, sem nenhum texto antes ou depois:
{ "motores": [ { os campos de um motor }, ... ], "duvidas": ["o que ficou difícil de ler"] }
Se o documento não tiver dados de motor: { "naoTemMotor": true }.

Campos de cada motor:
${CAMPOS_PARA_IA}`;

export const TEXTO_PDF = 'Leia todos os motores deste PDF e devolva o JSON.';

const chaveCurta = (v) => normalizarTexto(String(v ?? '')).replace(/[^a-z0-9]/g, '');

/** "a conta já tem este motor": mesma marca e mesmo modelo (sem acento, espaço nem pontuação). Sem os dois: null. */
export function chaveDoMotor(m) {
  const marca = chaveCurta(m?.marca);
  const modelo = chaveCurta(m?.modelo);
  return marca && modelo ? `${marca}|${modelo}` : null;
}

/** Nome curto do motor nas telas: marca, modelo e potência. */
export function rotuloDoMotor(m) {
  return (
    [m?.marca, m?.modelo, m?.potencia]
      .filter((x) => typeof x === 'string' && x.trim())
      .join(' ')
      .slice(0, 120) || 'Motor sem nome'
  );
}

/**
 * A resposta da IA vira a lista de motores já validados (os campos que não passam ficam de fora, como na leitura por
 * foto). Motor com menos de dois campos fica de fora; o mesmo motor repetido no PDF entra uma vez.
 * Devolve { motores, naoTemMotor, passou } (passou: a IA trouxe mais que o máximo).
 */
export function motoresDoPdf(obj) {
  if (!obj || typeof obj !== 'object') return { motores: [], naoTemMotor: false, passou: false };
  if (obj.naoTemMotor === true) return { motores: [], naoTemMotor: true, passou: false };
  const lista = Array.isArray(obj.motores) ? obj.motores : [];
  const motores = [];
  const vistos = new Set();
  for (const item of lista.slice(0, MAX_MOTORES_POR_PDF)) {
    const { motor, naoEMotor } = motorDaLeitura(item);
    if (naoEMotor || !motor || Object.keys(motor).length < 2) continue;
    const chave = chaveDoMotor(motor) ?? JSON.stringify(motor);
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    motores.push(motor);
  }
  return { motores, naoTemMotor: false, passou: lista.length > MAX_MOTORES_POR_PDF };
}

/** A nota que vai nas observações de cada motor cadastrado. */
export function observacaoDoPdf(nomeArquivo) {
  const nome = String(nomeArquivo ?? '').trim();
  return nome ? `Cadastrado a partir do PDF "${nome}". Confira os dados antes de rebobinar.` : 'Cadastrado a partir de um PDF. Confira os dados antes de rebobinar.';
}

/** O texto da etapa nas telas. */
export function textoDaEtapaPdf(estado) {
  return (
    {
      'na-fila': 'Na fila para ler',
      lendo: 'Lendo o PDF',
      cadastrando: 'Cadastrando os motores',
      pronto: 'Pronto',
      erro: 'Não deu certo',
    }[estado] ?? ''
  );
}
