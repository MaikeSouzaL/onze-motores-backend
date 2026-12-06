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
 *  - Desde 06/12/2026 (pedido do dono: "a página de cobrança dentro do nosso próprio app, nada de link externo") o app
 *    cobra sem a página do Stripe: o cartão é digitado no campo seguro do Stripe dentro do app (assinatura pela API) e o
 *    Pix mostra o QR Code e o copia e cola na tela do app. A página do Stripe (Checkout) fica para apps antigos.
 */
import AppConfig from "../models/AppConfig.js";
import Subscription from "../models/Subscription.js";
import PaymentReceipt from "../models/PaymentReceipt.js";
import { chavePublicaStripe, getStripeInstance, stripeConfigurado } from "../config/stripe.js";
import { activateSubscription } from "./subscription.service.js";
import { sendPushNotificationToUser } from "./pushNotification.service.js";
import { calcularEstadoPlano } from "../utils/planoUtils.js";
import { promocaoDoPlano } from "./promocao.js";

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
/**
 * Regras comuns antes de cobrar: plano e forma válidos, Stripe escolhido no painel, chave no servidor, preço definido e
 * ninguém pagando duas vezes (Google Play ou cartão que renova). Devolve o que a cobrança precisa.
 */
async function prepararCobranca({ uid, plano, forma }) {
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
  const normal = Number(cfg?.pricing?.[plano]);
  const centavosNormal = Math.round(normal * 100);
  if (!Number.isFinite(normal) || centavosNormal <= 0) {
    throw new ErroCobranca(503, "PRECO_NAO_DEFINIDO", "O preço do plano ainda não foi definido. Tente mais tarde.");
  }
  // Promoção do painel: o preço desta cobrança. No cartão, só a 1ª; a renovação é pelo preço normal.
  const promo = promocaoDoPlano(cfg, plano);
  const preco = promo ? promo.preco : normal;
  const centavos = Math.round(preco * 100);

  const sub = await Subscription.findOne({ uid }).lean();
  const agora = new Date();
  const valendo = pagamentoValendo(sub, agora);
  if (valendo === "play") {
    throw new ErroCobranca(409, "JA_ASSINA_PLAY", "Você já assina pela Google Play. Para trocar, cancele lá e espere o plano vencer.");
  }
  if (valendo === "cartao") {
    throw new ErroCobranca(409, "JA_ASSINA_CARTAO", "Você já tem assinatura no cartão, que renova sozinha.");
  }
  return { cfg, preco, centavos, normal, centavosNormal, promo, sub, agora, valendo };
}

/** Dias pagos (Pix ou cortesia) por mais de 2 dias: o cartão só é cobrado quando eles acabarem. Devolve o fim ou null. */
function fimDosDiasPagos(sub, valendo, agora) {
  const fim = sub?.endDate ? new Date(sub.endDate) : null;
  if (valendo === "outro" && fim && fim.getTime() - agora.getTime() > 2 * DIA_MS + 60 * 60 * 1000) return fim;
  return null;
}

export async function criarPagamentoStripe({ uid, email, plano, forma, base }) {
  const { centavos, centavosNormal, promo, sub, agora, valendo } = await prepararCobranca({ uid, plano, forma });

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
          unit_amount: centavosNormal,
          recurring: { interval: plano === "annual" ? "year" : "month" },
        },
        quantity: 1,
      },
    ];
    sessao.subscription_data = { metadata: { userId: uid, planType: plano } };
    // Ainda tem dias pagos (Pix ou cortesia) por mais de 2 dias: o cartão só é cobrado quando eles acabarem.
    const fim = fimDosDiasPagos(sub, valendo, agora);
    if (fim) sessao.subscription_data.trial_end = Math.floor(fim.getTime() / 1000);
    // Promoção: desconto só na 1ª cobrança. Quem guarda o cartão para depois paga o preço normal.
    else if (promo) {
      try {
        sessao.discounts = [{ coupon: await cupomDaPromocao(getStripeInstance(), centavosNormal - centavos) }];
      } catch (e) {
        throw erroDoStripe(e, forma);
      }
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

/** Pix pago (sessão antiga ou pagamento dentro do app): soma o período, gera o recibo e avisa, uma vez só por pagamento. */
async function liberarPix({ uid, plano, id, centavos, customerId }) {
  const r = await somarPix({ uid, plano, sessionId: id, customerId });
  await reciboDaSessao({ uid, plano, sessionId: id, centavos, customerId, metodo: "pix" });
  if (r.novo) {
    sendPushNotificationToUser(uid, {
      title: "Plano liberado",
      body: `Pagamento por Pix confirmado. Seu plano vale até ${dataBR(r.fim)}.`,
      data: { type: "subscription_activated", userId: uid, planType: plano },
    }).catch(() => undefined);
  }
  return r;
}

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
    const r = await liberarPix({ uid, plano, id: s.id, centavos: s.amount_total, customerId });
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

/**
 * O app pergunta se o pagamento caiu (cobre o atraso do aviso do Stripe). Só o dono do pagamento (ou admin).
 *   cs_…   sessão da página do Stripe (apps antigos)
 *   sub_…  assinatura no cartão feita dentro do app
 *   seti_… cartão guardado para cobrar quando os dias pagos acabarem
 *   pi_…   Pix feito dentro do app
 */
export async function conferirPagamentoStripe({ uid, sessionId, id, admin = false }) {
  const alvo = typeof id === "string" && id ? id : sessionId;
  if (typeof alvo === "string" && (ID_ASSINATURA.test(alvo) || ID_CARTAO_SALVO.test(alvo) || ID_PAGAMENTO.test(alvo))) {
    return conferirPagamentoNoApp({ uid, id: alvo, admin });
  }
  if (typeof alvo !== "string" || !ID_SESSAO.test(alvo)) {
    throw new ErroCobranca(400, "SESSAO_INVALIDA", "Pagamento inválido.");
  }
  sessionId = alvo;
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

// ---------------------------------------------------------------------------------------------------------------
// Pagamento dentro do app (sem a página do Stripe)
// ---------------------------------------------------------------------------------------------------------------

export const ID_ASSINATURA = /^sub_[A-Za-z0-9]{8,200}$/;
export const ID_CARTAO_SALVO = /^seti_[A-Za-z0-9]{8,200}$/;
export const ID_PAGAMENTO = /^pi_[A-Za-z0-9]{8,200}$/;

/** O código Pix vale 1 hora. */
const PIX_VALE_SEGUNDOS = 3600;

/**
 * Cobrança como o app lê em /v2/app: o meio escolhido, o Pix e se dá para pagar no cartão dentro do app (precisa da
 * chave publicável, que é pública por natureza).
 */
export function cobrancaParaOApp(cfg) {
  const c = cobrancaDoConfig(cfg);
  const chavePublica = c.meio === "stripe" && stripeConfigurado() ? chavePublicaStripe() : null;
  return { ...c, cartao: !!chavePublica, chavePublica };
}

const idDe = (v) => (v ? String(typeof v === "string" ? v : v.id) : undefined);
const naoExiste = (e) => e?.statusCode === 404 || e?.code === "resource_missing";

/** CPF com os dígitos verificadores certos (11 dígitos, sem todos iguais). */
export function cpfValido(cpf) {
  const d = String(cpf || "").replace(/\D/g, "");
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  const dv = (n) => {
    let soma = 0;
    for (let i = 0; i < n; i++) soma += Number(d[i]) * (n + 1 - i);
    const r = (soma * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(9) === Number(d[9]) && dv(10) === Number(d[10]);
}

/** Cliente do Stripe da conta: o guardado (se ainda existir nesta conta do Stripe) ou um novo, guardado no plano. */
async function clienteDoStripe(stripe, { uid, email, nome, sub }) {
  if (sub?.stripeCustomerId) {
    try {
      const c = await stripe.customers.retrieve(sub.stripeCustomerId);
      if (c && !c.deleted) return c.id;
    } catch (e) {
      if (!naoExiste(e)) throw e; // cliente de outra conta do Stripe (chave trocada): cria outro
    }
  }
  const c = await stripe.customers.create({ ...(email ? { email } : {}), ...(nome ? { name: nome } : {}), metadata: { userId: uid } });
  await Subscription.updateOne({ uid }, { $set: { stripeCustomerId: c.id } });
  return c.id;
}

/** Produto do plano no Stripe, com id fixo (criado na 1ª vez em cada conta do Stripe). */
const produtosProntos = new WeakMap();
async function produtoDoPlano(stripe, plano) {
  const id = plano === "annual" ? "onze_motores_anual" : "onze_motores_mensal";
  const prontos = produtosProntos.get(stripe) || new Set();
  if (prontos.has(id)) return id;
  try {
    await stripe.products.retrieve(id);
  } catch (e) {
    if (!naoExiste(e)) throw e;
    try {
      await stripe.products.create({ id, name: `${nomeDoPlano(plano)} - Onze Motores` });
    } catch (e2) {
      if (!/already exists/i.test(String(e2?.message || ""))) throw e2; // outro pedido criou agora
    }
  }
  prontos.add(id);
  produtosProntos.set(stripe, prontos);
  return id;
}

/** Cupom do Stripe que tira a diferença da promoção só da 1ª cobrança do cartão (duration "once"). Id fixo por valor. */
const cuponsProntos = new WeakMap();
async function cupomDaPromocao(stripe, desconto) {
  const id = `onze_promo_${desconto}`;
  const prontos = cuponsProntos.get(stripe) || new Set();
  if (prontos.has(id)) return id;
  try {
    await stripe.coupons.retrieve(id);
  } catch (e) {
    if (!naoExiste(e)) throw e;
    try {
      await stripe.coupons.create({ id, amount_off: desconto, currency: "brl", duration: "once", name: "Promoção Onze Motores" });
    } catch (e2) {
      if (!/already exists/i.test(String(e2?.message || ""))) throw e2; // outro pedido criou agora
    }
  }
  prontos.add(id);
  cuponsProntos.set(stripe, prontos);
  return id;
}

const itemDoPlano = (produto, plano, centavos) => ({
  price_data: { currency: "brl", product: produto, unit_amount: centavos, recurring: { interval: plano === "annual" ? "year" : "month" } },
});

const PAGAMENTO_ABERTO = ["requires_payment_method", "requires_confirmation", "requires_action"];

/**
 * Assinatura no cartão dentro do app. O app mostra o campo seguro do Stripe e confirma com o clientSecret:
 *   etapa "pagar"          cobra agora (assinatura "incomplete" até o cartão passar; o banco pode pedir confirmação)
 *   etapa "salvar_cartao"  ainda tem dias pagos: guarda o cartão agora e a assinatura começa a cobrar quando eles acabam
 */
export async function criarCartaoStripe({ uid, email, nome, plano }) {
  const { preco, centavos, normal, centavosNormal, promo, sub, agora, valendo } = await prepararCobranca({ uid, plano, forma: "cartao" });
  const chavePublica = chavePublicaStripe();
  if (!chavePublica) {
    throw new ErroCobranca(503, "CARTAO_INDISPONIVEL", "O pagamento no cartão ainda está sendo ligado. Tente mais tarde ou pague com Pix.");
  }
  const stripe = getStripeInstance();
  const metadata = { userId: uid, planType: plano, origem: "app" };
  try {
    const customer = await clienteDoStripe(stripe, { uid, email, nome, sub });
    const fim = fimDosDiasPagos(sub, valendo, agora);
    if (fim) {
      const si = await stripe.setupIntents.create({
        customer,
        payment_method_types: ["card"],
        usage: "off_session",
        metadata: { ...metadata, forma: "cartao", trialEnd: String(Math.floor(fim.getTime() / 1000)) },
      });
      // A promoção não vale aqui: a 1ª cobrança é quando os dias pagos acabam, pelo preço normal.
      return { id: si.id, assinaturaId: null, etapa: "salvar_cartao", clientSecret: si.client_secret, chavePublica, valor: normal, valorNormal: null, plano, primeiraCobrancaEm: fim.toISOString() };
    }

    // Tentativa anterior que não foi paga (a pessoa saiu da tela): reaproveita se for o mesmo plano, preço e promoção; senão cancela.
    const marcaPromo = promo ? String(centavos) : "";
    let reaproveitar = null;
    const pendentes = await stripe.subscriptions.list({ customer, status: "incomplete", limit: 10, expand: ["data.latest_invoice.payment_intent"] });
    for (const s of pendentes?.data || []) {
      if (s.metadata?.origem !== "app") continue;
      const pi = s.latest_invoice?.payment_intent;
      const mesmo = s.metadata?.planType === plano && s.items?.data?.[0]?.price?.unit_amount === centavosNormal && (s.metadata?.promo || "") === marcaPromo;
      if (!reaproveitar && mesmo && pi?.client_secret && PAGAMENTO_ABERTO.includes(pi.status)) {
        reaproveitar = { s, pi };
        continue;
      }
      await stripe.subscriptions.cancel(s.id).catch(() => undefined);
    }
    let assinatura = reaproveitar?.s;
    let pi = reaproveitar?.pi;
    if (!assinatura) {
      // Promoção: a assinatura é do preço normal, com desconto só na 1ª cobrança (a renovação é pelo preço normal).
      assinatura = await stripe.subscriptions.create({
        customer,
        items: [itemDoPlano(await produtoDoPlano(stripe, plano), plano, centavosNormal)],
        ...(promo ? { discounts: [{ coupon: await cupomDaPromocao(stripe, centavosNormal - centavos) }] } : {}),
        payment_behavior: "default_incomplete",
        payment_settings: { save_default_payment_method: "on_subscription", payment_method_types: ["card"] },
        metadata: promo ? { ...metadata, promo: marcaPromo } : metadata,
        expand: ["latest_invoice.payment_intent"],
      });
      pi = assinatura.latest_invoice?.payment_intent;
    }
    if (!pi?.client_secret) throw new ErroCobranca(502, "STRIPE_FALHA", "O Stripe não devolveu a cobrança do cartão. Tente de novo.");
    return { id: pi.id, assinaturaId: assinatura.id, etapa: "pagar", clientSecret: pi.client_secret, chavePublica, valor: preco, valorNormal: promo ? normal : null, plano, primeiraCobrancaEm: null };
  } catch (e) {
    if (e instanceof ErroCobranca) throw e;
    throw erroDoStripe(e, "cartao");
  }
}

/** Fatura (id ou objeto) para o recibo da 1ª cobrança. */
async function faturaDe(stripe, fatura) {
  if (!fatura) return null;
  if (typeof fatura === "object") return fatura;
  try {
    return await stripe.invoices.retrieve(fatura);
  } catch {
    return null;
  }
}

const maisTarde = (...datas) => datas.filter((d) => d && !Number.isNaN(new Date(d).getTime())).reduce((a, b) => (!a || new Date(b) > new Date(a) ? new Date(b) : a), null);

/**
 * Liga o plano por uma assinatura no cartão feita dentro do app (conferência do app ou aviso do Stripe), uma vez só.
 *   active    cobrou agora: vale 1 período (ou até o fim dos dias pagos antes, o que for mais tarde)
 *   trialing  cartão guardado: vale até o fim dos dias pagos; a 1ª cobrança é nessa data
 *   incomplete  o cartão ainda não passou (pendente se o banco está processando)
 */
export async function aplicarAssinaturaCartao(s) {
  const uid = s?.metadata?.userId;
  const plano = s?.metadata?.planType === "annual" ? "annual" : "monthly";
  if (!uid) return { ativo: false, pendente: false, forma: "cartao" };
  if (s.status === "incomplete") {
    const pi = typeof s.latest_invoice === "object" ? s.latest_invoice?.payment_intent : null;
    return { ativo: false, pendente: typeof pi === "object" && pi?.status === "processing", forma: "cartao" };
  }
  if (s.status !== "active" && s.status !== "trialing") return { ativo: false, pendente: false, forma: "cartao" };

  const antes = await Subscription.findOne({ uid }).lean();
  const fimStripe = s.current_period_end ? new Date(s.current_period_end * 1000) : null;
  let fim = antes?.endDate ? new Date(antes.endDate) : null;
  if (!(antes?.stripeSubscriptionId === s.id && antes?.status === "active")) {
    const salvo = await activateSubscription({ userId: uid, subscriptionId: s.id, customerId: idDe(s.customer), planType: plano });
    // Dias pagos antes (Pix ou cortesia) não se perdem. Com o cartão guardado (trialing) nada foi cobrado ainda: vale até
    // o fim dos dias pagos, quando o Stripe cobra.
    fim = s.status === "trialing" ? maisTarde(antes?.endDate, fimStripe) : maisTarde(salvo?.endDate, antes?.endDate, fimStripe);
    if (fim && (!salvo?.endDate || fim.getTime() !== new Date(salvo.endDate).getTime())) await Subscription.updateOne({ uid }, { $set: { endDate: fim } });
    sendPushNotificationToUser(uid, {
      title: "Assinatura ativada",
      body: s.status === "trialing" ? `Cartão guardado. A primeira cobrança é em ${dataBR(fim)}.` : `Pagamento no cartão confirmado. Seu plano vale até ${dataBR(fim)}.`,
      data: { type: "subscription_activated", userId: uid, planType: plano },
    }).catch(() => undefined);
  }
  if (s.status === "active") {
    const fatura = await faturaDe(getStripeInstance(), s.latest_invoice);
    if (fatura?.status === "paid") await reciboDaRenovacao({ uid, plano, invoice: fatura });
  }
  return { ativo: true, pendente: false, forma: "cartao", ateQuando: fim };
}

/**
 * Cartão guardado (etapa "salvar_cartao"): cria a assinatura que começa a cobrar quando os dias pagos acabam. Uma vez só
 * por cartão guardado (o app e o aviso do Stripe chegam juntos).
 */
export async function assinaturaDoCartaoSalvo(si) {
  const stripe = getStripeInstance();
  const uid = si?.metadata?.userId;
  const plano = si?.metadata?.planType === "annual" ? "annual" : "monthly";
  const customer = idDe(si?.customer);
  if (!uid || !customer || !si?.payment_method) return null;
  const existentes = await stripe.subscriptions.list({ customer, limit: 20 });
  const ja = (existentes?.data || []).find((x) => x.metadata?.cartaoSalvo === si.id && x.status !== "canceled" && x.status !== "incomplete_expired");
  if (ja) return ja;
  const cfg = await AppConfig.findOne({ key: "settings" }).lean();
  const centavos = Math.round(Number(cfg?.pricing?.[plano]) * 100);
  if (!(centavos > 0)) throw new ErroCobranca(503, "PRECO_NAO_DEFINIDO", "O preço do plano ainda não foi definido. Tente mais tarde.");
  const pedido = Number(si.metadata?.trialEnd) || 0;
  const trialEnd = Math.max(pedido, Math.floor(Date.now() / 1000) + 3600);
  return stripe.subscriptions.create(
    {
      customer,
      default_payment_method: idDe(si.payment_method),
      items: [itemDoPlano(await produtoDoPlano(stripe, plano), plano, centavos)],
      trial_end: trialEnd,
      payment_settings: { save_default_payment_method: "on_subscription", payment_method_types: ["card"] },
      metadata: { userId: uid, planType: plano, origem: "app", cartaoSalvo: si.id },
    },
    { idempotencyKey: `onze-assinatura-${si.id}` },
  );
}

/** Pix feito dentro do app: pago soma o período; gerado e não pago fica pendente até expirar. */
export async function aplicarPixPago(pi) {
  const uid = pi?.metadata?.userId;
  const plano = pi?.metadata?.planType === "annual" ? "annual" : "monthly";
  if (!uid || pi?.metadata?.forma !== "pix") return { ativo: false, pendente: false, expirado: false, forma: "pix" };
  if (pi.status === "succeeded") {
    const r = await liberarPix({ uid, plano, id: pi.id, centavos: pi.amount_received || pi.amount, customerId: idDe(pi.customer) });
    return { ativo: true, pendente: false, expirado: false, forma: "pix", ateQuando: r.fim };
  }
  if (pi.status === "processing") return { ativo: false, pendente: true, expirado: false, forma: "pix" };
  const expira = pi.next_action?.pix_display_qr_code?.expires_at;
  const venceu = !!expira && expira * 1000 < Date.now();
  if (pi.status === "requires_action" && !venceu) return { ativo: false, pendente: true, expirado: false, forma: "pix" };
  return { ativo: false, pendente: false, expirado: true, forma: "pix" };
}

function erroDoPix(e, comCpf) {
  const msg = String(e?.message || "");
  const sobreCpf = /tax[_ ]?id|cpf|cnpj|tax identifier/i.test(msg) || /tax_id/.test(String(e?.param || ""));
  if (sobreCpf) {
    return comCpf
      ? new ErroCobranca(400, "CPF_INVALIDO", "O Stripe não aceitou esse CPF. Confira os números e tente de novo.")
      : new ErroCobranca(400, "PIX_PEDE_CPF", "Para pagar com Pix, informe o CPF de quem vai pagar.");
  }
  return erroDoStripe(e, "pix");
}

/**
 * Pix dentro do app: cria e confirma o pagamento e devolve o QR Code e o copia e cola para a tela do app.
 * Soma 1 mês ou 1 ano ao plano quando cair (aviso do Stripe ou conferência do app). O CPF só é pedido se o Stripe pedir.
 */
export async function criarPixStripe({ uid, email, nome, plano, cpf }) {
  const { preco, centavos, normal, promo, sub } = await prepararCobranca({ uid, plano, forma: "pix" });
  const doc = cpf == null || cpf === "" ? "" : String(cpf).replace(/\D/g, "");
  if (cpf != null && cpf !== "" && !cpfValido(doc)) throw new ErroCobranca(400, "CPF_INVALIDO", "CPF inválido. Confira os números.");
  const stripe = getStripeInstance();
  const pedido = (comCpf) => ({
    amount: centavos,
    currency: "brl",
    payment_method_types: ["pix"],
    payment_method_data: {
      type: "pix",
      billing_details: { ...(nome ? { name: nome } : {}), ...(email ? { email } : {}), ...(comCpf && doc ? { tax_id: doc } : {}) },
    },
    payment_method_options: { pix: { expires_after_seconds: PIX_VALE_SEGUNDOS } },
    confirm: true,
    description: `${nomeDoPlano(plano)} - Onze Motores (${plano === "annual" ? "1 ano" : "1 mês"}, não renova sozinho)`,
    metadata: { userId: uid, planType: plano, forma: "pix", origem: "app", ...(promo ? { promo: String(centavos) } : {}) },
  });
  let pi;
  try {
    const customer = await clienteDoStripe(stripe, { uid, email, nome, sub });
    try {
      pi = await stripe.paymentIntents.create({ ...pedido(true), customer });
    } catch (e) {
      // Conta do Stripe que ainda não conhece o CPF no pagamento: tenta sem ele.
      if (!doc || !/unknown parameter/i.test(String(e?.message || ""))) throw e;
      pi = await stripe.paymentIntents.create({ ...pedido(false), customer });
    }
  } catch (e) {
    if (e instanceof ErroCobranca) throw e;
    throw erroDoPix(e, !!doc);
  }
  const qr = pi?.next_action?.pix_display_qr_code;
  if (!qr?.data) throw new ErroCobranca(502, "PIX_INDISPONIVEL", "O Stripe não gerou o código Pix. Tente de novo ou pague com cartão.");
  return {
    id: pi.id,
    copiaECola: qr.data,
    qrCodeUrl: qr.image_url_png || null,
    expiraEm: new Date((qr.expires_at || Math.floor(Date.now() / 1000) + PIX_VALE_SEGUNDOS) * 1000).toISOString(),
    valor: preco,
    valorNormal: promo ? normal : null,
    plano,
  };
}

/** Conferência dos pagamentos feitos dentro do app (assinatura, cartão guardado ou Pix). */
async function conferirPagamentoNoApp({ uid, id, admin }) {
  if (!stripeConfigurado()) throw new ErroCobranca(503, "STRIPE_NAO_CONFIGURADO", "O pagamento pelo Stripe ainda está sendo ligado no servidor.");
  const stripe = getStripeInstance();
  const dono = (o) => {
    const d = o?.metadata?.userId;
    if (!d || (d !== uid && !admin)) throw new ErroCobranca(403, "PAGAMENTO_DE_OUTRA_CONTA", "Este pagamento é de outra conta do Onze Motores.");
  };
  try {
    if (ID_ASSINATURA.test(id)) {
      const s = await stripe.subscriptions.retrieve(id, { expand: ["latest_invoice.payment_intent"] });
      dono(s);
      return await aplicarAssinaturaCartao(s);
    }
    if (ID_CARTAO_SALVO.test(id)) {
      const si = await stripe.setupIntents.retrieve(id);
      dono(si);
      if (si.status === "processing") return { ativo: false, pendente: true, forma: "cartao" };
      if (si.status !== "succeeded") return { ativo: false, pendente: false, forma: "cartao" };
      const s = await assinaturaDoCartaoSalvo(si);
      return s ? await aplicarAssinaturaCartao(s) : { ativo: false, pendente: false, forma: "cartao" };
    }
    const pi = await stripe.paymentIntents.retrieve(id);
    dono(pi);
    return await aplicarPixPago(pi);
  } catch (e) {
    if (e instanceof ErroCobranca) throw e;
    if (naoExiste(e)) throw new ErroCobranca(404, "SESSAO_NAO_ENCONTRADA", "Pagamento não encontrado.");
    throw erroDoStripe(e);
  }
}


// ---------------------------------------------------------------- cancelar (app) e devolver o dinheiro (painel)

/** O Stripe já não tem a assinatura ou ela já foi cancelada: para nós dá no mesmo. */
const jaCanceladaNoStripe = (e) => naoExiste(e) || /canceled|cancelled/i.test(String(e?.message || ""));

async function cancelarNoStripe(stripe, id) {
  try {
    await stripe.subscriptions.cancel(id);
  } catch (e) {
    if (!jaCanceladaNoStripe(e)) throw e;
  }
}

const textoCurto = (v, max) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);

/**
 * A pessoa cancela no app (pedido do dono em 06/12/2026: "se o usuário cancelar por conta própria, ele só volta para
 * a conta free no final do mês, no último dia já pago"). Cartão: a assinatura do Stripe acaba agora e nada mais é
 * cobrado. Pix e cortesia: não há cobrança para parar. Em todos o plano vale até o fim do período pago e depois a
 * conta volta ao gratuito sozinha. Google Play: só a Google cancela. Devolve { ate, jaCancelada }.
 */
export async function cancelarAssinaturaDoUsuario({ uid, motivo, detalhe }) {
  const agora = new Date();
  const sub = await Subscription.findOne({ uid }).lean();
  if (!sub || !calcularEstadoPlano(sub, agora).isPremium) {
    throw new ErroCobranca(409, "SEM_ASSINATURA", "Você não tem assinatura paga para cancelar.");
  }
  if (sub.provider === "google_play") {
    throw new ErroCobranca(409, "CANCELAR_NA_PLAY", "Sua assinatura é pela Google Play: o cancelamento é feito na Google Play.");
  }
  if (sub.status === "canceled") return { ate: sub.endDate ?? null, jaCancelada: true };
  if (sub.stripeSubscriptionId) {
    if (!stripeConfigurado()) throw new ErroCobranca(503, "STRIPE_NAO_CONFIGURADO", "Não foi possível cancelar agora. Sua assinatura continua ativa.");
    try {
      await cancelarNoStripe(getStripeInstance(), sub.stripeSubscriptionId);
    } catch (e) {
      console.error("[STRIPE] cancelar a assinatura falhou:", { codigo: e?.code, mensagem: e?.message });
      throw new ErroCobranca(502, "CANCELAR_FALHOU", "Não foi possível cancelar agora. Sua assinatura continua ativa. Tente de novo em alguns minutos.");
    }
  }
  const cancelamento = { em: agora, por: "usuario" };
  const m = textoCurto(motivo, 60);
  const d = textoCurto(detalhe, 1000);
  if (m) cancelamento.motivo = m;
  if (d) cancelamento.detalhe = d;
  await Subscription.updateOne({ uid }, { $set: { status: "canceled", cancelamento } });
  return { ate: sub.endDate ?? null, jaCancelada: false };
}

/** O pagamento do Stripe por trás de um recibo: { payment_intent } ou { charge }, ou null. */
async function pagamentoDoRecibo(stripe, recibo) {
  const daFatura = async (id) => {
    const inv = await stripe.invoices.retrieve(id);
    if (inv?.payment_intent) return { payment_intent: idDe(inv.payment_intent) };
    if (inv?.charge) return { charge: idDe(inv.charge) };
    return null;
  };
  if (recibo.stripeInvoiceId) return daFatura(recibo.stripeInvoiceId);
  const id = String(recibo.stripeSessionId || "");
  if (ID_PAGAMENTO.test(id)) return { payment_intent: id };
  if (ID_SESSAO.test(id)) {
    const s = await stripe.checkout.sessions.retrieve(id);
    if (s?.payment_intent) return { payment_intent: idDe(s.payment_intent) };
    if (s?.invoice) return daFatura(idDe(s.invoice));
  }
  return null;
}

/** Recibo que o painel pode devolver: pago pelo Stripe e ainda não devolvido. */
export function podeDevolver(recibo) {
  if (!recibo || recibo.devolucao?.em || recibo.provider === "google_play") return false;
  return !!(recibo.stripeInvoiceId || recibo.stripeSessionId);
}

const ID_RECIBO = /^[0-9a-f]{24}$/i;

/**
 * O admin devolve um pagamento pelo painel (pedido do dono em 06/12/2026: "se eu admin devolver o dinheiro pra ele,
 * ele volta na hora para o plano free"). Devolve o valor inteiro pelo mesmo meio (cartão ou Pix), cancela a assinatura
 * no cartão e a conta volta ao plano gratuito agora. Devolve { valor, status } (status do Stripe: Pix pode ficar
 * "pending" até o banco confirmar) e cartaoAindaAtivo (o Stripe não cancelou a assinatura: cancelar no painel do Stripe).
 */
export async function devolverPagamento({ uid, reciboId, adminUid }) {
  if (typeof reciboId !== "string" || !ID_RECIBO.test(reciboId)) throw new ErroCobranca(400, "RECIBO_INVALIDO", "Pagamento inválido.");
  const recibo = await PaymentReceipt.findOne({ _id: reciboId, uid }).lean();
  if (!recibo) throw new ErroCobranca(404, "RECIBO_NAO_ENCONTRADO", "Pagamento não encontrado.");
  if (recibo.devolucao?.em) throw new ErroCobranca(409, "JA_DEVOLVIDO", "Esse pagamento já foi devolvido.");
  if (recibo.provider === "google_play") throw new ErroCobranca(409, "DEVOLVER_NA_PLAY", "Pagamento pela Google Play: a devolução é feita na Play Console.");
  if (!podeDevolver(recibo)) throw new ErroCobranca(409, "SEM_PAGAMENTO_STRIPE", "Esse pagamento não foi feito pelo Stripe.");
  if (!stripeConfigurado()) throw new ErroCobranca(503, "STRIPE_NAO_CONFIGURADO", "O Stripe não está ligado no servidor.");
  const stripe = getStripeInstance();

  let reembolso;
  try {
    const alvo = await pagamentoDoRecibo(stripe, recibo);
    if (!alvo) throw new ErroCobranca(409, "PAGAMENTO_NAO_ACHADO", "Não achei esse pagamento no Stripe. Devolva pelo painel do Stripe.");
    reembolso = await stripe.refunds.create(
      { ...alvo, reason: "requested_by_customer", metadata: { userId: uid, reciboId: String(recibo._id), origem: "painel" } },
      { idempotencyKey: `devolver-${recibo._id}` },
    );
  } catch (e) {
    if (e instanceof ErroCobranca) throw e;
    console.error("[STRIPE] devolver o pagamento falhou:", { codigo: e?.code, mensagem: e?.message });
    if (e?.code === "charge_already_refunded") throw new ErroCobranca(409, "JA_DEVOLVIDO", "Esse pagamento já foi devolvido no Stripe.");
    if (naoExiste(e)) throw new ErroCobranca(409, "PAGAMENTO_NAO_ACHADO", "Não achei esse pagamento no Stripe. Devolva pelo painel do Stripe.");
    throw new ErroCobranca(502, "DEVOLUCAO_FALHOU", "O Stripe não fez a devolução agora. Nada foi mudado. Tente de novo em alguns minutos.");
  }

  const agora = new Date();
  await PaymentReceipt.updateOne(
    { _id: recibo._id },
    { $set: { devolucao: { em: agora, stripeRefundId: reembolso.id, status: reembolso.status ?? null, ...(adminUid ? { porUid: adminUid } : {}) } } },
  );

  // A conta volta ao gratuito agora; o cartão (se houver) não cobra mais. Sem o id da assinatura na conta, o aviso
  // do cancelamento que o Stripe manda depois não mexe mais no plano.
  const sub = await Subscription.findOne({ uid }).lean();
  let cartaoAindaAtivo = false;
  if (sub?.stripeSubscriptionId) {
    try {
      await cancelarNoStripe(stripe, sub.stripeSubscriptionId);
    } catch (e) {
      cartaoAindaAtivo = true;
      console.error("[STRIPE] dinheiro devolvido, mas cancelar a assinatura no cartão falhou:", { codigo: e?.code, mensagem: e?.message });
    }
  }
  if (sub) {
    const mudanca = { $set: { status: "free", plan: null, endDate: agora, cancelamento: { em: agora, por: "admin", devolucao: true } } };
    // Só esquece a assinatura do cartão quando ela foi mesmo cancelada (senão o painel do Stripe ainda precisa dela).
    if (sub.stripeSubscriptionId && !cartaoAindaAtivo) mudanca.$unset = { stripeSubscriptionId: "" };
    await Subscription.updateOne({ uid }, mudanca);
  }
  sendPushNotificationToUser(uid, {
    title: "Pagamento devolvido",
    body: `Devolvemos ${recibo.amountFormatted}. Sua conta voltou para o plano gratuito.`,
    data: { type: "subscription_refunded", userId: uid },
  }).catch(() => undefined);
  return { valor: recibo.amountFormatted, status: reembolso.status ?? null, cartaoAindaAtivo };
}
