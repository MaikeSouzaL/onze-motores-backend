/**
 * Assinatura pelo Stripe no app 2.0 (cartão e Pix). Regras em services/stripeCobranca.service.js.
 *   POST /api/v2/assinatura/stripe/pagamento   (login) { plano: "monthly"|"annual", forma: "cartao"|"pix" } -> { sessionId, url }
 *   POST /api/v2/assinatura/stripe/conferir    (login) { sessionId } -> { ativo, pendente, forma }
 *   GET  /api/v2/admin/stripe                  (admin) situação do Stripe no servidor e da conta (nunca mostra a chave)
 *   POST /api/v2/admin/stripe/chave            (admin) { chave } guarda a chave colada no painel e cria o aviso no Stripe
 */
import AppConfig from "../../models/AppConfig.js";
import {
  VERSAO_API_STRIPE,
  criarClienteStripe,
  definirStripeDoCofre,
  lerContaStripe,
  modoStripe,
  origemDaChaveStripe,
  segredosDosAvisos,
  stripeConfigurado,
} from "../../config/stripe.js";
import { guardarSegredo } from "../../services/cofre.service.js";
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
  return res.status(200).json({
    success: true,
    data: {
      ...cobrancaDoConfig(cfg),
      configurado: stripeConfigurado(),
      modo: modoStripe(),
      origem: origemDaChaveStripe(),
      avisos: segredosDosAvisos().length > 0,
      enderecoAvisos: `${urlPublica(req)}/api/stripe/webhook`,
      conta: await lerContaStripe(),
    },
  });
}

/** Avisos do Stripe que o servidor trata (services/webhook.service.js). */
export const EVENTOS_AVISO = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.payment_succeeded",
  "invoice.payment_failed",
];

const FORMATO_CHAVE = /^(sk|rk)_(live|test)_[A-Za-z0-9]{10,250}$/;

/**
 * POST /api/v2/admin/stripe/chave: o admin cola a chave secreta pelo painel (pedido do dono em 06/12/2026, pelo celular).
 * Confere a chave no Stripe, cria o aviso de pagamentos (webhook) para este servidor, apaga avisos antigos do mesmo
 * endereço e guarda chave e segredo do aviso no cofre cifrado. Responde como o GET (nunca devolve a chave).
 */
export async function salvarChaveStripe(req, res) {
  const chave = typeof req.body?.chave === "string" ? req.body.chave.replace(/\s+/g, "") : "";
  if (/^pk_/.test(chave)) {
    return erro(res, 400, "CHAVE_PUBLICAVEL", "Essa é a chave publicável (pk_). Cole a chave secreta, que começa com sk_live_.");
  }
  if (!FORMATO_CHAVE.test(chave)) {
    return erro(res, 400, "CHAVE_INVALIDA", "Isso não parece a chave secreta do Stripe. Ela começa com sk_live_.");
  }
  const cliente = criarClienteStripe(chave);
  try {
    await cliente.accounts.retrieve();
  } catch (e) {
    console.warn("[STRIPE] Chave colada no painel recusada:", e?.code || e?.type || "erro");
    return erro(res, 400, "CHAVE_RECUSADA", "O Stripe não aceitou essa chave. Copie de novo a chave secreta inteira e cole aqui.");
  }

  const endereco = `${urlPublica(req)}/api/stripe/webhook`;
  let aviso;
  try {
    const antigos = [];
    for await (const w of cliente.webhookEndpoints.list({ limit: 100 })) if (w.url === endereco) antigos.push(w.id);
    aviso = await cliente.webhookEndpoints.create({
      url: endereco,
      enabled_events: EVENTOS_AVISO,
      api_version: VERSAO_API_STRIPE,
      description: "Onze Motores: assinaturas do app (cartão e Pix)",
    });
    for (const id of antigos) await cliente.webhookEndpoints.del(id).catch(() => {});
  } catch (e) {
    console.warn("[STRIPE] Não consegui criar o aviso no Stripe:", e?.code || e?.type || "erro");
    return erro(res, 502, "AVISO_FALHOU", "A chave está certa, mas o Stripe não deixou criar o aviso de pagamentos. Use a chave secreta (sk_live_), não uma restrita, e tente de novo.");
  }

  await guardarSegredo("stripe", { chave, avisoSecret: aviso.secret, avisoId: aviso.id }, req.user?.uid);
  definirStripeDoCofre({ chave, avisoSecret: aviso.secret });
  console.log(`[STRIPE] Chave trocada pelo painel (${modoStripe()}); aviso ${aviso.id} criado.`);
  return verStripeAdmin(req, res);
}
