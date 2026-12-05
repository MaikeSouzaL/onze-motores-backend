/**
 * Rotas da Google Play:
 *   POST /api/v2/assinatura/google-play   o app manda o purchaseToken depois de comprar (exige login)
 *   POST /api/google-play/rtdn            aviso em tempo real do Google (Pub/Sub push), público com ?token=
 */
import crypto from "node:crypto";
import Joi from "joi";
import { validar } from "../validators/v2.validator.js";
import { paraResposta, assinaturaGratisPadrao } from "./subscriptionController.js";
import { ErroLoja, sincronizarCompraPlay, pacotePlay } from "../services/googlePlay.service.js";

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

/**
 * POST /api/google-play/rtdn?token=...   corpo do Pub/Sub: { message: { data: base64(JSON) }, subscription }
 * 204 = recebido (o Pub/Sub não repete); 500 = o Pub/Sub tenta de novo.
 */
export async function receberRtdn(req, res) {
  const segredo = process.env.GOOGLE_PLAY_RTDN_TOKEN;
  if (!segredo) return respostaErro(res, 503, "RTDN_NAO_CONFIGURADO", "O aviso da Google Play não está configurado no servidor.");
  const informado = typeof req.query?.token === "string" ? req.query.token : "";
  if (!informado || !tokenIgual(informado, segredo)) return respostaErro(res, 401, "TOKEN_INVALIDO", "Token inválido.");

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
