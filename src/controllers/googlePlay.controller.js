/**
 * Rotas da Google Play:
 *   POST /api/v2/assinatura/google-play          o app manda o purchaseToken depois de comprar (exige login)
 *   POST /api/google-play/rtdn                   aviso em tempo real do Google (Pub/Sub push), público: vale o
 *                                                token OIDC da Google (push com autenticação) ou ?token=
 *   GET  /api/v2/admin/google-play               admin: credencial, produtos, preços na Play e o último envio
 *   POST /api/v2/admin/google-play/sincronizar   admin: manda agora os preços do admin para a Play
 */
import crypto from "node:crypto";
import Joi from "joi";
import { google } from "googleapis";
import AppConfig from "../models/AppConfig.js";
import { validar } from "../validators/v2.validator.js";
import { paraResposta, assinaturaGratisPadrao } from "./subscriptionController.js";
import { ErroLoja, sincronizarCompraPlay, pacotePlay, playConfigurado, produtosDoConfig } from "../services/googlePlay.service.js";
import { lerPrecosPlay, sincronizarPrecosPlay } from "../services/playPrecos.service.js";

const respostaErro = (res, status, codigo, message) => res.status(status).json({ success: false, codigo, message });

const compraSchema = Joi.object({
  productId: Joi.string().trim().pattern(/^[A-Za-z0-9._-]+$/).min(1).max(100).required(),
  purchaseToken: Joi.string().trim().min(10).max(4096).required(),
});

/** POST /api/v2/assinatura/google-play  { productId, purchaseToken } */
export async function ativarCompraPlay(req, res) {
  const { valor, erro } = validar(compraSchema, req.body);
  if (erro) return res.status(400).json({ success: false, codigo: "DADOS_INVALIDOS", message: "Dados inválidos", campos: erro });
  try {
    const r = await sincronizarCompraPlay({ uid: req.user.uid, productId: valor.productId, purchaseToken: valor.purchaseToken });
    const sub = r.subscription;
    // 202 = compra pendente (Pix/boleto): o plano ainda não foi ativado.
    return res.status(r.pendente ? 202 : 200).json({
      success: true,
      ...(r.pendente ? { pendente: true } : {}),
      data: paraResposta(sub || assinaturaGratisPadrao(req.user.uid)),
    });
  } catch (e) {
    if (e instanceof ErroLoja) return respostaErro(res, e.status, e.codigo, e.message);
    throw e;
  }
}

/** Comparação em tempo constante (compara os SHA-256, que têm sempre o mesmo tamanho). */
function tokenIgual(recebido, esperado) {
  const h = (s) => crypto.createHash("sha256").update(String(s)).digest();
  return crypto.timingSafeEqual(h(recebido), h(esperado));
}

function avisar(motivo, extra = {}) {
  console.log("WARN", { servico: "googlePlay.rtdn", motivo, ...extra, timestamp: new Date().toISOString() });
}

// ---------------------------------------------------------------- aviso com autenticação da Google (OIDC)

let clienteOidc = null;
/** Confere o token OIDC que o Pub/Sub manda (push com autenticação). Devolve o e-mail de quem assinou, ou null. */
async function verificarOidcReal(token, audiencia) {
  if (!clienteOidc) clienteOidc = new google.auth.OAuth2();
  const ticket = await clienteOidc.verifyIdToken({ idToken: token, audience: audiencia });
  const p = ticket.getPayload();
  return p?.email && p.email_verified ? p.email : null;
}
let verificarOidc = verificarOidcReal;
/** Nos testes: troca a conferência do token OIDC por uma falsa. Sem argumento restaura a real. */
export function definirVerificadorRtdn(f) {
  verificarOidc = f || verificarOidcReal;
}

/** Quem pode mandar o aviso: o Pub/Sub com o token OIDC da conta de serviço configurada, ou a URL com ?token=. */
async function avisoAutorizado(req) {
  const email = (process.env.GOOGLE_PLAY_RTDN_EMAIL || "").trim().toLowerCase();
  const segredo = process.env.GOOGLE_PLAY_RTDN_TOKEN;
  const cab = String(req.headers?.authorization || "");
  if (email && /^Bearer\s+\S+/.test(cab)) {
    const audiencia = (process.env.GOOGLE_PLAY_RTDN_AUDIENCE || "").trim() || `https://${req.get("host")}${String(req.originalUrl || "").split("?")[0]}`;
    try {
      const quem = await verificarOidc(cab.replace(/^Bearer\s+/, ""), audiencia);
      if (quem && quem.toLowerCase() === email) return true;
    } catch (e) {
      avisar("token OIDC recusado", { erro: String(e?.message || e).slice(0, 120) });
    }
  }
  const informado = typeof req.query?.token === "string" ? req.query.token : "";
  return !!segredo && !!informado && tokenIgual(informado, segredo);
}

/**
 * POST /api/google-play/rtdn   corpo do Pub/Sub: { message: { data: base64(JSON) }, subscription }
 * Autenticação: token OIDC da Google (GOOGLE_PLAY_RTDN_EMAIL) ou ?token= (GOOGLE_PLAY_RTDN_TOKEN).
 * 204 = recebido (o Pub/Sub não repete); 500 = o Pub/Sub tenta de novo.
 */
export async function receberRtdn(req, res) {
  if (!process.env.GOOGLE_PLAY_RTDN_TOKEN && !(process.env.GOOGLE_PLAY_RTDN_EMAIL || "").trim()) {
    return respostaErro(res, 503, "RTDN_NAO_CONFIGURADO", "O aviso da Google Play não está configurado no servidor.");
  }
  if (!(await avisoAutorizado(req))) return respostaErro(res, 401, "TOKEN_INVALIDO", "Token inválido.");

  const dataB64 = req.body?.message?.data;
  if (typeof dataB64 !== "string" || !dataB64) return respostaErro(res, 400, "ENTRADA_INVALIDA", "Mensagem do Pub/Sub inválida.");
  let msg;
  try {
    msg = JSON.parse(Buffer.from(dataB64, "base64").toString("utf8"));
  } catch {
    return respostaErro(res, 400, "ENTRADA_INVALIDA", "Conteúdo da mensagem inválido.");
  }
  if (!msg || typeof msg !== "object") return respostaErro(res, 400, "ENTRADA_INVALIDA", "Conteúdo da mensagem inválido.");

  if (msg.testNotification) {
    avisar("aviso de teste recebido");
    return res.status(204).end();
  }
  if (msg.packageName && msg.packageName !== pacotePlay()) {
    avisar("pacote diferente do configurado", { pacote: String(msg.packageName).slice(0, 100) });
    return res.status(204).end();
  }
  const n = msg.subscriptionNotification;
  if (!n) {
    avisar("tipo de aviso ignorado (não é de assinatura)");
    return res.status(204).end();
  }
  if (typeof n.purchaseToken !== "string" || !n.purchaseToken) return respostaErro(res, 400, "ENTRADA_INVALIDA", "purchaseToken ausente.");

  try {
    const r = await sincronizarCompraPlay({ purchaseToken: n.purchaseToken });
    if (r.desconhecido) avisar("token de compra desconhecido", { tipo: n.notificationType });
    return res.status(204).end();
  } catch (e) {
    if (e instanceof ErroLoja && ![502, 503].includes(e.status)) {
      avisar(`aviso não aplicado: ${e.codigo}`, { tipo: n.notificationType });
      return res.status(204).end();
    }
    console.error("[GOOGLE_PLAY] falha ao processar o aviso:", e?.message || e);
    return respostaErro(res, 500, "FALHA_AO_PROCESSAR", "Falha ao processar o aviso. Tente de novo.");
  }
}

// ---------------------------------------------------------------- admin: preços na Play

/** GET /api/v2/admin/google-play  o que o servidor sabe da Play: credencial, produtos, preços lá e o último envio. */
export async function verPlayAdmin(req, res) {
  const cfg = await AppConfig.findOne({ key: "settings" }).select("pricing googlePlay").lean();
  const play = await lerPrecosPlay();
  return res.json({
    success: true,
    data: {
      configurado: playConfigurado(),
      pacote: pacotePlay(),
      produtos: produtosDoConfig(cfg),
      precosAdmin: { monthly: cfg?.pricing?.monthly ?? null, annual: cfg?.pricing?.annual ?? null },
      naPlay: play.planos,
      ultimoEnvio: cfg?.googlePlay?.sync ?? null,
    },
  });
}

/**
 * POST /api/v2/admin/google-play/sincronizar  manda agora os preços do admin para a Play.
 * Sempre 200: o servidor respondeu; se a Play recusou ou não está configurada, o motivo vem em data (ok, mensagem,
 * planos.*.erro). Assim o app não confunde falha da Google com servidor fora do ar.
 */
export async function sincronizarPlayAdmin(req, res) {
  const r = await sincronizarPrecosPlay();
  return res.json({ success: true, data: r });
}
