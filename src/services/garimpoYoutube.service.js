/**
 * Garimpo de motores no YouTube (16/12/2026): pedido do dono, "no YouTube existem vários tipos de motores que pessoas
 * catalogam; o servidor procura, extrai e cadastra também". As regras e a conversão estão em utils/garimpoYoutube.js.
 *
 * Como roda:
 *  - Só de madrugada (GARIMPO_HORAS, padrão 1h às 4h59 no horário de Brasília), um passo a cada 15 min, para não disputar
 *    a IA com quem está usando o app de dia. O admin pode dar um passo na hora pelo painel ("Procurar agora").
 *  - Cada passo faz uma coisa: manda a IA do Google assistir o melhor vídeo da fila pelo link (o servidor não baixa
 *    vídeo) ou, sem vídeo para ler, procura mais (API oficial do YouTube, com a chave YOUTUBE_API_KEY).
 *  - Limites do dia: GARIMPO_BUSCAS_POR_DIA (padrão 20, cerca de 2 mil das 10 mil unidades grátis do YouTube) e
 *    GARIMPO_VIDEOS_POR_DIA (padrão 6 vídeos para a IA). IA no limite: para até o dia seguinte.
 *  - Canal que já deu ficha aprovada é revisitado a cada 7 dias pela lista de envios (gasta 1 unidade, não 100).
 *  - Canais preferidos (o admin cola o link no painel, pedido do dono): vêm antes de tudo, na ordem da lista. O
 *    garimpo lê a lista de envios do 1º canal de 50 em 50 vídeos e a IA assiste os que servem; acabou o canal, passa
 *    para o próximo; acabaram todos, volta a procurar sozinho pelas palavras. Canal todo visto é conferido uma vez por
 *    dia (vídeo novo). Cada página gasta 2 unidades (GARIMPO_PAGINAS_CANAIS_POR_DIA, padrão 40).
 *  - Só dados de rebobinagem: o que a IA leu com espiras, fio, passo ou ranhuras e ranhuras ou polos vai para a fila
 *    "conferir" do painel (só a placa do motor fica "sem dados"). Só o OK do
 *    admin cria a ficha no acervo (com o canal e o link do vídeo); o app baixa o acervo novo e a IA de motores treina
 *    de novo sozinha.
 * GARIMPO_DESLIGADO=1 desliga. Sem a chave do YouTube, nada roda.
 */
import AcervoMotor from '../models/AcervoMotor.js';
import BuscaGarimpo from '../models/BuscaGarimpo.js';
import CanalGarimpo from '../models/CanalGarimpo.js';
import VideoGarimpo from '../models/VideoGarimpo.js';
import { registroParaDoc } from '../utils/acervoNormalizacao.js';
import {
  NOTA_MINIMA,
  NOTA_MINIMA_PREFERIDO,
  canalDaApi,
  canalDoLink,
  chaveDoVideo,
  fichaDoVideo,
  listaDeConsultas,
  listaDeEnviosDoCanal,
  mesmaFicha,
  motivoDeFora,
  notaDoVideo,
  resumoDaFicha,
  videoDaApi,
} from '../utils/garimpoYoutube.js';
import { leituraDoVideo, linkDoVideo } from '../utils/leituraVideo.js';
import { ErroLeituraIA } from './leituraIA.service.js';
import { assistirPeloLink, videoIaLigada } from './leituraVideo.service.js';

const API = 'https://www.googleapis.com/youtube/v3';
const PASSO_MS = 15 * 60_000;
const CANAL_DE_NOVO_MS = 7 * 24 * 3600_000;
const PREFERIDO_DE_NOVO_MS = 24 * 3600_000;
const PREFERIDO_COM_ERRO_MS = 6 * 3600_000;
const FILA_CHEIA = 30;
export const MAX_CANAIS = 50;
const PRIORIDADE_MAX = 1000;

const inteiroDoEnv = (nome, padrao, min, max) => {
  const n = Number.parseInt(process.env[nome] ?? '', 10);
  return Number.isFinite(n) && n >= min && n <= max ? n : padrao;
};
export const limiteDeBuscas = () => inteiroDoEnv('GARIMPO_BUSCAS_POR_DIA', 20, 0, 90);
export const limiteDeVideos = () => inteiroDoEnv('GARIMPO_VIDEOS_POR_DIA', 6, 0, 200);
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
}

/* ---------- procurar ---------- */

/**
 * Os detalhes dos vídeos (até 50 por chamada, 1 unidade) e quais servem. Grava todos: nenhum é visto duas vezes.
 * Vídeos de canal preferido entram com a prioridade do canal (e a nota mínima menor); os que o garimpo já conhecia
 * na fila ganham a prioridade, e os que tinham ficado de fora só pela nota voltam para a fila.
 */
async function guardarVideos(ids, consulta, { notaMinima = NOTA_MINIMA, preferido = false, prioridade = 0 } = {}) {
  const ja = new Set(await VideoGarimpo.find({ videoId: { $in: ids } }).distinct('videoId'));
  const novos = ids.filter((id) => !ja.has(id));
  let servem = 0;
  if (preferido && ja.size) {
    const conhecidos = [...ja];
    const voltaram = await VideoGarimpo.updateMany(
      { videoId: { $in: conhecidos }, situacao: 'fora', motivo: 'não parece de rebobinagem', nota: { $gte: notaMinima } },
      { $set: { situacao: 'achado' }, $unset: { motivo: 1 } },
    );
    servem += voltaram.modifiedCount ?? 0;
    await VideoGarimpo.updateMany({ videoId: { $in: conhecidos }, situacao: 'achado' }, { $set: { preferido: true, prioridade } });
  }
  if (!novos.length) return { novos: 0, servem };
  const r = await pedirApi('videos', { part: 'snippet,contentDetails,status', id: novos.slice(0, 50).join(','), maxResults: 50 });
  for (const item of r?.items ?? []) {
    const v = videoDaApi(item);
    if (!v.videoId) continue;
    const motivo = motivoDeFora(v, notaMinima);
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
}

/** O canal preferido da vez: o 1º da lista que ainda tem vídeo para ver, ou que não é conferido há um dia (vídeo novo). */
async function canalParaVer(agora) {
  const canais = await CanalGarimpo.find({ pausado: { $ne: true } }).sort({ ordem: 1 });
  for (const c of canais) {
    if (c.erroEm && agora - new Date(c.erroEm).getTime() < PREFERIDO_COM_ERRO_MS) continue;
    if (!c.vistoTudo) return c;
    if (!c.ultimaVez || agora - new Date(c.ultimaVez).getTime() > PREFERIDO_DE_NOVO_MS) return c;
  }
  return null;
}

/**
 * Uma página (50 vídeos) da lista de envios de um canal preferido: 2 unidades da cota grátis. Os vídeos que servem
 * entram na fila com a prioridade do canal. Canal todo visto: lê só a 1ª página, onde aparecem os vídeos novos.
 */
export async function verCanal(canal, agora = Date.now()) {
  const { dia } = diaEHora(new Date(agora));
  const registro = { tipo: 'preferido', canalId: canal.canalId, consulta: canal.titulo || canal.canalId, dia };
  try {
    const r = await pedirApi('playlistItems', {
      part: 'contentDetails',
      playlistId: canal.listaDeEnvios || listaDeEnviosDoCanal(canal.canalId),
      maxResults: 50,
      pageToken: canal.vistoTudo ? undefined : canal.proximaPagina,
    });
    const ids = [...new Set((r?.items ?? []).map((i) => i?.contentDetails?.videoId).filter(Boolean))];
    const antes = await CanalGarimpo.countDocuments({ ordem: { $lt: canal.ordem } });
    const { novos, servem } = await guardarVideos(ids, `canal preferido: ${registro.consulta}`, { notaMinima: NOTA_MINIMA_PREFERIDO, preferido: true, prioridade: PRIORIDADE_MAX - antes });
    if (!canal.vistoTudo) {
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
  if (!ficha?.z || !ficha?.p) return [];
  const docs = await AcervoMotor.find({ fase: ficha.t === 'm' ? 1 : 3, ranhuras: ficha.z, polos: ficha.p })
    .select('chave fase ranhuras polos potenciaCv enrolamentos')
    .lean();
  return docs
    .filter((d) => mesmaFicha(ficha, d))
    .map((d) => d.chave)
    .slice(0, 5);
}

/** A IA assiste o melhor vídeo da fila pelo link (canais preferidos primeiro). Devolve o vídeo lido (ou null com a fila vazia). */
export async function lerProximoVideo(agora = Date.now()) {
  const { dia } = diaEHora(new Date(agora));
  const pausados = await canaisPausados();
  const v = await VideoGarimpo.findOneAndUpdate(
    { situacao: 'achado', canalId: { $nin: pausados } },
    { $set: { situacao: 'lendo', lidoEm: new Date(agora), lidoDia: dia } },
    { sort: { prioridade: -1, nota: -1, publicadoEm: -1 }, returnDocument: 'after' },
  );
  if (!v) return null;
  try {
    const r = await assistirPeloLink({ url: linkDoVideo(v.videoId), maxSegundos: Math.min(v.duracaoSeg || 1500, 1500) });
    v.modeloIA = r.modelo;
    const lido = leituraDoVideo(r.obj, { duracao: v.duracaoSeg });
    if (lido.naoEMotor || !Object.keys(lido.motor ?? {}).length) {
      v.situacao = 'sem-dados';
      v.motivo = 'o vídeo não mostra os dados de um motor';
    } else {
      const { ficha, falta } = fichaDoVideo({ motor: lido.motor, video: v });
      v.motor = lido.motor;
      v.ficha = ficha;
      v.resumo = resumoDaFicha(ficha);
      v.falta = falta;
      v.duvidas = lido.duvidas;
      v.maisDeUmMotor = lido.maisDeUmMotor;
      if (falta.length) {
        v.situacao = 'sem-dados';
        v.motivo = `falta ${falta.join(', ')}`;
      } else {
        v.parecidoCom = await parecidosNoAcervo(ficha);
        v.situacao = 'pendente';
      }
    }
  } catch (e) {
    const ocupado = e instanceof ErroLeituraIA && (e.ocupado || e.codigo === 'ia-desligada');
    if (ocupado) {
      // IA no limite ou sem chave: o vídeo volta para a fila e o garimpo não lê mais hoje
      v.situacao = 'achado';
      v.lidoDia = undefined;
      v.lidoEm = undefined;
      estado.iaPausadaAte = agora + 6 * 3600_000;
    } else {
      v.situacao = 'erro';
      v.erro = String(e?.message ?? 'falhou').slice(0, 300);
    }
    await v.save();
    throw e;
  }
  await v.save();
  return v;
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
  if (estado.rodando) return 'já está rodando';
  estado.rodando = true;
  estado.ultimoPasso = new Date(agora);
  try {
    const { dia } = diaEHora(new Date(agora));
    const pausados = await canaisPausados();
    const [buscas, paginas, lidos, fila, filaPreferida] = await Promise.all([
      BuscaGarimpo.countDocuments({ dia, tipo: { $ne: 'preferido' } }),
      BuscaGarimpo.countDocuments({ dia, tipo: 'preferido' }),
      VideoGarimpo.countDocuments({ lidoDia: dia }),
      VideoGarimpo.countDocuments({ situacao: 'achado', canalId: { $nin: pausados } }),
      VideoGarimpo.countDocuments({ situacao: 'achado', preferido: true, canalId: { $nin: pausados } }),
    ]);
    const youtubeOk = estado.cotaYoutubeDia !== dia && !estado.chaveRecusada;
    const podeProcurar = buscas < limiteDeBuscas() && youtubeOk;
    const podeLer = lidos < limiteDeVideos() && agora >= estado.iaPausadaAte && videoIaLigada();
    const lerPreferido = podeLer && filaPreferida > 0;
    const canal = !lerPreferido && youtubeOk && paginas < limiteDePaginasDeCanais() && filaPreferida < FILA_CHEIA ? await canalParaVer(agora) : null;
    const ler = async () => {
      const v = await lerProximoVideo(agora);
      return v ? `leu "${v.titulo}": ${v.situacao === 'pendente' ? 'ficha para conferir' : v.motivo || v.situacao}` : 'fila vazia';
    };
    let feito;
    if (lerPreferido) {
      feito = await ler();
    } else if (canal) {
      const b = await verCanal(canal, agora);
      feito = `viu ${b.achados} vídeo(s) do canal preferido "${b.consulta}": ${b.servem} servem`;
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

let relogio = null;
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
  VideoGarimpo.updateMany({ situacao: 'lendo' }, { $set: { situacao: 'achado' }, $unset: { lidoDia: 1, lidoEm: 1 } }).catch(() => {});
  relogio = setInterval(() => {
    if (dentroDaJanela()) passoDoGarimpo().catch(() => {});
  }, PASSO_MS);
  relogio.unref?.();
  const { de, ate } = janela();
  console.log(`[garimpo] ligado: das ${de}h às ${ate}h59 (Brasília), até ${limiteDeBuscas()} buscas e ${limiteDeVideos()} vídeos por dia`);
}

/* ---------- painel ---------- */

export async function estadoDoGarimpo(agora = Date.now()) {
  const { dia } = diaEHora(new Date(agora));
  const contagem = await VideoGarimpo.aggregate([{ $group: { _id: '$situacao', n: { $sum: 1 } } }]);
  const porSituacao = Object.fromEntries(contagem.map((c) => [c._id, c.n]));
  const [buscasHoje, paginasHoje, lidosHoje, ultimasBuscas] = await Promise.all([
    BuscaGarimpo.countDocuments({ dia, tipo: { $ne: 'preferido' } }),
    BuscaGarimpo.countDocuments({ dia, tipo: 'preferido' }),
    VideoGarimpo.countDocuments({ lidoDia: dia }),
    BuscaGarimpo.find().sort({ createdAt: -1 }).limit(8).select('tipo consulta achados novos servem erro createdAt').lean(),
  ]);
  const { de, ate } = janela();
  return {
    ligado: youtubeLigado() && !garimpoDesligado(),
    temChaveYoutube: youtubeLigado(),
    chaveRecusada: estado.chaveRecusada,
    iaLigada: videoIaLigada(),
    desligado: garimpoDesligado(),
    janela: { de, ate },
    hoje: { buscas: buscasHoje, limiteBuscas: limiteDeBuscas(), paginasCanais: paginasHoje, limitePaginasCanais: limiteDePaginasDeCanais(), videos: lidosHoje, limiteVideos: limiteDeVideos() },
    cotaYoutubeAcabouHoje: estado.cotaYoutubeDia === dia,
    iaPausadaAte: estado.iaPausadaAte > agora ? new Date(estado.iaPausadaAte) : null,
    rodando: estado.rodando,
    ultimoPasso: estado.ultimoPasso,
    ultimoResultado: estado.ultimoResultado,
    ultimoErro: estado.ultimoErro,
    porSituacao,
    ultimasBuscas,
  };
}

const SITUACOES_DA_LISTA = ['pendente', 'aprovado', 'recusado', 'sem-dados', 'achado', 'erro', 'fora'];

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
      .select('-descricao')
      .lean(),
  ]);
  return { total, itens };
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
  const chave = chaveDoVideo(v.videoId);
  const doc = registroParaDoc(v.ficha, chave, undefined);
  delete doc.seedVersao; // a versão do pacote do acervo não depende do lote do arquivo
  Object.assign(doc, { origem: 'youtube', video: linkDoVideo(v.videoId), aprovadoEm: agora });
  await AcervoMotor.updateOne({ chave }, { $setOnInsert: doc }, { upsert: true });
  v.situacao = 'aprovado';
  v.acervoChave = chave;
  v.decididoEm = agora;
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

/** Os canais preferidos na ordem, com quantos vídeos de cada um estão em cada situação. */
export async function listarCanais() {
  const canais = await CanalGarimpo.find().sort({ ordem: 1 }).lean();
  const ids = canais.map((c) => c.canalId);
  const contagem = ids.length ? await VideoGarimpo.aggregate([{ $match: { canalId: { $in: ids } } }, { $group: { _id: { c: '$canalId', s: '$situacao' }, n: { $sum: 1 } } }]) : [];
  const porCanal = {};
  for (const { _id, n } of contagem) (porCanal[_id.c] ??= {})[_id.s] = n;
  return canais.map((c, i) => ({ ...c, posicao: i + 1, videos: porCanal[c.canalId] ?? {} }));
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
