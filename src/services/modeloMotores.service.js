/**
 * Modelo de motores (pedido do dono em 16/12/2026): treina com todas as fichas do acervo e todos os motores
 * cadastrados, e treina de novo sozinho quando os dados mudam.
 *
 * - A cada 10 min confere quantos motores há e quando mudaram por último. Mudou: espera 5 min sem mudança (um lote
 *   de cadastros vira um treino só, nunca mais de 1 h de espera) e treina numa linha separada, sem travar a API.
 *   Entre um treino e outro passam pelo menos 20 min.
 * - A versão nova só passa a valer se as espiras ficarem melhores que a física sozinha e não piorarem mais de 25 %
 *   em relação à versão ativa; se não, fica "recusado" com o motivo e a ativa continua.
 * - IA_MOTORES_DESLIGADO=1 desliga o treino automático; IA_MOTORES_SO_ACERVO=1 treina só com o acervo.
 */
import { Worker } from "node:worker_threads";
import zlib from "node:zlib";
import AcervoMotor from "../models/AcervoMotor.js";
import Motor from "../models/Motor.js";
import ModeloMotores from "../models/ModeloMotores.js";
import { preverMotor } from "../ia/prever.js";
import { conferirMotor } from "../ia/conferir.js";

const INTERVALO_MS = 10 * 60 * 1000;
const SOSSEGO_MS = 5 * 60 * 1000;
const ESPERA_MAX_MS = 60 * 60 * 1000;
// Muitos cadastros seguidos não deixam o servidor treinando sem parar: no mínimo 20 min entre um treino e outro
const ENTRE_TREINOS_MS = 20 * 60 * 1000;
const PIORA_MAXIMA = 1.25;
const GUARDAR = 5;

const CAMPOS_ACERVO =
  "marca tipo aplicacao potenciaCv potenciaCvTexto potenciaKw polos tensao frequencia carcaca ranhuras diametroInterno diametroExterno diametroRotor comprimento capacitor codigo esquemaCodigo correnteNominal correnteVazio rpm cabos confiabilidade estimados avisos enrolamentos";
// O motor inteiro menos o que pesa e não entra no cálculo (desenho à mão, fotos, PDF)
const SEM_CAMPOS_MOTOR = "-esquemaLigacao -fotosMotorUrls -fotosSemMotor -fotoPlacaUrl -servicoImagem -pdfMotorUrl -pdfMotorId -pdfMotorName -miniaturaUrl -tags";

let treinando = null;
let andamento = "";
let ultimoErro = null;
let mudancaVistaEm = null;
let proximaConferencia = null;
let cache = { versao: null, treinadoEm: null, amostras: null, modelo: null, conferidoEm: 0 };

const instante = (d) => (d ? new Date(d).getTime() : 0);
const textoAssinatura = (a) =>
  JSON.stringify({
    acervo: { n: a?.acervo?.n ?? 0, ultima: a?.acervo?.ultima ? new Date(a.acervo.ultima).toISOString() : null },
    motores: { n: a?.motores?.n ?? 0, ultima: a?.motores?.ultima ? new Date(a.motores.ultima).toISOString() : null },
    soAcervo: !!a?.soAcervo,
  });

const soAcervo = () => process.env.IA_MOTORES_SO_ACERVO === "1";

/** Quantos motores há e quando mudaram por último (acervo e cadastrados). */
export async function assinaturaDosDados() {
  const [na, ua, nm, um] = await Promise.all([
    AcervoMotor.countDocuments(),
    AcervoMotor.findOne().sort({ updatedAt: -1 }).select("updatedAt").lean(),
    soAcervo() ? 0 : Motor.countDocuments(),
    soAcervo() ? null : Motor.findOne().sort({ updatedAt: -1 }).select("updatedAt").lean(),
  ]);
  return { acervo: { n: na, ultima: ua?.updatedAt || null }, motores: { n: nm, ultima: um?.updatedAt || null }, soAcervo: soAcervo() };
}

function rodarTreino(dados) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL("../ia/treino.worker.js", import.meta.url), { workerData: dados });
    let pronto = null;
    w.on("message", (m) => {
      if (m.andamento) {
        andamento = m.andamento;
        console.log("[MODELO]", m.andamento);
      }
      if (m.pronto) pronto = m.pronto;
    });
    w.on("error", reject);
    w.on("exit", (codigo) => (pronto ? resolve(pronto) : reject(new Error("o treino parou sem terminar (código " + codigo + ")"))));
  });
}

/** Por que a versão nova não pode valer (ou null se pode). */
export function motivoDeRecusa(novas, ativas) {
  for (const tipo of ["tri", "mono"]) {
    const n = novas?.[tipo]?.espiras;
    const a = ativas?.[tipo]?.espiras;
    const nome = tipo === "tri" ? "trifásico" : "monofásico";
    if (!n || n.pulado) {
      if (a && !a.pulado) return `ficou sem o modelo de espiras do ${nome}`;
      continue;
    }
    if (!(n.erroTipico < n.base.erroTipico)) return `as espiras do ${nome} não ficaram melhores que a física sozinha`;
    if (a && !a.pulado && n.erroTipico > a.erroTipico * PIORA_MAXIMA) {
      return `as espiras do ${nome} pioraram (erro típico ${(n.erroTipico * 100).toFixed(1)} % contra ${(a.erroTipico * 100).toFixed(1)} %)`;
    }
  }
  return null;
}

/** Treina agora (ou devolve o treino que já está rodando). */
export function treinarAgora(motivo = "pedido do admin") {
  if (treinando) return treinando;
  treinando = (async () => {
    andamento = "lendo os motores";
    const assinatura = await assinaturaDosDados();
    const acervo = await AcervoMotor.find({}).select(CAMPOS_ACERVO).lean();
    const motores = soAcervo() ? [] : await Motor.find({}).select(SEM_CAMPOS_MOTOR).lean();
    console.log(`[MODELO] treino (${motivo}): ${acervo.length} fichas do acervo e ${motores.length} motores cadastrados`);
    const r = await rodarTreino({ acervo, motores: JSON.parse(JSON.stringify(motores)) });
    const modelo = zlib.gzipSync(Buffer.from(JSON.stringify(r.modelo)));
    const ativo = await ModeloMotores.findOne({ situacao: "ativo" }).select("versao metricas").lean();
    const recusa = motivoDeRecusa(r.metricas, ativo?.metricas);
    const ultima = await ModeloMotores.findOne().sort({ versao: -1 }).select("versao").lean();
    const versao = (ultima?.versao || 0) + 1;
    await ModeloMotores.create({
      versao,
      situacao: recusa ? "recusado" : "ativo",
      motivo,
      recusa: recusa || undefined,
      treinadoEm: new Date(),
      duracaoMs: r.duracaoMs,
      assinatura: JSON.parse(textoAssinatura(assinatura)),
      amostras: r.conta,
      metricas: r.metricas,
      tamanho: modelo.length,
      modelo,
    });
    if (!recusa) await ModeloMotores.updateMany({ situacao: "ativo", versao: { $ne: versao } }, { $set: { situacao: "reserva" } });
    const velhas = await ModeloMotores.find({ situacao: { $ne: "ativo" } }).sort({ versao: -1 }).skip(GUARDAR - 1).select("_id").lean();
    if (velhas.length) await ModeloMotores.deleteMany({ _id: { $in: velhas.map((v) => v._id) } });
    cache.conferidoEm = 0;
    ultimoErro = null;
    console.log(`[MODELO] versão ${versao} ${recusa ? "recusada: " + recusa : "ativa"} (${(r.duracaoMs / 1000).toFixed(0)} s)`);
    return { versao, situacao: recusa ? "recusado" : "ativo", recusa };
  })()
    .catch((e) => {
      ultimoErro = { em: new Date(), mensagem: e?.message || String(e) };
      console.error("[MODELO] treino falhou:", ultimoErro.mensagem);
      throw e;
    })
    .finally(() => {
      treinando = null;
      andamento = "";
    });
  return treinando;
}

/** Confere os dados e treina se mudaram (com o sossego de 5 min). Devolve o que decidiu, para o log e os testes. */
export async function conferirETreinar(agora = Date.now()) {
  if (treinando) return "treinando";
  const ass = await assinaturaDosDados();
  const ultimo = await ModeloMotores.findOne().sort({ versao: -1 }).select("assinatura treinadoEm").lean();
  if (!ultimo) {
    treinarAgora("primeiro treino").catch(() => {});
    return "primeiro treino";
  }
  if (textoAssinatura(ass) === textoAssinatura(ultimo.assinatura)) {
    mudancaVistaEm = null;
    return "sem mudança";
  }
  mudancaVistaEm ??= agora;
  if (agora - instante(ultimo.treinadoEm) < ENTRE_TREINOS_MS) return "esperando o intervalo";
  const ultimaMudanca = Math.max(instante(ass.acervo.ultima), instante(ass.motores.ultima));
  if (agora - ultimaMudanca >= SOSSEGO_MS || agora - mudancaVistaEm >= ESPERA_MAX_MS) {
    mudancaVistaEm = null;
    treinarAgora("dados novos").catch(() => {});
    return "dados novos";
  }
  return "esperando o sossego";
}

/** Liga a conferência a cada 10 min (a primeira 1 min depois de o servidor subir). */
export function iniciarTreinoContinuo() {
  if (process.env.IA_MOTORES_DESLIGADO === "1") {
    console.log("⏸️ Treino do modelo de motores desligado (IA_MOTORES_DESLIGADO=1)");
    return;
  }
  const rodar = () => {
    proximaConferencia = new Date(Date.now() + INTERVALO_MS);
    conferirETreinar().catch((e) => console.error("[MODELO] conferência falhou:", e?.message || e));
  };
  proximaConferencia = new Date(Date.now() + 60_000);
  setTimeout(rodar, 60_000).unref?.();
  setInterval(rodar, INTERVALO_MS).unref?.();
  console.log("✅ Treino contínuo do modelo de motores ligado (confere a cada 10 min)");
}

const paraBuffer = (b) => (Buffer.isBuffer(b) ? b : Buffer.from(b?.buffer ?? b));

/** O modelo ativo (lido do banco no máximo uma vez por minuto). */
export async function modeloAtivo() {
  if (cache.modelo && Date.now() - cache.conferidoEm < 60_000) return cache;
  const d = await ModeloMotores.findOne({ situacao: "ativo" }).select("versao treinadoEm amostras").lean();
  cache.conferidoEm = Date.now();
  if (!d) {
    cache = { versao: null, treinadoEm: null, amostras: null, modelo: null, conferidoEm: Date.now() };
    return cache;
  }
  if (d.versao !== cache.versao || !cache.modelo) {
    const cheio = await ModeloMotores.findById(d._id).select("modelo").lean();
    cache.modelo = JSON.parse(zlib.gunzipSync(paraBuffer(cheio.modelo)).toString("utf8"));
    cache.versao = d.versao;
  }
  cache.treinadoEm = d.treinadoEm;
  cache.amostras = d.amostras;
  return cache;
}

const sobreOModelo = (c) => ({ versao: c.versao, treinadoEm: c.treinadoEm, motores: c.amostras?.total ?? null });

export async function preverComModeloAtivo(entrada, extra) {
  const c = await modeloAtivo();
  if (!c.modelo) return { ok: false, codigo: "sem_modelo", mensagem: "O modelo de motores ainda está no primeiro treino. Tente de novo em alguns minutos." };
  return { ...preverMotor(c.modelo, entrada, extra), modelo: sobreOModelo(c) };
}

export async function conferirComModeloAtivo(motor) {
  const c = await modeloAtivo();
  if (!c.modelo) return { ok: false, codigo: "sem_modelo", mensagem: "O modelo de motores ainda está no primeiro treino." };
  return { ...conferirMotor(c.modelo, motor), modelo: sobreOModelo(c) };
}

/** Situação para o app (resumo) e para o painel (com as versões guardadas). */
export async function estadoDoModelo({ completo = false } = {}) {
  const ativo = await ModeloMotores.findOne({ situacao: "ativo" }).select("versao treinadoEm duracaoMs amostras metricas motivo").lean();
  const base = {
    pronto: !!ativo,
    ativo: ativo ? { versao: ativo.versao, treinadoEm: ativo.treinadoEm, motores: ativo.amostras?.total ?? null, amostras: ativo.amostras, metricas: ativo.metricas } : null,
    treinando: !!treinando,
    andamento: treinando ? andamento : "",
  };
  if (!completo) return base;
  const versoes = await ModeloMotores.find().sort({ versao: -1 }).select("versao situacao motivo recusa treinadoEm duracaoMs amostras metricas tamanho").lean();
  return { ...base, versoes, ultimoErro, proximaConferencia, desligado: process.env.IA_MOTORES_DESLIGADO === "1", soAcervo: soAcervo() };
}
