/**
 * Garimpo de motores no YouTube (16/12/2026): pedido do dono, "no YouTube existem vários tipos de motores que pessoas
 * catalogam; o servidor procura, extrai e cadastra também". As regras e a conversão estão em utils/garimpoYoutube.js.
 *
 * Como roda:
 *  - Só de madrugada (GARIMPO_HORAS, padrão 1h às 4h59 no horário de Brasília), um passo a cada 15 min (mais perto quando
 *    o limite de leituras é maior, para caber na janela), para não disputar a IA com quem está usando o app de dia. O
 *    admin pode dar um passo na hora pelo painel ("Procurar agora").
 *  - Cada passo faz uma coisa: manda a IA do Google assistir o melhor vídeo da fila pelo link (o servidor não baixa
 *    vídeo) ou, sem vídeo para ler, procura mais (API oficial do YouTube, com a chave YOUTUBE_API_KEY).
 *  - Limites do dia: GARIMPO_BUSCAS_POR_DIA (padrão 20, cerca de 2 mil das 10 mil unidades grátis do YouTube) e
 *    GARIMPO_VIDEOS_POR_DIA (padrão 6 vídeos para a IA). IA no limite: para até o dia seguinte.
 *  - Canal que já deu ficha aprovada é revisitado a cada 7 dias pela lista de envios (gasta 1 unidade, não 100).
 *  - Canais preferidos (o admin cola o link no painel, pedido do dono): vêm antes de tudo, na ordem da lista. O
 *    garimpo lê a lista de envios do 1º canal de 50 em 50 vídeos e a IA assiste TODOS (pedido do dono, 16/12: o título
 *    não importa, basta o vídeo mostrar ou falar os dados); vídeo de mais de 25 min é assistido em pedaços, um por
 *    passo. Acabou o canal, passa para o próximo; acabaram todos, volta a procurar sozinho pelas palavras. Canal todo
 *    visto é conferido uma vez por dia (vídeo novo). Cada página gasta 2 unidades (GARIMPO_PAGINAS_CANAIS_POR_DIA).
 *  - A IA ouve e transcreve a fala (a transcrição fica guardada) e devolve todos os motores do vídeo; cada um vira um
 *    registro. Só dados de rebobinagem: com espiras, fio, passo ou ranhuras e ranhuras ou polos (só a placa fica "sem
 *    dados").
 *  - O que já temos não entra de novo ("repetido"): vídeo que já virou ficha do acervo ou motor do app (contas de
 *    admin) nem gasta a IA; motor lido igual a uma ficha do acervo, a um motor do app ou a outra ficha esperando
 *    conferência também fica de fora.
 *  - Motor novo de canal preferido vira ficha do acervo sozinho; o da busca geral espera o OK do admin no painel. A
 *    ficha leva o canal e o link do vídeo; o app baixa o acervo novo e a IA de motores treina de novo sozinha.
 *  - Ajustes do painel (17/12, pedido do dono): "Só os canais da lista" (padrão: sim) desliga a busca geral, a volta
 *    aos canais bons e a leitura dos vídeos que a busca achou; "Vídeos por dia" vale mais que o GARIMPO_VIDEOS_POR_DIA.
 * GARIMPO_DESLIGADO=1 desliga. Sem a chave do YouTube, nada roda.
 */
import { createHash } from 'node:crypto';
import AcervoFoto from '../models/AcervoFoto.js';
import AjusteGarimpo from '../models/AjusteGarimpo.js';
import AcervoMotor from '../models/AcervoMotor.js';
import BuscaGarimpo from '../models/BuscaGarimpo.js';
import CanalGarimpo from '../models/CanalGarimpo.js';
import Motor from '../models/Motor.js';
import User from '../models/User.js';
import VideoGarimpo from '../models/VideoGarimpo.js';
import { registroParaDoc } from '../utils/acervoNormalizacao.js';
import {
  FORA_PELO_FILTRO,
  PEDACO_SEG,
  canalDaApi,
  canalDoLink,
  chaveDoVideo,
  fichaDoVideo,
  listaDeConsultas,
  juntarMotores,
  listaDeEnviosDoCanal,
  mesmaFicha,
  mesmoMotorCadastrado,
  motivoDeFora,
  notaDoVideo,
  pedacosDoVideo,
  resumoDaFicha,
  trechoDoPedaco,
  videoDaApi,
} from '../utils/garimpoYoutube.js';
import { INSTRUCAO_GARIMPO, escolherFotos, leituraDoGarimpo, linkDoVideo, textoDoGarimpo } from '../utils/leituraVideo.js';
import { ErroLeituraIA } from './leituraIA.service.js';
import { assistirPeloLink, fotosDoMotorNoVideo, videoIaLigada } from './leituraVideo.service.js';
import { baixarImagemDoYoutube } from './videoFerramentas.service.js';

const API = 'https://www.googleapis.com/youtube/v3';
const CANAL_DE_NOVO_MS = 7 * 24 * 3600_000;
// Os vídeos novos dos canais da lista: a 1ª página de cada um é conferida de novo depois de 6 h (uma vez por noite)
const PREFERIDO_DE_NOVO_MS = 6 * 3600_000;
const PREFERIDO_COM_ERRO_MS = 6 * 3600_000;
const FILA_CHEIA = 30;
export const MAX_CANAIS = 50;
const PRIORIDADE_MAX = 1000;

const inteiroDoEnv = (nome, padrao, min, max) => {
  const n = Number.parseInt(process.env[nome] ?? '', 10);
  return Number.isFinite(n) && n >= min && n <= max ? n : padrao;
};
export const limiteDeBuscas = () => inteiroDoEnv('GARIMPO_BUSCAS_POR_DIA', 20, 0, 90);
/** Vídeos por dia do .env: o padrão de quando ninguém escolheu no painel. */
export const videosPorDiaDoEnv = () => inteiroDoEnv('GARIMPO_VIDEOS_POR_DIA', 6, 0, 200);
export const MAX_VIDEOS_POR_DIA = 100;

/* ---------- ajustes do painel ---------- */

let ajustes = { soCanais: true, videosPorDia: null };
/** Os ajustes como estão agora (guardados na memória; o banco é lido na partida e a cada passo). */
export const soOsCanais = () => ajustes.soCanais !== false;
export const limiteDeVideos = () => (Number.isInteger(ajustes.videosPorDia) ? ajustes.videosPorDia : videosPorDiaDoEnv());

/** Lê os ajustes do banco (sem documento: só os canais, e os vídeos por dia do .env). Erro no banco: fica o que tinha. */
export async function carregarAjustes() {
  try {
    const a = await AjusteGarimpo.findById('garimpo').lean();
    ajustes = { soCanais: a?.soCanais !== false, videosPorDia: Number.isInteger(a?.videosPorDia) ? a.videosPorDia : null };
  } catch {
    /* fica o que tinha */
  }
  return ajustes;
}

/** O admin muda os ajustes no painel. Vídeos por dia: de 0 (não assiste nenhum) a 100. */
export async function salvarAjustes(corpo, uid) {
  const set = {};
  if (corpo?.soCanais !== undefined) {
    if (typeof corpo.soCanais !== 'boolean') throw new ErroGarimpo(400, 'DADOS_INVALIDOS', 'Escolha se o garimpo vê só os canais da lista.');
    set.soCanais = corpo.soCanais;
  }
  if (corpo?.videosPorDia !== undefined) {
    const n = corpo.videosPorDia;
    if (!Number.isInteger(n) || n < 0 || n > MAX_VIDEOS_POR_DIA) throw new ErroGarimpo(400, 'DADOS_INVALIDOS', `Vídeos por dia: um número inteiro de 0 a ${MAX_VIDEOS_POR_DIA}.`);
    set.videosPorDia = n;
  }
  if (!Object.keys(set).length) throw new ErroGarimpo(400, 'SEM_MUDANCAS', 'Nada mudou nos ajustes.');
  await AjusteGarimpo.updateOne({ _id: 'garimpo' }, { $set: { ...set, atualizadoPor: uid ?? null } }, { upsert: true });
  await carregarAjustes();
  // Com mais (ou menos) vídeos por dia, o passo fica mais perto (ou mais longe) para caber na janela da madrugada
  if (relogio) programarRelogio();
  return ajustes;
}

/** Para os testes: volta aos ajustes de fábrica (só os canais, vídeos do .env). */
export function zerarAjustesDoGarimpo(novos = {}) {
  ajustes = { soCanais: true, videosPorDia: null, ...novos };
}
export const limiteDePaginasDeCanais = () => inteiroDoEnv('GARIMPO_PAGINAS_CANAIS_POR_DIA', 40, 0, 500);

/**
 * Horas em que o garimpo roda sozinho ("1-4" = da 1h às 4h59 de Brasília). Termina antes das 5h de Brasília, a
 * meia-noite do Pacífico, quando a cota grátis do Gemini vira: só gasta a sobra do dia que acaba, nunca a do dia dos
 * usuários.
 */
export function janela() {
  const m = /^(\d{1,2})-(\d{1,2})$/.exec(String(process.env.GARIMPO_HORAS ?? '').trim());
  const de = m ? Number(m[1]) : 1;
  const ate = m ? Number(m[2]) : 4;
  return de <= 23 && ate <= 23 ? { de, ate } : { de: 1, ate: 4 };
}

const BRASILIA = 'America/Sao_Paulo';
/** O dia (AAAA-MM-DD) e a hora no horário de Brasília. */
export function diaEHora(agora = new Date()) {
  const dia = new Intl.DateTimeFormat('en-CA', { timeZone: BRASILIA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(agora);
  const hora = Number(new Intl.DateTimeFormat('en-US', { timeZone: BRASILIA, hour: 'numeric', hourCycle: 'h23' }).format(agora));
  return { dia, hora };
}

/** Um passo a cada 15 min; com limite de leituras maior, mais perto (até 2 min), para as leituras caberem na janela. */
export function intervaloDoPasso() {
  const { de, ate } = janela();
  const minutos = (((ate - de + 24) % 24) + 1) * 60;
  return Math.max(2, Math.min(15, Math.floor(minutos / (limiteDeVideos() + 4)))) * 60_000;
}

export function dentroDaJanela(agora = new Date()) {
  const { de, ate } = janela();
  const { hora } = diaEHora(agora);
  return de <= ate ? hora >= de && hora <= ate : hora >= de || hora <= ate;
}

export const youtubeLigado = () => Boolean((process.env.YOUTUBE_API_KEY || '').trim());
export const garimpoDesligado = () => process.env.GARIMPO_DESLIGADO === '1';

export class ErroYoutube extends Error {
  /** @param {'sem-chave'|'chave'|'cota'|'falhou'} codigo */
  constructor(codigo, mensagem) {
    super(mensagem);
    this.codigo = codigo;
  }
}

/** Uma chamada à API do YouTube. A chave vai no cabeçalho (nunca no endereço nem no log). */
async function pedirApiPadrao(caminho, parametros) {
  const chave = (process.env.YOUTUBE_API_KEY || '').trim();
  if (!chave) throw new ErroYoutube('sem-chave', 'Falta a chave da API do YouTube no servidor.');
  const url = new URL(`${API}/${caminho}`);
  for (const [k, v] of Object.entries(parametros)) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  let r;
  try {
    r = await fetch(url, { headers: { 'X-Goog-Api-Key': chave, Accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new ErroYoutube('falhou', 'O YouTube não respondeu.');
  }
  const corpo = await r.json().catch(() => ({}));
  if (!r.ok) {
    const motivo = String(corpo?.error?.errors?.[0]?.reason ?? '');
    console.warn(`[garimpo] YouTube respondeu HTTP ${r.status}${motivo ? ` (${motivo})` : ''}`);
    if (/quota|rateLimit/i.test(motivo)) throw new ErroYoutube('cota', 'Acabou a cota grátis do YouTube por hoje.');
    if (r.status === 400 || r.status === 401 || /key|forbidden|accessNotConfigured/i.test(motivo)) throw new ErroYoutube('chave', 'O YouTube recusou a chave da API.');
    throw new ErroYoutube('falhou', 'O YouTube não respondeu como esperado.');
  }
  return corpo;
}

let pedirApi = pedirApiPadrao;
/** Para os testes: troca a chamada à API do YouTube (null volta a de verdade). */
export function definirApiYoutube(fn) {
  pedirApi = typeof fn === 'function' ? fn : pedirApiPadrao;
}

let estado = { rodando: false, ultimoPasso: null, ultimoResultado: null, ultimoErro: null, iaPausadaAte: 0, cotaYoutubeDia: null, chaveRecusada: false };
/** Para os testes: começa do zero. */
export function zerarEstadoDoGarimpo() {
  estado = { rodando: false, ultimoPasso: null, ultimoResultado: null, ultimoErro: null, iaPausadaAte: 0, cotaYoutubeDia: null, chaveRecusada: false };
  lote = null;
  loteRodando = null;
}

/* ---------- procurar ---------- */

/**
 * Os detalhes dos vídeos (até 50 por chamada, 1 unidade) e quais servem. Grava todos: nenhum é visto duas vezes.
 * Vídeos de canal preferido entram com a prioridade do canal (e a nota mínima menor); os que o garimpo já conhecia
 * na fila ganham a prioridade, e os que tinham ficado de fora só pela nota voltam para a fila.
 */
async function guardarVideos(ids, consulta, { preferido = false, prioridade = 0, novo = false } = {}) {
  const ja = new Set(await VideoGarimpo.find({ videoId: { $in: ids } }).distinct('videoId'));
  const novos = ids.filter((id) => !ja.has(id));
  let servem = 0;
  if (preferido && ja.size) {
    const conhecidos = [...ja];
    // Canal preferido vê todos: o que tinha ficado de fora só pelo título ou pela duração volta para a fila
    const voltaram = await VideoGarimpo.updateMany({ videoId: { $in: conhecidos }, situacao: 'fora', motivo: { $in: FORA_PELO_FILTRO } }, { $set: { situacao: 'achado' }, $unset: { motivo: 1 } });
    servem += voltaram.modifiedCount ?? 0;
    await VideoGarimpo.updateMany({ videoId: { $in: conhecidos }, situacao: 'achado' }, { $set: { preferido: true, prioridade } });
  }
  if (!novos.length) return { novos: 0, servem };
  const r = await pedirApi('videos', { part: 'snippet,contentDetails,status', id: novos.slice(0, 50).join(','), maxResults: 50 });
  for (const item of r?.items ?? []) {
    const v = videoDaApi(item);
    if (!v.videoId) continue;
    const motivo = motivoDeFora(v, { preferido });
    if (!motivo) servem++;
    await VideoGarimpo.updateOne(
      { videoId: v.videoId },
      {
        $setOnInsert: {
          ...v,
          consulta,
          nota: notaDoVideo(v),
          situacao: motivo ? 'fora' : 'achado',
          ...(motivo ? { motivo } : {}),
          ...(preferido ? { preferido: true, prioridade } : {}),
          ...(novo ? { novo: true } : {}),
        },
      },
      { upsert: true },
    );
  }
  return { novos: novos.length, servem };
}

/** O próximo canal bom (já deu ficha aprovada) que não foi revisitado nos últimos 7 dias. Os preferidos têm a vez deles. */
async function canalParaRevisitar(agora) {
  const preferidos = await CanalGarimpo.distinct('canalId');
  const canais = await VideoGarimpo.distinct('canalId', { situacao: 'aprovado', canalId: { $nin: [null, '', ...preferidos] } });
  for (const canalId of canais) {
    const ultima = await BuscaGarimpo.findOne({ tipo: 'canal', canalId }).sort({ createdAt: -1 }).select('createdAt').lean();
    if (!ultima || agora - new Date(ultima.createdAt).getTime() > CANAL_DE_NOVO_MS) return canalId;
  }
  return null;
}

/** Uma busca: um canal bom para revisitar ou a próxima palavra do rodízio. */
export async function procurarVideos(agora = Date.now()) {
  const { dia } = diaEHora(new Date(agora));
  const canalId = await canalParaRevisitar(agora);
  const registro = canalId ? { tipo: 'canal', canalId, consulta: `canal ${canalId}`, dia } : null;
  let busca = registro;
  if (!busca) {
    const lista = listaDeConsultas();
    const feitas = await BuscaGarimpo.countDocuments({ tipo: 'busca' });
    busca = { tipo: 'busca', consulta: lista[feitas % lista.length], dia };
  }
  try {
    let ids;
    if (busca.tipo === 'canal') {
      const r = await pedirApi('playlistItems', { part: 'contentDetails', playlistId: listaDeEnviosDoCanal(busca.canalId), maxResults: 50 });
      ids = (r?.items ?? []).map((i) => i?.contentDetails?.videoId).filter(Boolean);
    } else {
      const r = await pedirApi('search', { part: 'snippet', type: 'video', q: busca.consulta, maxResults: 25, regionCode: 'BR', relevanceLanguage: 'pt', safeSearch: 'none' });
      ids = (r?.items ?? []).map((i) => i?.id?.videoId).filter(Boolean);
    }
    const { novos, servem } = await guardarVideos([...new Set(ids)], busca.consulta);
    await BuscaGarimpo.create({ ...busca, achados: ids.length, novos, servem });
    return { ...busca, achados: ids.length, novos, servem };
  } catch (e) {
    await BuscaGarimpo.create({ ...busca, erro: e instanceof ErroYoutube ? e.codigo : 'falhou' });
    if (e instanceof ErroYoutube && e.codigo === 'cota') estado.cotaYoutubeDia = dia;
    if (e instanceof ErroYoutube && e.codigo === 'chave') estado.chaveRecusada = true;
    throw e;
  }
}

/* ---------- canais preferidos ---------- */

const canaisPausados = () => CanalGarimpo.distinct('canalId', { pausado: true });

/**
 * A prioridade dos vídeos na fila segue a ordem da lista de canais: o 1º canal tem a maior. Vídeo de canal que saiu da
 * lista perde a prioridade. Roda depois de pôr, tirar ou mudar a ordem de um canal.
 */
export async function recalcularPrioridades() {
  const canais = await CanalGarimpo.find().sort({ ordem: 1 }).select('canalId').lean();
  const ids = canais.map((c) => c.canalId);
  await VideoGarimpo.updateMany({ preferido: true, canalId: { $nin: ids } }, { $set: { preferido: false, prioridade: 0 } });
  await Promise.all(canais.map((c, i) => VideoGarimpo.updateMany({ canalId: c.canalId, situacao: { $in: ['achado', 'lendo'] } }, { $set: { preferido: true, prioridade: PRIORIDADE_MAX - i } })));
  // Canal preferido vê todos os vídeos (pedido do dono, 16/12): o que ficou de fora só pelo título ou pela duração volta
  // para a fila, com a nota de agora (que conta "2CV", "monofásico", "90×70", a marca...) para ler os melhores antes.
  for (const [i, c] of canais.entries()) {
    const lista = await VideoGarimpo.find({ canalId: c.canalId, $or: [{ situacao: 'achado' }, { situacao: 'fora', motivo: { $in: FORA_PELO_FILTRO } }] })
      .select('titulo descricao')
      .lean();
    if (!lista.length) continue;
    await VideoGarimpo.bulkWrite(
      lista.map((v) => ({
        updateOne: {
          filter: { _id: v._id, situacao: { $in: ['achado', 'fora'] } },
          update: { $set: { situacao: 'achado', preferido: true, prioridade: PRIORIDADE_MAX - i, nota: notaDoVideo(v) }, $unset: { motivo: 1 } },
        },
      })),
    );
  }
}

const canalComErroRecente = (c, agora) => c.erroEm && agora - new Date(c.erroEm).getTime() < PREFERIDO_COM_ERRO_MS;

/**
 * O canal da lista que tem de ser conferido por vídeos novos (a 1ª página não é vista há 6 h): já começou a ser visto,
 * esteja vendo os antigos ou já tenha visto todos. Vem antes de tudo no passo: vídeo novo é assistido logo.
 */
async function canalComNovidade(agora) {
  const canais = await CanalGarimpo.find({ pausado: { $ne: true }, ultimaVez: { $ne: null } }).sort({ ordem: 1 });
  for (const c of canais) {
    if (canalComErroRecente(c, agora)) continue;
    const desde = c.novosEm ?? (c.vistoTudo ? c.ultimaVez : c.createdAt);
    if (!desde || agora - new Date(desde).getTime() > PREFERIDO_DE_NOVO_MS) return c;
  }
  return null;
}

/** O canal preferido da vez para ver os vídeos antigos: o 1º da lista que ainda tem vídeo para ver. */
async function canalParaVer(agora) {
  const canais = await CanalGarimpo.find({ pausado: { $ne: true }, vistoTudo: { $ne: true } }).sort({ ordem: 1 });
  return canais.find((c) => !canalComErroRecente(c, agora)) ?? null;
}

/**
 * Uma página (50 vídeos) da lista de envios de um canal preferido: 2 unidades da cota grátis. Os vídeos que servem
 * entram na fila com a prioridade do canal. Canal todo visto, ou `novos` (a conferência de toda noite): lê só a 1ª
 * página, onde aparecem os vídeos novos, e o vídeo novo entra na frente da fila.
 */
export async function verCanal(canal, agora = Date.now(), { novos: soNovos = false } = {}) {
  const novidade = soNovos || !!canal.vistoTudo;
  const primeira = novidade || !canal.proximaPagina;
  const { dia } = diaEHora(new Date(agora));
  const registro = { tipo: 'preferido', canalId: canal.canalId, consulta: canal.titulo || canal.canalId, dia };
  try {
    const r = await pedirApi('playlistItems', {
      part: 'contentDetails',
      playlistId: canal.listaDeEnvios || listaDeEnviosDoCanal(canal.canalId),
      maxResults: 50,
      pageToken: primeira ? undefined : canal.proximaPagina,
    });
    const ids = [...new Set((r?.items ?? []).map((i) => i?.contentDetails?.videoId).filter(Boolean))];
    const antes = await CanalGarimpo.countDocuments({ ordem: { $lt: canal.ordem } });
    const { novos, servem } = await guardarVideos(ids, `canal preferido: ${registro.consulta}`, { preferido: true, prioridade: PRIORIDADE_MAX - antes, novo: novidade });
    if (primeira) canal.novosEm = new Date(agora);
    if (novidade && novos) {
      canal.novosAchados = (canal.novosAchados ?? 0) + novos;
      canal.ultimoNovoEm = new Date(agora);
    }
    if (!novidade) {
      canal.vistos = (canal.vistos ?? 0) + ids.length;
      if (r?.nextPageToken) canal.proximaPagina = r.nextPageToken;
      else {
        canal.vistoTudo = true;
        canal.proximaPagina = undefined;
      }
    }
    canal.ultimaVez = new Date(agora);
    canal.erro = undefined;
    canal.erroEm = undefined;
    await canal.save();
    await BuscaGarimpo.create({ ...registro, achados: ids.length, novos, servem });
    return { ...registro, achados: ids.length, novos, servem };
  } catch (e) {
    await BuscaGarimpo.create({ ...registro, erro: e instanceof ErroYoutube ? e.codigo : 'falhou' });
    if (e instanceof ErroYoutube && e.codigo === 'cota') estado.cotaYoutubeDia = dia;
    if (e instanceof ErroYoutube && e.codigo === 'chave') estado.chaveRecusada = true;
    canal.erro = String(e?.message ?? 'falhou').slice(0, 300);
    canal.erroEm = new Date(agora);
    canal.ultimaVez = new Date(agora);
    await canal.save().catch(() => {});
    throw e;
  }
}

/* ---------- ler ---------- */

/** As fichas do acervo que parecem a mesma do vídeo (mesmo tipo, ranhuras, polos e espiras). */
async function parecidosNoAcervo(ficha) {
  if (!ficha?.z) return [];
  const docs = await AcervoMotor.find({ fase: ficha.t === 'm' ? 1 : 3, ranhuras: ficha.z, polos: ficha.p ?? null })
    .select('chave marca fase ranhuras polos potenciaCv comprimento diametroInterno enrolamentos')
    .lean();
  return docs
    .filter((d) => mesmaFicha(ficha, d))
    .map((d) => d.chave)
    .slice(0, 5);
}

/** O id do vídeo no YouTube (os motores 2, 3... de um vídeo têm "<id>~2" no registro). */
const youtubeDe = (v) => v.youtubeId || v.videoId;
const escaparRegex = (t) => String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A ficha curta no formato do acervo (o que `mesmaFicha` compara). */
const docDaFicha = (f) => ({ marca: f?.m, fase: f?.t === 'm' ? 1 : 3, ranhuras: f?.z, polos: f?.p, potenciaCv: f?.cv, comprimento: f?.l, diametroInterno: f?.di, enrolamentos: f?.e });
const uidsDosAdmins = () => User.distinct('uid', { role: 'admin' });

/**
 * O vídeo já virou cadastro? (pedido do dono, 16/12: "motores que já possuímos cadastrados ou vídeos que ele já olhou
 * não entram no banco e ele não assiste novamente"). Antes de gastar a IA: ficha do acervo com este vídeo, ou motor de
 * uma conta de admin com o link dele. { motivo, parecidoCom } ou null.
 */
async function videoJaCadastrado(youtubeId) {
  const re = new RegExp(escaparRegex(youtubeId));
  const ficha = await AcervoMotor.findOne({ video: re }).select('chave').lean();
  if (ficha) return { motivo: 'a ficha deste vídeo já está no acervo', parecidoCom: [ficha.chave] };
  const admins = await uidsDosAdmins();
  const motor = admins.length
    ? await Motor.findOne({ uid: { $in: admins }, videoUrl: re })
        .select('_id')
        .lean()
    : null;
  if (motor) return { motivo: 'este vídeo já foi usado para cadastrar um motor no app', parecidoCom: [], parecidoMotor: String(motor._id) };
  return null;
}

/** Os motores das contas de admin (o que "já temos" no app), os mais recentes primeiro. */
async function motoresDoApp() {
  const admins = await uidsDosAdmins();
  if (!admins.length) return [];
  return Motor.find({ uid: { $in: admins } })
    .select('marca potencia rotacao canal fase espiras bobinagem')
    .sort({ updatedAt: -1 })
    .limit(5000)
    .lean();
}

/**
 * O motor lido já está cadastrado? A mesma ficha no acervo, o mesmo motor numa conta de admin (potência, polos ou
 * ranhuras, marca e as mesmas espiras), outra ficha esperando conferência ou outro motor do mesmo vídeo.
 */
async function motorJaTemos(ficha, motor, { videoId, outras, doApp }) {
  const noAcervo = await parecidosNoAcervo(ficha);
  if (noAcervo.length) return { motivo: 'esta ficha já está no acervo', parecidoCom: noAcervo };
  if (outras.some((f) => mesmaFicha(ficha, docDaFicha(f)))) return { motivo: 'o mesmo motor já saiu deste vídeo', parecidoCom: [] };
  const pendentes = await VideoGarimpo.find({ situacao: 'pendente', videoId: { $ne: videoId }, 'ficha.z': ficha.z ?? null, 'ficha.p': ficha.p ?? null })
    .select('ficha')
    .limit(500)
    .lean();
  if (pendentes.some((p) => mesmaFicha(ficha, docDaFicha(p.ficha)))) return { motivo: 'o mesmo motor já espera conferência, de outro vídeo', parecidoCom: [] };
  const doMesmo = doApp.find((m) => mesmoMotorCadastrado(motor, m));
  if (doMesmo) return { motivo: 'já temos este motor cadastrado no app (mesma potência, polos, ranhuras e espiras)', parecidoCom: [], parecidoMotor: String(doMesmo._id) };
  return null;
}

/**
 * Revê os "Já temos" pela regra de hoje, sem gastar a IA (a ficha lida fica guardada): o que não é repetido entra no
 * acervo (canal preferido) ou vai para a conferência. Corrige o que a regra antiga juntou errado (16/12/2026: só a 1ª
 * espira era comparada). Roda na partida do garimpo.
 */
export async function reverRepetidos(agora = new Date()) {
  const lista = await VideoGarimpo.find({ situacao: 'repetido', 'ficha.z': { $exists: true }, motivo: { $nin: ['o mesmo motor já saiu deste vídeo'] } });
  if (!lista.length) return 0;
  const doApp = await motoresDoApp();
  let soltos = 0;
  for (const v of lista) {
    if ((v.falta ?? []).length) continue;
    const ja = await motorJaTemos(v.ficha, v.motor, { videoId: v.videoId, outras: [], doApp });
    if (ja) {
      // Continua "Já temos": só grava se mudou o motivo ou com quem parece
      const igual = v.motivo === ja.motivo && (v.parecidoCom ?? []).join() === ja.parecidoCom.join() && (v.parecidoMotor ?? undefined) === ja.parecidoMotor;
      if (igual) continue;
      v.motivo = ja.motivo;
      v.parecidoCom = ja.parecidoCom;
      v.parecidoMotor = ja.parecidoMotor;
    } else {
      v.motivo = undefined;
      v.parecidoCom = [];
      v.parecidoMotor = undefined;
      if (v.preferido) {
        await porNoAcervo(v, agora);
        v.decididoPor = 'garimpo';
      } else v.situacao = 'pendente';
      soltos++;
    }
    await v.save();
  }
  return soltos;
}

/** A ficha do vídeo entra no acervo com o canal e o link do vídeo. Pôr de novo não cria outra. */
async function porNoAcervo(v, agora) {
  const chave = chaveDoVideo(v.videoId);
  const doc = registroParaDoc(v.ficha, chave, undefined);
  delete doc.seedVersao; // a versão do pacote do acervo não depende do lote do arquivo
  Object.assign(doc, { origem: 'youtube', video: linkDoVideo(youtubeDe(v)), aprovadoEm: agora });
  await AcervoMotor.updateOne({ chave }, { $setOnInsert: doc }, { upsert: true });
  v.situacao = 'aprovado';
  v.acervoChave = chave;
  v.decididoEm = agora;
  // As fotos da ficha, como no cadastro por vídeo: as imagens do vídeo que a IA disse mostrar o motor e o selo
  if (Array.isArray(v.imagens)) await guardarFotosDaFicha(chave, youtubeDe(v), v.imagens).catch((e) => console.warn('[garimpo] fotos da ficha:', e?.message || e));
}

/**
 * A capa do vídeo (imagem 1) e as 3 imagens que o YouTube tira dele (2 a 4), sempre com o mesmo número: a IA lê os
 * dados escritos nelas (a capa às vezes é a ficha) e diz quais mostram cada motor. [{ numero, buffer }]
 */
async function baixarImagensDoVideo(id) {
  const lista = await Promise.all([1, 2, 3, 4].map(async (numero) => ({ numero, buffer: await baixarImagemDoYoutube(id, numero).catch(() => null) })));
  return lista.filter((i) => i.buffer);
}

const imagensDoVideo = async (id) => (await baixarImagensDoVideo(id)).map((i) => ({ numero: i.numero, base64: i.buffer.toString('base64') }));

/**
 * Grava as fotos da ficha do garimpo (pedido do dono em 16/12/2026: "da mesma forma que no cadastro por vídeo"): das
 * imagens do vídeo que mostram o motor ou o selo ([{ numero, mostra }]), no máximo 3, o selo nítido escolhe primeiro
 * (escolherFotos). Cada uma vai para "acervofotos" (grande e a de 320 px do YouTube para a lista); a ficha ganha
 * `fotos` (o motor primeiro) e `foto` = a primeira do motor, nunca o selo. `fotosEm` marca que já viu, mesmo sem foto.
 * `baixadas`: as imagens já baixadas ([{ numero, buffer }]), para não baixar de novo.
 */
export async function guardarFotosDaFicha(chave, youtubeId, imagens, { baixadas = [] } = {}) {
  const escolhidas = escolherFotos({ imagens: imagens ?? [] });
  const fotos = [];
  for (const e of escolhidas) {
    const grande = baixadas.find((b) => b.numero === e.numero)?.buffer ?? (await baixarImagemDoYoutube(youtubeId, e.numero));
    if (!grande) continue;
    const mini = (await baixarImagemDoYoutube(youtubeId, e.numero, { pequena: true })) ?? grande;
    const id = createHash('sha1').update(grande).digest('hex').slice(0, 16);
    await AcervoFoto.updateOne({ _id: id }, { $setOnInsert: { grande, mini, arquivo: `YouTube ${youtubeId}, imagem ${e.numero}` } }, { upsert: true });
    if (!fotos.some((f) => f.id === id)) fotos.push({ id, tipo: e.tipo === 'placa' ? 'selo' : 'motor' });
  }
  const foto = fotos.find((f) => f.tipo === 'motor')?.id ?? null;
  await AcervoMotor.updateOne({ chave }, { $set: { fotos, foto, fotosEm: new Date() } });
  return fotos;
}

/**
 * As fichas do garimpo que entraram no acervo sem fotos (antes desta mudança, ou a leitura não disse as imagens): a IA
 * olha as imagens do vídeo e diz quais mostram o motor e o selo. Uma chamada da IA por ficha, no máximo `max` por vez;
 * com a IA no limite, para e tenta na próxima partida. Devolve quantas fichas ganharam foto.
 */
export async function fotosQueFaltam({ max = 10 } = {}) {
  const fichas = await AcervoMotor.find({ origem: 'youtube', fotosEm: { $exists: false } })
    .select('chave video marca potenciaCv')
    .sort({ aprovadoEm: -1 })
    .limit(max)
    .lean();
  let comFoto = 0;
  for (const f of fichas) {
    const v = await VideoGarimpo.findOne({ acervoChave: f.chave }).select('videoId youtubeId imagens resumo').lean();
    const youtubeId = v ? youtubeDe(v) : (/[?&]v=([A-Za-z0-9_-]{11})/.exec(f.video ?? '') ?? [])[1];
    if (!youtubeId) continue;
    let imagens = Array.isArray(v?.imagens) ? v.imagens : null;
    let baixadas = [];
    if (!imagens) {
      if (!videoIaLigada()) break;
      baixadas = await baixarImagensDoVideo(youtubeId);
      if (!baixadas.length) {
        await AcervoMotor.updateOne({ chave: f.chave }, { $set: { fotos: [], fotosEm: new Date() } });
        continue;
      }
      try {
        imagens = await fotosDoMotorNoVideo({ imagens: baixadas.map((b) => ({ numero: b.numero, base64: b.buffer.toString('base64') })), resumo: v?.resumo });
      } catch (e) {
        if (e instanceof ErroLeituraIA && (e.ocupado || e.codigo === 'ia-desligada')) break;
        console.warn('[garimpo] fotos da ficha', f.chave, e?.message || e);
        continue;
      }
      if (v) await VideoGarimpo.updateOne({ _id: v._id }, { $set: { imagens } }, { timestamps: false });
    }
    const fotos = await guardarFotosDaFicha(f.chave, youtubeId, imagens, { baixadas });
    if (fotos.length) comFoto++;
  }
  return comFoto;
}

/** Conta a leitura da IA no dia (o limite do dia conta pedaços: vídeo longo gasta uma leitura por pedaço). */
function contarLeitura(v, dia) {
  if (v.lidoDia === dia) v.leiturasNoDia = (v.leiturasNoDia ?? 1) + 1;
  else {
    v.lidoDia = dia;
    v.leiturasNoDia = 1;
  }
}

/** Leituras da IA no dia (pedaços de vídeo assistidos). */
async function leiturasDoDia(dia) {
  const r = await VideoGarimpo.aggregate([{ $match: { lidoDia: dia } }, { $group: { _id: null, n: { $sum: { $ifNull: ['$leiturasNoDia', 1] } } } }]);
  return r[0]?.n ?? 0;
}

/** O registro do motor `numero` de um vídeo com vários (o 1º é o próprio vídeo). */
async function registroDoMotor(v, numero, total) {
  const videoId = `${youtubeDe(v)}~${numero}`;
  const ja = await VideoGarimpo.findOne({ videoId });
  if (ja) return ja;
  const copia = ['titulo', 'canal', 'canalId', 'publicadoEm', 'duracaoSeg', 'consulta', 'nota', 'preferido', 'prioridade', 'modeloIA', 'lidoEm'];
  return new VideoGarimpo({ ...Object.fromEntries(copia.map((k) => [k, v[k]])), videoId, youtubeId: youtubeDe(v), numeroDoMotor: numero, motoresNoVideo: total, situacao: 'lendo' });
}

/**
 * Fim da leitura: cada motor lido vira um registro. Sem os dados de rebobinagem, "sem dados"; já temos, "repetido";
 * novo de canal preferido, ficha do acervo na hora; novo da busca geral, "pendente" (o admin confere).
 */
async function concluirLeitura(v, motores, agora) {
  if (!motores.length) {
    v.situacao = 'sem-dados';
    v.motivo = 'o vídeo não mostra nem fala os dados de um motor';
    await v.save();
    return;
  }
  const doApp = await motoresDoApp();
  const feitas = [];
  for (const [i, { motor, duvidas, imagens }] of motores.entries()) {
    const alvo = i === 0 ? v : await registroDoMotor(v, i + 1, motores.length);
    alvo.imagens = Array.isArray(imagens) ? imagens : undefined;
    if (motores.length > 1) {
      alvo.numeroDoMotor = i + 1;
      alvo.motoresNoVideo = motores.length;
    }
    const { ficha, falta } = fichaDoVideo({ motor, video: v });
    Object.assign(alvo, { motor, ficha, resumo: resumoDaFicha(ficha), falta, duvidas, maisDeUmMotor: motores.length > 1 });
    if (falta.length) {
      alvo.situacao = 'sem-dados';
      alvo.motivo = `falta ${falta.join(', ')}`;
    } else {
      const ja = await motorJaTemos(ficha, motor, { videoId: alvo.videoId, outras: feitas, doApp });
      feitas.push(ficha);
      if (ja) {
        alvo.situacao = 'repetido';
        alvo.motivo = ja.motivo;
        alvo.parecidoCom = ja.parecidoCom;
        alvo.parecidoMotor = ja.parecidoMotor;
      } else if (v.preferido) {
        await porNoAcervo(alvo, agora);
        alvo.decididoPor = 'garimpo';
      } else {
        alvo.parecidoCom = [];
        alvo.situacao = 'pendente';
      }
    }
    await alvo.save();
  }
}

/**
 * A IA assiste o melhor vídeo da fila pelo link (canais preferidos primeiro): ouve e transcreve a fala, lê as imagens e
 * devolve todos os motores. Vídeo longo de canal preferido: um pedaço de 25 min por vez (o vídeo volta para a fila até
 * o último). Vídeo que já virou cadastro fica "repetido" sem gastar a IA. Devolve o vídeo lido (ou null com a fila vazia).
 */
export async function lerProximoVideo(agora = Date.now(), { soPreferidos = soOsCanais() } = {}) {
  const { dia } = diaEHora(new Date(agora));
  const pausados = await canaisPausados();
  let v = null;
  for (let i = 0; i < 50 && !v; i++) {
    const c = await VideoGarimpo.findOneAndUpdate(
      { situacao: 'achado', canalId: { $nin: pausados }, ...(soPreferidos ? { preferido: true } : {}) },
      { $set: { situacao: 'lendo', lidoEm: new Date(agora) } },
      // Vídeo novo de canal da lista primeiro (a conferência de toda noite), depois a ordem dos canais
      { sort: { novo: -1, prioridade: -1, nota: -1, publicadoEm: -1 }, returnDocument: 'after' },
    );
    if (!c) return null;
    const ja = c.pedacosLidos ? null : await videoJaCadastrado(youtubeDe(c));
    if (!ja) v = c;
    else {
      c.situacao = 'repetido';
      c.motivo = ja.motivo;
      c.parecidoCom = ja.parecidoCom;
      c.parecidoMotor = ja.parecidoMotor;
      await c.save();
    }
  }
  if (!v) return null;
  const pedacos = v.preferido ? pedacosDoVideo(v.duracaoSeg) : 1;
  const n = Math.min(v.pedacosLidos ?? 0, pedacos - 1);
  const { inicio, fim } = pedacos > 1 ? trechoDoPedaco(n, v.duracaoSeg) : { inicio: 0, fim: Math.min(v.duracaoSeg || PEDACO_SEG, PEDACO_SEG) };
  let lido;
  try {
    const imagens = n === 0 ? await imagensDoVideo(youtubeDe(v)) : [];
    const r = await assistirPeloLink({
      url: linkDoVideo(youtubeDe(v)),
      inicio,
      maxSegundos: fim,
      imagens,
      sistema: INSTRUCAO_GARIMPO,
      texto: textoDoGarimpo({ titulo: v.titulo, inicio, fim, pedaco: n + 1, pedacos }),
    });
    v.modeloIA = r.modelo;
    lido = leituraDoGarimpo(r.obj, { duracao: v.duracaoSeg });
    // Sem imagens neste pedaço, a IA não tinha como dizer as fotos
    if (!imagens.length) for (const m of lido.motores) m.imagens = null;
  } catch (e) {
    const ocupado = e instanceof ErroLeituraIA && (e.ocupado || e.codigo === 'ia-desligada');
    if (ocupado) {
      // IA no limite ou sem chave: o vídeo volta para a fila e o garimpo não lê mais hoje
      v.situacao = 'achado';
      estado.iaPausadaAte = agora + 6 * 3600_000;
    } else {
      contarLeitura(v, dia);
      v.situacao = 'erro';
      v.erro = String(e?.message ?? 'falhou').slice(0, 300);
    }
    await v.save();
    throw e;
  }
  contarLeitura(v, dia);
  if (pedacos > 1) v.pedacos = pedacos;
  v.pedacosLidos = n + 1;
  v.transcricao = [...(Array.isArray(v.transcricao) ? v.transcricao : []), ...lido.transcricao].slice(0, 6000);
  v.markModified('transcricao');
  const motores = juntarMotores([...(Array.isArray(v.parcial) ? v.parcial : []), ...lido.motores]);
  if (n + 1 < pedacos) {
    v.parcial = motores;
    v.markModified('parcial');
    v.situacao = 'achado';
    await v.save();
    return v;
  }
  v.parcial = undefined;
  await concluirLeitura(v, motores, new Date(agora));
  return v;
}

/** O que o passo fez com o vídeo, para o painel. */
function textoDaLeitura(v) {
  if (v.situacao === 'achado' && v.pedacos > 1) return `assistiu o pedaço ${v.pedacosLidos} de ${v.pedacos} de "${v.titulo}"`;
  const mais = v.motoresNoVideo > 1 ? ` (${v.motoresNoVideo} motores no vídeo)` : '';
  if (v.situacao === 'aprovado') return `leu "${v.titulo}": cadastrou a ficha no acervo${mais}`;
  if (v.situacao === 'pendente') return `leu "${v.titulo}": ficha para conferir${mais}`;
  return `leu "${v.titulo}": ${v.motivo || v.situacao}${mais}`;
}

/* ---------- um passo ---------- */

/**
 * Um passo do garimpo, uma coisa só, nesta ordem:
 *  1. a IA lê o próximo vídeo dos canais preferidos (a leitura é o gargalo: poucas por dia);
 *  2. sem vídeo de canal preferido na fila, vê mais uma página do canal preferido da vez;
 *  3. sem canal preferido para ver, a IA lê o melhor vídeo da fila das buscas;
 *  4. sem nada para ler, procura mais vídeos pelas palavras até a fila encher.
 * Devolve o que fez.
 */
export async function passoDoGarimpo(agora = Date.now()) {
  if (garimpoDesligado()) return 'desligado';
  if (!youtubeLigado()) return 'sem a chave do YouTube';
  if (lote?.rodando) return 'o botão "Adicionar motores" está rodando';
  if (estado.rodando) return 'já está rodando';
  estado.rodando = true;
  estado.ultimoPasso = new Date(agora);
  try {
    await carregarAjustes();
    const soCanais = soOsCanais();
    const { dia } = diaEHora(new Date(agora));
    const pausados = await canaisPausados();
    const [buscas, paginas, lidos, fila, filaPreferida] = await Promise.all([
      BuscaGarimpo.countDocuments({ dia, tipo: { $ne: 'preferido' } }),
      BuscaGarimpo.countDocuments({ dia, tipo: 'preferido' }),
      leiturasDoDia(dia),
      VideoGarimpo.countDocuments({ situacao: 'achado', canalId: { $nin: pausados } }),
      VideoGarimpo.countDocuments({ situacao: 'achado', preferido: true, canalId: { $nin: pausados } }),
    ]);
    const youtubeOk = estado.cotaYoutubeDia !== dia && !estado.chaveRecusada;
    const podeProcurar = buscas < limiteDeBuscas() && youtubeOk;
    const podeLer = lidos < limiteDeVideos() && agora >= estado.iaPausadaAte && videoIaLigada();
    const lerPreferido = podeLer && filaPreferida > 0;
    // Vídeos novos dos canais da lista: a 1ª página de cada um, uma vez por noite, antes de tudo
    const novidade = youtubeOk && paginas < limiteDePaginasDeCanais() ? await canalComNovidade(agora) : null;
    // Fila cheia não para a lista do canal quando a IA já leu o do dia: a cota do YouTube que sobra conhece o canal
    // inteiro, e a IA lê primeiro os vídeos que mais parecem ter os dados
    const canal = !lerPreferido && youtubeOk && paginas < limiteDePaginasDeCanais() && (filaPreferida < FILA_CHEIA || !podeLer) ? await canalParaVer(agora) : null;
    const ler = async () => {
      const v = await lerProximoVideo(agora);
      return v ? textoDaLeitura(v) : 'fila vazia';
    };
    let feito;
    if (novidade) {
      const b = await verCanal(novidade, agora, { novos: true });
      feito = `conferiu os vídeos novos do canal preferido "${b.consulta}": ${b.novos} novo(s), ${b.servem} servem`;
    } else if (lerPreferido) {
      feito = await ler();
    } else if (canal) {
      const b = await verCanal(canal, agora);
      feito = `viu ${b.achados} vídeo(s) do canal preferido "${b.consulta}": ${b.servem} servem`;
    } else if (soCanais) {
      // Só os canais da lista (ajuste do painel): nada de busca geral nem dos vídeos que ela achou
      feito = podeLer ? 'nada a fazer agora: os canais da lista não têm vídeo novo para assistir' : 'nada a fazer agora (limite do dia)';
    } else if (podeLer && fila > 0) {
      feito = await ler();
    } else if (podeProcurar && fila < FILA_CHEIA) {
      const b = await procurarVideos(agora);
      feito = `procurou "${b.consulta}": ${b.servem} vídeo(s) novo(s) servem`;
    } else {
      feito = 'nada a fazer agora (limite do dia ou fila cheia)';
    }
    estado.ultimoResultado = feito;
    estado.ultimoErro = null;
    return feito;
  } catch (e) {
    estado.ultimoErro = { em: new Date(agora), mensagem: String(e?.message ?? 'falhou').slice(0, 300) };
    return `erro: ${estado.ultimoErro.mensagem}`;
  } finally {
    estado.rodando = false;
  }
}

/* ---------- "Adicionar motores" (pedido do dono, 17/12) ---------- */

/*
 * O botão do painel: "pega o valor que cadastramos para ele assistir, por exemplo 10, e ele assiste 10 e cadastra os
 * 10". A IA assiste agora, fora da madrugada, os vídeos dos canais da lista até pôr no acervo de fábrica esse número
 * de motores (os "Vídeos por dia"). Antes confere os vídeos novos dos canais e, com a fila vazia, vê mais páginas
 * deles. Não espera o limite do dia (gasta agora a cota do Gemini); para quando a IA chega no limite, quando os canais
 * não têm mais vídeo ou depois de assistir o dobro do pedido (vídeo sem dados ou que já temos não vira motor).
 */
const MAX_PAGINAS_DO_LOTE = 20;
let lote = null;
let loteRodando = null;

/** Como está o "Adicionar motores" (para o painel): null = nunca rodou desde que o servidor ligou. */
export const estadoDoLote = () => (lote ? { ...lote } : null);
/** Para os testes: espera o "Adicionar motores" acabar. */
export const esperarLote = () => loteRodando ?? Promise.resolve();

const fichasDoLote = (desde) => AcervoMotor.countDocuments({ origem: 'youtube', createdAt: { $gte: desde } });

export async function adicionarMotoresAgora(uid, { quantos } = {}) {
  if (garimpoDesligado()) throw new ErroGarimpo(503, 'GARIMPO_DESLIGADO', 'O garimpo está desligado neste servidor.');
  if (!youtubeLigado()) throw new ErroGarimpo(503, 'SEM_CHAVE_YOUTUBE', 'Falta a chave da API do YouTube no servidor.');
  if (!videoIaLigada()) throw new ErroGarimpo(503, 'IA_DESLIGADA', 'A IA que assiste os vídeos está sem chave no servidor.');
  if (lote?.rodando) throw new ErroGarimpo(409, 'JA_RODANDO', `Já está adicionando: ${lote.adicionados} de ${lote.pedidos} motores no acervo.`);
  if (estado.rodando) throw new ErroGarimpo(409, 'GARIMPO_OCUPADO', 'O garimpo está assistindo um vídeo agora. Tente de novo em alguns minutos.');
  await carregarAjustes();
  const n = quantos ?? limiteDeVideos();
  if (!Number.isInteger(n) || n < 1 || n > MAX_VIDEOS_POR_DIA) throw new ErroGarimpo(400, 'QUANTOS_INVALIDO', `Ponha em "Vídeos por dia" um número de 1 a ${MAX_VIDEOS_POR_DIA}.`);
  if (Date.now() < estado.iaPausadaAte) throw new ErroGarimpo(429, 'IA_NO_LIMITE', 'A IA chegou no limite por agora. Tente de novo mais tarde; de madrugada o garimpo continua sozinho.');
  lote = { pedidos: n, adicionados: 0, assistidos: 0, paginas: 0, rodando: true, inicio: new Date(), fim: null, por: uid ?? null, ultimo: null, motivo: null };
  const l = lote;
  loteRodando = rodarLote(l).finally(() => {
    if (loteRodando && lote === l) loteRodando = null;
  });
  return estadoDoLote();
}

async function rodarLote(l) {
  const maxLeituras = l.pedidos * 2;
  let leituras = 0;
  try {
    while (l.adicionados < l.pedidos) {
      if (leituras >= maxLeituras) {
        l.motivo = `já assistiu ${leituras} vídeos (o dobro do pedido): os outros não tinham dados de rebobinagem ou eram de motor que já temos`;
        break;
      }
      if (Date.now() < estado.iaPausadaAte) {
        l.motivo = 'a IA chegou no limite por agora; o resto fica para a madrugada';
        break;
      }
      const agora = Date.now();
      const { dia } = diaEHora(new Date(agora));
      const youtubeOk = estado.cotaYoutubeDia !== dia && !estado.chaveRecusada && l.paginas < MAX_PAGINAS_DO_LOTE;
      const novidade = youtubeOk ? await canalComNovidade(agora) : null;
      if (novidade) {
        await verCanal(novidade, agora, { novos: true });
        l.paginas++;
        continue;
      }
      const fila = await VideoGarimpo.countDocuments({ situacao: 'achado', preferido: true, canalId: { $nin: await canaisPausados() } });
      if (fila > 0) {
        const v = await lerProximoVideo(agora, { soPreferidos: true });
        if (v) {
          leituras++;
          if (!(v.situacao === 'achado' && v.pedacos > 1)) l.assistidos++;
          l.ultimo = textoDaLeitura(v);
        }
        l.adicionados = await fichasDoLote(l.inicio);
        continue;
      }
      const canal = youtubeOk ? await canalParaVer(agora) : null;
      if (canal) {
        await verCanal(canal, agora);
        l.paginas++;
        continue;
      }
      l.motivo = l.paginas >= MAX_PAGINAS_DO_LOTE ? `já viu ${l.paginas} páginas dos canais neste pedido` : 'os canais da lista não têm mais vídeo para assistir';
      break;
    }
  } catch (e) {
    const ocupado = e instanceof ErroLeituraIA && (e.ocupado || e.codigo === 'ia-desligada');
    l.motivo = ocupado ? 'a IA chegou no limite por agora; o resto fica para a madrugada' : `deu um erro: ${String(e?.message ?? 'falhou').slice(0, 200)}`;
  } finally {
    l.adicionados = await fichasDoLote(l.inicio).catch(() => l.adicionados);
    l.rodando = false;
    l.fim = new Date();
    estado.ultimoResultado = `Adicionar motores: ${l.adicionados} de ${l.pedidos} no acervo, ${l.assistidos} vídeo(s) assistido(s)${l.motivo ? ` (${l.motivo})` : ''}`;
    console.log(`[garimpo] ${estado.ultimoResultado}`);
  }
}

let relogio = null;
/** O relógio dos passos: de novo quando os vídeos por dia mudam (o intervalo depende deles). */
function programarRelogio() {
  if (relogio) clearInterval(relogio);
  relogio = setInterval(() => {
    if (dentroDaJanela()) passoDoGarimpo().catch(() => {});
  }, intervaloDoPasso());
  relogio.unref?.();
}

/** Liga o garimpo de madrugada. Vídeo que estava sendo lido quando o servidor caiu volta para a fila. */
export function iniciarGarimpo() {
  if (relogio) return;
  if (garimpoDesligado()) {
    console.log('[garimpo] desligado (GARIMPO_DESLIGADO=1)');
    return;
  }
  if (!youtubeLigado()) {
    console.log('[garimpo] parado: falta a chave da API do YouTube (scripts/ligar-youtube.sh)');
    return;
  }
  VideoGarimpo.updateMany({ situacao: 'lendo' }, { $set: { situacao: 'achado' } }).catch(() => {});
  // Canal preferido vê todos os vídeos: o que ficou de fora só pelo título (regra antiga) volta para a fila
  recalcularPrioridades().catch(() => {});
  // O que a regra antiga marcou como "Já temos" por engano entra agora (sem gastar a IA)
  reverRepetidos()
    .then((n) => n && console.log(`[garimpo] ${n} motor(es) que estavam em "Já temos" por engano entraram`))
    .catch(() => {})
    // As fichas que entraram sem fotos ganham as imagens do vídeo que mostram o motor e o selo
    .then(() => fotosQueFaltam())
    .then((n) => n && console.log(`[garimpo] ${n} ficha(s) do acervo ganharam as fotos do vídeo`))
    .catch((e) => console.warn('[garimpo] fotos que faltam:', e?.message || e));
  programarRelogio();
  // Os ajustes do painel (só os canais, vídeos por dia) valem desde a partida
  carregarAjustes().then(() => {
    programarRelogio();
    const { de, ate } = janela();
    const busca = soOsCanais() ? 'só os canais da lista' : `até ${limiteDeBuscas()} buscas`;
    console.log(`[garimpo] ligado: das ${de}h às ${ate}h59 (Brasília), ${busca} e até ${limiteDeVideos()} vídeos por dia`);
  });
}

/* ---------- painel ---------- */

export async function estadoDoGarimpo(agora = Date.now()) {
  await carregarAjustes();
  const { dia } = diaEHora(new Date(agora));
  const contagem = await VideoGarimpo.aggregate([{ $group: { _id: '$situacao', n: { $sum: 1 } } }]);
  const porSituacao = Object.fromEntries(contagem.map((c) => [c._id, c.n]));
  const [buscasHoje, paginasHoje, lidosHoje, ultimasBuscas, filaDosCanais] = await Promise.all([
    BuscaGarimpo.countDocuments({ dia, tipo: { $ne: 'preferido' } }),
    BuscaGarimpo.countDocuments({ dia, tipo: 'preferido' }),
    leiturasDoDia(dia),
    BuscaGarimpo.find().sort({ createdAt: -1 }).limit(8).select('tipo consulta achados novos servem erro createdAt').lean(),
    VideoGarimpo.countDocuments({ situacao: 'achado', preferido: true, canalId: { $nin: await canaisPausados() } }),
  ]);
  const { de, ate } = janela();
  return {
    ligado: youtubeLigado() && !garimpoDesligado(),
    temChaveYoutube: youtubeLigado(),
    chaveRecusada: estado.chaveRecusada,
    iaLigada: videoIaLigada(),
    desligado: garimpoDesligado(),
    janela: { de, ate, passoMin: intervaloDoPasso() / 60_000 },
    hoje: { buscas: buscasHoje, limiteBuscas: limiteDeBuscas(), paginasCanais: paginasHoje, limitePaginasCanais: limiteDePaginasDeCanais(), videos: lidosHoje, limiteVideos: limiteDeVideos() },
    cotaYoutubeAcabouHoje: estado.cotaYoutubeDia === dia,
    iaPausadaAte: estado.iaPausadaAte > agora ? new Date(estado.iaPausadaAte) : null,
    rodando: estado.rodando || !!lote?.rodando,
    // O botão "Adicionar motores": quantos já entraram no acervo, quantos vídeos a IA assistiu e por que parou
    lote: estadoDoLote(),
    ultimoPasso: estado.ultimoPasso,
    ultimoResultado: estado.ultimoResultado,
    ultimoErro: estado.ultimoErro,
    porSituacao,
    ultimasBuscas,
    // O que a IA ainda vai assistir: só os canais da lista, ou a fila toda
    filaParaIA: soOsCanais() ? filaDosCanais : (porSituacao.achado ?? 0),
    ajustes: { soCanais: soOsCanais(), videosPorDia: limiteDeVideos(), padraoVideosPorDia: videosPorDiaDoEnv(), maxVideosPorDia: MAX_VIDEOS_POR_DIA },
  };
}

const SITUACOES_DA_LISTA = ['pendente', 'aprovado', 'repetido', 'recusado', 'sem-dados', 'achado', 'erro', 'fora'];

export async function listarVideos({ situacao = 'pendente', pagina = 1, porPagina = 30 } = {}) {
  const s = SITUACOES_DA_LISTA.includes(situacao) ? situacao : 'pendente';
  const filtro = { situacao: s };
  const ordem = s === 'achado' ? { prioridade: -1, nota: -1, publicadoEm: -1 } : { updatedAt: -1 };
  const [total, itens] = await Promise.all([
    VideoGarimpo.countDocuments(filtro),
    VideoGarimpo.find(filtro)
      .sort(ordem)
      .skip((Math.max(1, pagina) - 1) * porPagina)
      .limit(porPagina)
      .select('-descricao -transcricao -parcial')
      .lean(),
  ]);
  return { total, itens };
}

/** Um vídeo com tudo, a transcrição da fala junto (para o detalhe no painel). */
export async function verVideo(id) {
  const v = /^[a-f0-9]{24}$/i.test(String(id)) ? await VideoGarimpo.findById(id).select('-parcial').lean() : null;
  if (!v) throw new ErroGarimpo(404, 'NAO_ENCONTRADO', 'Vídeo não encontrado.');
  // O 2º, 3º... motor de um vídeo: a fala transcrita fica no registro do 1º
  if (v.youtubeId && !v.transcricao) v.transcricao = (await VideoGarimpo.findOne({ videoId: v.youtubeId }).select('transcricao').lean())?.transcricao;
  return v;
}

export class ErroGarimpo extends Error {
  constructor(status, codigo, mensagem) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
  }
}

/** O admin aprova: a ficha entra no acervo com o canal e o link do vídeo. Aprovar de novo não cria outra. */
export async function aprovarVideo(id, uid, agora = new Date()) {
  const v = await VideoGarimpo.findById(id);
  if (!v) throw new ErroGarimpo(404, 'NAO_ENCONTRADO', 'Vídeo não encontrado.');
  if (v.situacao !== 'pendente') throw new ErroGarimpo(409, 'JA_DECIDIDO', 'Este vídeo já foi conferido.');
  await porNoAcervo(v, agora);
  v.decididoPor = uid;
  await v.save();
  return v.toObject();
}

export async function recusarVideo(id, uid, motivo, agora = new Date()) {
  const v = await VideoGarimpo.findById(id);
  if (!v) throw new ErroGarimpo(404, 'NAO_ENCONTRADO', 'Vídeo não encontrado.');
  if (v.situacao !== 'pendente') throw new ErroGarimpo(409, 'JA_DECIDIDO', 'Este vídeo já foi conferido.');
  v.situacao = 'recusado';
  v.motivoRecusa = String(motivo ?? '')
    .trim()
    .slice(0, 300);
  v.decididoEm = agora;
  v.decididoPor = uid;
  await v.save();
  return v.toObject();
}

/* ---------- painel: canais preferidos ---------- */

const PARTES_DO_CANAL = 'snippet,contentDetails,statistics';

/** O canal na API do YouTube pelo que o admin colou (1 unidade; o nome antigo "youtube.com/c/..." pode gastar 100). */
async function canalNoYoutube(alvo) {
  const pedir = async (p) => (await pedirApi('channels', { part: PARTES_DO_CANAL, ...p }))?.items?.[0] ?? null;
  if (alvo.id) return pedir({ id: alvo.id });
  if (alvo.handle) return pedir({ forHandle: alvo.handle });
  if (alvo.usuario) return (await pedir({ forUsername: alvo.usuario })) ?? pedir({ forHandle: `@${alvo.usuario}` });
  if (alvo.video) {
    const r = await pedirApi('videos', { part: 'snippet', id: alvo.video });
    const id = r?.items?.[0]?.snippet?.channelId;
    return id ? pedir({ id }) : null;
  }
  if (alvo.nome) {
    const peloNome = await pedir({ forHandle: `@${alvo.nome}` });
    if (peloNome) return peloNome;
    const r = await pedirApi('search', { part: 'snippet', type: 'channel', q: alvo.nome, maxResults: 1 });
    const id = r?.items?.[0]?.id?.channelId ?? r?.items?.[0]?.snippet?.channelId;
    return id ? pedir({ id }) : null;
  }
  return null;
}

function erroDoYoutube(e) {
  if (!(e instanceof ErroYoutube)) return e;
  if (e.codigo === 'cota') return new ErroGarimpo(429, 'COTA_YOUTUBE', 'Acabou a cota grátis do YouTube por hoje. Tente amanhã.');
  if (e.codigo === 'sem-chave') return new ErroGarimpo(503, 'SEM_CHAVE_YOUTUBE', 'Falta a chave da API do YouTube no servidor.');
  if (e.codigo === 'chave') return new ErroGarimpo(503, 'CHAVE_YOUTUBE_RECUSADA', 'O YouTube recusou a chave da API do servidor.');
  return new ErroGarimpo(502, 'YOUTUBE_FALHOU', 'O YouTube não respondeu. Tente de novo em instantes.');
}

/**
 * Os canais preferidos na ordem, com quantos vídeos de cada um estão em cada situação e quantos a IA já assistiu
 * (`assistidos`: o vídeo uma vez só, mesmo com vários motores; o longo conta quando acaba o último pedaço).
 */
export async function listarCanais() {
  const canais = await CanalGarimpo.find().sort({ ordem: 1 }).lean();
  const ids = canais.map((c) => c.canalId);
  const [contagem, vistos] = ids.length
    ? await Promise.all([
        VideoGarimpo.aggregate([{ $match: { canalId: { $in: ids } } }, { $group: { _id: { c: '$canalId', s: '$situacao' }, n: { $sum: 1 } } }]),
        VideoGarimpo.aggregate([
          { $match: { canalId: { $in: ids }, lidoDia: { $exists: true }, youtubeId: { $exists: false }, situacao: { $nin: ['achado', 'lendo', 'erro'] } } },
          { $group: { _id: '$canalId', n: { $sum: 1 } } },
        ]),
      ])
    : [[], []];
  const porCanal = {};
  for (const { _id, n } of contagem) (porCanal[_id.c] ??= {})[_id.s] = n;
  const assistidos = Object.fromEntries(vistos.map((x) => [x._id, x.n]));
  return canais.map((c, i) => ({ ...c, posicao: i + 1, videos: porCanal[c.canalId] ?? {}, assistidos: assistidos[c.canalId] ?? 0 }));
}

/** Põe um canal no fim da lista (link do canal, "@canal" ou link de um vídeo dele). */
export async function adicionarCanal(link, uid) {
  if (!youtubeLigado()) throw new ErroGarimpo(503, 'SEM_CHAVE_YOUTUBE', 'Falta a chave da API do YouTube no servidor.');
  const alvo = canalDoLink(link);
  if (!alvo) throw new ErroGarimpo(400, 'LINK_INVALIDO', 'Não entendemos esse link. Cole o endereço do canal (ex.: youtube.com/@canal) ou de um vídeo dele.');
  if ((await CanalGarimpo.countDocuments()) >= MAX_CANAIS) throw new ErroGarimpo(409, 'LISTA_CHEIA', `A lista já tem ${MAX_CANAIS} canais. Tire um antes de pôr outro.`);
  let item;
  try {
    item = await canalNoYoutube(alvo);
  } catch (e) {
    throw erroDoYoutube(e);
  }
  const dados = item ? canalDaApi(item) : null;
  if (!dados?.canalId) throw new ErroGarimpo(404, 'CANAL_NAO_ENCONTRADO', 'Não achamos esse canal no YouTube. Confira o link.');
  const ja = await CanalGarimpo.findOne({ canalId: dados.canalId }).select('titulo').lean();
  if (ja) throw new ErroGarimpo(409, 'CANAL_JA_ESTA', `O canal ${ja.titulo || dados.titulo} já está na lista.`);
  const ultimo = await CanalGarimpo.findOne().sort({ ordem: -1 }).select('ordem').lean();
  let canal;
  try {
    canal = await CanalGarimpo.create({ ...dados, link: String(link).trim().slice(0, 300), ordem: (ultimo?.ordem ?? 0) + 1, adicionadoPor: uid });
  } catch (e) {
    if (e?.code === 11000) throw new ErroGarimpo(409, 'CANAL_JA_ESTA', `O canal ${dados.titulo} já está na lista.`);
    throw e;
  }
  await recalcularPrioridades();
  return canal.toObject();
}

async function acharCanal(id) {
  const canal = await CanalGarimpo.findById(id);
  if (!canal) throw new ErroGarimpo(404, 'NAO_ENCONTRADO', 'Canal não encontrado.');
  return canal;
}

/** Sobe ou desce o canal uma posição na lista (troca com o vizinho). */
export async function moverCanal(id, direcao) {
  if (direcao !== 'subir' && direcao !== 'descer') throw new ErroGarimpo(400, 'DIRECAO_INVALIDA', 'Use "subir" ou "descer".');
  const canal = await acharCanal(id);
  const vizinho = await CanalGarimpo.findOne(direcao === 'subir' ? { ordem: { $lt: canal.ordem } } : { ordem: { $gt: canal.ordem } }).sort({ ordem: direcao === 'subir' ? -1 : 1 });
  if (vizinho) {
    const ordem = canal.ordem;
    await CanalGarimpo.updateOne({ _id: canal._id }, { $set: { ordem: vizinho.ordem } });
    await CanalGarimpo.updateOne({ _id: vizinho._id }, { $set: { ordem } });
    await recalcularPrioridades();
  }
  return listarCanais();
}

/** Pausado: o garimpo não vê nem lê os vídeos do canal até retomar. */
export async function pausarCanal(id, pausado) {
  const canal = await acharCanal(id);
  canal.pausado = Boolean(pausado);
  await canal.save();
  return canal.toObject();
}

/** Tira o canal da lista. Os vídeos dele que esperavam na fila saem também; os já lidos e as fichas ficam. */
export async function removerCanal(id) {
  const canal = await acharCanal(id);
  await CanalGarimpo.deleteOne({ _id: canal._id });
  await VideoGarimpo.updateMany(
    { canalId: canal.canalId, situacao: 'achado', preferido: true },
    { $set: { situacao: 'fora', motivo: 'o canal saiu da lista de preferidos', preferido: false, prioridade: 0 } },
  );
  await recalcularPrioridades();
  return canal.toObject();
}

/** Vê agora uma página (50 vídeos) do canal, sem a IA: mostra o que vai para a fila. Não conta as leituras do dia. */
export async function verCanalAgora(id, agora = Date.now()) {
  if (!youtubeLigado()) throw new ErroGarimpo(503, 'SEM_CHAVE_YOUTUBE', 'Falta a chave da API do YouTube no servidor.');
  const canal = await acharCanal(id);
  const { dia } = diaEHora(new Date(agora));
  if (estado.cotaYoutubeDia === dia) throw new ErroGarimpo(429, 'COTA_YOUTUBE', 'Acabou a cota grátis do YouTube por hoje. Tente amanhã.');
  if ((await BuscaGarimpo.countDocuments({ dia, tipo: 'preferido' })) >= limiteDePaginasDeCanais())
    throw new ErroGarimpo(429, 'LIMITE_DO_DIA', 'Já vimos as páginas de canais de hoje. O garimpo continua amanhã.');
  try {
    return await verCanal(canal, agora);
  } catch (e) {
    throw erroDoYoutube(e);
  }
}
