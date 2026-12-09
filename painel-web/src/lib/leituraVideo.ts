/**
 * Contas puras do "Cadastro por vídeo": tempo na tela, link no tempo, rótulos e estados.
 * Sem navegador, para o vitest conferir. O contrato da API está em docs do backend (leitura do vídeo).
 */

export type EtapaLeitura = { chave: string; titulo: string; estado: 'feito' | 'agora' | 'falta' | 'pulado' | 'erro' };
export type FonteEvidencia = 'fala' | 'tela' | 'imagem';
/** Atualizar o motor parecido, cadastrar outro ou deixar como estava. */
export type EscolhaLeitura = 'atualizar' | 'novo' | 'cancelar';
/** O motor da conta que parece o do vídeo, o que é igual e o que muda se atualizar (só enquanto espera a escolha). */
export type ParecidoLeitura = {
  motorId: string;
  /** O motor já tem este mesmo vídeo do YouTube. */
  mesmoVideo: boolean;
  iguais: string[];
  resumo: Partial<Record<'marca' | 'modelo' | 'potencia' | 'rotacao' | 'voltagem' | 'fase' | 'canal', string>>;
  foto?: string;
  mudancas: { campo: string; rotulo: string; antes: string; depois: string }[];
};
export type Leitura = {
  id: string;
  origem: 'youtube' | 'arquivo';
  url?: string;
  videoId?: string;
  nomeArquivo?: string;
  estado: string;
  etapa?: string;
  etapas?: EtapaLeitura[];
  /** De 0 a 100, calculado pelo servidor. */
  progresso?: number;
  /** Estimativa do servidor de quantos segundos faltam (só enquanto anda). */
  faltaSegundos?: number;
  erro?: { codigo: string; mensagem: string };
  titulo?: string;
  duracao?: number;
  quadros?: number;
  via?: 'download' | 'link';
  transcricao?: { inicio: number; fim: number; texto: string }[];
  textosNaTela?: { tempo: number; texto: string }[];
  cenas?: { tempo: number; descricao: string }[];
  evidencias?: { campo: string; tempo: number; fonte: FonteEvidencia; trecho: string }[];
  duvidas?: string[];
  maisDeUmMotor?: boolean;
  /** A miniatura do YouTube (capa), o motor e o selo (placa). Sem tempo: imagem do YouTube. */
  fotos?: { url: string; tempo?: number; tipo: 'miniatura' | 'motor' | 'placa' }[];
  motorId?: string;
  parecido?: ParecidoLeitura;
  escolha?: EscolhaLeitura;
  criadoEm?: string;
  terminadoEm?: string;
};

/** Limite do servidor para o arquivo de vídeo: 1 GB. */
export const LIMITE_VIDEO_BYTES = 1024 * 1024 * 1024;

const dois = (n: number) => String(n).padStart(2, '0');

/** Segundos em "m:ss" (ou "h:mm:ss" a partir de uma hora). Valor ruim vira "0:00". */
export function formatarTempo(segundos: unknown): string {
  const n = Number(segundos);
  const t = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  return h > 0 ? `${h}:${dois(m)}:${dois(s)}` : `${m}:${dois(s)}`;
}

/** Link do vídeo do YouTube naquele segundo, ou null quando a leitura não é do YouTube. */
export function linkNoTempo(leitura: Pick<Leitura, 'origem' | 'videoId'>, segundos: unknown): string | null {
  if (leitura.origem !== 'youtube' || !leitura.videoId) return null;
  const n = Number(segundos);
  const t = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  return `https://www.youtube.com/watch?v=${encodeURIComponent(leitura.videoId)}&t=${t}s`;
}

const FONTES: Record<string, string> = { fala: 'falado', tela: 'escrito na tela', imagem: 'visto na imagem' };
export const rotuloDaFonte = (fonte: unknown): string => FONTES[String(fonte)] ?? 'visto no vídeo';

/** Nome do campo do servidor como aparece no cadastro; campo desconhecido vai como veio. */
export const rotuloDoCampo = (campo: string): string => NOME_DO_CAMPO_LIDO[campo] ?? campo;

/** A leitura parou (pronta, com erro, esperando a escolha ou deixada como estava): a tela para de perguntar. */
export const leituraTerminou = (estado: unknown): boolean => estado === 'pronto' || estado === 'erro' || estado === 'escolher' || estado === 'cancelado';

const ESTADOS: Record<string, string> = {
  'na-fila': 'Na fila',
  baixando: 'Baixando o vídeo',
  cortando: 'Separando as imagens',
  transcrevendo: 'Ouvindo o que é falado',
  entendendo: 'Analisando o vídeo',
  cadastrando: 'Cadastrando o motor',
  escolher: 'Você já tem este motor',
  pronto: 'Motor cadastrado',
  cancelado: 'Não cadastrado',
  erro: 'Deu erro',
};
export const textoDoEstado = (estado: unknown): string => ESTADOS[String(estado)] ?? 'Em andamento';

/**
 * A porcentagem da barra (0 a 100): a do servidor; sem ela, pelas etapas feitas. Nunca volta para trás (`anterior` é
 * a última mostrada) e só chega a 100 quando o motor foi cadastrado.
 */
export function porcentagemDaLeitura(l: Pick<Leitura, 'estado' | 'etapas' | 'progresso'>, anterior = 0): number {
  if (l.estado === 'pronto') return 100;
  const etapas = l.etapas ?? [];
  const pelasEtapas = etapas.length ? (100 * etapas.filter((e) => e.estado === 'feito' || e.estado === 'pulado').length) / etapas.length : 0;
  const valor = typeof l.progresso === 'number' && Number.isFinite(l.progresso) ? l.progresso : pelasEtapas;
  return Math.max(anterior, Math.min(99, Math.max(0, Math.round(valor))));
}

/** "Falta cerca de 3 minutos", "Falta menos de 1 minuto" ou "Quase pronto". Sem estimativa: null. */
export function textoDoQueFalta(segundos: unknown): string | null {
  if (typeof segundos !== 'number' || !Number.isFinite(segundos) || segundos <= 0) return null;
  if (segundos < 20) return 'Quase pronto';
  if (segundos < 60) return 'Falta menos de 1 minuto';
  const minutos = Math.round(segundos / 60);
  return minutos === 1 ? 'Falta cerca de 1 minuto' : `Falta cerca de ${minutos} minutos`;
}

/**
 * Nome e origem de cada foto tirada do vídeo: a capa (a miniatura do YouTube ou, sem ela, a primeira do motor), o motor
 * e o selo colado na carcaça. A origem é o tempo no vídeo, a miniatura ou uma imagem que o YouTube tirou do vídeo.
 */
export function rotuloDaFoto(f: { url: string; tempo?: number | null; tipo: string }, fotos: readonly { url: string; tipo: string }[]): { nome: string; deOnde: string } {
  const capa = fotos.find((x) => x.tipo === 'miniatura') ?? fotos.find((x) => x.tipo !== 'placa');
  const nome = f.tipo === 'placa' ? 'Selo' : f.url === capa?.url ? 'Capa' : 'Motor';
  const deOnde = typeof f.tempo === 'number' && Number.isFinite(f.tempo) ? formatarTempo(f.tempo) : f.tipo === 'miniatura' ? 'miniatura do vídeo' : 'imagem do YouTube';
  return { nome, deOnde };
}

/** O motor parecido numa linha: "WEG · 1 cv · 1740 rpm · 36 ranhuras · Trifásico". */
export function resumoDoParecido(r: ParecidoLeitura['resumo'] | undefined): string {
  if (!r) return 'Motor sem dados';
  const partes = [r.marca, r.modelo, r.potencia, r.rotacao, r.canal ? `${r.canal} ranhuras` : undefined, r.voltagem, r.fase].map((x) => x?.trim()).filter(Boolean);
  return partes.length ? partes.join(' · ') : 'Motor sem dados';
}

/** "potência, ranhuras e marca". */
export function listaEmFrase(itens: readonly string[]): string {
  const l = itens.filter(Boolean);
  if (l.length <= 1) return l[0] ?? '';
  return `${l.slice(0, -1).join(', ')} e ${l[l.length - 1]}`;
}

/** Texto do erro ao escolher (atualizar, cadastrar outro ou deixar como está). */
export function mensagemAoEscolher(e: { status?: number; codigo?: string; message?: string; semRede?: boolean }): string {
  if (e?.semRede) return 'Sem conexão com o servidor. Confira a internet e tente de novo.';
  switch (e?.codigo) {
    case 'MOTOR_SUMIU':
      return 'O motor que você já tinha foi apagado. Cadastre este como um motor novo.';
    case 'LIMITE_MOTORES':
      return 'A conta chegou ao limite de motores do plano. Atualize o motor que já tem.';
    case 'JA_ESCOLHIDO':
      return 'Esta leitura já foi resolvida.';
  }
  const msg = typeof e?.message === 'string' ? e.message : '';
  return msg && (e?.status ?? 0) < 500 ? msg : 'Não deu para salvar a escolha agora. Tente de novo.';
}

/** O que aparece como nome da leitura na lista. */
export function tituloDaLeitura(l: Pick<Leitura, 'titulo' | 'nomeArquivo' | 'url' | 'origem'>): string {
  return l.titulo?.trim() || l.nomeArquivo?.trim() || l.url?.trim() || (l.origem === 'youtube' ? 'Vídeo do YouTube' : 'Vídeo enviado');
}

/** "1,2 GB" / "35 MB" / "800 KB", em português. */
export function tamanhoLegivel(bytes: unknown): string {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '0 KB';
  const f = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: v >= 100 ? 0 : 1 });
  if (n >= 1024 ** 3) return `${f(n / 1024 ** 3)} GB`;
  if (n >= 1024 ** 2) return `${f(n / 1024 ** 2)} MB`;
  return `${f(Math.max(1, n / 1024))} KB`;
}

/** Erro de quem escolheu o arquivo antes de enviar, ou null se pode enviar. */
export function erroDoArquivo(arquivo: { size: number; type?: string; name?: string }): string | null {
  if (arquivo.type && !arquivo.type.startsWith('video/')) return 'Este arquivo não é um vídeo. Escolha um vídeo da galeria ou do computador.';
  if (arquivo.size <= 0) return 'Este arquivo está vazio.';
  if (arquivo.size > LIMITE_VIDEO_BYTES) return `O vídeo tem ${tamanhoLegivel(arquivo.size)} e o limite é 1 GB. Escolha um vídeo menor.`;
  return null;
}

/** Texto do erro ao começar a leitura (o servidor já manda mensagem em português; aqui só o que precisa de ajuda a mais). */
export function mensagemAoComecar(e: { status?: number; codigo?: string; message?: string; semRede?: boolean; dados?: any }): string {
  if (e?.semRede) return 'Sem conexão com o servidor. Confira a internet e tente de novo.';
  const msg = typeof e?.message === 'string' ? e.message : '';
  switch (e?.codigo) {
    case 'LINK_INVALIDO':
      return 'Este não parece um link de vídeo do YouTube. Cole o endereço do vídeo, por exemplo https://youtu.be/...';
    case 'LIMITE_DIARIO':
      return msg || 'O limite de leituras por vídeo de hoje acabou. Tente amanhã.';
    case 'RECURSO_PAGO':
      return msg || 'O cadastro por vídeo é uma função do plano pago.';
    case 'MUITAS_LEITURAS':
      return 'Já há 3 vídeos sendo lidos. Espere um terminar para mandar outro.';
    case 'IA_DESLIGADA':
      return 'O cadastro por vídeo precisa do Gemini ligado no servidor. Para ligar, rode no servidor bash scripts/ligar-gemini.sh.';
    case 'ARQUIVO_GRANDE':
      return 'O vídeo é grande demais. O limite é 1 GB. Escolha um vídeo menor.';
    case 'NAO_E_VIDEO':
      return 'Este arquivo não é um vídeo. Escolha um vídeo da galeria ou do computador.';
  }
  if (e?.status === 413) return 'O vídeo é grande demais. O limite é 1 GB.';
  if (e?.status === 415) return 'Este arquivo não é um vídeo.';
  if (e?.status === 429) return 'Muitas leituras ao mesmo tempo. Espere um pouco e tente de novo.';
  if (e?.status === 503) return 'A leitura por vídeo está desligada no servidor agora. Tente mais tarde.';
  return msg && (e?.status ?? 0) < 500 ? msg : 'Não foi possível começar a leitura agora. Tente de novo.';
}

/** Nome de cada campo do servidor como aparece no cadastro (o mesmo do app, cadastro/leituraFoto.ts). */
export const NOME_DO_CAMPO_LIDO: Record<string, string> = {
  marca: 'marca',
  modelo: 'modelo',
  potencia: 'potência',
  rotacao: 'rotação',
  voltagem: 'tensão',
  frequencia: 'frequência',
  fase: 'fases',
  amperagem: 'corrente',
  ip: 'IP',
  pacote: 'pacote',
  diametro: 'diâmetro',
  canal: 'ranhuras',
  area: 'área da ranhura',
  condutorPorRanhura: 'condutores por ranhura',
  gruposPorFase: 'grupos por fase',
  bobinasPorGrupo: 'bobinas por grupo',
  passe: 'passo',
  espiras: 'espiras',
  bitolaFio: 'fio',
  ligacao: 'ligação',
  possuiAuxiliar: 'bobina auxiliar',
  auxiliar: 'bobina auxiliar',
  observacoes: 'observações',
  bobinagem: 'enrolamento',
};

/** "espiras e passo", ou null quando a IA não teve dúvida. */
export function listaDeDuvidas(duvidas: readonly string[]): string | null {
  const nomes = [...new Set(duvidas.map((d) => NOME_DO_CAMPO_LIDO[d]).filter((n): n is string => !!n))];
  if (!nomes.length) return null;
  return nomes.length === 1 ? nomes[0] : `${nomes.slice(0, -1).join(', ')} e ${nomes[nomes.length - 1]}`;
}
