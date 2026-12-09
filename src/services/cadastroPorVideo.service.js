/**
 * Cadastro por vídeo (pedido do dono em 09/12/2026), em segundo plano:
 *  1. baixar o vídeo do YouTube (yt-dlp) ou usar o arquivo recebido da galeria;
 *  2. cortar em quadros (um a cada 2 s e a cada troca de cena) e separar o áudio (ffmpeg);
 *  3. transcrever o áudio inteiro, com os tempos (Gemini);
 *  4. a IA junta título, descrição, transcrição e quadros e entende o motor (Gemini);
 *  5. ler de novo, de perto, as imagens com dados escritos (selo, ficha, caderno, quadro, tela);
 *  6. tirar as fotos do próprio vídeo, nos tempos que a IA escolheu, e cadastrar o motor. Se a conta já tem um motor
 *     parecido, a leitura para e pergunta: atualizar o que já tem, cadastrar outro ou deixar como está.
 * Se o YouTube não deixar o servidor baixar (ou faltar o programa), a IA assiste pelo link: sai o motor, sem foto.
 *
 * Fila em memória, com no máximo VIDEO_IA_JUNTOS leituras ao mesmo tempo (padrão 2). Quando o servidor reinicia, a
 * leitura que estava na fila volta para a fila e a que estava no meio vira erro (e devolve o acesso do dia).
 */
import { promises as fs, createReadStream } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import LeituraVideo from '../models/LeituraVideo.js';
import Motor from '../models/Motor.js';
import Arquivo from '../models/Arquivo.js';
import UsoDiario from '../models/UsoDiario.js';
import { validar, motorCriarSchema } from '../validators/v2.validator.js';
import { obterProvedorArmazenamento, urlDoArquivo } from './armazenamento.service.js';
import { ErroLeituraIA } from './leituraIA.service.js';
import { pedirMiniatura } from './miniaturaMotor.service.js';
import { miniaturaDoMotor } from '../utils/motorNormalizacao.js';
import { assistirPeloLink, entenderMotor, lerDadosDasImagens, transcreverAudio } from './leituraVideo.service.js';
import { ErroVideo, baixarDoYoutube, baixarImagensDoYoutube, baixarMiniatura, cortarEmQuadros, extrairAudio, medirVideo, melhorQuadroPerto } from './videoFerramentas.service.js';
import { ESTADOS_ATIVOS, amostrarQuadros, escolherFotos, juntarDadosDasImagens, leituraDoVideo, linkDoVideo, motorParecido, mudancasDoMotor, observacaoDoVideo } from '../utils/leituraVideo.js';

export const RECURSO_VIDEO = 'motorPorVideo';

const numeroDoEnv = (nome, padrao, min, max) => {
  const n = Number(process.env[nome]);
  return Number.isFinite(n) && n >= min && n <= max ? n : padrao;
};
/** Tamanho máximo do arquivo de vídeo (VIDEO_IA_MAX_MB, padrão 1024 MB). */
export const limiteDeBytes = () => numeroDoEnv('VIDEO_IA_MAX_MB', 1024, 1, 4096) * 1024 * 1024;
/** Duração máxima do vídeo (VIDEO_IA_MAX_MINUTOS, padrão 30 min). */
export const limiteDeSegundos = () => numeroDoEnv('VIDEO_IA_MAX_MINUTOS', 30, 1, 120) * 60;
/** Pasta de trabalho (VIDEO_IA_PASTA): cada leitura usa uma subpasta, apagada no fim. */
export const pastaDeTrabalho = () => process.env.VIDEO_IA_PASTA || path.join(os.tmpdir(), 'onze-video-ia');

// Quadros que vão para a IA: até 100, somando até 14 MB (o pedido ao Gemini com tudo junto fica abaixo de 20 MB).
const MAX_QUADROS_IA = 100;
const MAX_BYTES_QUADROS = 14 * 1024 * 1024;

/* ---------- fila ---------- */

let rodando = 0;
const fila = [];
let esperando = [];

function avisarSeVazia() {
  if (rodando || fila.length) return;
  const lista = esperando;
  esperando = [];
  for (const ok of lista) ok();
}

function proxima() {
  const juntos = numeroDoEnv('VIDEO_IA_JUNTOS', 2, 1, 8);
  while (rodando < juntos && fila.length) {
    const id = fila.shift();
    rodando++;
    processarLeitura(id)
      .catch((e) => console.error('[cadastroPorVideo] leitura falhou fora do previsto:', e?.message || e))
      .finally(() => {
        rodando--;
        proxima();
        avisarSeVazia();
      });
  }
}

/** Põe a leitura na fila (ela começa assim que houver vaga). */
export function enfileirarLeitura(id) {
  fila.push(String(id));
  setImmediate(proxima);
}

/** Testes: espera a fila esvaziar e as leituras em andamento terminarem. */
export function esperarLeiturasDeVideo() {
  if (!rodando && !fila.length) return Promise.resolve();
  return new Promise((ok) => esperando.push(ok));
}

/* ---------- uma leitura ---------- */

async function mudar(l, estado) {
  l.estado = estado;
  l.etapaDesde = new Date();
  l.fracao = undefined;
  if (!l.iniciadoEm) l.iniciadoEm = l.etapaDesde;
  await l.save();
}

/** Quanto a etapa de agora já andou (0 a 1), gravado no máximo a cada 2 s, para a barra de % das telas. */
function marcadorDeAndamento(l) {
  let ultimo = 0;
  let maior = 0;
  return (fracao) => {
    if (!Number.isFinite(fracao)) return;
    maior = Math.max(maior, Math.min(1, fracao));
    const agora = Date.now();
    if (agora - ultimo < 2000) return;
    ultimo = agora;
    LeituraVideo.updateOne({ _id: l._id }, { $set: { fracao: Math.round(maior * 1000) / 1000 } }).catch(() => undefined);
  };
}

async function emBase64(arquivo) {
  return (await fs.readFile(arquivo)).toString('base64');
}

/** Devolve o acesso do dia (plano gratuito com N por dia) quando a leitura não cadastrou o motor. */
async function devolverUso(l) {
  if (!l.diaDoUso) return;
  await UsoDiario.updateOne({ uid: l.uid, dia: l.diaDoUso, recurso: RECURSO_VIDEO, total: { $gt: 0 } }, { $inc: { total: -1 } }).catch(() => undefined);
  l.diaDoUso = undefined;
}

const MSG_IA = {
  'ia-desligada': 'O cadastro por vídeo ainda não está ligado no servidor.',
  'pedido-recusado': 'Não conseguimos abrir este vídeo. Se é do YouTube, ele precisa ser público ou não listado.',
};

async function falhar(l, e) {
  let codigo = 'ERRO_INTERNO';
  let mensagem = 'Algo deu errado ao ler o vídeo. Tente de novo.';
  if (e instanceof ErroVideo) {
    codigo = e.codigo.toUpperCase().replace(/-/g, '_');
    mensagem = e.message;
  } else if (e instanceof ErroLeituraIA) {
    codigo = e.codigo === 'ia-desligada' ? 'IA_DESLIGADA' : e.codigo === 'nao-entendi' ? 'IA_NAO_ENTENDEU' : e.codigo === 'pedido-recusado' ? 'VIDEO_RECUSADO' : 'IA_FALHOU';
    mensagem = MSG_IA[e.codigo] ?? e.message;
  } else {
    console.error('[cadastroPorVideo] erro ao ler o vídeo:', e?.stack || e?.message || e);
  }
  l.etapaDoErro = ESTADOS_ATIVOS.includes(l.estado) ? l.estado : 'na-fila';
  l.estado = 'erro';
  l.erro = { codigo, mensagem };
  l.terminadoEm = new Date();
  await devolverUso(l);
  await l.save();
}

/** Grava o quadro como foto (no banco, como as fotos enviadas pelo app) e devolve a URL. */
async function guardarFoto(l, buffer, tipo) {
  const provedor = obterProvedorArmazenamento();
  if (!buffer?.length || !provedor.disponivel()) return null;
  const nome = `${Date.now()}_video-${tipo}.jpg`;
  try {
    const { id } = await provedor.enviar({ buffer, mime: 'image/jpeg', nome });
    const url = urlDoArquivo(id);
    await Arquivo.create({ uid: l.uid, driveId: id, url, finalidade: tipo === 'placa' ? 'motor-placa' : 'motor-foto', mime: 'image/jpeg', tamanho: buffer.length, nome });
    return url;
  } catch (e) {
    console.warn('[cadastroPorVideo] não deu para guardar a foto do vídeo:', e?.message || e);
    return null;
  }
}

/**
 * Grava as fotos escolhidas (escolherFotos), na ordem: a miniatura do YouTube, a imagem do YouTube pelo número ou, de
 * um quadro do vídeo, o mais nítido de meio segundo antes e depois do tempo, na resolução do vídeo.
 */
async function guardarEscolhidas(l, escolhidas, { arquivo, pasta, miniatura, imagens = [] }) {
  const fotos = [];
  for (const [i, e] of escolhidas.entries()) {
    const buffer =
      e.de === 'miniatura' ? miniatura : e.de === 'youtube' ? imagens.find((x) => x.numero === e.numero)?.buffer : await melhorQuadroPerto(arquivo, e.tempo, path.join(pasta, `foto-${i}`));
    const url = await guardarFoto(l, buffer, e.tipo);
    if (url) fotos.push({ url, ...(e.de === 'quadro' ? { tempo: e.tempo } : {}), tipo: e.tipo });
  }
  return fotos;
}

/**
 * As 3 fotos do motor tiradas do vídeo baixado: a capa (a miniatura do YouTube, quando há), o motor em si e o selo,
 * nos tempos que a IA escolheu. Sem nada escolhido nem miniatura, vai um quadro do meio do vídeo (o motor sempre
 * ganha uma capa).
 */
async function tirarFotos(l, arquivo, lido, pasta, quadros, miniatura) {
  let fotosMotor = lido.fotosMotor ?? [];
  const fotosPlaca = lido.fotosPlaca ?? [];
  if (!miniatura && !fotosMotor.length && !fotosPlaca.length && quadros.length) fotosMotor = [quadros[Math.floor(quadros.length / 2)].tempo];
  return guardarEscolhidas(l, escolherFotos({ comMiniatura: !!miniatura, fotosMotor, fotosPlaca }), { arquivo, pasta, miniatura });
}

/** Grava o motor novo na conta de quem pediu. */
async function cadastrar(l, lido) {
  const atuais = await Motor.countDocuments({ uid: l.uid });
  if (l.limiteMotores !== null && l.limiteMotores !== undefined && atuais >= l.limiteMotores) {
    throw new ErroVideo('limite-motores', 'Sua conta chegou ao limite de motores do plano. Apague um motor ou assine para cadastrar mais.');
  }
  // O selo vai para a foto da placa; a capa (miniatura) e as do motor vão para as fotos do motor, a capa primeiro.
  const placas = l.fotos.filter((f) => f.tipo === 'placa');
  const placa = placas[0];
  const outras = [...l.fotos.filter((f) => f.tipo !== 'placa'), ...placas.slice(1)].map((f) => f.url);
  // Vídeo da galeria: a nota cita o nome do arquivo (o título que a IA deu não é o nome do vídeo).
  const nota = observacaoDoVideo({ titulo: l.origem === 'youtube' ? l.titulo : '', nomeArquivo: l.nomeArquivo, duvidas: lido.duvidas });
  const dados = {
    ...lido.motor,
    observacoes: [lido.motor.observacoes, nota].filter(Boolean).join('\n\n').slice(0, 5000),
    ...(l.videoId ? { videoUrl: linkDoVideo(l.videoId) } : {}),
    ...(placa ? { fotoPlacaUrl: placa.url } : {}),
    ...(outras.length ? { fotosMotorUrls: outras } : {}),
  };
  // A mesma validação do POST /api/v2/motores: o que não passar fica de fora (nunca trava o cadastro inteiro).
  let { valor, erro } = validar(motorCriarSchema, dados);
  if (erro) {
    const ruins = new Set(erro.map((x) => String(x.campo).split('.')[0]));
    ({ valor } = validar(motorCriarSchema, Object.fromEntries(Object.entries(dados).filter(([k]) => !ruins.has(k)))));
  }
  if (!valor || !Object.keys(valor).length) throw new ErroVideo('sem-motor', 'Não encontramos dados de motor neste vídeo.');
  if (valor.bobinagem === null) delete valor.bobinagem;
  const totalFotos = (valor.fotosMotorUrls?.length || 0) + (valor.fotoPlacaUrl ? 1 : 0);
  // Miniatura da lista: já começa com o quadro que a IA viu mostrando o motor (a capa do YouTube pode ser outra coisa);
  // depois a IA compara todas as fotos e pode trocar.
  const doMotor = l.fotos.find((f) => f.tipo === 'motor' && valor.fotosMotorUrls?.includes(f.url))?.url;
  const motor = await Motor.create({ ...valor, uid: l.uid, leituraVideoId: l._id, ...(totalFotos ? { totalFotos } : {}), ...(doMotor ? { miniaturaUrl: doMotor } : {}) });
  if (motor.fotosMotorUrls?.length) pedirMiniatura(motor._id);
  return motor._id;
}

/* ---------- o motor que a conta já tem (pedido do dono em 09/12/2026) ---------- */

const RESUMO = ['marca', 'modelo', 'potencia', 'rotacao', 'voltagem', 'fase', 'canal'];
// No cartão "você já tem este motor": a miniatura da lista e, sem ela, o selo (ajuda a reconhecer o motor).
const capaDoMotor = (m) => miniaturaDoMotor(m) || m.fotoPlacaUrl || undefined;

/** O motor da conta que parece o do vídeo (ou que já tem este mesmo vídeo do YouTube), com o que mudaria nele. */
async function acharParecido(l, motorLido) {
  const motores = await Motor.find({ uid: l.uid }).select('-esquemaLigacao').sort({ updatedAt: -1 }).limit(5000).lean();
  const achado = motorParecido(motorLido, motores, { videoId: l.videoId });
  if (!achado) return null;
  const m = achado.motor;
  return {
    motorId: m._id,
    mesmoVideo: achado.mesmoVideo,
    iguais: achado.iguais,
    resumo: Object.fromEntries(RESUMO.filter((k) => typeof m[k] === 'string' && m[k].trim()).map((k) => [k, m[k].trim()])),
    ...(capaDoMotor(m) ? { foto: capaDoMotor(m) } : {}),
    mudancas: mudancasDoMotor(m, motorLido).map(({ campo, antes, depois }) => ({ campo, antes, depois })),
  };
}

/** Fim da leitura: sem motor parecido na conta, cadastra; com um parecido, guarda o que leu e espera a escolha. */
async function cadastrarOuPerguntar(l, lido) {
  const parecido = await acharParecido(l, lido.motor);
  if (parecido) {
    l.parecido = parecido;
    l.dadosLidos = { motor: lido.motor, duvidas: lido.duvidas ?? [] };
    l.estado = 'escolher';
  } else {
    l.motorId = await cadastrar(l, lido);
    l.estado = 'pronto';
  }
  l.terminadoEm = new Date();
  await l.save();
}

/**
 * Atualiza o motor que a conta já tem com o que o vídeo trouxe: só os campos que vieram e estão diferentes (o resto
 * fica como está). As fotos do vídeo entram depois das que o motor já tem; o selo vira a foto da placa se o motor
 * ainda não tem uma. O link do vídeo entra se o motor ainda não tem vídeo.
 */
async function atualizarComVideo(l, lido, motorId) {
  const m = motorId ? await Motor.findOne({ _id: motorId, uid: l.uid }).select('-esquemaLigacao').lean() : null;
  if (!m) throw new ErroVideo('motor-sumiu', 'O motor que você já tinha foi apagado. Cadastre este como um motor novo.');
  const $set = {};
  for (const { campo, valor } of mudancasDoMotor(m, lido.motor)) $set[campo] = valor;
  const placas = l.fotos.filter((f) => f.tipo === 'placa').map((f) => f.url);
  let fotoPlaca = m.fotoPlacaUrl;
  if (!fotoPlaca && placas.length) {
    fotoPlaca = placas.shift();
    $set.fotoPlacaUrl = fotoPlaca;
  }
  const atuais = m.fotosMotorUrls ?? [];
  const novas = [...l.fotos.filter((f) => f.tipo !== 'placa').map((f) => f.url), ...placas].filter((u) => !atuais.includes(u));
  if (novas.length) $set.fotosMotorUrls = [...atuais, ...novas].slice(0, 30);
  // O motor ainda não tinha foto do motor para a lista: vale o quadro do vídeo que mostra o motor.
  const doMotor = l.fotos.find((f) => f.tipo === 'motor' && $set.fotosMotorUrls?.includes(f.url))?.url;
  if (doMotor && !miniaturaDoMotor(m)) $set.miniaturaUrl = doMotor;
  if ($set.fotoPlacaUrl || $set.fotosMotorUrls) $set.totalFotos = ($set.fotosMotorUrls ?? atuais).length + (fotoPlaca ? 1 : 0);
  if (l.videoId && !m.videoUrl) $set.videoUrl = linkDoVideo(l.videoId);
  const nota = observacaoDoVideo({ titulo: l.origem === 'youtube' ? l.titulo : '', nomeArquivo: l.nomeArquivo, duvidas: lido.duvidas ?? [], atualizado: true });
  const doVideo = lido.motor.observacoes && !(m.observacoes ?? '').includes(lido.motor.observacoes) ? lido.motor.observacoes : '';
  $set.observacoes = [m.observacoes, doVideo, nota].filter(Boolean).join('\n\n').slice(0, 5000);
  $set.leituraVideoId = l._id;
  await Motor.updateOne({ _id: m._id }, { $set, $inc: { versao: 1 } }, { runValidators: true });
  if ($set.fotosMotorUrls) pedirMiniatura(m._id);
  return m._id;
}

/** Apaga as fotos que a leitura guardou (a pessoa escolheu deixar o motor como estava). */
async function apagarFotos(l) {
  const provedor = obterProvedorArmazenamento();
  for (const f of l.fotos ?? []) {
    const a = await Arquivo.findOne({ uid: l.uid, url: f.url });
    if (!a) continue;
    await provedor.apagar(a.driveId).catch((e) => console.warn('[cadastroPorVideo] não deu para apagar a foto:', e?.message || e));
    await Arquivo.deleteOne({ _id: a._id });
  }
}

/**
 * A escolha de quem mandou o vídeo, quando a conta já tinha um motor parecido: 'atualizar' o motor que já tem,
 * cadastrar um 'novo' ou 'cancelar' (deixar como estava). A leitura chega aqui já marcada como "cadastrando" (quem
 * chama faz isso de uma vez, para dois toques não cadastrarem duas vezes). Erro de vídeo volta para a escolha.
 */
export async function resolverEscolha(l, acao, { limiteMotores } = {}) {
  const lido = l.dadosLidos ?? { motor: {}, duvidas: [] };
  try {
    if (acao === 'cancelar') {
      await apagarFotos(l);
      l.fotos = [];
      l.estado = 'cancelado';
    } else if (acao === 'atualizar') {
      l.motorId = await atualizarComVideo(l, lido, l.parecido?.motorId);
      l.estado = 'pronto';
    } else {
      if (limiteMotores !== undefined) l.limiteMotores = limiteMotores;
      l.motorId = await cadastrar(l, lido);
      l.estado = 'pronto';
    }
  } catch (e) {
    await LeituraVideo.updateOne({ _id: l._id }, { $set: { estado: 'escolher' } }).catch(() => undefined);
    throw e;
  }
  l.escolha = acao;
  l.escolhidoEm = new Date();
  l.dadosLidos = undefined;
  await l.save();
  return l;
}

/**
 * Vídeo baixado: lê de novo, de perto e na resolução do vídeo, as imagens em que a IA viu dados escritos (selo,
 * ficha, caderno, quadro, tela) e junta o que achar. Se não der certo, fica a primeira leitura.
 */
async function lerDeNovoDePerto(l, arquivo, lido, pasta, duracao) {
  const tempos = lido.quadrosComDados ?? [];
  if (!tempos.length) return lido;
  try {
    const imagens = [];
    for (const [i, tempo] of tempos.entries()) {
      const buffer = await melhorQuadroPerto(arquivo, tempo, path.join(pasta, `dados-${i}`));
      if (buffer?.length) imagens.push({ tempo, base64: buffer.toString('base64') });
    }
    if (!imagens.length) return lido;
    const r = await lerDadosDasImagens({ imagens });
    return juntarDadosDasImagens(lido, r.obj, { duracao, tempos: imagens.map((x) => x.tempo) });
  } catch (e) {
    console.warn('[cadastroPorVideo] não deu para ler de perto as imagens com dados:', e?.message || e);
    return lido;
  }
}

function aplicarLeitura(l, lido, { comTranscricao }) {
  if (lido.titulo && !l.titulo) l.titulo = lido.titulo;
  if (comTranscricao) l.transcricao = lido.transcricao;
  l.textosNaTela = lido.textosNaTela;
  l.cenas = lido.cenas;
  l.evidencias = lido.evidencias;
  l.duvidas = lido.duvidas;
  l.maisDeUmMotor = lido.maisDeUmMotor;
}

/**
 * O YouTube não deixou baixar: a IA assiste pelo link, sem quadros. As fotos vêm das imagens públicas do YouTube: a
 * miniatura vira a capa, e das 3 imagens que o YouTube tira do vídeo entram as que a IA disser que mostram o motor ou
 * o selo.
 */
async function peloLink(l) {
  l.via = 'link';
  l.puladas = ['baixando', 'cortando', 'transcrevendo'];
  await mudar(l, 'entendendo');
  const [miniatura, imagens] = await Promise.all([baixarMiniatura(l.videoId), baixarImagensDoYoutube(l.videoId)]);
  const r = await assistirPeloLink({
    url: linkDoVideo(l.videoId),
    maxSegundos: limiteDeSegundos(),
    imagens: imagens.map((i) => ({ numero: i.numero, base64: i.buffer.toString('base64') })),
  });
  l.modelo = r.modelo;
  const lido = leituraDoVideo(r.obj);
  aplicarLeitura(l, lido, { comTranscricao: true });
  if (lido.naoEMotor || !Object.keys(lido.motor).length) throw new ErroVideo('sem-motor', 'Não encontramos dados de motor neste vídeo.');
  await mudar(l, 'cadastrando');
  const vistas = lido.imagensDoYoutube.filter((i) => imagens.some((x) => x.numero === i.numero));
  l.fotos = await guardarEscolhidas(l, escolherFotos({ comMiniatura: !!miniatura, imagens: vistas }), { miniatura, imagens });
  await cadastrarOuPerguntar(l, lido);
}

/** Lê uma leitura da fila do começo ao fim. Nunca lança: o erro fica gravado na leitura. */
export async function processarLeitura(id) {
  const l = await LeituraVideo.findById(id);
  if (!l || l.estado !== 'na-fila') return;
  const pasta = path.join(pastaDeTrabalho(), String(l._id));
  try {
    await fs.mkdir(pasta, { recursive: true });
    let arquivo = l.arquivoTemp;
    let info = {};
    if (l.origem === 'youtube') {
      await mudar(l, 'baixando');
      try {
        info = await baixarDoYoutube(linkDoVideo(l.videoId), pasta, { maxSegundos: limiteDeSegundos(), maxBytes: limiteDeBytes(), aoAndar: marcadorDeAndamento(l) });
      } catch (e) {
        if (e instanceof ErroVideo && ['youtube-bloqueou', 'download-falhou', 'ferramenta-faltando'].includes(e.codigo)) {
          console.warn(`[cadastroPorVideo] sem download (${e.codigo}): a IA assiste pelo link`);
          await peloLink(l);
          return;
        }
        throw e;
      }
      arquivo = info.arquivo;
      if (info.titulo) l.titulo = info.titulo;
      if (info.duracao) l.duracao = info.duracao;
    }
    l.via = 'download';

    await mudar(l, 'cortando');
    const { duracao, temAudio } = await medirVideo(arquivo);
    if (duracao > limiteDeSegundos() + 5) throw new ErroVideo('video-longo', `O vídeo passa de ${Math.round(limiteDeSegundos() / 60)} minutos. Mande um vídeo mais curto.`);
    l.duracao = duracao;
    await l.save();
    // O corte passa o vídeo inteiro: o tempo do último quadro mostra quanto já andou (o áudio vem depois, rápido).
    const andou = marcadorDeAndamento(l);
    const quadros = await cortarEmQuadros(arquivo, path.join(pasta, 'quadros'), { aoAndar: (t) => andou((0.9 * t) / duracao) });
    l.quadros = quadros.length;
    const audio = temAudio ? await extrairAudio(arquivo, path.join(pasta, 'audio.mp3')) : null;

    await mudar(l, 'transcrevendo');
    if (audio) {
      const t = await transcreverAudio({ base64: await emBase64(audio), mime: 'audio/mp3' });
      l.transcricao = leituraDoVideo({ transcricao: t.obj.transcricao }, { duracao }).transcricao;
      l.modelo = t.modelo;
    } else {
      l.puladas = [...(l.puladas ?? []), 'transcrevendo'];
    }

    await mudar(l, 'entendendo');
    const paraIA = [];
    let bytes = 0;
    for (const q of amostrarQuadros(quadros, MAX_QUADROS_IA)) {
      const base64 = await emBase64(q.arquivo);
      if (bytes + base64.length > MAX_BYTES_QUADROS) continue;
      bytes += base64.length;
      paraIA.push({ tempo: q.tempo, base64 });
    }
    const r = await entenderMotor({ titulo: info.titulo, descricao: info.descricao, transcricao: l.transcricao, quadros: paraIA });
    l.modelo = r.modelo;
    const primeira = leituraDoVideo(r.obj, { duracao });
    if (primeira.naoEMotor || !Object.keys(primeira.motor).length) {
      aplicarLeitura(l, primeira, { comTranscricao: false });
      throw new ErroVideo('sem-motor', 'Não encontramos dados de motor neste vídeo.');
    }
    const lido = await lerDeNovoDePerto(l, arquivo, primeira, pasta, duracao);
    aplicarLeitura(l, lido, { comTranscricao: false });

    await mudar(l, 'cadastrando');
    const miniatura = l.origem === 'youtube' && l.videoId ? await baixarMiniatura(l.videoId) : null;
    l.fotos = await tirarFotos(l, arquivo, lido, pasta, quadros, miniatura);
    await cadastrarOuPerguntar(l, lido);
  } catch (e) {
    await falhar(l, e).catch((x) => console.error('[cadastroPorVideo] não deu para gravar o erro:', x?.message || x));
  } finally {
    await fs.rm(pasta, { recursive: true, force: true }).catch(() => undefined);
    if (l.arquivoTemp) {
      await fs.rm(l.arquivoTemp, { force: true }).catch(() => undefined);
      await LeituraVideo.updateOne({ _id: l._id }, { $unset: { arquivoTemp: '' } }).catch(() => undefined);
    }
  }
}

/* ---------- ao ligar o servidor ---------- */

/** Leitura do YouTube que estava na fila volta para a fila; a que estava no meio (ou de arquivo que sumiu) vira erro. */
export async function retomarLeiturasDeVideo() {
  const paradas = await LeituraVideo.find({ estado: { $in: ESTADOS_ATIVOS } });
  for (const l of paradas) {
    const arquivoExiste = l.arquivoTemp
      ? await fs.stat(l.arquivoTemp).then(
          () => true,
          () => false,
        )
      : false;
    if (l.estado === 'na-fila' && (l.origem === 'youtube' || arquivoExiste)) {
      enfileirarLeitura(l._id);
      continue;
    }
    l.etapaDoErro = l.estado;
    l.estado = 'erro';
    l.erro = { codigo: 'SERVIDOR_REINICIOU', mensagem: 'O servidor reiniciou no meio da leitura. Mande o vídeo de novo.' };
    l.terminadoEm = new Date();
    await devolverUso(l);
    await l.save();
    if (l.arquivoTemp) await fs.rm(l.arquivoTemp, { force: true }).catch(() => undefined);
  }
  if (paradas.length) console.log(`[cadastroPorVideo] ${paradas.length} leitura(s) de vídeo retomada(s) ou encerrada(s) ao ligar`);
}

/** Lê o arquivo recebido em pedaços (para conferir o começo, sem carregar tudo na memória). */
export function abrirArquivoRecebido(caminho) {
  return createReadStream(caminho);
}
