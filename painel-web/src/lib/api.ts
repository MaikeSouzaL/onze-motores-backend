/** Chamadas à API. O servidor confere o papel de admin em cada rota; o painel só manda o token de quem entrou. */

export class ErroApi extends Error {
  status: number;
  codigo: string;
  dados: unknown;
  semRede: boolean;
  constructor(message: string, { status = 0, codigo = '', dados = null, semRede = false }: { status?: number; codigo?: string; dados?: unknown; semRede?: boolean } = {}) {
    super(message);
    this.status = status;
    this.codigo = codigo;
    this.dados = dados;
    this.semRede = semRede;
  }
}

let pegarToken: () => Promise<string | null> = async () => null;
let aoSessaoInvalida: () => void = () => {};

export function configurarApi({ token, sessaoInvalida }: { token?: () => Promise<string | null>; sessaoInvalida?: () => void }) {
  if (token) pegarToken = token;
  if (sessaoInvalida) aoSessaoInvalida = sessaoInvalida;
}

type Opcoes = { corpo?: unknown; params?: Record<string, unknown>; tempo?: number };

async function chamar<T = any>(metodo: string, caminho: string, { corpo, params, tempo = 30000 }: Opcoes = {}): Promise<T> {
  const url = new URL(`/api${caminho}`, location.origin);
  for (const [k, v] of Object.entries(params ?? {})) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  const token = await pegarToken();
  const controle = new AbortController();
  const relogio = setTimeout(() => controle.abort(), tempo);
  let resp: Response;
  try {
    resp = await fetch(url, {
      method: metodo,
      headers: { Accept: 'application/json', ...(corpo !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
      signal: controle.signal,
    });
  } catch (e) {
    throw new ErroApi((e as Error)?.name === 'AbortError' ? 'O servidor demorou para responder. Tente de novo.' : 'Sem conexão com o servidor.', { semRede: true });
  } finally {
    clearTimeout(relogio);
  }
  let dados: any = null;
  try {
    dados = await resp.json();
  } catch {
    dados = null;
  }
  if (!resp.ok) {
    if (resp.status === 401) aoSessaoInvalida();
    const msg =
      (typeof dados?.message === 'string' && dados.message) ||
      (typeof dados?.error === 'string' && dados.error) ||
      (resp.status === 403 ? 'Acesso só para administradores.' : resp.status >= 500 ? 'O servidor teve um problema. Tente de novo.' : 'Não foi possível concluir.');
    throw new ErroApi(msg, { status: resp.status, codigo: dados?.codigo ?? '', dados });
  }
  return dados as T;
}

export const api = {
  get: <T = any>(c: string, params?: Record<string, unknown>, op?: Opcoes) => chamar<T>('GET', c, { ...op, params }),
  post: <T = any>(c: string, corpo?: unknown, op?: Opcoes) => chamar<T>('POST', c, { ...op, corpo: corpo ?? {} }),
  put: <T = any>(c: string, corpo?: unknown, op?: Opcoes) => chamar<T>('PUT', c, { ...op, corpo: corpo ?? {} }),
  del: <T = any>(c: string, op?: Opcoes) => chamar<T>('DELETE', c, op),
};

const dados = (r: any) => r?.data;
const lista = (r: any) => (Array.isArray(r?.data) ? r.data : []);

/* ---------- o mesmo que a área admin do app usa ---------- */

export const lerEu = () => api.get('/painel/eu').then(dados);
export const lerMe = () => api.get('/v2/me');
export const listarUsuarios = () => api.get('/admin/users').then(lista);
export const lerConfig = () => api.get('/config').then(dados);
/** Só os blocos enviados mudam (o servidor grava campo a campo). Devolve { data, playSync? }. */
export const salvarConfig = (blocos: Record<string, unknown>) => api.post('/config', blocos, { tempo: 25000 });
export const lerPlay = async () => {
  try {
    return dados(await api.get('/v2/admin/google-play', undefined, { tempo: 25000 }));
  } catch (e) {
    if ((e as ErroApi).status === 404) return null;
    throw e;
  }
};
/** Situação do Stripe no servidor (chave de teste ou real, avisos ligados); null no servidor antigo. Nunca traz a chave. */
export const lerStripe = async () => {
  try {
    return dados(await api.get('/v2/admin/stripe'));
  } catch (e) {
    if ((e as ErroApi).status === 404) return null;
    throw e;
  }
};
/** Põe no aviso de pagamentos (webhook) que já existe no Stripe os eventos desta versão. Responde como lerStripe. As chaves ficam só no .env do servidor. */
export const atualizarAvisoStripe = () => api.post('/v2/admin/stripe/aviso', {}, { tempo: 40000 }).then(dados);
export const enviarPrecosPlay = () => api.post('/v2/admin/google-play/sincronizar', {}, { tempo: 40000 }).then(dados);
export const listarExclusoes = () => api.get('/v2/admin/pedidos-exclusao').then(lista);
export const concluirExclusao = (id: string, apagarDados: boolean) => api.post(`/v2/admin/pedidos-exclusao/${encodeURIComponent(id)}/concluir`, { apagarDados }).then(dados);
export const listarPedidos = (uid?: string) => api.get('/satellites/esquema-pedidos', uid ? { uid } : undefined).then(lista);
export const responderPedido = (id: string, corpo: unknown) => api.put(`/satellites/esquema-pedidos/${encodeURIComponent(id)}`, corpo);
/** Concessão manual (cortesia): não cria cobrança. */
export const definirAssinatura = (uid: string, corpo: Record<string, unknown>) => api.post('/subscriptions/status', { uid, ...corpo });

/* ---------- só do painel ---------- */

export const lerResumo = () => api.get('/v2/admin/painel/resumo').then(dados);
export const listarMotores = (params: Record<string, unknown>) => api.get('/v2/admin/painel/motores', params).then(dados);
export const lerMotor = (id: string) => api.get(`/v2/admin/painel/motores/${encodeURIComponent(id)}`).then(dados);
/** Ficha do acervo de fábrica: abrir e corrigir (rotas só do admin; nada de plano nem de acesso do dia). */
export const lerFichaAcervo = (id: string) => api.get(`/v2/admin/painel/acervo/${encodeURIComponent(id)}`).then((r: any) => r?.data?.ficha ?? null);
/** Só os campos que mudaram; null apaga o valor. Devolve a ficha gravada. */
export const salvarFichaAcervo = (id: string, corpo: Record<string, unknown>) => api.put(`/v2/admin/painel/acervo/${encodeURIComponent(id)}`, corpo).then((r: any) => r?.data?.ficha ?? null);
export const criarMotor = (corpo: unknown) => api.post('/v2/motores', corpo);
/** Cadastro pela foto da anotação (IA): devolve os campos lidos ({ motor, duvidas, maisDeUmMotor }); não grava nada. A IA pode levar até um minuto e meio. */
export const lerAnotacao = (base64: string) => api.post('/v2/motores/ler-anotacao', { base64, mime: 'image/jpeg' }, { tempo: 120000 });
/* ---------- cadastro por vídeo (link do YouTube ou arquivo; a leitura roda no servidor) ---------- */

/** `deNovo`: o vídeo já está num motor da conta e a pessoa quer ler de novo (no fim ela escolhe atualizar ou cadastrar outro). */
export const iniciarLeituraVideo = (url: string, deNovo = false) => api.post('/v2/motores/ler-video', deNovo ? { url, deNovo: true } : { url }, { tempo: 60000 });
/** A conta já tinha um motor parecido: 'atualizar' o que já tem, cadastrar um 'novo' ou 'cancelar' (deixar como está). */
export const escolherNaLeituraVideo = (id: string, acao: 'atualizar' | 'novo' | 'cancelar') => api.post(`/v2/motores/ler-video/${encodeURIComponent(id)}/escolha`, { acao }, { tempo: 60000 });
export const lerLeituraVideo = (id: string) => api.get(`/v2/motores/ler-video/${encodeURIComponent(id)}`, undefined, { tempo: 20000 });
export const listarLeiturasVideo = () => api.get('/v2/motores/ler-video', undefined, { tempo: 20000 });

/** Manda o arquivo CRU (sem JSON nem base64) e avisa o progresso de 0 a 1. Os erros saem como ErroApi, igual aos outros. */
export function enviarVideoParaLeitura(arquivo: File, aoProgresso: (fracao: number) => void, cancelar?: AbortSignal): Promise<any> {
  return enviarArquivoCru('/api/v2/motores/ler-video/arquivo', arquivo, arquivo.type || 'video/mp4', 'O vídeo é grande demais.', aoProgresso, cancelar);
}

/* ---------- cadastro por PDF (a IA lê o PDF e o servidor cadastra todos os motores dele) ---------- */

export function enviarPdfParaLeitura(arquivo: File, aoProgresso: (fracao: number) => void, cancelar?: AbortSignal): Promise<any> {
  return enviarArquivoCru('/api/v2/motores/ler-pdf', arquivo, 'application/pdf', 'O PDF é grande demais.', aoProgresso, cancelar);
}
export const lerLeituraPdf = (id: string) => api.get(`/v2/motores/ler-pdf/${encodeURIComponent(id)}`, undefined, { tempo: 20000 });
export const listarLeiturasPdf = () => api.get('/v2/motores/ler-pdf', undefined, { tempo: 20000 });

/** O envio cru do vídeo e do PDF: o arquivo no corpo, o nome no cabeçalho e o progresso de 0 a 1. */
async function enviarArquivoCru(caminho: string, arquivo: File, tipo: string, grande: string, aoProgresso: (fracao: number) => void, cancelar?: AbortSignal): Promise<any> {
  const token = await pegarToken();
  const url = new URL(caminho, location.origin).toString();
  return new Promise((ok, falha) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.setRequestHeader('Content-Type', tipo);
    xhr.setRequestHeader('X-Nome-Arquivo', encodeURIComponent(arquivo.name));
    xhr.setRequestHeader('Accept', 'application/json');
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.timeout = 0;
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) aoProgresso(Math.min(1, e.loaded / e.total));
    };
    xhr.onerror = () => falha(new ErroApi('Sem conexão com o servidor.', { semRede: true }));
    xhr.ontimeout = () => falha(new ErroApi('O servidor demorou para responder. Tente de novo.', { semRede: true }));
    xhr.onabort = () => falha(new ErroApi('Envio cancelado.', { semRede: true }));
    xhr.onload = () => {
      let dados: any = null;
      try {
        dados = JSON.parse(xhr.responseText);
      } catch {
        dados = null;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        aoProgresso(1);
        return ok(dados);
      }
      if (xhr.status === 401) aoSessaoInvalida();
      const msg =
        (typeof dados?.message === 'string' && dados.message) ||
        (typeof dados?.error === 'string' && dados.error) ||
        (xhr.status === 413 ? grande : xhr.status >= 500 ? 'O servidor teve um problema. Tente de novo.' : 'Não foi possível concluir.');
      falha(new ErroApi(msg, { status: xhr.status, codigo: dados?.codigo ?? '', dados }));
    };
    cancelar?.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(arquivo);
  });
}
export const atualizarMotor = (id: string, corpo: unknown) => api.put(`/v2/motores/${encodeURIComponent(id)}`, corpo);
export const excluirMotor = (id: string) => api.del(`/v2/motores/${encodeURIComponent(id)}`);
export const enviarArquivo = (corpo: unknown) => api.post('/v2/arquivos', corpo, { tempo: 60000 });
export const lerUsuario = (uid: string) => api.get(`/v2/admin/painel/usuarios/${encodeURIComponent(uid)}`).then(dados);
/** Devolve um pagamento do Stripe (cartão ou Pix): o dinheiro volta e a conta volta ao gratuito na hora. */
export const devolverPagamento = (uid: string, reciboId: string) => api.post(`/v2/admin/painel/usuarios/${encodeURIComponent(uid)}/devolver`, { reciboId }, { tempo: 40000 }).then(dados);
/** Dá (admin true) ou tira o papel de administrador: só o dono. Muda o papel no app e o acesso ao painel juntos. */
export const mudarPapel = (uid: string, admin: boolean) => api.post(`/painel/usuarios/${encodeURIComponent(uid)}/papel`, { admin }).then(dados);
export const lerAdmob = (atualizar?: boolean) => api.get('/v2/admin/admob', atualizar ? { atualizar: 1 } : undefined, { tempo: 40000 }).then(dados);
export const conectarAdmob = () => api.post('/v2/admin/admob/conectar').then(dados);
export const desconectarAdmob = () => api.post('/v2/admin/admob/desconectar');

/* ---------- quem entra no painel (só o dono) ---------- */

export const listarAcessos = () => api.get('/painel/acessos').then(dados);
export const adicionarAcesso = (email: string) => api.post('/painel/acessos', { email }).then(dados);
export const liberarAcesso = (id: string) => api.post(`/painel/acessos/${encodeURIComponent(id)}/liberar`).then(dados);
export const recusarAcesso = (id: string) => api.post(`/painel/acessos/${encodeURIComponent(id)}/recusar`).then(dados);
export const apagarAcesso = (id: string) => api.del(`/painel/acessos/${encodeURIComponent(id)}`);
