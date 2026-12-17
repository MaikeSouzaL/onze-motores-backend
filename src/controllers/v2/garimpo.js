/**
 * Garimpo de motores no YouTube, no painel (só admin): o estado, a fila "conferir", o aprovar/recusar e a lista de
 * canais preferidos (vistos antes de tudo, na ordem da lista).
 * O garimpo roda sozinho de madrugada (services/garimpoYoutube.service.js); "Procurar agora" dá um passo na hora.
 */
import mongoose from 'mongoose';
import {
  ErroGarimpo,
  adicionarCanal,
  adicionarMotoresAgora,
  aprovarVideo,
  estadoDoGarimpo,
  listarCanais,
  listarVideos,
  moverCanal,
  passoDoGarimpo,
  pausarCanal,
  recusarVideo,
  removerCanal,
  salvarAjustes,
  verCanalAgora,
  verVideo,
} from '../../services/garimpoYoutube.service.js';

const erro = (res, status, codigo, mensagem) => res.status(status).json({ success: false, codigo, message: mensagem });

function responderErro(res, e) {
  if (e instanceof ErroGarimpo) return erro(res, e.status, e.codigo, e.message);
  throw e;
}

/** GET /admin/garimpo: ligado, limites do dia, contagem por situação e as últimas buscas. */
export async function verGarimpo(_req, res) {
  res.json({ success: true, data: await estadoDoGarimpo() });
}

/** POST /admin/garimpo/adicionar-motores: a IA assiste agora os vídeos dos canais até pôr N motores no acervo. */
export async function adicionarMotoresGarimpo(req, res) {
  try {
    const l = await adicionarMotoresAgora(req.user?.uid);
    res.status(202).json({
      success: true,
      message: `Começou: a IA vai assistir os vídeos dos canais e pôr ${l.pedidos} motor(es) no acervo. Leva alguns minutos por vídeo; a tela se atualiza sozinha.`,
      data: await estadoDoGarimpo(),
    });
  } catch (e) {
    return responderErro(res, e);
  }
}

/** PUT /admin/garimpo/ajustes: { soCanais?: boolean, videosPorDia?: 0..100 } (pedido do dono, 17/12). */
export async function salvarAjustesGarimpo(req, res) {
  try {
    await salvarAjustes(req.body, req.user?.uid);
    res.json({ success: true, message: 'Ajustes salvos.', data: await estadoDoGarimpo() });
  } catch (e) {
    responderErro(res, e);
  }
}

/** GET /admin/garimpo/videos?situacao=pendente&pagina=1 */
export async function listarVideosGarimpo(req, res) {
  const pagina = Math.max(1, Math.min(1000, Number.parseInt(req.query.pagina, 10) || 1));
  const r = await listarVideos({ situacao: String(req.query.situacao ?? 'pendente'), pagina });
  res.json({ success: true, data: r.itens, total: r.total, pagina });
}

/** GET /admin/garimpo/videos/:id: o vídeo com tudo, a transcrição da fala junto. */
export async function verVideoGarimpo(req, res) {
  try {
    res.json({ success: true, data: await verVideo(req.params.id) });
  } catch (e) {
    responderErro(res, e);
  }
}

// O passo pode levar minutos (a IA assistindo um vídeo) e o nginx corta em 120 s: espera um pouco; se não acabou,
// responde 202 e o passo segue no servidor (a tela acompanha pelo GET).
const ESPERA_MS = 25_000;
const esperar = (ms) =>
  new Promise((ok) => {
    const t = setTimeout(ok, ms, null);
    t.unref?.();
  });

/** POST /admin/garimpo/procurar: um passo na hora (procura ou lê um vídeo), fora do horário da madrugada. */
export async function procurarAgora(_req, res) {
  const feito = await Promise.race([passoDoGarimpo(), esperar(ESPERA_MS)]);
  if (feito === null) {
    return res.status(202).json({ success: true, message: 'Ainda trabalhando: a IA está assistindo um vídeo. A tela se atualiza sozinha.', data: await estadoDoGarimpo() });
  }
  res.json({ success: true, message: feito, data: await estadoDoGarimpo() });
}

const idValido = (id) => typeof id === 'string' && mongoose.isValidObjectId(id);

/** POST /admin/garimpo/videos/:id/aprovar: a ficha entra no acervo. */
export async function aprovarVideoGarimpo(req, res) {
  if (!idValido(req.params.id)) return erro(res, 400, 'ID_INVALIDO', 'ID inválido.');
  try {
    const v = await aprovarVideo(req.params.id, req.user?.uid);
    res.json({ success: true, data: v, message: 'Ficha aprovada: já está no acervo.' });
  } catch (e) {
    return responderErro(res, e);
  }
}

/** POST /admin/garimpo/videos/:id/recusar { motivo } */
export async function recusarVideoGarimpo(req, res) {
  if (!idValido(req.params.id)) return erro(res, 400, 'ID_INVALIDO', 'ID inválido.');
  try {
    const v = await recusarVideo(req.params.id, req.user?.uid, req.body?.motivo);
    res.json({ success: true, data: v, message: 'Vídeo recusado.' });
  } catch (e) {
    return responderErro(res, e);
  }
}

/* ---------- canais preferidos ---------- */

/** GET /admin/garimpo/canais */
export async function listarCanaisGarimpo(_req, res) {
  res.json({ success: true, data: await listarCanais() });
}

/** POST /admin/garimpo/canais { link }: link do canal, "@canal" ou link de um vídeo dele. */
export async function adicionarCanalGarimpo(req, res) {
  const link = typeof req.body?.link === 'string' ? req.body.link : '';
  if (!link.trim()) return erro(res, 400, 'LINK_VAZIO', 'Cole o link do canal do YouTube.');
  try {
    const c = await adicionarCanal(link, req.user?.uid);
    res.status(201).json({ success: true, data: c, message: `Canal ${c.titulo} adicionado. O garimpo vê os vídeos dele antes dos outros.` });
  } catch (e) {
    return responderErro(res, e);
  }
}

/** POST /admin/garimpo/canais/:id/mover { direcao: 'subir' | 'descer' } */
export async function moverCanalGarimpo(req, res) {
  if (!idValido(req.params.id)) return erro(res, 400, 'ID_INVALIDO', 'ID inválido.');
  try {
    res.json({ success: true, data: await moverCanal(req.params.id, req.body?.direcao) });
  } catch (e) {
    return responderErro(res, e);
  }
}

/** POST /admin/garimpo/canais/:id/pausar { pausado: true | false } */
export async function pausarCanalGarimpo(req, res) {
  if (!idValido(req.params.id)) return erro(res, 400, 'ID_INVALIDO', 'ID inválido.');
  if (typeof req.body?.pausado !== 'boolean') return erro(res, 400, 'PAUSADO_INVALIDO', 'Diga se o canal fica pausado (true ou false).');
  try {
    const c = await pausarCanal(req.params.id, req.body.pausado);
    res.json({ success: true, data: c, message: c.pausado ? `Canal ${c.titulo} pausado.` : `Canal ${c.titulo} voltou para o garimpo.` });
  } catch (e) {
    return responderErro(res, e);
  }
}

/** DELETE /admin/garimpo/canais/:id */
export async function removerCanalGarimpo(req, res) {
  if (!idValido(req.params.id)) return erro(res, 400, 'ID_INVALIDO', 'ID inválido.');
  try {
    const c = await removerCanal(req.params.id);
    res.json({ success: true, data: c, message: `Canal ${c.titulo} tirado da lista.` });
  } catch (e) {
    return responderErro(res, e);
  }
}

/** POST /admin/garimpo/canais/:id/ver: uma página do canal agora (sem a IA), para ver o que vai para a fila. */
export async function verCanalGarimpo(req, res) {
  if (!idValido(req.params.id)) return erro(res, 400, 'ID_INVALIDO', 'ID inválido.');
  try {
    const b = await verCanalAgora(req.params.id);
    const msg = b.achados ? `Vimos ${b.achados} vídeo(s) do canal: ${b.servem} servem e foram para a fila.` : 'O canal não tem mais vídeos para ver agora.';
    res.json({ success: true, data: b, message: msg });
  } catch (e) {
    return responderErro(res, e);
  }
}
