/**
 * Cadastro por PDF (pedido do dono em 09/12/2026). O servidor lê o PDF em segundo plano e cadastra todos os motores
 * dele na conta de quem mandou (ver services/cadastroPorPdf.service.js); estas rotas só começam a leitura e mostram
 * como ela anda.
 *
 *  POST /api/v2/motores/ler-pdf      corpo = o PDF cru (Content-Type application/pdf), até 10 MB; X-Nome-Arquivo opcional
 *  GET  /api/v2/motores/ler-pdf/:id  a leitura (estado, motores cadastrados, os que a conta já tinha e os sem vaga)
 *  GET  /api/v2/motores/ler-pdf      as 20 últimas leituras desta conta
 *
 * Regras: precisa poder cadastrar motores e ter vaga no plano; a função "Cadastro por PDF" (motorPorPdf) segue o que o
 * admin escolheu em Funções do plano pago. O acesso do dia é contado ao começar e devolvido se a leitura falhar ou não
 * cadastrar nenhum motor.
 */
import { promises as fs, createWriteStream } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import mongoose from 'mongoose';
import LeituraPdf from '../../models/LeituraPdf.js';
import Motor from '../../models/Motor.js';
import { diaDeHoje } from '../../constants/recursos.js';
import { negarSemPermissao, negarLimiteMotores, negarRecursoPago } from '../../services/plano.service.js';
import { videoIaLigada } from '../../services/leituraVideo.service.js';
import { MAX_BYTES_PDF, RECURSO_PDF, enfileirarLeituraPdf, pastaDosPdfs } from '../../services/cadastroPorPdf.service.js';
import { ESTADOS_ATIVOS_PDF, textoDaEtapaPdf } from '../../utils/leituraPdf.js';
import { contarUsoDoDia } from './uso.js';

const MAX_EM_ANDAMENTO = 2;
const MB = Math.round(MAX_BYTES_PDF / 1024 / 1024);

function erro(res, status, codigo, message, extra = {}) {
  return res.status(status).json({ success: false, codigo, message, ...extra });
}

const idValido = (id) => typeof id === 'string' && /^[0-9a-fA-F]{24}$/.test(id) && mongoose.isValidObjectId(id);

/** A leitura como as telas veem (sem uid, caminho do arquivo nem dia do uso). */
export function leituraPdfPublica(l) {
  const o = typeof l.toObject === 'function' ? l.toObject() : l;
  const motores = (o.motores ?? []).map((m) => ({ rotulo: m.rotulo, situacao: m.situacao, ...(m.motorId ? { motorId: String(m.motorId) } : {}) }));
  const conta = (s) => motores.filter((m) => m.situacao === s).length;
  return {
    id: String(o._id),
    ...(o.nomeArquivo ? { nomeArquivo: o.nomeArquivo } : {}),
    ...(o.tamanho ? { tamanho: o.tamanho } : {}),
    estado: o.estado,
    etapa: textoDaEtapaPdf(o.estado),
    ...(o.estado === 'erro' && o.erro?.codigo ? { erro: { codigo: o.erro.codigo, mensagem: o.erro.mensagem } } : {}),
    motores,
    totais: { cadastrados: conta('cadastrado'), jaTinha: conta('ja-tinha'), semVaga: conta('sem-vaga') },
    passou: !!o.passou,
    duvidas: o.duvidas ?? [],
    criadoEm: o.createdAt,
    ...(o.terminadoEm ? { terminadoEm: o.terminadoEm } : {}),
  };
}

/**
 * Antes de receber o PDF: permissão, vaga no plano, função paga, IA ligada e no máximo 2 leituras em andamento.
 * Devolve { limiteMotores } ou null (já respondeu o erro).
 */
async function conferirAntes(req, res) {
  const ctx = req.ctx;
  if (negarSemPermissao(res, ctx, 'cadastrarMotores')) return null;
  const atuais = await Motor.countDocuments({ uid: req.user.uid });
  ctx.limites.motores.usados = atuais;
  ctx.limites.motores.podeAdicionar = ctx.limites.motores.maximo === null || atuais < ctx.limites.motores.maximo;
  if (negarLimiteMotores(res, ctx)) return null;
  if (negarRecursoPago(res, ctx, RECURSO_PDF)) return null;
  if (!videoIaLigada()) {
    erro(res, 503, 'IA_DESLIGADA', 'O cadastro por PDF ainda não foi ligado no servidor. Tente mais tarde.');
    return null;
  }
  const emAndamento = await LeituraPdf.countDocuments({ uid: req.user.uid, estado: { $in: ESTADOS_ATIVOS_PDF } });
  if (emAndamento >= MAX_EM_ANDAMENTO) {
    erro(res, 429, 'MUITAS_LEITURAS', 'Você já tem 2 PDFs sendo lidos. Espere um terminar para mandar outro.');
    return null;
  }
  return { limiteMotores: ctx.limites.motores.maximo ?? null };
}

/** Conta o acesso do dia de quem não paga (N por dia). Devolve { dia } (ou {} quando não conta) ou null se acabou. */
async function contarAcesso(req, res) {
  const ctx = req.ctx;
  const estado = ctx.recursos?.[RECURSO_PDF] ?? { modo: 'livre' };
  if (ctx.admin || ctx.usaPago || estado.modo !== 'limite') return {};
  const r = await contarUsoDoDia({ uid: req.user.uid, chave: RECURSO_PDF, limite: estado.porDia });
  if (!r.ok) {
    erro(res, 403, 'LIMITE_DIARIO', 'O limite de hoje do plano gratuito acabou.', { recurso: RECURSO_PDF, limite: estado.porDia, usados: r.usados });
    return null;
  }
  return { dia: diaDeHoje() };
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
      .slice(0, 120) || 'PDF enviado'
  );
}

/** POST /api/v2/motores/ler-pdf  (corpo = o PDF cru) */
export async function lerPdf(req, res) {
  const tipo = String(req.get('content-type') || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  // Alguns celulares mandam o PDF como "application/octet-stream": o começo do arquivo (%PDF-) decide.
  if (tipo !== 'application/pdf' && tipo !== 'application/octet-stream') return erro(res, 415, 'NAO_E_PDF', 'Mande um arquivo PDF.');
  const declarado = Number(req.get('content-length'));
  if (Number.isFinite(declarado) && declarado > MAX_BYTES_PDF) {
    return erro(res, 413, 'ARQUIVO_GRANDE', `O PDF passa de ${MB} MB.`, { limiteBytes: MAX_BYTES_PDF });
  }
  const antes = await conferirAntes(req, res);
  if (!antes) return;

  const pasta = pastaDosPdfs();
  await fs.mkdir(pasta, { recursive: true });
  const destino = path.join(pasta, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}.pdf`);
  let recebidos = 0;
  let cabeca = Buffer.alloc(0);
  let grande = false;
  const contador = new Transform({
    transform(pedaco, _cod, feito) {
      recebidos += pedaco.length;
      if (cabeca.length < 8) cabeca = Buffer.concat([cabeca, pedaco.subarray(0, 8 - cabeca.length)]);
      if (recebidos > MAX_BYTES_PDF) {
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
    if (grande) return erro(res, 413, 'ARQUIVO_GRANDE', `O PDF passa de ${MB} MB.`, { limiteBytes: MAX_BYTES_PDF });
    if (!res.headersSent && !req.destroyed) return erro(res, 400, 'ENVIO_INCOMPLETO', 'O PDF não chegou inteiro. Tente de novo.');
    return;
  }
  if (!recebidos || cabeca.subarray(0, 5).toString('latin1') !== '%PDF-') {
    await fs.rm(destino, { force: true }).catch(() => undefined);
    return erro(res, 415, 'NAO_E_PDF', 'Este arquivo não é um PDF que dê para abrir.');
  }

  const uso = await contarAcesso(req, res);
  if (!uso) {
    await fs.rm(destino, { force: true }).catch(() => undefined);
    return;
  }
  const l = await LeituraPdf.create({
    uid: req.user.uid,
    nomeArquivo: nomeDoArquivo(req),
    tamanho: recebidos,
    arquivoTemp: destino,
    limiteMotores: antes.limiteMotores,
    ...(uso.dia ? { diaDoUso: uso.dia } : {}),
  });
  enfileirarLeituraPdf(l._id);
  return res.status(202).json({ success: true, leitura: leituraPdfPublica(l) });
}

/** GET /api/v2/motores/ler-pdf/:id  (quem mandou e o admin) */
export async function obterLeituraPdf(req, res) {
  const id = String(req.params.id || '');
  if (!idValido(id)) return erro(res, 404, 'NAO_ENCONTRADA', 'Leitura não encontrada.');
  const l = await LeituraPdf.findById(id).lean();
  if (!l || (l.uid !== req.user.uid && !req.ctx?.admin)) return erro(res, 404, 'NAO_ENCONTRADA', 'Leitura não encontrada.');
  return res.status(200).json({ success: true, leitura: leituraPdfPublica(l) });
}

/** GET /api/v2/motores/ler-pdf */
export async function listarLeiturasPdf(req, res) {
  const lista = await LeituraPdf.find({ uid: req.user.uid }).sort({ createdAt: -1 }).limit(20).lean();
  return res.status(200).json({ success: true, leituras: lista.map((l) => leituraPdfPublica(l)) });
}
