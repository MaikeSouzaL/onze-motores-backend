/**
 * Preços do admin -> Google Play: ao salvar o preço, o servidor cria a assinatura que falta, troca o preço do
 * plano base e guarda o resultado; o admin vê e reenvia. Também o aviso da Google (RTDN) com token OIDC.
 * A Play é simulada (definirClientePlay). Banco próprio (onze-motores-test-play-precos).
 */
import "./_suporte/ambiente-play-precos.js";
import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { buildApp } from "../src/app.js";
import { definirFonteCertificados } from "../src/services/firebaseAuth.service.js";
import { definirClientePlay, precoCobrado } from "../src/services/googlePlay.service.js";
import { deMoney, motivoDaFalha, paraMoney, planoBaseDe, PLANOS_PLAY } from "../src/services/playPrecos.service.js";
import { definirVerificadorRtdn } from "../src/controllers/googlePlay.controller.js";
import User from "../src/models/User.js";
import AppConfig from "../src/models/AppConfig.js";
import { criarEmissor } from "./_suporte/firebase.js";

const BANCO = "onze-motores-test-play-precos";
let servidor;
let base;
const emissor = criarEmissor();
const fb = (uid) => emissor.emitir({ sub: uid, email: `${uid}@t.com` });

async function api(metodo, caminho, { token, corpo, headers = {} } = {}) {
  const resp = await fetch(base + caminho, {
    method: metodo,
    headers: { ...(corpo !== undefined ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
  });
  const txt = await resp.text();
  let json = null;
  try {
    json = JSON.parse(txt);
  } catch {
    /* texto */
  }
  return { status: resp.status, json };
}

// ---------------------------------------------------------------- Play simulada (catálogo)

const catalogo = new Map(); // productId -> assinatura como a Play guarda
const chamadas = [];
let falha = null; // { metodo, status, mensagem }

function falharSe(metodo) {
  if (falha && falha.metodo === metodo) {
    const e = new Error(falha.mensagem);
    e.response = { status: falha.status, data: { error: { message: falha.mensagem } } };
    throw e;
  }
}

const clienteFalso = {
  async consultarAssinatura() {
    throw Object.assign(new Error("invalid"), { code: 400 });
  },
  async reconhecer() {},
  async lerProduto(id) {
    chamadas.push(["ler", id]);
    falharSe("ler");
    return catalogo.has(id) ? structuredClone(catalogo.get(id)) : null;
  },
  async criarProduto(id, sub) {
    chamadas.push(["criar", id, structuredClone(sub)]);
    falharSe("criar");
    catalogo.set(id, { ...structuredClone(sub), basePlans: sub.basePlans.map((b) => ({ ...structuredClone(b), state: "DRAFT" })) });
    return sub;
  },
  async atualizarProduto(id, sub) {
    chamadas.push(["atualizar", id, structuredClone(sub)]);
    falharSe("atualizar");
    const antes = catalogo.get(id);
    catalogo.set(id, {
      ...structuredClone(sub),
      basePlans: sub.basePlans.map((b) => ({ ...structuredClone(b), state: antes.basePlans.find((x) => x.basePlanId === b.basePlanId)?.state ?? "DRAFT" })),
    });
    return sub;
  },
  async ativarPlanoBase(id, basePlanId) {
    chamadas.push(["ativar", id, basePlanId]);
    falharSe("ativar");
    catalogo.get(id).basePlans.find((b) => b.basePlanId === basePlanId).state = "ACTIVE";
  },
  async converterPreco(price) {
    chamadas.push(["converter", price]);
    return {
      convertedRegionPrices: { US: { regionCode: "US", price: { currencyCode: "USD", units: "5", nanos: 990000000 } } },
      convertedOtherRegionsPrice: { usdPrice: { currencyCode: "USD", units: "6", nanos: 0 }, eurPrice: { currencyCode: "EUR", units: "5", nanos: 500000000 } },
    };
  },
};

const salvarPrecos = (pricing, uid = "adm") => api("POST", "/api/config", { token: fb(uid), corpo: { pricing } });
const precoBR = (id, bp) => deMoney(catalogo.get(id).basePlans.find((b) => b.basePlanId === bp).regionalConfigs.find((r) => r.regionCode === "BR").price);

before(async () => {
  assert.ok(process.env.MONGODB_URI.endsWith(`/${BANCO}`));
  await mongoose.connect(process.env.MONGODB_URI);
  await mongoose.connection.dropDatabase();
  await mongoose.syncIndexes();
  definirFonteCertificados(emissor.fonte);
  await User.create([
    { uid: "adm", email: "adm@t.com", name: "adm", role: "admin" },
    { uid: "ana", email: "ana@t.com", name: "ana" },
  ]);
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
  definirClientePlay();
  definirVerificadorRtdn();
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

beforeEach(() => {
  falha = null;
});

// ---------------------------------------------------------------- partes puras

test("paraMoney / deMoney: reais <-> Money da Google, ao centavo", () => {
  assert.deepEqual(paraMoney(29.9), { currencyCode: "BRL", units: "29", nanos: 900000000 });
  assert.deepEqual(paraMoney(0.07), { currencyCode: "BRL", units: "0", nanos: 70000000 });
  assert.deepEqual(paraMoney(288), { currencyCode: "BRL", units: "288", nanos: 0 });
  assert.equal(deMoney({ currencyCode: "BRL", units: "19", nanos: 990000000 }), 19.99);
  assert.equal(deMoney(null), null);
});

test("planoBaseDe: o do id esperado; senão um ativo do mesmo período; nunca de outro período", () => {
  const sub = {
    basePlans: [
      { basePlanId: "anual-velho", state: "ACTIVE", autoRenewingBasePlanType: { billingPeriodDuration: "P1Y" } },
      { basePlanId: "mensal-2024", state: "ACTIVE", autoRenewingBasePlanType: { billingPeriodDuration: "P1M" } },
    ],
  };
  assert.equal(planoBaseDe(sub, PLANOS_PLAY.monthly).basePlanId, "mensal-2024");
  assert.equal(planoBaseDe(sub, PLANOS_PLAY.annual).basePlanId, "anual-velho");
  assert.equal(planoBaseDe({ basePlans: [] }, PLANOS_PLAY.monthly), null);
});

test("precoCobrado: o preço recorrente da Google em reais; outra moeda ou sem preço = null", () => {
  assert.equal(precoCobrado({ autoRenewingPlan: { recurringPrice: { currencyCode: "BRL", units: "19", nanos: 990000000 } } }), 19.99);
  assert.equal(precoCobrado({ autoRenewingPlan: { recurringPrice: { currencyCode: "USD", units: "5" } } }), null);
  assert.equal(precoCobrado({ autoRenewingPlan: {} }), null);
});

// ---------------------------------------------------------------- salvar o preço

test("motivoDaFalha: credencial recusada, sem permissão, não existe e recusa comum viram texto que orienta", () => {
  const token = Object.assign(new Error("invalid_grant: Invalid grant: account not found"), { response: { status: 400, data: { error: "invalid_grant", error_description: "account not found" } } });
  assert.match(motivoDaFalha(token), /não aceitou a credencial/);
  assert.match(motivoDaFalha(new Error("invalid_grant: account not found")), /não aceitou a credencial/);
  assert.match(motivoDaFalha({ response: { status: 403, data: { error: { message: "The caller does not have permission" } } } }), /não tem permissão na Play Console/);
  assert.match(motivoDaFalha({ response: { status: 404, data: { error: { message: "Package not found" } } } }), /não existe na Play Console/);
  assert.equal(motivoDaFalha({ response: { status: 400, data: { error: { message: "Price too low" } } } }), "A Google Play recusou: Price too low");
});

test("preço inválido -> 400 e nada muda", async () => {
  for (const monthly of [-1, 0, "abc", 29.999, 200000]) {
    const r = await salvarPrecos({ monthly });
    assert.equal(r.status, 400, String(monthly));
    assert.equal(r.json.codigo, "CONFIG_INVALIDA");
  }
  const cfg = await AppConfig.findOne({ key: "settings" }).lean();
  assert.equal(cfg.pricing.monthly, 29.9);
});

test("sem a credencial da Play: o preço é salvo, o envio fica pendente e a rota pública não mostra o envio", async () => {
  definirClientePlay(); // sem cliente e sem GOOGLE_PLAY_SERVICE_ACCOUNT_FILE
  const r = await salvarPrecos({ monthly: 24.9, annual: 249 });
  assert.equal(r.status, 200);
  assert.equal(r.json.data.pricing.monthly, 24.9);
  assert.equal(r.json.playSync.ok, false);
  assert.equal(r.json.playSync.pendente, true);
  assert.equal(r.json.playSync.codigo, "GOOGLE_PLAY_NAO_CONFIGURADO");
  const pub = await api("GET", "/api/config");
  assert.equal(pub.status, 200);
  assert.equal(pub.json.data.googlePlay?.sync, undefined);
  const cfg = await AppConfig.findOne({ key: "settings" }).lean();
  assert.equal(cfg.googlePlay.sync.pendente, true);

  // O admin pede o envio: a Play não está configurada -> 200 com o motivo dentro (não é servidor fora do ar).
  const s = await api("POST", "/api/v2/admin/google-play/sincronizar", { token: fb("adm") });
  assert.equal(s.status, 200);
  assert.equal(s.json.data.ok, false);
  assert.equal(s.json.data.codigo, "GOOGLE_PLAY_NAO_CONFIGURADO");
});

test("com a Play e sem as assinaturas: o envio cria as duas (Brasil, preço do admin) e ativa os planos base", async () => {
  definirClientePlay(clienteFalso);
  chamadas.length = 0;
  const s = await api("POST", "/api/v2/admin/google-play/sincronizar", { token: fb("adm") });
  assert.equal(s.status, 200, JSON.stringify(s.json));
  assert.equal(s.json.data.ok, true);
  assert.equal(s.json.data.planos.monthly.acao, "criado");
  assert.equal(s.json.data.planos.annual.acao, "criado");

  const mensal = catalogo.get("onze_motores_mensal");
  assert.equal(mensal.packageName, "com.onzemotores.orcamento");
  assert.equal(mensal.listings[0].languageCode, "pt-BR");
  assert.ok(mensal.listings[0].benefits.every((b) => b.length <= 40));
  const bpM = mensal.basePlans[0];
  assert.equal(bpM.basePlanId, "mensal");
  assert.equal(bpM.state, "ACTIVE");
  assert.equal(bpM.autoRenewingBasePlanType.billingPeriodDuration, "P1M");
  assert.equal(bpM.autoRenewingBasePlanType.legacyCompatible, true);
  assert.equal(precoBR("onze_motores_mensal", "mensal"), 24.9);
  assert.equal(catalogo.get("onze_motores_anual").basePlans[0].autoRenewingBasePlanType.billingPeriodDuration, "P1Y");
  assert.equal(precoBR("onze_motores_anual", "anual"), 249);
  assert.deepEqual(
    chamadas.filter((c) => c[0] === "ativar").map((c) => c.slice(1)),
    [
      ["onze_motores_mensal", "mensal"],
      ["onze_motores_anual", "anual"],
    ]
  );
  const cfg = await AppConfig.findOne({ key: "settings" }).lean();
  assert.equal(cfg.googlePlay.sync.ok, true);
  assert.equal(cfg.googlePlay.sync.pendente, false);
});

test("salvar sem mudar preço nem produto não chama a Play", async () => {
  chamadas.length = 0;
  const r = await api("POST", "/api/config", { token: fb("adm"), corpo: { pricing: { monthly: 24.9, annual: 249 }, freeTier: { maxMotors: 5 } } });
  assert.equal(r.status, 200);
  assert.equal(r.json.playSync, undefined);
  assert.equal(chamadas.length, 0);
});

test("mudar o mensal troca só o preço do Brasil do mensal; outras regiões recebem o preço convertido", async () => {
  // A assinatura mensal também está à venda nos EUA e em "outras regiões".
  const m = catalogo.get("onze_motores_mensal");
  m.basePlans[0].regionalConfigs.push({ regionCode: "US", newSubscriberAvailability: true, price: { currencyCode: "USD", units: "4", nanos: 0 } });
  m.basePlans[0].otherRegionsConfig = { newSubscriberAvailability: true, usdPrice: { currencyCode: "USD", units: "4", nanos: 0 }, eurPrice: { currencyCode: "EUR", units: "4", nanos: 0 } };
  chamadas.length = 0;

  const r = await salvarPrecos({ monthly: 34.9 });
  assert.equal(r.status, 200);
  assert.equal(r.json.playSync.ok, true);
  assert.equal(r.json.playSync.planos.monthly.acao, "atualizado");
  assert.equal(r.json.playSync.planos.monthly.anterior, 24.9);
  assert.equal(r.json.playSync.planos.monthly.preco, 34.9);
  assert.equal(r.json.playSync.planos.annual.acao, "igual");
  assert.equal(precoBR("onze_motores_mensal", "mensal"), 34.9);
  const bp = catalogo.get("onze_motores_mensal").basePlans[0];
  assert.deepEqual(bp.regionalConfigs.find((x) => x.regionCode === "US").price, { currencyCode: "USD", units: "5", nanos: 990000000 });
  assert.deepEqual(bp.otherRegionsConfig.eurPrice, { currencyCode: "EUR", units: "5", nanos: 500000000 });
  assert.equal(bp.otherRegionsConfig.newSubscriberAvailability, true);
  // A conversão foi pedida com o preço novo, e o pedido de troca não leva o "state" (só de leitura).
  assert.deepEqual(chamadas.find((c) => c[0] === "converter")[1], paraMoney(34.9));
  const pedido = chamadas.find((c) => c[0] === "atualizar")[2];
  assert.ok(pedido.basePlans.every((b) => !("state" in b)));
  assert.equal(chamadas.filter((c) => c[0] === "atualizar").length, 1); // o anual estava igual
  assert.equal(chamadas.filter((c) => c[0] === "criar").length, 0);
});

test("a Play recusa a troca: o preço fica salvo, o envio fica pendente com o motivo; reenviar resolve", async () => {
  falha = { metodo: "atualizar", status: 403, mensagem: "The caller does not have permission" };
  const r = await salvarPrecos({ annual: 299.9 });
  assert.equal(r.status, 200);
  assert.equal(r.json.data.pricing.annual, 299.9);
  assert.equal(r.json.playSync.ok, false);
  assert.equal(r.json.playSync.pendente, true);
  assert.match(r.json.playSync.planos.annual.erro, /permissão/);
  assert.equal(r.json.playSync.planos.monthly.acao, "igual");
  assert.equal(precoBR("onze_motores_anual", "anual"), 249);

  falha = null;
  const s = await api("POST", "/api/v2/admin/google-play/sincronizar", { token: fb("adm") });
  assert.equal(s.status, 200);
  assert.equal(s.json.data.planos.annual.acao, "atualizado");
  assert.equal(precoBR("onze_motores_anual", "anual"), 299.9);
});

test("plano base desativado com o mesmo preço é reativado; plano base de outro id e mesmo período é usado", async () => {
  catalogo.get("onze_motores_anual").basePlans[0].state = "INACTIVE";
  catalogo.set("onze_motores_mensal", {
    packageName: "com.onzemotores.orcamento",
    productId: "onze_motores_mensal",
    basePlans: [
      { basePlanId: "mensal-2024", state: "ACTIVE", autoRenewingBasePlanType: { billingPeriodDuration: "P1M" }, regionalConfigs: [{ regionCode: "BR", newSubscriberAvailability: true, price: paraMoney(34.9) }] },
    ],
  });
  chamadas.length = 0;
  const s = await api("POST", "/api/v2/admin/google-play/sincronizar", { token: fb("adm") });
  assert.equal(s.status, 200);
  assert.equal(s.json.data.planos.annual.acao, "ativado");
  assert.equal(s.json.data.planos.monthly.acao, "igual");
  assert.equal(s.json.data.planos.monthly.basePlanId, "mensal-2024");
  assert.equal(catalogo.get("onze_motores_mensal").basePlans.length, 1);
});

test("assinatura sem plano base do período ganha um, sem mexer nos outros", async () => {
  catalogo.set("onze_motores_mensal", {
    packageName: "com.onzemotores.orcamento",
    productId: "onze_motores_mensal",
    basePlans: [
      { basePlanId: "semanal", state: "ACTIVE", autoRenewingBasePlanType: { billingPeriodDuration: "P1W", legacyCompatible: true }, regionalConfigs: [{ regionCode: "BR", newSubscriberAvailability: true, price: paraMoney(9.9) }] },
    ],
  });
  const s = await api("POST", "/api/v2/admin/google-play/sincronizar", { token: fb("adm") });
  assert.equal(s.status, 200);
  assert.equal(s.json.data.planos.monthly.acao, "criado");
  const bps = catalogo.get("onze_motores_mensal").basePlans;
  assert.deepEqual(
    bps.map((b) => [b.basePlanId, b.state]),
    [
      ["semanal", "ACTIVE"],
      ["mensal", "ACTIVE"],
    ]
  );
  // Só um plano base pode ser compatível com o jeito antigo: o semanal já era.
  assert.equal(bps[1].autoRenewingBasePlanType.legacyCompatible, false);
  assert.equal(precoBR("onze_motores_mensal", "mensal"), 34.9);
});

test("GET /v2/admin/google-play: só admin; mostra credencial, produtos, preços na Play e o último envio", async () => {
  assert.equal((await api("GET", "/api/v2/admin/google-play", { token: fb("ana") })).status, 403);
  const r = await api("GET", "/api/v2/admin/google-play", { token: fb("adm") });
  assert.equal(r.status, 200);
  const d = r.json.data;
  assert.equal(d.configurado, true);
  assert.equal(d.pacote, "com.onzemotores.orcamento");
  assert.deepEqual(d.produtos, { mensal: "onze_motores_mensal", anual: "onze_motores_anual" });
  assert.deepEqual(d.precosAdmin, { monthly: 34.9, annual: 299.9 });
  assert.equal(d.naPlay.monthly.preco, 34.9);
  assert.equal(d.naPlay.monthly.estado, "ACTIVE");
  assert.equal(d.naPlay.annual.preco, 299.9);
  assert.equal(d.ultimoEnvio.ok, true);
  assert.equal((await api("POST", "/api/v2/admin/google-play/sincronizar", { token: fb("ana") })).status, 403);
});

test("trocar o ID do produto manda o preço para o produto novo", async () => {
  chamadas.length = 0;
  const r = await api("POST", "/api/config", { token: fb("adm"), corpo: { googlePlay: { monthlyProductId: "onze_mensal_2" } } });
  assert.equal(r.status, 200);
  assert.equal(r.json.playSync.planos.monthly.productId, "onze_mensal_2");
  assert.equal(r.json.playSync.planos.monthly.acao, "criado");
  assert.equal(precoBR("onze_mensal_2", "mensal"), 34.9);
});

// ---------------------------------------------------------------- aviso da Google com token OIDC

test("RTDN com token OIDC: e-mail certo 204; outro e-mail ou token recusado 401; sem nada 401", async () => {
  process.env.GOOGLE_PLAY_RTDN_EMAIL = "avisos@projeto.iam.gserviceaccount.com";
  const vistos = [];
  definirVerificadorRtdn(async (token, audiencia) => {
    vistos.push(audiencia);
    if (token === "bom") return "avisos@projeto.iam.gserviceaccount.com";
    if (token === "outro") return "estranho@x.com";
    throw new Error("assinatura inválida");
  });
  const corpo = { message: { data: Buffer.from(JSON.stringify({ version: "1.0", packageName: "com.onzemotores.orcamento", testNotification: { version: "1.0" } })).toString("base64") } };
  const enviar = (headers) => api("POST", "/api/google-play/rtdn", { corpo, headers });
  assert.equal((await enviar({ Authorization: "Bearer bom" })).status, 204);
  assert.equal((await enviar({ Authorization: "Bearer outro" })).status, 401);
  assert.equal((await enviar({ Authorization: "Bearer lixo" })).status, 401);
  assert.equal((await enviar({})).status, 401);
  // Sem GOOGLE_PLAY_RTDN_AUDIENCE, a audiência é a URL da própria rota.
  assert.match(vistos[0], /^https:\/\/127\.0\.0\.1:\d+\/api\/google-play\/rtdn$/);
  process.env.GOOGLE_PLAY_RTDN_AUDIENCE = "https://api.exemplo.com/api/google-play/rtdn";
  await enviar({ Authorization: "Bearer bom" });
  assert.equal(vistos.at(-1), "https://api.exemplo.com/api/google-play/rtdn");
  delete process.env.GOOGLE_PLAY_RTDN_EMAIL;
  delete process.env.GOOGLE_PLAY_RTDN_AUDIENCE;
  assert.equal((await enviar({ Authorization: "Bearer bom" })).status, 503);
});
