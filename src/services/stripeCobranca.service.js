/**
 * Cobrança pelo Stripe no app 2.0 (pedido do dono em 06/12/2026: "escolhemos qual meio de cobrança vamos usar no
 * app por meio do painel", com cartão e Pix).
 *
 *  - O admin escolhe em Planos e limites: Google Play ou Stripe (billing.method) e se aceita Pix (billing.stripePix).
 *  - Cartão: assinatura do Stripe que renova sozinha (mode "subscription"). As renovações seguem pelo aviso do Stripe
 *    (webhook.service.js), como no app antigo.
 *  - Pix: pagamento único (mode "payment") que soma 1 mês ou 1 ano ao plano; não renova sozinho. Pagar de novo antes
 *    de vencer soma a partir do fim atual.
 *  - Preço, plano e conta vêm do servidor: o app só diz "mensal ou anual" e "cartão ou Pix". O uid vem do token.
 *  - O mesmo pagamento chega duas vezes (aviso do Stripe e conferência do app): somar o Pix e gerar o recibo
 *    acontecem uma vez só.
 */
import AppConfig from "../models/AppConfig.js";
import Subscription from "../models/Subscription.js";
import PaymentReceipt from "../models/PaymentReceipt.js";
import { getStripeInstance, stripeConfigurado } from "../config/stripe.js";
import { activateSubscription } from "./subscription.service.js";
import { sendPushNotificationToUser } from "./pushNotification.service.js";
import { calcularEstadoPlano } from "../utils/planoUtils.js";

/** Endereços do app que a página de volta abre (o app abre a página do Stripe e espera esta volta). */
export const VOLTA_APP = "onzemotores://payment-success";
export const CANCELA_APP = "onzemotores://payment-cancel";

/**
 * O Stripe devolve a pessoa para uma página https do próprio servidor (routes/paginasPublicas.js), que abre o app.
 * O Stripe pede endereço web; a página também tem o botão "Voltar para o app" se o navegador não abrir sozinho.
 */
export function enderecosDeVolta(base) {
  const raiz = String(base || "").replace(/\/+$/, "");
  return {
    success_url: `${raiz}/pagamento/concluido?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${raiz}/pagamento/cancelado`,
  };
}

/** Formato do id da sessão do Stripe (Checkout). */
export const ID_SESSAO = /^cs_(test|live)_[A-Za-z0-9]{8,200}$/;

const DIA_MS = 24 * 60 * 60 * 1000;
const PLANOS = ["monthly", "annual"];
const FORMAS = ["cartao", "pix"];

/** Erro com status HTTP e código estável, para a rota responder direto. */
export class ErroCobranca extends Error {
  constructor(status, codigo, message) {
    super(message);
    this.name = "ErroCobranca";
    this.status = status;
    this.codigo = codigo;
  }
}

/** Meio de cobrança como o app lê: { meio: "google_play" | "stripe", pix }. Doc antigo = Google Play; Pix só ligado pelo admin. */
export function cobrancaDoConfig(cfg) {
  const b = cfg?.billing || {};
  const meio = b.method === "stripe" ? "stripe" : "google_play";
  return { meio, pix: meio === "stripe" && b.stripePix === true };
}

function formatarReais(valor) {
  return `R$ ${Number(valor).toFixed(2).replace(".", ",")}`;
}

const nomeDoPlano = (plano) => (plano === "annual" ? "Plano Anual" : "Plano Mensal");

function somarPeriodo(data, plano) {
  const d = new Date(data);
  if (plano === "annual") d.setFullYear(d.getFullYear() + 1);
  else d.setMonth(d.getMonth() + 1);
  return d;
}

/**
 * Que pagamento mantém o plano ligado agora: "play" (Google Play que renova), "cartao" (Stripe que renova),
 * "outro" (Pix, cortesia do admin, cartão já cancelado com dias pagos) ou null (sem plano pago).
 */
export function pagamentoValendo(sub, agora = new Date()) {
  if (!sub || !calcularEstadoPlano(sub, agora).isPremium) return null;
  if (sub.status === "active" && sub.provider === "google_play") return "play";
  if (sub.status === "active" && sub.stripeSubscriptionId && sub.provider !== "google_play") return "cartao";
  return "outro";
}

/**
 * Como o plano pago de agora foi pago, para o app: "google_play", "cartao" (Stripe, renova), "pix" (Stripe, não
 * renova) ou "outro" (cortesia do admin, assinatura antiga sem registro de onde veio).
 */
export function formaDoPagamento(sub) {
  if (!sub) return null;
  if (sub.provider === "google_play") return "google_play";
  if (sub.stripeSubscriptionId) return "cartao";
  if (sub.provider === "stripe" && sub.stripePix?.ultimoPagamento) return "pix";
  return "outro";
}

function erroDoStripe(e, forma) {
  const msg = String(e?.message || "");
  console.error("[STRIPE] o Stripe recusou o pagamento:", { tipo: e?.type, codigo: e?.code, mensagem: msg });
  if (forma === "pix" && /pix|payment_method_types|payment method/i.test(msg)) {
    return new ErroCobranca(502, "PIX_INDISPONIVEL", "O Pix não está liberado na conta do Stripe. Pague com cartão ou tente mais tarde.");
  }
  return new ErroCobranca(502, "STRIPE_FALHA", "O Stripe não respondeu agora. Tente de novo em alguns minutos.");
}

/**
 * Cria a página de pagamento do Stripe. Devolve { sessionId, url }; o app abre a url por cima dele.
 *   uid, email  do token de login
 *   plano       "monthly" | "annual"
 *   forma       "cartao" | "pix"
 */
export async function criarPagamentoStripe({ uid, email, plano, forma, base }) {
  if (!PLANOS.includes(plano)) throw new ErroCobranca(400, "PLANO_INVALIDO", 'Plano inválido. Use "monthly" ou "annual".');
  if (!FORMAS.includes(forma)) throw new ErroCobranca(400, "FORMA_INVALIDA", 'Forma de pagamento inválida. Use "cartao" ou "pix".');

  const cfg = await AppConfig.findOne({ key: "settings" }).lean();
  const cobranca = cobrancaDoConfig(cfg);
  if (cobranca.meio !== "stripe") {
    throw new ErroCobranca(409, "COBRANCA_PELA_PLAY", "A assinatura agora é pela Google Play. Atualize a tela e tente de novo.");
  }
  if (forma === "pix" && !cobranca.pix) {
    throw new ErroCobranca(409, "PIX_DESLIGADO", "O pagamento por Pix não está disponível agora. Pague com cartão.");
  }
  if (!stripeConfigurado()) {
    throw new ErroCobranca(503, "STRIPE_NAO_CONFIGURADO", "O pagamento pelo Stripe ainda está sendo ligado no servidor. Tente mais tarde.");
  }
  const preco = Number(cfg?.pricing?.[plano]);
  const centavos = Math.round(preco * 100);
  if (!Number.isFinite(preco) || centavos <= 0) {
    throw new ErroCobranca(503, "PRECO_NAO_DEFINIDO", "O preço do plano ainda não foi definido. Tente mais tarde.");
  }

  const sub = await Subscription.findOne({ uid }).lean();
  const agora = new Date();
  const valendo = pagamentoValendo(sub, agora);
  if (valendo === "play") {
    throw new ErroCobranca(409, "JA_ASSINA_PLAY", "Você já assina pela Google Play. Para trocar, cancele lá e espere o plano vencer.");
  }
  if (valendo === "cartao") {
    throw new ErroCobranca(409, "JA_ASSINA_CARTAO", "Você já tem assinatura no cartão, que renova sozinha.");
  }

  const nome = `${nomeDoPlano(plano)} - Onze Motores`;
  const metadata = { userId: uid, planType: plano, forma };
  const sessao = {
    client_reference_id: uid,
    metadata,
    ...enderecosDeVolta(base),
    locale: "pt-BR",
  };
  if (sub?.stripeCustomerId) sessao.customer = sub.stripeCustomerId;
  else if (email) sessao.customer_email = email;

  if (forma === "cartao") {
    sessao.mode = "subscription";
    sessao.payment_method_types = ["card"];
    sessao.line_items = [
      {
        price_data: {
          currency: "brl",
          product_data: { name: nome },
          unit_amount: centavos,
          recurring: { interval: plano === "annual" ? "year" : "month" },
        },
        quantity: 1,
      },
    ];
    sessao.subscription_data = { metadata: { userId: uid, planType: plano } };
    // Ainda tem dias pagos (Pix ou cortesia) por mais de 2 dias: o cartão só é cobrado quando eles acabarem.
    const fim = sub?.endDate ? new Date(sub.endDate) : null;
    if (valendo === "outro" && fim && fim.getTime() - agora.getTime() > 2 * DIA_MS + 60 * 60 * 1000) {
      sessao.subscription_data.trial_end = Math.floor(fim.getTime() / 1000);
    }
  } else {
    sessao.mode = "payment";
    sessao.payment_method_types = ["pix"];
    sessao.line_items = [
      {
        price_data: {
          currency: "brl",
          product_data: { name: nome, description: plano === "annual" ? "Vale 1 ano. Não renova sozinho." : "Vale 1 mês. Não renova sozinho." },
          unit_amount: centavos,
        },
        quantity: 1,
      },
    ];
    sessao.payment_intent_data = { metadata };
    // O código Pix vale 1 hora.
    sessao.payment_method_options = { pix: { expires_after_seconds: 3600 } };
  }

  let criada;
  try {
    criada = await getStripeInstance().checkout.sessions.create(sessao);
  } catch (e) {
    throw erroDoStripe(e, forma);
  }
  if (!criada?.id || !criada?.url) throw new ErroCobranca(502, "STRIPE_FALHA", "O Stripe não devolveu a página de pagamento. Tente de novo.");
  return { sessionId: criada.id, url: criada.url, forma, plano };
}

/** Recibo do pagamento no Stripe: um por sessão de pagamento (o mesmo pagamento chega mais de uma vez). */
async function reciboDaSessao({ uid, plano, sessionId, centavos, customerId, subscriptionId, metodo }) {
  if (!(Number(centavos) > 0)) return;
  await PaymentReceipt.updateOne(
    { stripeSessionId: sessionId },
    {
      $setOnInsert: {
        uid,
        planType: plano,
        planName: nomeDoPlano(plano),
        amount: Number(centavos),
        amountFormatted: formatarReais(Number(centavos) / 100),
        provider: "stripe",
        paymentMethod: metodo,
        ...(customerId ? { stripeCustomerId: customerId } : {}),
        ...(subscriptionId ? { stripeSubscriptionId: subscriptionId } : {}),
        stripeSessionId: sessionId,
        paymentDate: new Date(),
        receiptNumber: `ST-${sessionId.slice(-14).toUpperCase()}`,
      },
    },
    { upsert: true }
  );
}

/** Recibo da renovação do cartão: um por fatura paga do Stripe. */
export async function reciboDaRenovacao({ uid, plano, invoice }) {
  const centavos = Number(invoice?.amount_paid);
  if (!invoice?.id || !(centavos > 0)) return;
  try {
    await PaymentReceipt.updateOne(
      { stripeInvoiceId: invoice.id },
      {
        $setOnInsert: {
          uid,
          planType: plano === "annual" ? "annual" : "monthly",
          planName: nomeDoPlano(plano),
          amount: centavos,
          amountFormatted: formatarReais(centavos / 100),
          provider: "stripe",
          paymentMethod: "card",
          ...(invoice.customer ? { stripeCustomerId: String(invoice.customer) } : {}),
          ...(invoice.subscription ? { stripeSubscriptionId: String(invoice.subscription) } : {}),
          stripeInvoiceId: invoice.id,
          paymentDate: invoice.status_transitions?.paid_at ? new Date(invoice.status_transitions.paid_at * 1000) : new Date(),
          receiptNumber: `ST-${invoice.id.slice(-14).toUpperCase()}`,
        },
      },
      { upsert: true }
    );
  } catch (e) {
    if (e?.code !== 11000) throw e; // 11000: o mesmo aviso chegou duas vezes ao mesmo tempo
  }
}

/**
 * Soma 1 mês ou 1 ano ao plano por um Pix pago. Uma vez só por sessão: a sessão vai para stripePix.sessoes na
 * mesma gravação, e a gravação só vale se o fim do plano ainda for o que foi lido (dois Pix ao mesmo tempo somam
 * os dois). Devolve { novo, fim }.
 */
async function somarPix({ uid, plano, sessionId, customerId }) {
  for (let tentativa = 0; tentativa < 5; tentativa++) {
    const agora = new Date();
    const sub = await Subscription.findOne({ uid }).lean();
    if (sub?.stripePix?.sessoes?.includes(sessionId)) return { novo: false, fim: sub.endDate };
    const fimAtual = sub?.endDate ? new Date(sub.endDate) : null;
    const valendo = !!sub && calcularEstadoPlano(sub, agora).isPremium && !!fimAtual && fimAtual > agora;
    const fim = somarPeriodo(valendo ? fimAtual : agora, plano);
    const set = {
      status: "active",
      plan: plano,
      provider: "stripe",
      endDate: fim,
      "trial.isTrial": false,
      "stripePix.ultimoPagamento": agora,
    };
    if (!valendo) set.startDate = agora;
    if (customerId && !sub?.stripeCustomerId) set.stripeCustomerId = String(customerId);
    const filtro = { uid, "stripePix.sessoes": { $ne: sessionId }, endDate: sub ? (sub.endDate ?? null) : null };
    const mudanca = { $set: set, $push: { "stripePix.sessoes": { $each: [sessionId], $slice: -100 } } };
    // Cartão antigo (cancelado ou recusado; com cartão ativo o Pix nem é oferecido): deixa de ser a assinatura da conta.
    if (sub?.stripeSubscriptionId) mudanca.$unset = { stripeSubscriptionId: "" };
    try {
      const r = await Subscription.updateOne(filtro, mudanca, { upsert: !sub });
      if (r.modifiedCount > 0 || r.upsertedCount > 0) return { novo: true, fim };
    } catch (e) {
      if (e?.code !== 11000) throw e; // outro aviso criou o registro agora: lê de novo
    }
  }
  throw new ErroCobranca(503, "PIX_EM_ANDAMENTO", "O pagamento está sendo registrado. Tente de novo em instantes.");
}

const dataBR = (d) => new Date(d).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

/**
 * Aplica uma sessão de pagamento do Stripe (vinda do aviso do Stripe ou da conferência do app).
 * Devolve { ativo, pendente, forma }: pendente = ainda não pago (ex.: Pix gerado e não pago).
 */
export async function aplicarSessaoStripe(s) {
  const uid = s?.metadata?.userId || s?.client_reference_id;
  const plano = s?.metadata?.planType === "annual" ? "annual" : "monthly";
  const forma = s?.mode === "payment" ? "pix" : "cartao";
  if (!uid) return { ativo: false, pendente: false, forma };
  const pago = s.payment_status === "paid" || s.payment_status === "no_payment_required";
  const customerId = s.customer ? String(typeof s.customer === "string" ? s.customer : s.customer.id) : undefined;

  if (forma === "pix") {
    if (!pago) return { ativo: false, pendente: s.status !== "expired", forma };
    const r = await somarPix({ uid, plano, sessionId: s.id, customerId });
    await reciboDaSessao({ uid, plano, sessionId: s.id, centavos: s.amount_total, customerId, metodo: "pix" });
    if (r.novo) {
      sendPushNotificationToUser(uid, {
        title: "Plano liberado",
        body: `Pagamento por Pix confirmado. Seu plano vale até ${dataBR(r.fim)}.`,
        data: { type: "subscription_activated", userId: uid, planType: plano },
      }).catch(() => undefined);
    }
    return { ativo: true, pendente: false, forma, ateQuando: r.fim };
  }

  if (s.status !== "complete" || !s.subscription) return { ativo: false, pendente: s.status === "open", forma };
  const subscriptionId = typeof s.subscription === "string" ? s.subscription : s.subscription.id;
  // Dias pagos antes (Pix ou cortesia) não se perdem: o cartão começa a cobrar quando eles acabarem.
  const antes = await Subscription.findOne({ uid }).select("endDate").lean();
  const salvo = await activateSubscription({ userId: uid, subscriptionId, customerId, planType: plano });
  const fimAntes = antes?.endDate ? new Date(antes.endDate) : null;
  if (fimAntes && salvo?.endDate && fimAntes > new Date(salvo.endDate)) {
    await Subscription.updateOne({ uid }, { $set: { endDate: fimAntes } });
  }
  await reciboDaSessao({ uid, plano, sessionId: s.id, centavos: s.amount_total, customerId, subscriptionId, metodo: "card" });
  return { ativo: true, pendente: false, forma };
}

/** O app pergunta se o pagamento caiu (cobre o atraso do aviso do Stripe). Só o dono da sessão (ou admin). */
export async function conferirPagamentoStripe({ uid, sessionId, admin = false }) {
  if (typeof sessionId !== "string" || !ID_SESSAO.test(sessionId)) {
    throw new ErroCobranca(400, "SESSAO_INVALIDA", "Pagamento inválido.");
  }
  if (!stripeConfigurado()) throw new ErroCobranca(503, "STRIPE_NAO_CONFIGURADO", "O pagamento pelo Stripe ainda está sendo ligado no servidor.");
  let s;
  try {
    s = await getStripeInstance().checkout.sessions.retrieve(sessionId);
  } catch (e) {
    if (e?.statusCode === 404 || e?.code === "resource_missing") throw new ErroCobranca(404, "SESSAO_NAO_ENCONTRADA", "Pagamento não encontrado.");
    throw erroDoStripe(e);
  }
  const dono = s?.metadata?.userId || s?.client_reference_id;
  if (!dono || (dono !== uid && !admin)) {
    throw new ErroCobranca(403, "PAGAMENTO_DE_OUTRA_CONTA", "Este pagamento é de outra conta do Onze Motores.");
  }
  return aplicarSessaoStripe(s);
}
