/**
 * As funções que o admin pode tornar pagas (cópia de src/core/permissoes/regrasRecursos.ts do app e da lista do
 * servidor em src/constants/recursos.js). Ficam de fora, de propósito, conta, plano, ajuda e ajustes.
 */

export type Recurso = {
  titulo: string;
  texto: string;
  grupo: string;
  /** [um, vários, artigo] */
  unidade: [string, string, string];
  permissao?: string;
  segue?: string;
};

export type ModoRecurso = { modo: 'livre' } | { modo: 'pago' } | { modo: 'limite'; porDia: number };

export const RECURSOS: Record<string, Recurso> = {
  // Motores
  abrirMotor: {
    titulo: 'Abrir motores salvos',
    texto: 'Ver os dados de um motor guardado. Abrir de novo o mesmo motor no dia não conta.',
    grupo: 'Motores',
    unidade: ['motor aberto', 'motores abertos', 'o'],
  },
  cadastrarMotores: {
    titulo: 'Adicionar motor',
    texto: 'Cadastrar motor novo, também a partir de uma ficha do acervo ou de um cálculo. Quantos motores cabem no plano gratuito fica em Planos e limites.',
    grupo: 'Motores',
    unidade: ['cadastro', 'cadastros', 'o'],
    permissao: 'cadastrarMotores',
  },
  editarMotores: { titulo: 'Editar motor', texto: 'Mudar os dados de um motor guardado.', grupo: 'Motores', unidade: ['edição', 'edições', 'a'], permissao: 'editarMotores' },
  excluirMotores: { titulo: 'Excluir motor', texto: 'Apagar um motor guardado.', grupo: 'Motores', unidade: ['exclusão', 'exclusões', 'a'], segue: 'editarMotores' },
  duplicarMotor: { titulo: 'Duplicar motor', texto: 'Fazer uma cópia de um motor para cadastrar outro parecido.', grupo: 'Motores', unidade: ['cópia', 'cópias', 'a'], segue: 'cadastrarMotores' },
  motorPorFoto: {
    titulo: 'Cadastrar motor por foto',
    texto: 'Tirar a foto da anotação do caderno e a IA preenche o cadastro do motor para a pessoa conferir e salvar. Cada leitura usa a IA ligada no servidor (Gemini, opencode.ai ou DeepSeek).',
    grupo: 'Motores',
    unidade: ['leitura', 'leituras', 'a'],
  },
  motorPorVideo: {
    titulo: 'Cadastro por vídeo',
    texto:
      'Mandar o link do YouTube ou um vídeo da galeria: o servidor baixa, separa as imagens, ouve o que é falado, analisa o vídeo e cadastra o motor sozinho, com as fotos tiradas do vídeo. Cada leitura usa o Gemini, do Google, ligado no servidor.',
    grupo: 'Motores',
    unidade: ['leitura', 'leituras', 'a'],
  },
  motorPorPdf: {
    titulo: 'Cadastro por PDF',
    texto:
      'Mandar um PDF com dados de rebobinagem (tabela do fabricante, fichas, catálogo): o servidor lê o documento e cadastra todos os motores dele de uma vez. O que a conta já tem não é cadastrado de novo. Cada leitura usa o Gemini, do Google, ligado no servidor.',
    grupo: 'Motores',
    unidade: ['leitura', 'leituras', 'a'],
  },
  fotosMotor: { titulo: 'Fotos do motor', texto: 'Pôr e tirar fotos do motor e da placa.', grupo: 'Motores', unidade: ['foto', 'fotos', 'a'], segue: 'editarMotores' },
  historicoMotor: { titulo: 'Histórico do motor', texto: 'Os reparos e as entradas na oficina de cada motor.', grupo: 'Motores', unidade: ['histórico', 'históricos', 'o'] },
  favoritos: { titulo: 'Favoritos', texto: 'Marcar motores e fichas como favoritos.', grupo: 'Motores', unidade: ['favorito', 'favoritos', 'o'] },
  exportar: { titulo: 'Exportar lista e backup', texto: 'Planilha dos motores e backup completo com fotos.', grupo: 'Motores', unidade: ['exportação', 'exportações', 'a'] },
  // Acervo
  abrirFicha: {
    titulo: 'Abrir fichas do acervo',
    texto: 'Ver os dados de uma ficha do acervo de fábrica. Abrir de novo a mesma ficha no dia não conta.',
    grupo: 'Acervo',
    unidade: ['ficha', 'fichas', 'a'],
  },
  adaptarFicha: { titulo: 'Adaptar ficha do acervo', texto: 'Ajustar uma ficha do acervo a outra tensão ou outro pacote.', grupo: 'Acervo', unidade: ['adaptação', 'adaptações', 'a'] },
  esquemasParecidos: { titulo: 'Esquemas parecidos', texto: 'Achar no acervo fichas parecidas com o núcleo medido.', grupo: 'Acervo', unidade: ['busca', 'buscas', 'a'], segue: 'esquemas' },
  pedirFicha: { titulo: 'Pedir ficha', texto: 'Pedir à equipe uma ficha que não está no acervo.', grupo: 'Acervo', unidade: ['pedido', 'pedidos', 'o'] },
  // Desenhos e ligações
  desenhoPlanificado: {
    titulo: 'Desenho planificado',
    texto: 'O enrolamento aberto, ranhura por ranhura.',
    grupo: 'Desenhos e ligações',
    unidade: ['planificado', 'planificados', 'o'],
    segue: 'esquemas',
  },
  desenhoCircular: { titulo: 'Desenho circular', texto: 'O enrolamento visto de frente, com os grupos.', grupo: 'Desenhos e ligações', unidade: ['circular', 'circulares', 'o'], segue: 'esquemas' },
  esquemaEletrico: { titulo: 'Esquema elétrico', texto: 'O esquema de ligação das bobinas.', grupo: 'Desenhos e ligações', unidade: ['esquema', 'esquemas', 'o'], segue: 'esquemas' },
  placaBornes: { titulo: 'Placa de bornes', texto: 'Como ligar os terminais na placa.', grupo: 'Desenhos e ligações', unidade: ['placa', 'placas', 'a'], segue: 'esquemas' },
  vista3d: { titulo: 'Motor em 3D', texto: 'Estator, enrolamento e ligações em 3D, girando com o dedo.', grupo: 'Desenhos e ligações', unidade: ['vista 3D', 'vistas 3D', 'a'], segue: 'esquemas' },
  esquemas: {
    titulo: 'Ligações',
    texto: 'A aba Ligação: ligação na tensão escolhida, cabos para a rede, placas de todas as tensões e a sequência.',
    grupo: 'Desenhos e ligações',
    unidade: ['ligação', 'ligações', 'a'],
    permissao: 'esquemas',
  },
  telaCheia: {
    titulo: 'Desenhos em tela cheia',
    texto: 'Abrir o desenho em tela cheia, deitado, com zoom.',
    grupo: 'Desenhos e ligações',
    unidade: ['tela cheia', 'telas cheias', 'a'],
    segue: 'esquemas',
  },
  // PDF e documentos
  verPdf: { titulo: 'Ver PDF no app', texto: 'Abrir dentro do app o PDF de um documento ou termo.', grupo: 'PDF e documentos', unidade: ['PDF aberto', 'PDFs abertos', 'o'] },
  gerarPdf: {
    titulo: 'Compartilhar e imprimir PDF',
    texto: 'Gerar o PDF da ficha do motor, dos cálculos e dos documentos da oficina, para compartilhar, salvar ou imprimir.',
    grupo: 'PDF e documentos',
    unidade: ['PDF', 'PDFs', 'o'],
    permissao: 'gerarPdf',
  },
  orcamento: { titulo: 'Orçamentos', texto: 'Orçamento em PDF para o cliente.', grupo: 'PDF e documentos', unidade: ['orçamento', 'orçamentos', 'o'], permissao: 'orcamento' },
  laudo: { titulo: 'Laudos', texto: 'Laudo técnico em PDF.', grupo: 'PDF e documentos', unidade: ['laudo', 'laudos', 'o'], permissao: 'laudo' },
  recibo: { titulo: 'Recibos', texto: 'Recibo em PDF.', grupo: 'PDF e documentos', unidade: ['recibo', 'recibos', 'o'], permissao: 'recibo' },
  garantia: { titulo: 'Garantias', texto: 'Termo de garantia em PDF.', grupo: 'PDF e documentos', unidade: ['garantia', 'garantias', 'a'], permissao: 'garantia' },
  assinatura: { titulo: 'Assinatura na tela', texto: 'O cliente assina no celular e a assinatura sai no PDF.', grupo: 'PDF e documentos', unidade: ['assinatura', 'assinaturas', 'a'] },
  // Oficina
  receberMotor: { titulo: 'Receber motor', texto: 'Dar entrada de um motor na oficina, com o termo de recebimento.', grupo: 'Oficina', unidade: ['recebimento', 'recebimentos', 'o'] },
  registrarRetirada: { titulo: 'Registrar retirada', texto: 'Entregar o motor ao cliente, com o termo de saída.', grupo: 'Oficina', unidade: ['retirada', 'retiradas', 'a'] },
  clientes: { titulo: 'Cadastrar clientes', texto: 'Cadastrar e editar clientes.', grupo: 'Oficina', unidade: ['cliente', 'clientes', 'o'] },
  itensFrequentes: { titulo: 'Itens frequentes', texto: 'Serviços e peças guardados para montar orçamentos mais rápido.', grupo: 'Oficina', unidade: ['acesso', 'acessos', 'o'] },
  funcionarios: { titulo: 'Funcionários', texto: 'Dar acesso à oficina para funcionários.', grupo: 'Oficina', unidade: ['acesso', 'acessos', 'o'] },
  // Calculadora
  calcular: { titulo: 'Calcular pelo núcleo', texto: 'Rebobinagem calculada pelas medidas do ferro.', grupo: 'Calculadora', unidade: ['cálculo', 'cálculos', 'o'] },
  fichaAvulsa: { titulo: 'Ficha digitada', texto: 'Digitar uma ficha pronta e deixar a calculadora desenhar e conferir.', grupo: 'Calculadora', unidade: ['ficha', 'fichas', 'a'], segue: 'calcular' },
  induzido: { titulo: 'Calculadora do induzido', texto: 'Passo, bobinas e desenho do induzido.', grupo: 'Calculadora', unidade: ['cálculo', 'cálculos', 'o'] },
  trocarTensao: { titulo: 'Trocar a tensão', texto: 'Novas espiras e fio para outra tensão.', grupo: 'Calculadora', unidade: ['conversão', 'conversões', 'a'] },
  fios: { titulo: 'Fios e AWG', texto: 'Descobrir o fio, fios equivalentes e fios em paralelo.', grupo: 'Calculadora', unidade: ['consulta', 'consultas', 'a'] },
  tabelaAwg: { titulo: 'Tabela AWG', texto: 'Diâmetro, seção e resistência de cada fio.', grupo: 'Calculadora', unidade: ['consulta', 'consultas', 'a'] },
  ajusteBancada: { titulo: 'Ajuste de bancada', texto: 'Corrigir espiras e fio pelo teste na bancada.', grupo: 'Calculadora', unidade: ['ajuste', 'ajustes', 'o'] },
  guiaMedidas: { titulo: 'Guia de medidas', texto: 'Onde e como medir o núcleo.', grupo: 'Calculadora', unidade: ['consulta', 'consultas', 'a'] },
};

export const CHAVES_RECURSO = Object.keys(RECURSOS);
export const GRUPOS_RECURSO = ['Motores', 'Acervo', 'Desenhos e ligações', 'PDF e documentos', 'Oficina', 'Calculadora'];
export const POR_DIA_MAX = 1000;

export const tituloDoRecurso = (chave: string) => RECURSOS[chave]?.titulo ?? chave;

/** Inteiro de 0 a 1000 ou null. 0 = só quem assina usa. */
export function lerUsoGratis(texto: unknown): number | null {
  const t = String(texto ?? '').trim();
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return n <= POR_DIA_MAX ? n : null;
}

/** Desligado = livre; ligado com 0 = só no plano pago; ligado com N = N por dia. null enquanto o número não vale. */
export function estadoDaEscolha(pago: boolean, usoGratis: unknown): ModoRecurso | null {
  if (!pago) return { modo: 'livre' };
  const n = lerUsoGratis(usoGratis);
  if (n === null) return null;
  return n === 0 ? { modo: 'pago' } : { modo: 'limite', porDia: n };
}

export function textoDoModo(chave: string, e: ModoRecurso | { modo: string; porDia?: number } | null | undefined): string {
  if (!e || e.modo === 'livre') return 'Livre para todos';
  if (e.modo === 'pago' || !('porDia' in e) || !e.porDia) return 'Paga, sem acesso para quem não paga';
  const [um, varios] = RECURSOS[chave].unidade;
  return `Paga, ${e.porDia} ${e.porDia === 1 ? um : varios} por dia para quem não paga`;
}

/** "5 fichas por dia" */
export function textoPorDia(chave: string, n: number): string {
  const [um, varios] = RECURSOS[chave].unidade;
  return `${n} ${n === 1 ? um : varios} por dia`;
}
