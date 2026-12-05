/** Chamadas à API. O servidor confere o papel de admin em cada rota; o painel só manda o token de quem entrou. */

export class ErroApi extends Error {
  constructor(message, { status = 0, codigo = '', dados = null, semRede = false } = {}) {
    super(message);
    this.status = status;
    this.codigo = codigo;
    this.dados = dados;
    this.semRede = semRede;
  }
}

let pegarToken = async () => null;
let aoSessaoInvalida = () => {};

export function configurarApi({ token, sessaoInvalida }) {
  if (token) pegarToken = token;
  if (sessaoInvalida) aoSessaoInvalida = sessaoInvalida;
}

async function chamar(metodo, caminho, { corpo, params, tempo = 30000 } = {}) {
  const url = new URL(`/api${caminho}`, location.origin);
  for (const [k, v] of Object.entries(params ?? {})) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  const token = await pegarToken();
  const controle = new AbortController();
  const relogio = setTimeout(() => controle.abort(), tempo);
  let resp;
  try {
    resp = await fetch(url, {
      method: metodo,
      headers: { Accept: 'application/json', ...(corpo !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
      signal: controle.signal,
    });
  } catch (e) {
    throw new ErroApi(e?.name === 'AbortError' ? 'O servidor demorou para responder. Tente de novo.' : 'Sem conexão com o servidor.', { semRede: true });
  } finally {
    clearTimeout(relogio);
  }
  let dados = null;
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
  return dados;
}

export const api = {
  get: (c, params, op) => chamar('GET', c, { ...op, params }),
  post: (c, corpo, op) => chamar('POST', c, { ...op, corpo: corpo ?? {} }),
  put: (c, corpo, op) => chamar('PUT', c, { ...op, corpo: corpo ?? {} }),
  del: (c, op) => chamar('DELETE', c, op),
};

const dados = (r) => r?.data;

/* ---------- o mesmo que a área admin do app usa ---------- */

export const lerEu = () => api.get('/painel/eu').then(dados);
export const lerMe = () => api.get('/v2/me');
export const listarUsuarios = () => api.get('/admin/users').then((r) => (Array.isArray(r?.data) ? r.data : []));
export const lerConfig = () => api.get('/config').then(dados);
/** Só os blocos enviados mudam (o servidor grava campo a campo). Devolve { data, playSync? }. */
export const salvarConfig = (blocos) => api.post('/config', blocos, { tempo: 25000 });
export const lerPlay = async () => {
  try {
    return dados(await api.get('/v2/admin/google-play', undefined, { tempo: 25000 }));
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
};
export const enviarPrecosPlay = () => api.post('/v2/admin/google-play/sincronizar', {}, { tempo: 40000 }).then(dados);
export const listarExclusoes = () => api.get('/v2/admin/pedidos-exclusao').then((r) => (Array.isArray(r?.data) ? r.data : []));
export const concluirExclusao = (id, apagarDados) => api.post(`/v2/admin/pedidos-exclusao/${encodeURIComponent(id)}/concluir`, { apagarDados }).then(dados);
export const listarPedidos = (uid) => api.get('/satellites/esquema-pedidos', uid ? { uid } : undefined).then((r) => (Array.isArray(r?.data) ? r.data : []));
export const responderPedido = (id, corpo) => api.put(`/satellites/esquema-pedidos/${encodeURIComponent(id)}`, corpo);
/** Concessão manual (cortesia): não cria cobrança. */
export const definirAssinatura = (uid, corpo) => api.post('/subscriptions/status', { uid, ...corpo });

/* ---------- só do painel ---------- */

export const lerResumo = () => api.get('/v2/admin/painel/resumo').then(dados);
export const listarMotores = (params) => api.get('/v2/admin/painel/motores', params).then(dados);
export const lerMotor = (id) => api.get(`/v2/admin/painel/motores/${encodeURIComponent(id)}`).then(dados);
export const criarMotor = (corpo) => api.post('/v2/motores', corpo);
export const atualizarMotor = (id, corpo) => api.put(`/v2/motores/${encodeURIComponent(id)}`, corpo);
export const excluirMotor = (id) => api.del(`/v2/motores/${encodeURIComponent(id)}`);
export const enviarArquivo = (corpo) => api.post('/v2/arquivos', corpo, { tempo: 60000 });
export const lerUsuario = (uid) => api.get(`/v2/admin/painel/usuarios/${encodeURIComponent(uid)}`).then(dados);
export const lerAdmob = (atualizar) => api.get('/v2/admin/admob', atualizar ? { atualizar: 1 } : undefined, { tempo: 40000 }).then(dados);
export const conectarAdmob = () => api.post('/v2/admin/admob/conectar').then(dados);
export const desconectarAdmob = () => api.post('/v2/admin/admob/desconectar');

/* ---------- quem entra no painel (só o dono) ---------- */

export const listarAcessos = () => api.get('/painel/acessos').then(dados);
export const adicionarAcesso = (email) => api.post('/painel/acessos', { email }).then(dados);
export const liberarAcesso = (id) => api.post(`/painel/acessos/${encodeURIComponent(id)}/liberar`).then(dados);
export const recusarAcesso = (id) => api.post(`/painel/acessos/${encodeURIComponent(id)}/recusar`).then(dados);
export const apagarAcesso = (id) => api.del(`/painel/acessos/${encodeURIComponent(id)}`);
