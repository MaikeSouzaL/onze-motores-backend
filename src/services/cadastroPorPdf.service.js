/**
 * Cadastro por PDF (pedido do dono em 09/12/2026): o PDF recebido entra numa fila; a IA (Gemini) lê o documento
 * inteiro e devolve todos os motores; o servidor cadastra cada um na conta de quem mandou. O motor que a conta já tem
 * (mesma marca e mesmo modelo) não é cadastrado de novo, e o limite de motores do plano vale para cada um.
 * O PDF não fica guardado: é apagado assim que a leitura termina.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import LeituraPdf from '../models/LeituraPdf.js';
import Motor from '../models/Motor.js';
import UsoDiario from '../models/UsoDiario.js';
import { validar, motorCriarSchema } from '../validators/v2.validator.js';
import { ErroLeituraIA } from './leituraIA.service.js';
import { lerMotoresDoPdf } from './leituraVideo.service.js';
import { pastaDeTrabalho } from './cadastroPorVideo.service.js';
import { ESTADOS_ATIVOS_PDF, chaveDoMotor, motoresDoPdf, observacaoDoPdf, rotuloDoMotor } from '../utils/leituraPdf.js';

export const RECURSO_PDF = 'motorPorPdf';

/** Tamanho máximo do PDF (a IA recebe o arquivo inteiro de uma vez, em base64, e o Gemini aceita até 20 MB por pedido). */
export const MAX_BYTES_PDF = 10 * 1024 * 1024;

/** Pasta onde o PDF fica enquanto é lido. */
export const pastaDosPdfs = () => path.join(pastaDeTrabalho(), 'pdfs');

export class ErroPdf extends Error {
  constructor(codigo, mensagem) {
    super(mensagem);
    this.codigo = codigo;
  }
}

/* ---------- fila (um PDF por vez no servidor) ---------- */

const fila = [];
let rodando = false;
let esperando = [];

function avisarSeVazia() {
  if (rodando || fila.length) return;
  const lista = esperando;
  esperando = [];
  for (const ok of lista) ok();
}

function proxima() {
  if (rodando || !fila.length) return avisarSeVazia();
  const id = fila.shift();
  rodando = true;
  processarLeituraPdf(id)
    .catch((e) => console.error('[cadastroPorPdf] leitura falhou fora do previsto:', e?.message || e))
    .finally(() => {
      rodando = false;
      proxima();
    });
}

/** Põe a leitura na fila (ela começa assim que o PDF anterior terminar). */
export function enfileirarLeituraPdf(id) {
  fila.push(String(id));
  setImmediate(proxima);
}

/** Testes: espera a fila esvaziar e a leitura em andamento terminar. */
export function esperarLeiturasDePdf() {
  if (!rodando && !fila.length) return Promise.resolve();
  return new Promise((ok) => esperando.push(ok));
}

/* ---------- uma leitura ---------- */

async function devolverUso(l) {
  if (!l.diaDoUso) return;
  await UsoDiario.updateOne({ uid: l.uid, dia: l.diaDoUso, recurso: RECURSO_PDF, total: { $gt: 0 } }, { $inc: { total: -1 } }).catch(() => undefined);
  l.diaDoUso = undefined;
}

const MSG_IA = {
  'ia-desligada': 'O cadastro por PDF ainda não está ligado no servidor.',
  'pedido-recusado': 'Não conseguimos abrir este PDF. Confira se ele não tem senha e mande de novo.',
  'nao-entendi': 'Não conseguimos ler este PDF.',
};

async function falhar(l, e) {
  let codigo = 'ERRO_INTERNO';
  let mensagem = 'Algo deu errado ao ler o PDF. Tente de novo.';
  if (e instanceof ErroPdf) {
    codigo = e.codigo.toUpperCase().replace(/-/g, '_');
    mensagem = e.message;
  } else if (e instanceof ErroLeituraIA) {
    codigo = e.codigo === 'ia-desligada' ? 'IA_DESLIGADA' : e.codigo === 'nao-entendi' ? 'IA_NAO_ENTENDEU' : e.codigo === 'pedido-recusado' ? 'PDF_RECUSADO' : 'IA_FALHOU';
    // As mensagens da chamada ao Gemini falam de vídeo: aqui vale o texto do PDF.
    mensagem = MSG_IA[e.codigo] ?? (e.ocupado ? 'Estamos lendo muitos arquivos agora. Tente de novo em instantes.' : 'Não deu para ler o PDF agora. Tente de novo.');
  } else {
    console.error('[cadastroPorPdf] erro ao ler o PDF:', e?.stack || e?.message || e);
  }
  l.estado = 'erro';
  l.erro = { codigo, mensagem };
  l.terminadoEm = new Date();
  await devolverUso(l);
  await l.save();
}

async function apagarArquivo(l) {
  if (!l?.arquivoTemp) return;
  await fs.rm(l.arquivoTemp, { force: true }).catch(() => undefined);
  await LeituraPdf.updateOne({ _id: l._id }, { $unset: { arquivoTemp: '' } }).catch(() => undefined);
  l.arquivoTemp = undefined;
}

/**
 * Cadastra os motores lidos, na ordem do PDF. O que a conta já tem (mesma marca e modelo) fica como "ja-tinha", com o
 * motor que já existe; passou do limite do plano, "sem-vaga". Devolve a lista para a tela.
 */
async function cadastrarMotores(l, motores) {
  const daConta = await Motor.find({ uid: l.uid }).select('marca modelo').lean();
  const existentes = new Map();
  for (const m of daConta) {
    const chave = chaveDoMotor(m);
    if (chave && !existentes.has(chave)) existentes.set(chave, m._id);
  }
  let total = daConta.length;
  const nota = observacaoDoPdf(l.nomeArquivo);
  const resultado = [];
  for (const motor of motores) {
    const rotulo = rotuloDoMotor(motor);
    const chave = chaveDoMotor(motor);
    if (chave && existentes.has(chave)) {
      resultado.push({ rotulo, situacao: 'ja-tinha', motorId: existentes.get(chave) });
      continue;
    }
    if (l.limiteMotores !== null && l.limiteMotores !== undefined && total >= l.limiteMotores) {
      resultado.push({ rotulo, situacao: 'sem-vaga' });
      continue;
    }
    // A nota de onde veio fica no fim das observações (e sempre cabe: o que passar de 5000 letras é cortado antes dela).
    const dados = { ...motor, observacoes: [String(motor.observacoes ?? '').slice(0, 5000 - nota.length - 2), nota].filter(Boolean).join('\n\n') };
    // A mesma validação do POST /api/v2/motores: o que não passar fica de fora (nunca trava o cadastro inteiro).
    let { valor, erro } = validar(motorCriarSchema, dados);
    if (erro) {
      const ruins = new Set(erro.map((x) => String(x.campo).split('.')[0]));
      ({ valor } = validar(motorCriarSchema, Object.fromEntries(Object.entries(dados).filter(([k]) => !ruins.has(k)))));
    }
    if (!valor) continue;
    if (valor.bobinagem === null) delete valor.bobinagem;
    const criado = await Motor.create({ ...valor, uid: l.uid });
    total++;
    if (chave) existentes.set(chave, criado._id);
    resultado.push({ rotulo, situacao: 'cadastrado', motorId: criado._id });
  }
  return resultado;
}

/** Lê uma leitura da fila do começo ao fim. Nunca lança: o erro fica gravado na leitura. */
export async function processarLeituraPdf(id) {
  const l = await LeituraPdf.findById(id);
  if (!l || l.estado !== 'na-fila') return;
  try {
    l.estado = 'lendo';
    l.iniciadoEm = new Date();
    await l.save();
    let pdf;
    try {
      pdf = await fs.readFile(l.arquivoTemp);
    } catch {
      throw new ErroPdf('arquivo-sumiu', 'O PDF não ficou guardado no servidor. Mande de novo.');
    }
    const r = await lerMotoresDoPdf({ base64: pdf.toString('base64') });
    l.modelo = r.modelo;
    const { motores, naoTemMotor, passou } = motoresDoPdf(r.obj);
    l.duvidas = (Array.isArray(r.obj?.duvidas) ? r.obj.duvidas : [])
      .filter((d) => typeof d === 'string' && d.trim())
      .map((d) => d.trim().slice(0, 200))
      .slice(0, 20);
    if (naoTemMotor || !motores.length) throw new ErroPdf('sem-motor', 'Não encontramos dados de motor neste PDF.');
    l.passou = passou;
    l.estado = 'cadastrando';
    await l.save();
    l.motores = await cadastrarMotores(l, motores);
    // Nada novo (a conta já tinha tudo ou não havia vaga): o acesso do dia volta.
    if (!l.motores.some((m) => m.situacao === 'cadastrado')) await devolverUso(l);
    l.estado = 'pronto';
    l.terminadoEm = new Date();
    await l.save();
  } catch (e) {
    await falhar(l, e);
  } finally {
    await apagarArquivo(l);
  }
}

/** O servidor reiniciou: o que estava na fila volta; o que estava no meio vira erro e devolve o acesso do dia. */
export async function retomarLeiturasDePdf() {
  const paradas = await LeituraPdf.find({ estado: { $in: ESTADOS_ATIVOS_PDF } });
  for (const l of paradas) {
    const existe = l.arquivoTemp
      ? await fs.stat(l.arquivoTemp).then(
          () => true,
          () => false,
        )
      : false;
    if (l.estado === 'na-fila' && existe) {
      enfileirarLeituraPdf(l._id);
      continue;
    }
    await falhar(l, new ErroPdf('servidor-reiniciou', 'O servidor reiniciou no meio da leitura. Mande o PDF de novo.'));
    await apagarArquivo(l);
  }
}
