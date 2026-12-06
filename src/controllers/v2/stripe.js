/**
 * Assinatura pelo Stripe no app 2.0 (cartão e Pix). Regras em services/stripeCobranca.service.js.
 *   POST /api/v2/assinatura/stripe/pagamento   (login) { plano: "monthly"|"annual", forma: "cartao"|"pix" } -> { sessionId, url }
 *   POST /api/v2/assinatura/stripe/conferir    (login) { sessionId } -> { ativo, pendente, forma }
 *   GET  /api/v2/admin/stripe                  (admin) situação do Stripe no servidor e da conta (nunca mostra a chave)
 */
import AppConfig from "../../models/AppConfig.js";
import { config } from "../../config/index.js";
import { lerContaStripe, modoStripe, stripeConfigurado } from "../../config/stripe.js";
import { cobrancaDoConfig, conferirPagamentoStripe, criarPagamentoStripe, ErroCobranca } from "../../services/stripeCobranca.service.js";

const erro = (res, status, codigo, message) => res.status(status).json({ success: false, codigo, message });

/**
 * Endereço público do servidor, para o Stripe devolver a pessoa e mandar os avisos. PUBLIC_URL manda; sem ela, o
 * endereço do pedido, sempre https fora da máquina local (atrás do nginx o pedido chega em http).
 */
export function urlPublica(req) {
  const fixa = String(process.env.PUBLIC_URL || "").trim().replace(/\/+$/, "");
  if (fixa) return fixa;
  const host = req.get("host") || "";
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
  return `${local ? req.protocol : "https"}://${host}`;
}

function responderErro(res, e) {
  if (e instanceof ErroCobranca) return erro(res, e.status, e.codigo, e.message);
  throw e;
}

/** POST /api/v2/assinatura/stripe/pagamento */
export async function criarPagamento(req, res) {
  const { plano, forma } = req.body || {};
  try {
    const r = await criarPagamentoStripe({ uid: req.user.uid, email: req.user.email, plano, forma, base: urlPublica(req) });
    return res.status(200).json({ success: true, data: r });
  } catch (e) {
    return responderErro(res, e);
  }
}

/** POST /api/v2/assinatura/stripe/conferir */
export async function conferirPagamento(req, res) {
  try {
    const r = await conferirPagamentoStripe({ uid: req.user.uid, sessionId: req.body?.sessionId, admin: req.user.role === "admin" });
    return res.status(200).json({ success: true, data: r });
  } catch (e) {
    return responderErro(res, e);
  }
}

/** GET /api/v2/admin/stripe */
export async function verStripeAdmin(req, res) {
  const cfg = await AppConfig.findOne({ key: "settings" }).select("billing").lean();
  const segredosAviso = String(config.stripe.webhookSecret || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return res.status(200).json({
    success: true,
    data: {
      ...cobrancaDoConfig(cfg),
      configurado: stripeConfigurado(),
      modo: modoStripe(),
      avisos: segredosAviso.length > 0,
      enderecoAvisos: `${urlPublica(req)}/api/stripe/webhook`,
      conta: await lerContaStripe(),
    },
  });
}
