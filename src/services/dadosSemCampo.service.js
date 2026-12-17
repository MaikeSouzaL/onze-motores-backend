/**
 * "Dados sem campo" (pedido do dono, 17/12/2026): "se tiver um dado que foi falado e o banco não possui esse campo
 * para cadastrar, ele deve nos mostrar em uma outra tela como implementar e o que precisa implementar para os dados
 * poderem ser colocados".
 *
 * A IA guarda nas fichas do acervo, em "Outros dados" (AcervoMotor `extras`), tudo o que ouviu do motor e a ficha não
 * tem onde pôr. Aqui os dados de todas as fichas são juntados pelo nome (sem acento nem caixa): quantas vezes
 * apareceu, em quais fichas, exemplos de valor, o campo sugerido (nome e tipo) e os passos para criar o campo.
 */
import AcervoMotor from '../models/AcervoMotor.js';
import { chaveDoOutro } from '../utils/leituraVideo.js';

const PALAVRAS_SOLTAS = new Set(['de', 'do', 'da', 'dos', 'das', 'a', 'o', 'e', 'em', 'no', 'na', 'por', 'para', 'com']);

/** O nome do campo em camelCase a partir do nome do dado: "Resistência da bobina" → "resistenciaBobina". */
export function campoSugerido(nome) {
  const partes = chaveDoOutro(nome)
    .split(' ')
    .filter((p) => p && !PALAVRAS_SOLTAS.has(p));
  if (!partes.length) return 'dado';
  const campo = partes.map((p, i) => (i ? p[0].toUpperCase() + p.slice(1) : p)).join('');
  return /^\d/.test(campo) ? `dado${campo[0].toUpperCase()}${campo.slice(1)}` : campo.slice(0, 40);
}

/** O valor é um número (com vírgula ou ponto, sem texto em volta)? */
const ehNumero = (v) => /^-?\d+(?:[.,]\d+)?$/.test(String(v ?? '').trim());

/**
 * Dados que já têm campo na ficha: ficaram em "Outros dados" porque a ficha já tinha outro valor no campo, ou porque
 * o que foi dito não cabe nele (o campo guarda um número só). O que implementar muda: não é campo novo.
 */
const JA_TEM_CAMPO = [
  { re: /^corrente (a |em )?vazio$/, campo: 'correnteVazio', motivo: 'a ficha já tinha um valor em correnteVazio' },
  { re: /^diametro externo/, campo: 'diametroExterno', motivo: 'a ficha já tinha um valor em diametroExterno ou a medida não deu em mm' },
  { re: /^diametro (do )?rotor$/, campo: 'diametroRotor', motivo: 'a ficha já tinha um valor em diametroRotor ou a medida não deu em mm' },
  { re: /^aplicacao$/, campo: 'aplicacao', motivo: 'a ficha já tinha uma aplicação' },
  { re: /^carcaca$/, campo: 'carcaca', motivo: 'a ficha já tinha uma carcaça' },
  { re: /^rotacao como foi dito$/, campo: 'rpm', motivo: 'o campo rpm guarda uma rotação só; aqui está o texto inteiro (ex.: as duas rotações do motor de duas velocidades)' },
  { re: /^corrente como foi dita$/, campo: 'correnteNominal', motivo: 'o campo correnteNominal guarda uma corrente só; aqui está o texto inteiro (ex.: 3,2/1,8 A)' },
  { re: /^diametro interno como foi dito$/, campo: 'diametroInterno', motivo: 'a medida dita não virou um número em mm' },
  { re: /^pacote como foi dito$/, campo: 'comprimento', motivo: 'a medida dita não virou um número em mm' },
  { re: /^frequencia$/, campo: 'frequencia', motivo: 'a frequência dita não é 50 nem 60 Hz' },
];

function passosParaCampoNovo({ nome, campo, tipo, unidade, vezes }) {
  const comentario = `${nome}${unidade ? ` (${unidade})` : ''}`;
  return [
    { onde: 'Servidor · src/models/AcervoMotor.js', oQue: `Acrescentar o campo: ${campo}: ${tipo}, // ${comentario}` },
    {
      onde: 'Servidor · src/utils/acervoNormalizacao.js',
      oQue: `Em docParaItemAcervo, mandar o campo para o app e o painel (${campo}: d.${campo} ?? null); em registroParaDoc, ler o campo da ficha curta.`,
    },
    {
      onde: 'Servidor · src/utils/garimpoYoutube.js',
      oQue: `Em campoDoOutro, ligar o nome "${nome}" ao campo novo: a IA passa a pôr o valor no campo, não em "Outros dados".`,
    },
    { onde: 'Servidor · src/utils/acervoEdicao.js', oQue: `Pôr "${campo}" em NOMES e na validação (${tipo === 'Number' ? 'número' : 'texto'}), para o painel poder corrigir.` },
    { onde: 'Painel · painel-web/src/desenho/acervo.ts, fichaForm.ts e telas/FichaAcervo.tsx', oQue: `Acrescentar ${campo} no ItemAcervo, no formulário da ficha e na tela.` },
    { onde: 'App · src/core/acervo/pacote.ts e src/features/motores/telas/AcervoDetalheTela.tsx', oQue: `Acrescentar ${campo} no ItemAcervo e mostrar "${nome}" na ficha.` },
    {
      onde: 'Dados já guardados',
      oQue: `Um script passa os ${vezes} valor(es) de "Outros dados" para ${campo} e tira de lá; depois mudar a versão do pacote (versaoAtual em src/controllers/v2/acervo.js) para os aparelhos baixarem de novo.`,
    },
  ];
}

function passosParaCampoQueJaExiste({ nome, campo, vezes }) {
  return [
    {
      onde: 'Conferir as fichas',
      oQue: `Abrir as fichas abaixo e ver se o valor de "${nome}" é o certo para ${campo}; se for, corrigir o campo no painel (a linha de "Outros dados" fica como registro do que foi dito).`,
    },
    {
      onde: 'Servidor · src/utils/garimpoYoutube.js',
      oQue: `Se o dado aparece sempre assim, ensinar campoDoOutro / outrosDaLeitura a pôr o valor em ${campo} (${vezes} valor(es) guardados hoje).`,
    },
  ];
}

const tituloDaFicha = (d) =>
  [d.marca, d.potenciaCvTexto || (d.potenciaCv ? `${String(d.potenciaCv).replace('.', ',')} cv` : null), d.polos ? `${d.polos} polos` : null].filter(Boolean).join(' · ') || 'Ficha do acervo';

/** Os dados sem campo de todas as fichas, os mais frequentes primeiro. */
export async function dadosSemCampo() {
  const docs = await AcervoMotor.find({ 'extras.0': { $exists: true } })
    .select('chave marca potenciaCv potenciaCvTexto polos extras')
    .lean();
  const grupos = new Map();
  for (const d of docs) {
    for (const x of d.extras ?? []) {
      const chave = chaveDoOutro(x.nome);
      if (!chave) continue;
      let g = grupos.get(chave);
      if (!g) grupos.set(chave, (g = { chave, nomes: new Map(), unidades: new Map(), valores: [], fichas: new Map(), vezes: 0 }));
      g.vezes++;
      g.nomes.set(x.nome, (g.nomes.get(x.nome) ?? 0) + 1);
      if (x.unidade) g.unidades.set(x.unidade, (g.unidades.get(x.unidade) ?? 0) + 1);
      g.valores.push(x.valor);
      if (!g.fichas.has(d.chave)) g.fichas.set(d.chave, { id: d.chave, titulo: tituloDaFicha(d), valor: x.unidade ? `${x.valor} ${x.unidade}` : x.valor });
    }
  }
  const maisComum = (m) => [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const itens = [...grupos.values()].map((g) => {
    const nome = maisComum(g.nomes);
    const unidade = maisComum(g.unidades) ?? null;
    const numeros = g.valores.filter(ehNumero).length;
    const tipo = numeros / g.valores.length >= 0.7 ? 'Number' : 'String';
    const existente = JA_TEM_CAMPO.find((c) => c.re.test(g.chave));
    const campo = existente?.campo ?? campoSugerido(nome);
    return {
      chave: g.chave,
      nome,
      vezes: g.vezes,
      totalFichas: g.fichas.size,
      fichas: [...g.fichas.values()].slice(0, 12),
      exemplos: [...new Set(g.valores)].slice(0, 8),
      unidade,
      jaTemCampo: !!existente,
      motivo: existente?.motivo ?? null,
      sugestao: { campo, tipo: existente ? null : tipo, unidade },
      passos: existente ? passosParaCampoQueJaExiste({ nome, campo, vezes: g.vezes }) : passosParaCampoNovo({ nome, campo, tipo, unidade, vezes: g.vezes }),
    };
  });
  itens.sort((a, b) => b.vezes - a.vezes || a.nome.localeCompare(b.nome, 'pt-BR'));
  return { itens, totalFichas: docs.length };
}
