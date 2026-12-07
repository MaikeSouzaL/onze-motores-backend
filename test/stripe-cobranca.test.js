/**
 * Cobrança pelo Stripe no app 2.0 (cartão que renova e Pix que soma um período), com o Stripe simulado.
 * Banco próprio (onze-motores-test-stripe).
 */
import "./_suporte/ambiente-stripe.js";
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { buildApp } from "../src/app.js";
import { definirFonteCertificados } from "../src/services/firebaseAuth.service.js";
import Stripe from "stripe";
import fs from "node:fs";
import { EVENTOS_AVISO, definirStripeParaTeste, esquecerAvisoStripe, esquecerContaStripe } from "../src/config/stripe.js";
import { urlPublica } from "../src/controllers/v2/stripe.js";
import { processStripeWebhook } from "../src/services/webhook.service.js";
import { assinaturasAtivasDoUsuario } from "../src/services/exclusaoConta.service.js";
import User from "../src/models/User.js";
import Subscription from "../src/models/Subscription.js";
import AppConfig from "../src/models/AppConfig.js";
import PaymentReceipt from "../src/models/PaymentReceipt.js";
import { criarEmissor } from "./_suporte/firebase.js";

const BANCO = "onze-motores-test-stripe";
const DIA = 24 * 60 * 60 * 1000;
let servidor;
let base;
const emissor = criarEmissor();
const fb = (uid) => emissor.emitir({ sub: uid, email: `${uid}@t.com` });

async function api(metodo, caminho, { token, corpo } = {}) {
  const resp = await fetch(base + caminho, {
    method: metodo,
    headers: { ...(corpo !== undefined ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
  });
  const txt = await resp.text();
  let json = null;
  try {
    json = JSON.parse(txt);
  } catch {
    /* não é JSON */
  }
  return { status: resp.status, json, texto: txt };
}

// ---------------------------------------------------------------- Stripe simulado

const sessoes = new Map();
const criadas = [];
let falharCriar = null;
const stripeFalso = {
  checkout: {
    sessions: {
      async create(p) {
        if (falharCriar) throw falharCriar;
        criadas.push(structuredClone(p));
        const id = `cs_test_${String(criadas.length).padStart(12, "0")}`;
        sessoes.set(id, {
          id,
          url: `https://checkout.stripe.com/c/pay/${id}`,
          mode: p.mode,
          metadata: p.metadata,
          client_reference_id: p.client_reference_id,
          status: "open",
          payment_status: "unpaid",
          amount_total: p.line_items[0].price_data.unit_amount - descontoDe(p.discounts),
          customer: p.customer ?? null,
          subscription: null,
        });
        return { id, url: `https://checkout.stripe.com/c/pay/${id}` };
      },
      async retrieve(id) {
        const s = sessoes.get(id);
        if (!s) throw Object.assign(new Error("No such checkout.session"), { statusCode: 404, code: "resource_missing" });
        return structuredClone(s);
      },
    },
  },
  accounts: {
    async retrieve() {
      return {
        id: "acct_teste",
        country: "BR",
        charges_enabled: true,
        payouts_enabled: false,
        capabilities: { card_payments: "active" },
        requirements: { currently_due: ["person_x.verification.proof_of_liveness"] },
        settings: { dashboard: { display_name: "Oficina Teste" } },
      };
    },
  },
  subscriptions: {
    async retrieve(id) {
      return { id, status: "active", current_period_end: Math.floor((Date.now() + 31 * DIA) / 1000) };
    },
  },
};
// Assinatura dos avisos com a biblioteca de verdade (só calcula, não chama o Stripe).
stripeFalso.webhooks = new Stripe("sk_test_nao_usado").webhooks;

// Pagamento dentro do app: clientes, produtos, assinaturas, cartões guardados, Pix, faturas e avisos.
const naoAchou = () => Object.assign(new Error("No such object"), { statusCode: 404, code: "resource_missing" });
let seq = 0;
const novoId = (prefixo) => `${prefixo}_teste${String(++seq).padStart(10, "0")}`;
const clientes = new Map();
const produtos = new Set();
const cupons = new Map(); // cupons da promoção (desconto só na 1ª cobrança)
const descontoDe = (ds) => (ds || []).reduce((t, d) => t + (cupons.get(d.coupon)?.amount_off || 0), 0);
const assinaturas = new Map();
const faturas = new Map();
const intencoes = new Map(); // PaymentIntents (cartão da assinatura e Pix)
const cartoesSalvos = new Map(); // SetupIntents
const assinaturasCriadas = [];
const assinaturasCanceladas = [];
const pixCriados = [];
const idempotencia = new Map();
let falharPix = null;
const avisosDaConta = [];
const expandir = (s, expand = []) => {
  const c = structuredClone(s);
  if ((expand || []).some((e) => e.includes("latest_invoice"))) {
    const inv = structuredClone(faturas.get(s.latest_invoice));
    if ((expand || []).some((e) => e.includes("payment_intent"))) inv.payment_intent = inv.payment_intent ? structuredClone(intencoes.get(inv.payment_intent)) : null;
    c.latest_invoice = inv;
  }
  return c;
};
const assinaturaAntiga = (id) => ({ id, status: "active", current_period_end: Math.floor((Date.now() + 31 * DIA) / 1000) });
Object.assign(stripeFalso, {
  customers: {
    async create(p) {
      const id = novoId("cus");
      clientes.set(id, { id, ...structuredClone(p) });
      return { id };
    },
    async retrieve(id) {
      if (!clientes.has(id)) throw naoAchou();
      return structuredClone(clientes.get(id));
    },
  },
  products: {
    async retrieve(id) {
      if (!produtos.has(id)) throw naoAchou();
      return { id };
    },
    async create(p) {
      produtos.add(p.id);
      return { id: p.id };
    },
  },
  coupons: {
    async retrieve(id) {
      if (!cupons.has(id)) throw naoAchou();
      return structuredClone(cupons.get(id));
    },
    async create(p) {
      if (cupons.has(p.id)) throw new Error(`Coupon already exists.`);
      cupons.set(p.id, structuredClone(p));
      return structuredClone(p);
    },
  },
  subscriptions: {
    async create(p, opcoes) {
      if (opcoes?.idempotencyKey && idempotencia.has(opcoes.idempotencyKey)) return structuredClone(idempotencia.get(opcoes.idempotencyKey));
      const id = novoId("sub");
      const carencia = !!p.trial_end;
      const valor = p.items[0].price_data.unit_amount;
      const cobrado = Math.max(0, valor - descontoDe(p.discounts));
      const piId = carencia ? null : novoId("pi");
      if (piId) intencoes.set(piId, { id: piId, client_secret: `${piId}_secret_teste`, status: "requires_payment_method", amount: cobrado });
      const invId = novoId("in");
      faturas.set(invId, { id: invId, status: carencia ? "paid" : "open", amount_paid: 0, amount_due: carencia ? 0 : cobrado, customer: p.customer, subscription: id, billing_reason: "subscription_create", payment_intent: piId });
      const s = {
        id,
        customer: p.customer,
        status: carencia ? "trialing" : "incomplete",
        metadata: structuredClone(p.metadata),
        items: { data: [{ price: { unit_amount: valor } }] },
        latest_invoice: invId,
        current_period_end: carencia ? p.trial_end : Math.floor((Date.now() + (p.items[0].price_data.recurring.interval === "year" ? 366 : 31) * DIA) / 1000),
        default_payment_method: p.default_payment_method ?? null,
      };
      assinaturas.set(id, s);
      assinaturasCriadas.push(structuredClone(p));
      const r = expandir(s, p.expand);
      if (opcoes?.idempotencyKey) idempotencia.set(opcoes.idempotencyKey, r);
      return r;
    },
    async list({ customer, status }) {
      return { data: [...assinaturas.values()].filter((s) => s.customer === customer && (!status || s.status === status)).map((s) => expandir(s, ["latest_invoice.payment_intent"])) };
    },
    async cancel(id) {
      const s = assinaturas.get(id);
      s.status = "canceled";
      assinaturasCanceladas.push(id);
      return structuredClone(s);
    },
    async retrieve(id, p) {
      if (assinaturas.has(id)) return expandir(assinaturas.get(id), p?.expand);
      return assinaturaAntiga(id);
    },
  },
  invoices: {
    async retrieve(id) {
      if (!faturas.has(id)) throw naoAchou();
      return structuredClone(faturas.get(id));
    },
  },
  setupIntents: {
    async create(p) {
      const id = novoId("seti");
      const si = { id, client_secret: `${id}_secret_teste`, status: "requires_payment_method", customer: p.customer ?? null, metadata: structuredClone(p.metadata || {}), payment_method: null };
      cartoesSalvos.set(id, si);
      return structuredClone(si);
    },
    async retrieve(id) {
      if (!cartoesSalvos.has(id)) throw naoAchou();
      return structuredClone(cartoesSalvos.get(id));
    },
    async cancel(id) {
      if (cartoesSalvos.has(id)) cartoesSalvos.get(id).status = "canceled";
      return { id, status: "canceled" };
    },
  },
  paymentIntents: {
    async create(p) {
      if (falharPix) {
        const e = typeof falharPix === "function" ? falharPix(p) : falharPix;
        if (e) throw e;
      }
      const id = novoId("pi");
      const pi = {
        id,
        status: "requires_action",
        amount: p.amount,
        metadata: structuredClone(p.metadata),
        customer: p.customer ?? null,
        next_action: { type: "pix_display_qr_code", pix_display_qr_code: { data: `00020126BR.GOV.BCB.PIX${id}6304ABCD`, image_url_png: `https://qr.stripe.com/${id}.png`, expires_at: Math.floor(Date.now() / 1000) + 3600 } },
      };
      pixCriados.push(structuredClone(p));
      intencoes.set(id, pi);
      return structuredClone(pi);
    },
    async retrieve(id) {
      if (!intencoes.has(id)) throw naoAchou();
      return structuredClone(intencoes.get(id));
    },
  },
  webhookEndpoints: {
    list() {
      return (async function* () {
        for (const w of avisosDaConta) yield structuredClone(w);
      })();
    },
    async create(p) {
      const w = { id: novoId("we"), url: p.url, status: "enabled", enabled_events: [...p.enabled_events], secret: "whsec_refeitoPeloPainel1" };
      avisosDaConta.push(w);
      return structuredClone(w);
    },
    async del(id) {
      const i = avisosDaConta.findIndex((w) => w.id === id);
      if (i >= 0) avisosDaConta.splice(i, 1);
      return { id, deleted: true };
    },
    async update(id, p) {
      const w = avisosDaConta.find((x) => x.id === id);
      if (w) Object.assign(w, p);
      return structuredClone(w);
    },
  },
});
const pagarAssinatura = (id) => {
  const s = assinaturas.get(id);
  s.status = "active";
  const inv = faturas.get(s.latest_invoice);
  Object.assign(inv, { status: "paid", amount_paid: inv.amount_due, status_transitions: { paid_at: Math.floor(Date.now() / 1000) } });
  intencoes.get(inv.payment_intent).status = "succeeded";
};
const ultima = () => criadas[criadas.length - 1];
const pagar = (id, extra = {}) => Object.assign(sessoes.get(id), { status: "complete", payment_status: "paid", customer: "cus_teste", ...extra });

const pagamento = (uid, corpo) => api("POST", "/api/v2/assinatura/stripe/pagamento", { token: fb(uid), corpo });
const conferir = (uid, sessionId) => api("POST", "/api/v2/assinatura/stripe/conferir", { token: fb(uid), corpo: { sessionId } });
const usarStripe = (pix = true) => AppConfig.updateOne({ key: "settings" }, { $set: { "billing.method": "stripe", "billing.stripePix": pix } });
const mesesDepois = (data, n) => {
  const d = new Date(data);
  d.setMonth(d.getMonth() + n);
  return d;
};
const perto = (a, b, ms = 60 * 1000) => Math.abs(new Date(a).getTime() - new Date(b).getTime()) < ms;

before(async () => {
  assert.ok(process.env.MONGODB_URI.endsWith(`/${BANCO}`));
  await mongoose.connect(process.env.MONGODB_URI);
  await mongoose.connection.dropDatabase();
  await mongoose.syncIndexes();
  definirFonteCertificados(emissor.fonte);
  definirStripeParaTeste(stripeFalso);
  await User.create(
    ["ana", "beto", "caio", "duda", "eva", "fabi", "gil", "adm"].map((uid) => ({
      uid,
      email: `${uid}@t.com`,
      name: uid,
      ...(uid === "adm" ? { role: "admin" } : {}),
    }))
  );
  await AppConfig.create({ key: "settings", pricing: { monthly: 29.9, annual: 288 }, freeTier: { maxMotors: 3 }, general: { minVersion: "2.0.0" } });
  const app = buildApp();
  servidor = await new Promise((ok) => {
    const s = app.listen(0, "127.0.0.1", () => ok(s));
  });
  base = `http://127.0.0.1:${servidor.address().port}`;
});

after(async () => {
  servidor.closeAllConnections();
  await new Promise((ok) => servidor.close(ok));
  definirFonteCertificados();
  definirStripeParaTeste();
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

// ---------------------------------------------------------------- escolha no painel

test("GET /v2/app: sem escolha vale a Google Play; o admin escolhe o Stripe e o Pix, com validação", async () => {
  const semCartao = { cartao: false, chavePublica: null };
  assert.deepEqual((await api("GET", "/api/v2/app")).json.cobranca, { meio: "google_play", pix: false, ...semCartao });

  const adm = fb("adm");
  assert.equal((await api("POST", "/api/config", { token: fb("ana"), corpo: { billing: { method: "stripe" } } })).status, 403);
  for (const ruim of [{ billing: "stripe" }, { billing: { method: "abacate" } }, { billing: { method: "" } }, { billing: { stripePix: "sim" } }]) {
    const r = await api("POST", "/api/config", { token: adm, corpo: ruim });
    assert.equal(r.status, 400, JSON.stringify(ruim));
    assert.equal(r.json.codigo, "CONFIG_INVALIDA");
  }
  assert.equal((await api("POST", "/api/config", { token: adm, corpo: { billing: { method: "stripe" } } })).status, 200);
  // O Pix começa desligado: só o admin liga, depois de liberado na conta do Stripe.
  assert.deepEqual((await api("GET", "/api/v2/app")).json.cobranca, { meio: "stripe", pix: false, ...semCartao });
  assert.equal((await api("POST", "/api/config", { token: adm, corpo: { billing: { stripePix: true } } })).status, 200);
  assert.deepEqual((await api("GET", "/api/v2/app")).json.cobranca, { meio: "stripe", pix: true, ...semCartao });
  assert.equal((await api("POST", "/api/config", { token: adm, corpo: { billing: { stripePix: false } } })).status, 200);
  assert.deepEqual((await api("GET", "/api/v2/app")).json.cobranca, { meio: "stripe", pix: false, ...semCartao });
  assert.equal((await api("POST", "/api/config", { token: adm, corpo: { billing: { method: "google_play" } } })).status, 200);
  assert.deepEqual((await api("GET", "/api/v2/app")).json.cobranca, { meio: "google_play", pix: false, ...semCartao });
});

test("GET /v2/admin/stripe: só admin; diz se há chave, o modo, os avisos e a situação da conta, sem mostrar a chave", async () => {
  assert.equal((await api("GET", "/api/v2/admin/stripe", { token: fb("ana") })).status, 403);
  esquecerContaStripe();
  const r = await api("GET", "/api/v2/admin/stripe", { token: fb("adm") });
  assert.deepEqual(r.json.data.conta, { nome: "Oficina Teste", pais: "BR", cobra: true, repassa: false, cartao: true, pix: false, pendencias: 1 });
  assert.equal(r.status, 200);
  assert.equal(r.json.data.configurado, true);
  assert.equal(r.json.data.modo, "teste");
  assert.equal(r.json.data.avisos, true);
  assert.match(r.json.data.enderecoAvisos, /\/api\/stripe\/webhook$/);
  assert.ok(!r.texto.includes("sk_test_nao_usado") && !r.texto.includes("whsec_nao_usado"));
});

// ---------------------------------------------------------------- criar o pagamento

test("pagamento: exige login; com a Google Play escolhida responde 409; valida plano e forma", async () => {
  await AppConfig.updateOne({ key: "settings" }, { $set: { "billing.method": "google_play" } });
  assert.equal((await api("POST", "/api/v2/assinatura/stripe/pagamento", { corpo: { plano: "monthly", forma: "pix" } })).status, 401);
  const play = await pagamento("ana", { plano: "monthly", forma: "cartao" });
  assert.equal(play.status, 409);
  assert.equal(play.json.codigo, "COBRANCA_PELA_PLAY");

  await usarStripe();
  for (const [corpo, codigo] of [
    [{ plano: "semanal", forma: "pix" }, "PLANO_INVALIDO"],
    [{ plano: "monthly", forma: "boleto" }, "FORMA_INVALIDA"],
    [{}, "PLANO_INVALIDO"],
  ]) {
    const r = await pagamento("ana", corpo);
    assert.equal(r.status, 400, JSON.stringify(corpo));
    assert.equal(r.json.codigo, codigo);
  }
});

test("cartão: assinatura do Stripe com o preço do servidor e o uid do token (o corpo não escolhe nada)", async () => {
  await usarStripe();
  const r = await pagamento("ana", { plano: "annual", forma: "cartao", userId: "beto", price: 1, uid: "beto" });
  // userId diferente do token: o guarda de entrada recusa antes de chegar ao Stripe
  assert.equal(r.status, 403);
  const ok = await pagamento("ana", { plano: "annual", forma: "cartao", price: 1 });
  assert.equal(ok.status, 200);
  assert.match(ok.json.data.url, /^https:\/\/checkout\.stripe\.com\//);
  const p = ultima();
  assert.equal(p.mode, "subscription");
  assert.deepEqual(p.payment_method_types, ["card"]);
  assert.equal(p.line_items[0].price_data.unit_amount, 28800);
  assert.equal(p.line_items[0].price_data.currency, "brl");
  assert.equal(p.line_items[0].price_data.recurring.interval, "year");
  assert.deepEqual(p.metadata, { userId: "ana", planType: "annual", forma: "cartao" });
  assert.equal(p.client_reference_id, "ana");
  assert.equal(p.customer_email, "ana@t.com");
  // O Stripe devolve para a página https do servidor, que abre o app.
  assert.equal(p.success_url, `${base}/pagamento/concluido?session_id={CHECKOUT_SESSION_ID}`);
  assert.equal(p.cancel_url, `${base}/pagamento/cancelado`);
  assert.equal(p.subscription_data.trial_end, undefined);
});

test("Pix: pagamento único em reais; desligado no painel responde 409; recusa do Stripe vira mensagem clara", async () => {
  await usarStripe();
  const r = await pagamento("beto", { plano: "monthly", forma: "pix" });
  assert.equal(r.status, 200);
  const p = ultima();
  assert.equal(p.mode, "payment");
  assert.deepEqual(p.payment_method_types, ["pix"]);
  assert.equal(p.line_items[0].price_data.unit_amount, 2990);
  assert.equal(p.line_items[0].price_data.recurring, undefined);
  assert.equal(p.payment_intent_data.metadata.userId, "beto");

  falharCriar = Object.assign(new Error("The payment method type `pix` is invalid."), { type: "StripeInvalidRequestError" });
  const recusa = await pagamento("beto", { plano: "monthly", forma: "pix" });
  falharCriar = null;
  assert.equal(recusa.status, 502);
  assert.equal(recusa.json.codigo, "PIX_INDISPONIVEL");

  await usarStripe(false);
  const desl = await pagamento("beto", { plano: "monthly", forma: "pix" });
  assert.equal(desl.status, 409);
  assert.equal(desl.json.codigo, "PIX_DESLIGADO");
});

// ---------------------------------------------------------------- conferir e ligar o plano

test("Pix pago: liga o plano por 1 mês, zera o teste, um recibo só; aviso + conferência não somam duas vezes", async () => {
  await usarStripe();
  await Subscription.create({ uid: "caio", status: "active", endDate: new Date(Date.now() + 5 * DIA), trial: { isTrial: true, trialEndDate: new Date(Date.now() + 5 * DIA), trialUsed: true } });
  const r = await pagamento("caio", { plano: "monthly", forma: "pix" });
  const id = r.json.data.sessionId;

  const antes = await conferir("caio", id);
  assert.equal(antes.status, 200);
  assert.deepEqual([antes.json.data.ativo, antes.json.data.pendente], [false, true]);
  assert.equal((await api("GET", "/api/v2/me", { token: fb("caio") })).json.plano.pago, false);

  assert.equal((await conferir("ana", id)).status, 403);
  assert.equal((await conferir("caio", "cs_test_naoexiste123")).status, 404);
  assert.equal((await conferir("caio", "qualquer")).status, 400);

  pagar(id);
  const agora = new Date();
  const ok = await conferir("caio", id);
  assert.equal(ok.status, 200);
  assert.equal(ok.json.data.ativo, true);
  // o mesmo pagamento chega de novo pelo aviso do Stripe e por outra conferência
  await processStripeWebhook({ id: "evt_1", type: "checkout.session.completed", data: { object: structuredClone(sessoes.get(id)) } });
  await processStripeWebhook({ id: "evt_2", type: "checkout.session.async_payment_succeeded", data: { object: structuredClone(sessoes.get(id)) } });
  await conferir("caio", id);

  const sub = await Subscription.findOne({ uid: "caio" }).lean();
  assert.equal(sub.status, "active");
  assert.equal(sub.provider, "stripe");
  assert.equal(sub.plan, "monthly");
  assert.equal(sub.trial.isTrial, false);
  assert.ok(perto(sub.endDate, mesesDepois(agora, 1)), `fim ${sub.endDate}`);
  assert.deepEqual(sub.stripePix.sessoes, [id]);
  const recibos = await PaymentReceipt.find({ uid: "caio" }).lean();
  assert.equal(recibos.length, 1);
  assert.deepEqual([recibos[0].amount, recibos[0].provider, recibos[0].paymentMethod, recibos[0].stripeSessionId], [2990, "stripe", "pix", id]);
  assert.equal((await api("GET", "/api/v2/me", { token: fb("caio") })).json.plano.pago, true);
  // Pix não é cobrança que continua: excluir a conta não precisa avisar de assinatura ativa
  assert.deepEqual(await assinaturasAtivasDoUsuario("caio"), { play: false, stripe: false });
});

test("Pix antes de vencer soma a partir do fim atual (1 ano depois de 1 mês = 13 meses)", async () => {
  const fimAntes = (await Subscription.findOne({ uid: "caio" }).lean()).endDate;
  const r = await pagamento("caio", { plano: "annual", forma: "pix" });
  assert.equal(r.status, 200);
  assert.equal(ultima().line_items[0].price_data.unit_amount, 28800);
  pagar(r.json.data.sessionId);
  assert.equal((await conferir("caio", r.json.data.sessionId)).json.data.ativo, true);
  const sub = await Subscription.findOne({ uid: "caio" }).lean();
  const esperado = new Date(fimAntes);
  esperado.setFullYear(esperado.getFullYear() + 1);
  assert.ok(perto(sub.endDate, esperado), `fim ${sub.endDate}`);
  assert.equal(sub.plan, "annual");
  assert.equal(sub.stripePix.sessoes.length, 2);
});

test("Pix pago depois (assíncrono): a sessão concluída sem pagamento não liga; o aviso do pagamento liga", async () => {
  await usarStripe();
  const r = await pagamento("duda", { plano: "monthly", forma: "pix" });
  const id = r.json.data.sessionId;
  Object.assign(sessoes.get(id), { status: "complete", payment_status: "unpaid" });
  await processStripeWebhook({ id: "evt_3", type: "checkout.session.completed", data: { object: structuredClone(sessoes.get(id)) } });
  assert.equal(await Subscription.findOne({ uid: "duda" }).lean(), null);
  pagar(id);
  await processStripeWebhook({ id: "evt_4", type: "checkout.session.async_payment_succeeded", data: { object: structuredClone(sessoes.get(id)) } });
  const sub = await Subscription.findOne({ uid: "duda" }).lean();
  assert.equal(sub.status, "active");
  assert.ok(perto(sub.endDate, mesesDepois(new Date(), 1)));
});

test("cartão pago: liga com o id da assinatura, recibo do 1º pagamento e da renovação; depois não aceita outro pagamento", async () => {
  await usarStripe();
  const r = await pagamento("eva", { plano: "monthly", forma: "cartao" });
  const id = r.json.data.sessionId;
  pagar(id, { subscription: "sub_eva" });
  await processStripeWebhook({ id: "evt_5", type: "checkout.session.completed", data: { object: structuredClone(sessoes.get(id)) } });
  assert.equal((await conferir("eva", id)).json.data.ativo, true);
  const sub = await Subscription.findOne({ uid: "eva" }).lean();
  assert.deepEqual([sub.status, sub.provider, sub.stripeSubscriptionId, sub.plan], ["active", "stripe", "sub_eva", "monthly"]);
  assert.equal(await PaymentReceipt.countDocuments({ uid: "eva" }), 1);
  assert.deepEqual(await assinaturasAtivasDoUsuario("eva"), { play: false, stripe: true });

  const renov = { id: "in_eva_2", customer: "cus_teste", subscription: "sub_eva", billing_reason: "subscription_cycle", amount_paid: 2990, status_transitions: { paid_at: Math.floor(Date.now() / 1000) } };
  await processStripeWebhook({ id: "evt_6", type: "invoice.payment_succeeded", data: { object: renov } });
  await processStripeWebhook({ id: "evt_6b", type: "invoice.payment_succeeded", data: { object: renov } });
  assert.equal(await PaymentReceipt.countDocuments({ uid: "eva" }), 2);

  for (const forma of ["cartao", "pix"]) {
    const de = await pagamento("eva", { plano: "annual", forma });
    assert.equal(de.status, 409);
    assert.equal(de.json.codigo, "JA_ASSINA_CARTAO");
  }
});

test("quem assina pela Google Play não paga de novo pelo Stripe", async () => {
  await usarStripe();
  await Subscription.create({ uid: "fabi", status: "active", provider: "google_play", endDate: new Date(Date.now() + 20 * DIA), googlePlay: { purchaseToken: "tok-fabi", state: "SUBSCRIPTION_STATE_ACTIVE" } });
  const r = await pagamento("fabi", { plano: "monthly", forma: "pix" });
  assert.equal(r.status, 409);
  assert.equal(r.json.codigo, "JA_ASSINA_PLAY");
});

test("cartão com dias de Pix sobrando: o cartão só cobra quando eles acabarem e os dias não se perdem", async () => {
  await usarStripe();
  const fimPix = (await Subscription.findOne({ uid: "caio" }).lean()).endDate;
  const r = await pagamento("caio", { plano: "monthly", forma: "cartao" });
  assert.equal(r.status, 200);
  assert.equal(ultima().subscription_data.trial_end, Math.floor(new Date(fimPix).getTime() / 1000));
  pagar(r.json.data.sessionId, { subscription: "sub_caio", payment_status: "no_payment_required" });
  sessoes.get(r.json.data.sessionId).amount_total = 0;
  assert.equal((await conferir("caio", r.json.data.sessionId)).json.data.ativo, true);
  const sub = await Subscription.findOne({ uid: "caio" }).lean();
  assert.equal(sub.stripeSubscriptionId, "sub_caio");
  assert.ok(perto(sub.endDate, fimPix), `fim ${sub.endDate}`);
  // cobrança grátis (período de teste do cartão) não gera recibo
  assert.equal(await PaymentReceipt.countDocuments({ stripeSessionId: r.json.data.sessionId }), 0);
});

test("aviso de um cartão antigo não derruba o plano pago por Pix", async () => {
  await usarStripe();
  // gil assinava no cartão, a cobrança falhou (vencido) e ele pagou por Pix
  await Subscription.create({ uid: "gil", status: "expired", provider: "stripe", plan: "monthly", stripeSubscriptionId: "sub_gil_velha", stripeCustomerId: "cus_gil", endDate: new Date(Date.now() - DIA) });
  const r = await pagamento("gil", { plano: "monthly", forma: "pix" });
  pagar(r.json.data.sessionId, { customer: "cus_gil" });
  assert.equal((await conferir("gil", r.json.data.sessionId)).json.data.ativo, true);
  let sub = await Subscription.findOne({ uid: "gil" }).lean();
  assert.equal(sub.stripeSubscriptionId, undefined);
  const fim = sub.endDate;

  await processStripeWebhook({ id: "evt_7", type: "invoice.payment_failed", data: { object: { id: "in_gil", customer: "cus_gil", subscription: "sub_gil_velha" } } });
  await processStripeWebhook({
    id: "evt_8",
    type: "customer.subscription.updated",
    data: { object: { id: "sub_gil_velha", customer: "cus_gil", status: "past_due", metadata: { userId: "gil", planType: "monthly" } } },
  });
  await processStripeWebhook({ id: "evt_9", type: "customer.subscription.deleted", data: { object: { id: "sub_gil_velha", customer: "cus_gil", metadata: { userId: "gil" } } } });
  sub = await Subscription.findOne({ uid: "gil" }).lean();
  assert.equal(sub.status, "active");
  assert.ok(perto(sub.endDate, fim));
});

test("rota antiga /stripe/confirm-session com pagamento novo: só o dono, e o Pix não soma de novo", async () => {
  await usarStripe();
  const r = await pagamento("duda", { plano: "monthly", forma: "pix" });
  const id = r.json.data.sessionId;
  pagar(id);
  assert.equal((await api("POST", "/api/stripe/confirm-session", { token: fb("ana"), corpo: { sessionId: id } })).status, 403);
  assert.equal((await api("POST", "/api/stripe/confirm-session", { corpo: { sessionId: id } })).status, 403);
  const ok = await api("POST", "/api/stripe/confirm-session", { token: fb("duda"), corpo: { sessionId: id } });
  assert.equal(ok.status, 200);
  const fim = (await Subscription.findOne({ uid: "duda" }).lean()).endDate;
  await api("POST", "/api/stripe/confirm-session", { token: fb("duda"), corpo: { sessionId: id } });
  await conferir("duda", id);
  assert.ok(perto((await Subscription.findOne({ uid: "duda" }).lean()).endDate, fim, 1000));
});

test("/v2/me diz como o plano foi pago: pix, cartão, Google Play", async () => {
  const pagoCom = async (uid) => (await api("GET", "/api/v2/me", { token: fb(uid) })).json.plano.pagoCom;
  assert.equal(await pagoCom("duda"), "pix");
  assert.equal(await pagoCom("eva"), "cartao");
  assert.equal(await pagoCom("fabi"), "google_play");
  assert.equal(await pagoCom("ana"), undefined); // sem plano pago
});

// ---------------------------------------------------------------- volta do Stripe para o app

test("volta do pagamento: página https abre o app com o id da sessão; id fora do formato não passa", async () => {
  const ok = await fetch(`${base}/pagamento/concluido?session_id=cs_live_abcDEF123456`);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("cache-control"), "no-store");
  const csp = ok.headers.get("content-security-policy");
  const nonce = /script-src 'nonce-([^']+)'/.exec(csp)?.[1];
  assert.ok(nonce, csp);
  const html = await ok.text();
  assert.ok(html.includes(`<script nonce="${nonce}">`));
  assert.ok(html.includes('href="onzemotores://payment-success?session_id=cs_live_abcDEF123456"'));
  assert.ok(html.includes('location.replace("onzemotores://payment-success?session_id=cs_live_abcDEF123456")'));
  assert.ok(html.includes("noindex"));

  const ruim = await (await fetch(`${base}/pagamento/concluido?session_id=${encodeURIComponent('cs_live_x"><script>alert(1)</script>')}`)).text();
  assert.ok(!ruim.includes("alert(1)"));
  assert.ok(ruim.includes('href="onzemotores://payment-success"'));

  const cancelou = await (await fetch(`${base}/pagamento/cancelado?session_id=cs_live_abcDEF123456`)).text();
  assert.ok(cancelou.includes('href="onzemotores://payment-cancel"'));
  assert.ok(cancelou.includes("nada foi cobrado"));
});

test("endereço público: https fora da máquina local; PUBLIC_URL manda quando existe", () => {
  const pedido = (host, protocol = "http") => ({ protocol, get: (h) => (h === "host" ? host : undefined) });
  const antes = process.env.PUBLIC_URL;
  try {
    delete process.env.PUBLIC_URL;
    assert.equal(urlPublica(pedido("api.onzemotores.com.br")), "https://api.onzemotores.com.br");
    assert.equal(urlPublica(pedido("127.0.0.1:4882")), "http://127.0.0.1:4882");
    assert.equal(urlPublica(pedido("localhost:4882")), "http://localhost:4882");
    process.env.PUBLIC_URL = "https://outro.exemplo.com/";
    assert.equal(urlPublica(pedido("api.onzemotores.com.br")), "https://outro.exemplo.com");
  } finally {
    if (antes === undefined) delete process.env.PUBLIC_URL;
    else process.env.PUBLIC_URL = antes;
  }
});

// ---------------------------------------------------------------- pagamento dentro do app (sem a página do Stripe)

const PK = "pk_test_ChaveDoAppTeste1234";
const cartao = (uid, corpo) => api("POST", "/api/v2/assinatura/stripe/cartao", { token: fb(uid), corpo });
const pix = (uid, corpo) => api("POST", "/api/v2/assinatura/stripe/pix", { token: fb(uid), corpo });
const conferirId = (uid, id) => api("POST", "/api/v2/assinatura/stripe/conferir", { token: fb(uid), corpo: { id } });
const aviso = (type, object) => processStripeWebhook({ type, data: { object } });
const novosUsuarios = (...uids) => User.create(uids.map((uid) => ({ uid, email: `${uid}@t.com`, name: uid })));

const comPublicavel = async (valor, fn) => {
  const antes = process.env.STRIPE_PUBLISHABLE_KEY;
  if (valor) process.env.STRIPE_PUBLISHABLE_KEY = valor;
  else delete process.env.STRIPE_PUBLISHABLE_KEY;
  try {
    return await fn();
  } finally {
    if (antes === undefined) delete process.env.STRIPE_PUBLISHABLE_KEY;
    else process.env.STRIPE_PUBLISHABLE_KEY = antes;
  }
};

test("chaves só no .env: nenhuma rota recebe chave, nada no banco; a publicável do .env vai para o app; o painel completa o aviso sem trocar o segredo", async () => {
  const adm = fb("adm");
  // Não existe mais rota que receba chave pelo painel.
  assert.equal((await api("POST", "/api/v2/admin/stripe/chave", { token: adm, corpo: { chave: "sk_test_abcdefghijklmnop" } })).status, 404);

  await comPublicavel(PK, async () => {
    await usarStripe(true);
    assert.deepEqual((await api("GET", "/api/v2/app")).json.cobranca, { meio: "stripe", pix: true, cartao: true, chavePublica: PK });
    const st = await api("GET", "/api/v2/admin/stripe", { token: adm });
    assert.deepEqual(st.json.data.chavePublica, { colocada: true, modo: "teste", final: "1234" });
    assert.equal(st.json.data.origem, "servidor");
    assert.equal(st.json.data.avisoDoPainel, undefined);
  });

  // Sem aviso deste servidor na conta: o painel manda rodar o script (só ele cria aviso e grava o segredo no .env).
  avisosDaConta.length = 0;
  esquecerAvisoStripe();
  const sem = await api("POST", "/api/v2/admin/stripe/aviso", { token: adm });
  assert.equal(sem.status, 409);
  assert.equal(sem.json.codigo, "AVISO_NAO_EXISTE");

  // Aviso antigo, sem os eventos novos: o painel completa os eventos no MESMO aviso (o segredo dele não muda).
  avisosDaConta.push({ id: "we_velho", url: `${base}/api/stripe/webhook`, status: "enabled", enabled_events: ["checkout.session.completed"] });
  avisosDaConta.push({ id: "we_outro", url: "https://outro.exemplo.com/api/stripe/webhook", status: "enabled", enabled_events: ["checkout.session.completed"] });
  esquecerAvisoStripe();
  const antes = await api("GET", "/api/v2/admin/stripe", { token: adm });
  assert.equal(antes.json.data.aviso.existe, true);
  assert.ok(antes.json.data.aviso.faltam.includes("payment_intent.succeeded"));
  assert.equal((await api("POST", "/api/v2/admin/stripe/aviso", { token: fb("ana") })).status, 403);
  const ok = await api("POST", "/api/v2/admin/stripe/aviso", { token: adm });
  assert.equal(ok.status, 200, ok.texto);
  assert.deepEqual(ok.json.data.aviso, { existe: true, ligado: true, faltam: [] });
  assert.deepEqual(avisosDaConta.map((w) => w.id), ["we_velho", "we_outro"], "não cria nem apaga aviso");
  assert.deepEqual(avisosDaConta[0].enabled_events, EVENTOS_AVISO);
  assert.deepEqual(avisosDaConta[1].enabled_events, ["checkout.session.completed"], "aviso de outro endereço fica como está");
  assert.ok(!ok.texto.includes("whsec_") && !ok.texto.includes("sk_test_"));

  // Painel aberto por outro endereço do servidor (www): acha o aviso que o script criou no api., sem dizer que falta.
  avisosDaConta.length = 0;
  avisosDaConta.push({ id: "we_api", url: "https://api.onzemotores.com.br/api/stripe/webhook", status: "enabled", enabled_events: [...EVENTOS_AVISO] });
  esquecerAvisoStripe();
  const peloWww = await api("GET", "/api/v2/admin/stripe", { token: adm });
  assert.deepEqual(peloWww.json.data.aviso, { existe: true, ligado: true, faltam: [] });
  assert.equal(peloWww.json.data.enderecoAvisos, "https://api.onzemotores.com.br/api/stripe/webhook");

  // Nada de chave no banco.
  assert.equal(await mongoose.connection.db.listCollections({ name: "cofre" }).hasNext(), false);
  // O script do servidor assina os mesmos eventos que o código trata.
  const script = fs.readFileSync(new URL("../scripts/ligar-stripe.mjs", import.meta.url), "utf8");
  assert.ok(script.includes('import { EVENTOS_AVISO, VERSAO_API_STRIPE } from "../src/config/stripe.js"'));
  assert.match(script, /STRIPE_PUBLISHABLE_KEY/);
  avisosDaConta.length = 0;
  esquecerAvisoStripe();
});

test("cartão dentro do app: assinatura esperando o cartão; tentativa não paga não derruba o teste; pago liga com recibo", async () => {
  process.env.STRIPE_PUBLISHABLE_KEY = PK;
  try {
    await usarStripe(false);
    await novosUsuarios("hugo");
    const fimTeste = new Date(Date.now() + 5 * DIA);
    await Subscription.create({ uid: "hugo", status: "free", trial: { isTrial: true, trialStartDate: new Date(), trialEndDate: fimTeste } });

    assert.equal((await cartao("hugo", { plano: "monthly", uid: "outro" })).json.codigo, "UID_DIFERENTE_DO_TOKEN");
    const r = await cartao("hugo", { plano: "monthly", preco: 1 });
    assert.equal(r.status, 200, r.texto);
    const d = r.json.data;
    assert.equal(d.etapa, "pagar");
    assert.match(d.assinaturaId, /^sub_/);
    assert.match(d.id, /^pi_/);
    assert.match(d.clientSecret, /_secret_/);
    assert.equal(d.chavePublica, PK);
    assert.equal(d.valor, 29.9);
    assert.equal(d.primeiraCobrancaEm, null);
    const p = assinaturasCriadas.at(-1);
    assert.equal(p.payment_behavior, "default_incomplete");
    assert.deepEqual(p.payment_settings.payment_method_types, ["card"]);
    assert.equal(p.items[0].price_data.unit_amount, 2990);
    assert.equal(p.items[0].price_data.recurring.interval, "month");
    assert.deepEqual(p.metadata, { userId: "hugo", planType: "monthly", origem: "app" });
    assert.equal(clientes.get(p.customer).metadata.userId, "hugo");
    assert.equal((await Subscription.findOne({ uid: "hugo" }).lean()).stripeCustomerId, p.customer);

    // Sem pagar: nada liga; o aviso da assinatura incompleta não mexe no plano.
    assert.deepEqual((await conferirId("hugo", d.assinaturaId)).json.data, { ativo: false, pendente: false, forma: "cartao" });
    await aviso("customer.subscription.created", expandir(assinaturas.get(d.assinaturaId)));
    assert.equal((await Subscription.findOne({ uid: "hugo" }).lean()).status, "free");

    // Abriu de novo com o mesmo plano: reaproveita. Trocou para o anual: a mensal sem pagar é cancelada.
    assert.equal((await cartao("hugo", { plano: "monthly" })).json.data.assinaturaId, d.assinaturaId);
    const anual = (await cartao("hugo", { plano: "annual" })).json.data;
    assert.notEqual(anual.assinaturaId, d.assinaturaId);
    assert.ok(assinaturasCanceladas.includes(d.assinaturaId));
    // Os avisos do cancelamento e do cartão recusado na 1ª cobrança não tiram o teste.
    await aviso("customer.subscription.deleted", structuredClone(assinaturas.get(d.assinaturaId)));
    await aviso("invoice.payment_failed", { ...structuredClone(faturas.get(assinaturas.get(anual.assinaturaId).latest_invoice)) });
    const ainda = await Subscription.findOne({ uid: "hugo" }).lean();
    assert.equal(ainda.status, "free");
    assert.equal(ainda.trial.isTrial, true);

    // Outra conta não confere a assinatura do hugo.
    assert.equal((await conferirId("ana", anual.assinaturaId)).status, 403);

    // Cartão passou: liga o anual com o id da assinatura e o recibo da 1ª fatura, uma vez só.
    pagarAssinatura(anual.assinaturaId);
    const pago = await conferirId("hugo", anual.assinaturaId);
    assert.equal(pago.json.data.ativo, true);
    let sub = await Subscription.findOne({ uid: "hugo" }).lean();
    assert.equal(sub.status, "active");
    assert.equal(sub.plan, "annual");
    assert.equal(sub.provider, "stripe");
    assert.equal(sub.stripeSubscriptionId, anual.assinaturaId);
    assert.ok(perto(sub.endDate, mesesDepois(new Date(), 12), 3 * DIA));
    await aviso("customer.subscription.updated", expandir(assinaturas.get(anual.assinaturaId)));
    await aviso("invoice.payment_succeeded", structuredClone(faturas.get(assinaturas.get(anual.assinaturaId).latest_invoice)));
    await conferirId("hugo", anual.assinaturaId);
    const recibos = await PaymentReceipt.find({ uid: "hugo" }).lean();
    assert.equal(recibos.length, 1);
    assert.equal(recibos[0].amount, 28800);
    assert.equal(recibos[0].paymentMethod, "card");
    sub = await Subscription.findOne({ uid: "hugo" }).lean();
    assert.equal(sub.status, "active");

    // Já assina no cartão: não cria outra.
    assert.equal((await cartao("hugo", { plano: "monthly" })).json.codigo, "JA_ASSINA_CARTAO");
  } finally {
    delete process.env.STRIPE_PUBLISHABLE_KEY;
  }
});

test("cartão dentro do app com dias pagos: guarda o cartão agora e a 1ª cobrança é quando os dias acabam", async () => {
  process.env.STRIPE_PUBLISHABLE_KEY = PK;
  try {
    await usarStripe(true);
    await novosUsuarios("iara");
    const fimPix = new Date(Date.now() + 20 * DIA);
    await Subscription.create({ uid: "iara", status: "active", plan: "monthly", provider: "stripe", startDate: new Date(), endDate: fimPix, stripePix: { sessoes: ["pi_antigo"], ultimoPagamento: new Date() } });

    const d = (await cartao("iara", { plano: "monthly" })).json.data;
    assert.equal(d.etapa, "salvar_cartao");
    assert.match(d.id, /^seti_/);
    assert.equal(d.assinaturaId, null);
    assert.ok(perto(d.primeiraCobrancaEm, fimPix, 2000));
    assert.deepEqual((await conferirId("iara", d.id)).json.data, { ativo: false, pendente: false, forma: "cartao" });

    // O app confirmou o cartão: a assinatura nasce com o cartão e a cobrança na data do fim dos dias pagos.
    Object.assign(cartoesSalvos.get(d.id), { status: "succeeded", payment_method: "pm_teste_visa" });
    const criadasAntes = assinaturasCriadas.length;
    const ok = await conferirId("iara", d.id);
    assert.equal(ok.json.data.ativo, true, ok.texto);
    const p = assinaturasCriadas.at(-1);
    assert.equal(assinaturasCriadas.length, criadasAntes + 1);
    assert.equal(p.default_payment_method, "pm_teste_visa");
    assert.equal(p.trial_end, Math.floor(fimPix.getTime() / 1000));
    assert.equal(p.metadata.cartaoSalvo, d.id);
    const sub = await Subscription.findOne({ uid: "iara" }).lean();
    assert.ok(sub.stripeSubscriptionId);
    assert.equal(sub.status, "active");
    assert.ok(perto(sub.endDate, fimPix, 2000), "vale até o fim dos dias pagos, sem ganhar um mês de graça");
    assert.equal(await PaymentReceipt.countDocuments({ uid: "iara" }), 0, "nada foi cobrado ainda");

    // Conferir de novo e o aviso do Stripe não criam outra assinatura.
    await conferirId("iara", d.id);
    await aviso("setup_intent.succeeded", structuredClone(cartoesSalvos.get(d.id)));
    assert.equal(assinaturasCriadas.length, criadasAntes + 1);
  } finally {
    delete process.env.STRIPE_PUBLISHABLE_KEY;
  }
});

test("Pix dentro do app: QR Code e copia e cola; CPF só se o Stripe pedir; pago soma 1 mês uma vez só; expira", async () => {
  await usarStripe(true);
  await novosUsuarios("joao");
  const r = await pix("joao", { plano: "monthly", valor: 1 });
  assert.equal(r.status, 200, r.texto);
  const d = r.json.data;
  assert.match(d.id, /^pi_/);
  assert.match(d.copiaECola, /BR\.GOV\.BCB\.PIX/);
  assert.match(d.qrCodeUrl, /^https:\/\/qr\.stripe\.com\//);
  assert.ok(perto(d.expiraEm, new Date(Date.now() + 3600 * 1000), 5000));
  assert.equal(d.valor, 29.9);
  const p = pixCriados.at(-1);
  assert.deepEqual(p.payment_method_types, ["pix"]);
  assert.equal(p.confirm, true);
  assert.equal(p.amount, 2990);
  assert.equal(p.payment_method_options.pix.expires_after_seconds, 3600);
  assert.deepEqual(p.metadata, { userId: "joao", planType: "monthly", forma: "pix", origem: "app" });
  assert.equal(p.payment_method_data.billing_details.tax_id, undefined);

  // O Stripe pede o CPF: o app mostra o campo; CPF errado nem vai ao Stripe; o certo vai.
  falharPix = (q) => (q.payment_method_data.billing_details.tax_id ? null : Object.assign(new Error("Missing required param: payment_method_data[billing_details][tax_id]."), { type: "StripeInvalidRequestError", param: "payment_method_data[billing_details][tax_id]" }));
  try {
    assert.equal((await pix("joao", { plano: "monthly" })).json.codigo, "PIX_PEDE_CPF");
    assert.equal((await pix("joao", { plano: "monthly", cpf: "123.456.789-00" })).json.codigo, "CPF_INVALIDO");
    const comCpf = await pix("joao", { plano: "monthly", cpf: "529.982.247-25" });
    assert.equal(comCpf.status, 200, comCpf.texto);
    assert.equal(pixCriados.at(-1).payment_method_data.billing_details.tax_id, "52998224725");
    // Conta que não conhece o CPF no pagamento: tenta de novo sem ele.
    falharPix = (q) => (q.payment_method_data.billing_details.tax_id ? Object.assign(new Error("Received unknown parameter: payment_method_data[billing_details][tax_id]"), { type: "StripeInvalidRequestError" }) : null);
    assert.equal((await pix("joao", { plano: "monthly", cpf: "52998224725" })).status, 200);
    assert.equal(pixCriados.at(-1).payment_method_data.billing_details.tax_id, undefined);
  } finally {
    falharPix = null;
  }

  // Gerado e não pago: pendente. Outra conta não confere.
  assert.deepEqual((await conferirId("joao", d.id)).json.data, { ativo: false, pendente: true, expirado: false, forma: "pix" });
  assert.equal((await conferirId("ana", d.id)).status, 403);

  // Pago: o aviso do Stripe liga 1 mês; a conferência do app e um 2º aviso não somam de novo.
  Object.assign(intencoes.get(d.id), { status: "succeeded", amount_received: 2990, next_action: null });
  await aviso("payment_intent.succeeded", structuredClone(intencoes.get(d.id)));
  let sub = await Subscription.findOne({ uid: "joao" }).lean();
  assert.equal(sub.status, "active");
  assert.equal(sub.plan, "monthly");
  assert.ok(perto(sub.endDate, mesesDepois(new Date(), 1)));
  const fim = sub.endDate;
  const c = await conferirId("joao", d.id);
  assert.equal(c.json.data.ativo, true);
  await aviso("payment_intent.succeeded", structuredClone(intencoes.get(d.id)));
  sub = await Subscription.findOne({ uid: "joao" }).lean();
  assert.equal(new Date(sub.endDate).getTime(), new Date(fim).getTime());
  const recibos = await PaymentReceipt.find({ uid: "joao" }).lean();
  assert.equal(recibos.length, 1);
  assert.equal(recibos[0].paymentMethod, "pix");
  assert.equal(recibos[0].amount, 2990);

  // O cartão da assinatura também gera "payment_intent.succeeded": não é Pix, não soma nada.
  await aviso("payment_intent.succeeded", { id: "pi_doCartao12345", status: "succeeded", metadata: {} });
  assert.equal(new Date((await Subscription.findOne({ uid: "joao" }).lean()).endDate).getTime(), new Date(fim).getTime());

  // Código vencido: expirado.
  const outro = (await pix("joao", { plano: "monthly" })).json.data;
  intencoes.get(outro.id).next_action.pix_display_qr_code.expires_at = Math.floor(Date.now() / 1000) - 10;
  assert.deepEqual((await conferirId("joao", outro.id)).json.data, { ativo: false, pendente: false, expirado: true, forma: "pix" });

  // Pix desligado no painel: 409.
  await usarStripe(false);
  assert.equal((await pix("joao", { plano: "monthly" })).json.codigo, "PIX_DESLIGADO");
});

test("cartão dentro do app sem a chave publicável: o app não mostra o cartão e o servidor responde claro", async () => {
  await usarStripe(true);
  await novosUsuarios("kaka");
  assert.deepEqual((await api("GET", "/api/v2/app")).json.cobranca, { meio: "stripe", pix: true, cartao: false, chavePublica: null });
  const r = await cartao("kaka", { plano: "monthly" });
  assert.equal(r.status, 503);
  assert.equal(r.json.codigo, "CARTAO_INDISPONIVEL");
  assert.equal((await conferirId("kaka", "qualquer-coisa")).json.codigo, "SESSAO_INVALIDA");
});

// ---------------------------------------------------------------- cancelar no app e devolver pelo painel

const reembolsos = [];
stripeFalso.refunds = {
  async create(p, opcoes) {
    if (opcoes?.idempotencyKey) {
      const ja = reembolsos.find((r) => r.chave === opcoes.idempotencyKey);
      if (ja) return { id: ja.id, status: ja.status };
    }
    const alvo = p.payment_intent || p.charge;
    if (reembolsos.some((r) => (r.p.payment_intent || r.p.charge) === alvo)) {
      throw Object.assign(new Error("Charge has already been refunded."), { type: "StripeInvalidRequestError", code: "charge_already_refunded" });
    }
    const id = novoId("re");
    const status = String(alvo).startsWith("pi_") && intencoes.get(alvo)?.metadata?.forma === "pix" ? "pending" : "succeeded";
    reembolsos.push({ id, status, p: structuredClone(p), chave: opcoes?.idempotencyKey });
    return { id, status };
  },
};
const cancelarApp = (uid, corpo) => api("POST", "/api/v2/assinatura/cancelar", { token: fb(uid), corpo });
const devolver = (uid, reciboId, quem = "adm") => api("POST", `/api/v2/admin/painel/usuarios/${uid}/devolver`, { token: fb(quem), corpo: { reciboId } });
const detalhe = (uid) => api("GET", `/api/v2/admin/painel/usuarios/${uid}`, { token: fb("adm") });

/** Conta com o cartão do app pago (assinatura ativa, recibo da 1ª fatura). */
async function comCartaoPago(uid, plano = "monthly") {
  const d = (await cartao(uid, { plano })).json.data;
  pagarAssinatura(d.assinaturaId);
  assert.equal((await conferirId(uid, d.assinaturaId)).json.data.ativo, true);
  return d.assinaturaId;
}

/** Conta com um Pix do app pago (1 mês, recibo do Pix). */
async function comPixPago(uid) {
  const d = (await pix(uid, { plano: "monthly" })).json.data;
  Object.assign(intencoes.get(d.id), { status: "succeeded", amount_received: 2990, next_action: null });
  await aviso("payment_intent.succeeded", structuredClone(intencoes.get(d.id)));
  return d.id;
}

test("cancelar no app: o cartão para de cobrar e vale até o fim do que pagou; Pix também; Google Play e sem plano não", async () => {
  process.env.STRIPE_PUBLISHABLE_KEY = PK;
  try {
    await usarStripe(true);
    await novosUsuarios("lia", "mel", "nina", "otto");

    // Cartão: a assinatura do Stripe acaba agora; o plano continua até o fim do mês pago.
    const assinaturaId = await comCartaoPago("lia");
    const fim = (await Subscription.findOne({ uid: "lia" }).lean()).endDate;
    assert.equal((await cancelarApp("lia", { motivo: "Ficou caro", detalhe: "  muito caro  ", uid: "outro" })).json.codigo, "UID_DIFERENTE_DO_TOKEN");
    const r = await cancelarApp("lia", { motivo: "Ficou caro", detalhe: "  muito caro  " });
    assert.equal(r.status, 200, r.texto);
    assert.equal(new Date(r.json.data.ate).getTime(), new Date(fim).getTime());
    assert.ok(assinaturasCanceladas.includes(assinaturaId));
    let sub = await Subscription.findOne({ uid: "lia" }).lean();
    assert.equal(sub.status, "canceled");
    assert.equal(new Date(sub.endDate).getTime(), new Date(fim).getTime(), "os dias pagos não se perdem");
    assert.deepEqual({ por: sub.cancelamento.por, motivo: sub.cancelamento.motivo, detalhe: sub.cancelamento.detalhe }, { por: "usuario", motivo: "Ficou caro", detalhe: "muito caro" });
    let me = (await api("GET", "/api/v2/me", { token: fb("lia") })).json;
    assert.equal(me.plano.situacao, "cancelado");
    assert.equal(me.plano.pago, true);
    // O aviso do Stripe do cancelamento não tira os dias pagos; cancelar de novo não dá erro.
    await aviso("customer.subscription.deleted", structuredClone(assinaturas.get(assinaturaId)));
    sub = await Subscription.findOne({ uid: "lia" }).lean();
    assert.equal(new Date(sub.endDate).getTime(), new Date(fim).getTime());
    assert.equal((await cancelarApp("lia")).json.data.jaCancelada, true);
    // Passou o fim: volta ao gratuito sozinho.
    await Subscription.updateOne({ uid: "lia" }, { $set: { endDate: new Date(Date.now() - 1000) } });
    me = (await api("GET", "/api/v2/me", { token: fb("lia") })).json;
    assert.equal(me.plano.pago, false);

    // Pix: não há cobrança para parar; marca como cancelado e vale até o fim.
    await comPixPago("mel");
    const fimPix = (await Subscription.findOne({ uid: "mel" }).lean()).endDate;
    const c = await cancelarApp("mel");
    assert.equal(c.status, 200, c.texto);
    sub = await Subscription.findOne({ uid: "mel" }).lean();
    assert.equal(sub.status, "canceled");
    assert.equal(new Date(sub.endDate).getTime(), new Date(fimPix).getTime());
    assert.equal((await api("GET", "/api/v2/me", { token: fb("mel") })).json.plano.situacao, "cancelado");

    // Google Play: só a Google cancela. Sem plano pago: nada para cancelar.
    await Subscription.create({ uid: "nina", status: "active", plan: "monthly", provider: "google_play", endDate: new Date(Date.now() + 20 * DIA), googlePlay: { purchaseToken: "tok-nina" } });
    assert.equal((await cancelarApp("nina")).json.codigo, "CANCELAR_NA_PLAY");
    assert.equal((await cancelarApp("otto")).json.codigo, "SEM_ASSINATURA");
    assert.equal((await api("POST", "/api/v2/assinatura/cancelar", { corpo: {} })).status, 401);
  } finally {
    delete process.env.STRIPE_PUBLISHABLE_KEY;
  }
});

test("devolver pelo painel: só admin; Pix e cartão voltam pelo mesmo meio; a conta volta ao gratuito na hora; uma vez só", async () => {
  process.env.STRIPE_PUBLISHABLE_KEY = PK;
  try {
    await usarStripe(true);
    await novosUsuarios("pia", "rui", "sol");

    // Pix: o painel mostra o pagamento e deixa devolver.
    const piId = await comPixPago("pia");
    let d = (await detalhe("pia")).json.data;
    assert.equal(d.pagamentos.length, 1);
    assert.deepEqual({ valor: d.pagamentos[0].valor, forma: d.pagamentos[0].forma, podeDevolver: d.pagamentos[0].podeDevolver, devolucao: d.pagamentos[0].devolucao }, { valor: "R$ 29,90", forma: "pix", podeDevolver: true, devolucao: null });
    const reciboId = d.pagamentos[0].id;
    assert.equal((await devolver("pia", reciboId, "pia")).status, 403, "só admin devolve");
    assert.equal((await devolver("pia", "nao-e-id")).json.codigo, "RECIBO_INVALIDO");
    assert.equal((await devolver("rui", reciboId)).json.codigo, "RECIBO_NAO_ENCONTRADO", "o recibo é de outra conta");
    const r = await devolver("pia", reciboId);
    assert.equal(r.status, 200, r.texto);
    assert.deepEqual(r.json.data, { valor: "R$ 29,90", status: "pending", cartaoAindaAtivo: false });
    assert.equal(reembolsos.at(-1).p.payment_intent, piId);
    assert.equal(reembolsos.at(-1).chave, `devolver-${reciboId}`);
    let sub = await Subscription.findOne({ uid: "pia" }).lean();
    assert.equal(sub.status, "free");
    assert.equal(sub.plan, null);
    assert.ok(new Date(sub.endDate).getTime() <= Date.now());
    assert.equal(sub.cancelamento.por, "admin");
    assert.equal(sub.cancelamento.devolucao, true);
    assert.equal((await api("GET", "/api/v2/me", { token: fb("pia") })).json.plano.pago, false);
    d = (await detalhe("pia")).json.data;
    assert.equal(d.situacao, "gratis");
    assert.equal(d.pagamentos[0].podeDevolver, false);
    assert.equal(d.pagamentos[0].devolucao.status, "pending");
    assert.equal((await devolver("pia", reciboId)).json.codigo, "JA_DEVOLVIDO");
    assert.equal(reembolsos.filter((x) => x.p.payment_intent === piId).length, 1);

    // Cartão: devolve a fatura paga, cancela a assinatura e o aviso do cancelamento não mexe mais no plano.
    const assinaturaId = await comCartaoPago("rui", "annual");
    await aviso("invoice.payment_succeeded", structuredClone(faturas.get(assinaturas.get(assinaturaId).latest_invoice)));
    d = (await detalhe("rui")).json.data;
    assert.equal(d.pagamentos.length, 1);
    assert.equal(d.pagamentos[0].forma, "cartao");
    const rc = await devolver("rui", d.pagamentos[0].id);
    assert.equal(rc.status, 200, rc.texto);
    assert.equal(rc.json.data.status, "succeeded");
    assert.equal(reembolsos.at(-1).p.payment_intent, faturas.get(assinaturas.get(assinaturaId).latest_invoice).payment_intent);
    assert.ok(assinaturasCanceladas.includes(assinaturaId));
    sub = await Subscription.findOne({ uid: "rui" }).lean();
    assert.equal(sub.status, "free");
    assert.equal(sub.stripeSubscriptionId, undefined);
    await aviso("customer.subscription.deleted", structuredClone(assinaturas.get(assinaturaId)));
    assert.equal((await Subscription.findOne({ uid: "rui" }).lean()).status, "free", "o aviso depois da devolução não muda nada");

    // Google Play: devolver só na Play Console.
    const play = await PaymentReceipt.create({ uid: "sol", planType: "monthly", planName: "Plano Mensal", amount: 2990, amountFormatted: "R$ 29,90", provider: "google_play", googlePlayOrderId: "GPA.1", paymentDate: new Date(), receiptNumber: "GP-1" });
    assert.equal((await detalhe("sol")).json.data.pagamentos[0].podeDevolver, false);
    assert.equal((await devolver("sol", String(play._id))).json.codigo, "DEVOLVER_NA_PLAY");
  } finally {
    delete process.env.STRIPE_PUBLISHABLE_KEY;
  }
});

// ---------------------------------------------------------------- promoção (pedido do dono em 06/12/2026)

test("promoção: o painel valida; cartão cobra a promoção só na 1ª vez e renova pelo normal; Pix cobra a promoção; vencida não vale", async () => {
  process.env.STRIPE_PUBLISHABLE_KEY = PK;
  const adm = fb("adm");
  const config = (corpo) => api("POST", "/api/config", { token: adm, corpo });
  try {
    await usarStripe(true);
    assert.equal((await api("POST", "/api/config", { token: fb("ana"), corpo: { promotion: { enabled: false } } })).status, 403);
    for (const ruim of [
      { promotion: "sim" },
      { promotion: { enabled: "sim" } },
      { promotion: { annual: -1 } },
      { promotion: { annual: 111.111 } },
      { promotion: { endsAt: "amanhã" } },
      { promotion: { enabled: true, monthly: null, annual: null } },
      { promotion: { enabled: true, annual: 288 } },
      { promotion: { enabled: true, annual: 300 } },
      { pricing: { annual: 100 }, promotion: { enabled: true, annual: 111 } },
    ]) {
      const r = await config(ruim);
      assert.equal(r.status, 400, JSON.stringify(ruim));
      assert.equal(r.json.codigo, "PROMOCAO_INVALIDA", JSON.stringify(ruim));
    }
    const ate = new Date(Date.now() + 10 * DIA).toISOString();
    const ok = await config({ promotion: { enabled: true, monthly: null, annual: 111, endsAt: ate } });
    assert.equal(ok.status, 200, ok.texto);
    const publica = (await api("GET", "/api/config")).json.data.promotion;
    assert.deepEqual([publica.enabled, publica.monthly, publica.annual, new Date(publica.endsAt).toISOString()], [true, null, 111, ate]);

    await novosUsuarios("pedro", "rita", "teo", "vera");
    await Subscription.create([{ uid: "pedro", status: "free" }, { uid: "rita", status: "free" }, { uid: "teo", status: "free" }]);
    // Cartão anual: assinatura do preço normal, com cupom de uma vez só da diferença. Cobra R$ 111 agora.
    const c = (await cartao("pedro", { plano: "annual" })).json.data;
    assert.deepEqual([c.etapa, c.valor, c.valorNormal], ["pagar", 111, 288]);
    const p = assinaturasCriadas.at(-1);
    assert.equal(p.items[0].price_data.unit_amount, 28800);
    assert.equal(p.items[0].price_data.recurring.interval, "year");
    assert.equal(p.discounts.length, 1);
    const cupom = cupons.get(p.discounts[0].coupon);
    assert.deepEqual([cupom.amount_off, cupom.currency, cupom.duration], [17700, "brl", "once"]);
    assert.equal(p.metadata.promo, "11100");
    assert.equal(intencoes.get(c.id).amount, 11100);
    // Abriu de novo: reaproveita a mesma tentativa.
    assert.equal((await cartao("pedro", { plano: "annual" })).json.data.assinaturaId, c.assinaturaId);
    // Pagou: recibo de R$ 111.
    pagarAssinatura(c.assinaturaId);
    assert.equal((await conferirId("pedro", c.assinaturaId)).json.data.ativo, true);
    assert.equal((await PaymentReceipt.findOne({ uid: "pedro" }).lean()).amount, 11100);

    // Mensal sem promoção: preço normal, sem cupom.
    const m = (await cartao("rita", { plano: "monthly" })).json.data;
    assert.deepEqual([m.valor, m.valorNormal], [29.9, null]);
    assert.equal(assinaturasCriadas.at(-1).discounts, undefined);
    assert.equal(assinaturasCriadas.at(-1).metadata.promo, undefined);

    // Com dias pagos, o cartão fica guardado para depois: a promoção não vale e a tela mostra o preço normal.
    await Subscription.create({ uid: "vera", status: "active", plan: "monthly", provider: "stripe", startDate: new Date(), endDate: new Date(Date.now() + 20 * DIA), stripePix: { sessoes: ["pi_vera"], ultimoPagamento: new Date() } });
    const v = (await cartao("vera", { plano: "annual" })).json.data;
    assert.deepEqual([v.etapa, v.valor, v.valorNormal], ["salvar_cartao", 288, null]);

    // Pix anual: R$ 111.
    const x = (await pix("teo", { plano: "annual" })).json.data;
    assert.deepEqual([x.valor, x.valorNormal], [111, 288]);
    assert.equal(pixCriados.at(-1).amount, 11100);
    assert.equal(pixCriados.at(-1).metadata.promo, "11100");

    // Página de pagamento antiga (Checkout): cartão com o mesmo cupom; Pix com o preço da promoção.
    await pagamento("teo", { plano: "annual", forma: "cartao" });
    assert.equal(ultima().line_items[0].price_data.unit_amount, 28800);
    assert.equal(ultima().discounts[0].coupon, p.discounts[0].coupon);
    await pagamento("teo", { plano: "annual", forma: "pix" });
    assert.equal(ultima().line_items[0].price_data.unit_amount, 11100);

    // Prazo vencido: preço normal.
    await AppConfig.updateOne({ key: "settings" }, { $set: { "promotion.endsAt": new Date(Date.now() - 60000) } });
    const venc = (await pix("teo", { plano: "annual" })).json.data;
    assert.deepEqual([venc.valor, venc.valorNormal], [288, null]);
    assert.equal(pixCriados.at(-1).amount, 28800);
    // Preço normal baixou para menos que a promoção: a promoção não vale.
    await AppConfig.updateOne({ key: "settings" }, { $set: { "promotion.endsAt": null, "pricing.annual": 100 } });
    assert.deepEqual(((await pix("teo", { plano: "annual" })).json.data).valor, 100);
    // Desligada pelo painel: preço normal.
    await AppConfig.updateOne({ key: "settings" }, { $set: { "pricing.annual": 288 } });
    assert.equal((await config({ promotion: { enabled: false } })).status, 200);
    assert.equal((await pix("teo", { plano: "annual" })).json.data.valor, 288);
  } finally {
    await AppConfig.updateOne({ key: "settings" }, { $set: { "pricing.annual": 288, "promotion.enabled": false, "promotion.annual": null, "promotion.endsAt": null } });
    delete process.env.STRIPE_PUBLISHABLE_KEY;
  }
});
