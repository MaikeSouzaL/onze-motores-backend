/**
 * Cadastro por vídeo (pedido do dono em 09/12/2026). O servidor lê o vídeo em segundo plano e cadastra o motor sozinho
 * (ver services/cadastroPorVideo.service.js); estas rotas só começam a leitura e mostram como ela anda.
 *
 *  POST /api/v2/motores/ler-video          { url }  link do YouTube
 *  POST /api/v2/motores/ler-video/arquivo  corpo = o arquivo de vídeo cru (Content-Type video/*), até 1 GB
 *  GET  /api/v2/motores/ler-video/:id      a leitura (estado, etapas, transcrição, evidências, fotos, motorId)
 *  GET  /api/v2/motores/ler-video          as 20 últimas leituras desta conta (resumo)
 *
 * Regras: precisa poder cadastrar motores e ter vaga no plano; a função "Cadastro por vídeo" (motorPorVideo) segue o
 * que o admin escolheu em Funções do plano pago. O acesso do dia é contado ao começar e devolvido se a leitura falhar.
 */
import { promises as fs, createWriteStream } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import mongoose from 'mongoose';
import LeituraVideo from '../../models/LeituraVideo.js';
import Motor from '../../models/Motor.js';
import { diaDeHoje } from '../../constants/recursos.js';
import { negarSemPermissao, negarLimiteMotores, negarRecursoPago } from '../../services/plano.service.js';
import { videoIaLigada } from '../../services/leituraVideo.service.js';
import { RECURSO_VIDEO, enfileirarLeitura, limiteDeBytes, pastaDeTrabalho } from '../../services/cadastroPorVideo.service.js';
import { ESTADOS_ATIVOS, etapasDaLeitura, idDoYoutube, progressoDaLeitura, textoDaEtapa } from '../../utils/leituraVideo.js';
import { contarUsoDoDia } from './uso.js';

const MAX_EM_ANDAMENTO = 3;

function erro(res, status, codigo, message, extra = {}) {
  return res.status(status).json({ success: false, codigo, message, ...extra });
}

const idValido = (id) => typeof id === 'string' && /^[0-9a-fA-F]{24}$/.test(id) && mongoose.isValidObjectId(id);

/** A leitura como as telas veem (sem uid, caminho do arquivo nem dia do uso). `completa` false: sem as listas grandes. */
export function leituraPublica(l, { completa = true } = {}) {
  const o = typeof l.toObject === 'function' ? l.toObject() : l;
  const base = {
    id: String(o._id),
    origem: o.origem,
    ...(o.url ? { url: o.url } : {}),
    ...(o.videoId ? { videoId: o.videoId } : {}),
    ...(o.nomeArquivo ? { nomeArquivo: o.nomeArquivo } : {}),
    estado: o.estado,
    etapa: textoDaEtapa(o),
    etapas: etapasDaLeitura(o),
    // A barra de % das telas: 0 a 100 e os segundos que faltam (estimativa; some no pronto e no erro).
    ...progressoDaLeitura(o),
    ...(o.estado === 'erro' && o.erro?.codigo ? { erro: { codigo: o.erro.codigo, mensagem: o.erro.mensagem } } : {}),
    ...(o.titulo ? { titulo: o.titulo } : {}),
    ...(o.duracao ? { duracao: o.duracao } : {}),
    ...(o.quadros ? { quadros: o.quadros } : {}),
    ...(o.via ? { via: o.via } : {}),
    duvidas: o.duvidas ?? [],
    maisDeUmMotor: !!o.maisDeUmMotor,
    fotos: (o.fotos ?? []).map((f) => ({ url: f.url, tempo: f.tempo, tipo: f.tipo })),
    ...(o.motorId ? { motorId: String(o.motorId) } : {}),
    ...(o.jaExistia ? { jaExistia: true } : {}),
    criadoEm: o.createdAt,
    ...(o.terminadoEm ? { terminadoEm: o.terminadoEm } : {}),
  };
  if (!completa) return base;
  return {
    ...base,
    transcricao: (o.transcricao ?? []).map((t) => ({ inicio: t.inicio, fim: t.fim, texto: t.texto })),
    textosNaTela: (o.textosNaTela ?? []).map((t) => ({ tempo: t.tempo, texto: t.texto })),
    cenas: (o.cenas ?? []).map((c) => ({ tempo: c.tempo, descricao: c.descricao })),
    evidencias: (o.evidencias ?? []).map((e) => ({ campo: e.campo, tempo: e.tempo, fonte: e.fonte, trecho: e.trecho })),
  };
}

/**
 * O que vale para o link e para o arquivo, antes de receber o vídeo: permissão, vaga no plano, função paga, IA ligada e
 * no máximo 3 leituras em andamento. Devolve { limiteMotores } ou null (já respondeu o erro).
 */
async function conferirAntes(req, res) {
  const ctx = req.ctx;
  if (negarSemPermissao(res, ctx, 'cadastrarMotores')) return null;
  const atuais = await Motor.countDocuments({ uid: req.user.uid });
  ctx.limites.motores.usados = atuais;
  ctx.limites.motores.podeAdicionar = ctx.limites.motores.maximo === null || atuais < ctx.limites.motores.maximo;
  if (negarLimiteMotores(res, ctx)) return null;
  if (negarRecursoPago(res, ctx, RECURSO_VIDEO)) return null;
  if (!videoIaLigada()) {
    erro(res, 503, 'IA_DESLIGADA', 'O cadastro por vídeo ainda não foi ligado no servidor. Tente mais tarde.');
    return null;
  }
  const emAndamento = await LeituraVideo.countDocuments({ uid: req.user.uid, estado: { $in: ESTADOS_ATIVOS } });
  if (emAndamento >= MAX_EM_ANDAMENTO) {
    erro(res, 429, 'MUITAS_LEITURAS', 'Você já tem 3 vídeos sendo lidos. Espere um terminar para mandar outro.');
    return null;
  }
  return { limiteMotores: ctx.limites.motores.maximo ?? null };
}

/** Conta o acesso do dia de quem não paga (N por dia). Devolve { dia } (ou {} quando não conta) ou null se acabou. */
async function contarAcesso(req, res) {
  const ctx = req.ctx;
  const estado = ctx.recursos?.[RECURSO_VIDEO] ?? { modo: 'livre' };
  if (ctx.admin || ctx.usaPago || estado.modo !== 'limite') return {};
  const r = await contarUsoDoDia({ uid: req.user.uid, chave: RECURSO_VIDEO, limite: estado.porDia });
  if (!r.ok) {
    erro(res, 403, 'LIMITE_DIARIO', 'O limite de hoje do plano gratuito acabou.', { recurso: RECURSO_VIDEO, limite: estado.porDia, usados: r.usados });
    return null;
  }
  return { dia: diaDeHoje() };
}

/** POST /api/v2/motores/ler-video  { url } */
export async function lerVideoDoYoutube(req, res) {
  const videoId = idDoYoutube(req.body?.url);
  if (!videoId) return erro(res, 400, 'LINK_INVALIDO', 'Cole o link de um vídeo do YouTube (youtu.be/... ou youtube.com/watch?v=...).');
  const antes = await conferirAntes(req, res);
  if (!antes) return;
  const uid = req.user.uid;

  const motor = await Motor.findOne({ uid, videoUrl: new RegExp(videoId.replace(/-/g, '\\-')) })
    .select('_id')
    .lean();
  if (motor) return erro(res, 409, 'VIDEO_JA_CADASTRADO', 'Você já tem um motor cadastrado com este vídeo.', { motorId: String(motor._id) });
  const andando = await LeituraVideo.findOne({ uid, videoId, estado: { $in: ESTADOS_ATIVOS } });
  if (andando) return res.status(200).json({ success: true, leitura: leituraPublica(andando), jaEmAndamento: true });

  const uso = await contarAcesso(req, res);
  if (!uso) return;
  const l = await LeituraVideo.create({
    uid,
    origem: 'youtube',
    url: String(req.body.url).trim().slice(0, 500),
    videoId,
    limiteMotores: antes.limiteMotores,
    ...(uso.dia ? { diaDoUso: uso.dia } : {}),
  });
  enfileirarLeitura(l._id);
  return res.status(202).json({ success: true, leitura: leituraPublica(l) });
}

/** Começo do arquivo: é mesmo vídeo? (MP4/MOV/3GP "ftyp", WebM/MKV, AVI) */
function pareceVideo(cabeca) {
  if (cabeca.length < 12) return false;
  if (cabeca.subarray(4, 8).toString('latin1') === 'ftyp') return true;
  if (cabeca.readUInt32BE(0) === 0x1a45dfa3) return true; // WebM / Matroska
  if (cabeca.subarray(0, 4).toString('latin1') === 'RIFF' && cabeca.subarray(8, 12).toString('latin1') === 'AVI ') return true;
  return false;
}

function nomeDoArquivo(req) {
  let nome = '';
  try {
    nome = decodeURIComponent(String(req.get('x-nome-arquivo') || ''));
  } catch {
    nome = '';
  }
  return (
    nome
      .replace(/[\\/\u0000-\u001f]/g, '-')
      .trim()
      .slice(0, 120) || 'vídeo da galeria'
  );
}

/** POST /api/v2/motores/ler-video/arquivo  (corpo = o vídeo cru) */
export async function lerVideoDoArquivo(req, res) {
  const tipo = String(req.get('content-type') || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (!tipo.startsWith('video/')) return erro(res, 415, 'NAO_E_VIDEO', 'Mande um arquivo de vídeo.');
  const limite = limiteDeBytes();
  const declarado = Number(req.get('content-length'));
  if (Number.isFinite(declarado) && declarado > limite) {
    return erro(res, 413, 'ARQUIVO_GRANDE', `O vídeo passa de ${Math.round(limite / 1024 / 1024)} MB.`, { limiteBytes: limite });
  }
  const antes = await conferirAntes(req, res);
  if (!antes) return;

  const pasta = path.join(pastaDeTrabalho(), 'recebidos');
  await fs.mkdir(pasta, { recursive: true });
  const destino = path.join(pasta, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}.video`);
  let recebidos = 0;
  let cabeca = Buffer.alloc(0);
  let grande = false;
  const contador = new Transform({
    transform(pedaco, _cod, feito) {
      recebidos += pedaco.length;
      if (cabeca.length < 16) cabeca = Buffer.concat([cabeca, pedaco.subarray(0, 16 - cabeca.length)]);
      if (recebidos > limite) {
        grande = true;
        return feito(new Error('arquivo grande'));
      }
      feito(null, pedaco);
    },
  });
  try {
    await pipeline(req, contador, createWriteStream(destino, { flags: 'wx', mode: 0o600 }));
  } catch {
    await fs.rm(destino, { force: true }).catch(() => undefined);
    if (grande) return erro(res, 413, 'ARQUIVO_GRANDE', `O vídeo passa de ${Math.round(limite / 1024 / 1024)} MB.`, { limiteBytes: limite });
    if (!res.headersSent && !req.destroyed) return erro(res, 400, 'ENVIO_INCOMPLETO', 'O vídeo não chegou inteiro. Tente de novo.');
    return;
  }
  if (!recebidos || !pareceVideo(cabeca)) {
    await fs.rm(destino, { force: true }).catch(() => undefined);
    return erro(res, 415, 'NAO_E_VIDEO', 'Este arquivo não é um vídeo que dê para abrir.');
  }

  const uso = await contarAcesso(req, res);
  if (!uso) {
    await fs.rm(destino, { force: true }).catch(() => undefined);
    return;
  }
  const l = await LeituraVideo.create({
    uid: req.user.uid,
    origem: 'arquivo',
    nomeArquivo: nomeDoArquivo(req),
    mime: tipo.slice(0, 60),
    tamanho: recebidos,
    arquivoTemp: destino,
    limiteMotores: antes.limiteMotores,
    ...(uso.dia ? { diaDoUso: uso.dia } : {}),
  });
  enfileirarLeitura(l._id);
  return res.status(202).json({ success: true, leitura: leituraPublica(l) });
}

/**
 * GET /api/v2/motores/ler-video/:id
 * Quem pediu e o admin veem sempre. Depois que o motor foi cadastrado, quem pode ver motores também vê (o motor
 * aparece para outras contas e a leitura mostra de onde vieram os dados).
 */
export async function obterLeituraVideo(req, res) {
  const id = String(req.params.id || '');
  if (!idValido(id)) return erro(res, 404, 'NAO_ENCONTRADA', 'Leitura não encontrada.');
  const l = await LeituraVideo.findById(id).lean();
  const dono = l && l.uid === req.user.uid;
  const pode = l && (dono || req.ctx?.admin || (l.motorId && l.estado === 'pronto' && req.ctx?.permissoes?.verMotores !== false));
  if (!pode) return erro(res, 404, 'NAO_ENCONTRADA', 'Leitura não encontrada.');
  return res.status(200).json({ success: true, leitura: leituraPublica(l) });
}

/** GET /api/v2/motores/ler-video  (as 20 últimas desta conta) */
export async function listarLeiturasVideo(req, res) {
  const lista = await LeituraVideo.find({ uid: req.user.uid }).sort({ createdAt: -1 }).limit(20).select('-transcricao -textosNaTela -cenas -evidencias').lean();
  return res.status(200).json({ success: true, leituras: lista.map((l) => leituraPublica(l, { completa: false })) });
}
