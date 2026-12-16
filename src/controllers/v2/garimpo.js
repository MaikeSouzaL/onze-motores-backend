/**
 * Garimpo de motores no YouTube, no painel (só admin): o estado, a fila "conferir" e o aprovar/recusar.
 * O garimpo roda sozinho de madrugada (services/garimpoYoutube.service.js); "Procurar agora" dá um passo na hora.
 */
import mongoose from 'mongoose';
import { ErroGarimpo, aprovarVideo, estadoDoGarimpo, listarVideos, passoDoGarimpo, recusarVideo } from '../../services/garimpoYoutube.service.js';

const erro = (res, status, codigo, mensagem) => res.status(status).json({ success: false, codigo, message: mensagem });

function responderErro(res, e) {
  if (e instanceof ErroGarimpo) return erro(res, e.status, e.codigo, e.message);
  throw e;
}

/** GET /admin/garimpo: ligado, limites do dia, contagem por situação e as últimas buscas. */
export async function verGarimpo(_req, res) {
  res.json({ success: true, data: await estadoDoGarimpo() });
}

/** GET /admin/garimpo/videos?situacao=pendente&pagina=1 */
export async function listarVideosGarimpo(req, res) {
  const pagina = Math.max(1, Math.min(1000, Number.parseInt(req.query.pagina, 10) || 1));
  const r = await listarVideos({ situacao: String(req.query.situacao ?? 'pendente'), pagina });
  res.json({ success: true, data: r.itens, total: r.total, pagina });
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
