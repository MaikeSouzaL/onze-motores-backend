/**
 * Loja (Google Play): assinatura pela Play (cliente do Google simulado), aviso em tempo real (RTDN), anúncios,
 * exclusão de conta, pedidos de exclusão e páginas públicas. Banco próprio (onze-motores-test-loja).
 */
import "./_suporte/ambiente-loja.js";
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { buildApp } from "../src/app.js";
import { definirFonteCertificados } from "../src/services/firebaseAuth.service.js";
import { definirClientePlay, hashDoUid, reconferirAssinaturasPlay } from "../src/services/googlePlay.service.js";
import { apagarDadosDaConta } from "../src/services/exclusaoConta.service.js";
import { definirProvedorArmazenamento } from "../src/services/armazenamento.service.js";
import { calcularEstadoPlano } from "../src/utils/planoUtils.js";
import User from "../src/models/User.js";
import Subscription from "../src/models/Subscription.js";
import AppConfig from "../src/models/AppConfig.js";
import PaymentReceipt from "../src/models/PaymentReceipt.js";
import AcervoMotor from "../src/models/AcervoMotor.js";
import Motor from "../src/models/Motor.js";
import Client from "../src/models/Client.js";
import Arquivo from "../src/models/Arquivo.js";
import UsoDiario from "../src/models/UsoDiario.js";
import Funcionario from "../src/models/Funcionario.js";
import PedidoExclusao from "../src/models/PedidoExclusao.js";
import ExclusaoConta from "../src/models/ExclusaoConta.js";
import UserPushToken from "../src/models/UserPushToken.js";
import { executarExclusoesVencidas } from "../src/services/exclusaoAgendada.service.js";
import { gerarChaves, registroParaDoc } from "../src/utils/acervoNormalizacao.js";
import { criarEmissor } from "./_suporte/firebase.js";

const BANCO = "onze-motores-test-loja";
const RTDN = "segredo-rtdn-teste";
let servidor;
let base;
const emissor = criarEmissor();
const fb = (uid) => emissor.emitir({ sub: uid, email: `${uid}@t.com` });

async function api(metodo, caminho, { token, corpo, form, headers = {} } = {}) {
  const resp = await fetch(base + caminho, {
    method: metodo,
    headers: {
      ...(corpo !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(form !== undefined ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: corpo !== undefined ? JSON.stringify(corpo) : form !== undefined ? new URLSearchParams(form).toString() : undefined,
  });
  const txt = await resp.text();
  let json = null;
  try {
    json = JSON.parse(txt);
  } catch {
    /* não é JSON */
  }
  return { status: resp.status, json, texto: txt, headers: resp.headers };
}

// ---------------------------------------------------------------- Google simulado

const DIA = 24 * 60 * 60 * 1000;
const respostasGoogle = new Map(); // token -> resposta do subscriptionsv2
const reconhecidas = [];
let falharConsulta = false;

const clienteFalso = {
  async consultarAssinatura(token) {
    if (falharConsulta) throw new Error("Google fora do ar");
    const r = respostasGoogle.get(token);
    if (!r) throw Object.assign(new Error("invalid"), { code: 400 });
    return structuredClone(r);
  },
  async reconhecer(produto, token) {
    reconhecidas.push([produto, token]);
    const r = respostasGoogle.get(token);
    if (r) r.acknowledgementState = "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED";
  },
};

function compra({ uid, produto = "onze_motores_mensal", estado = "ACTIVE", dias = 30, ordem = "GPA.1111-2222-3333-44444", ack = false, linked, obf }) {
  return {
    kind: "androidpublisher#subscriptionPurchaseV2",
    startTime: new Date(Date.now() - DIA).toISOString(),
    subscriptionState: `SUBSCRIPTION_STATE_${estado}`,
    latestOrderId: ordem,
    acknowledgementState: ack ? "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED" : "ACKNOWLEDGEMENT_STATE_PENDING",
    ...(linked ? { linkedPurchaseToken: linked } : {}),
    externalAccountIdentifiers: { obfuscatedExternalAccountId: obf ?? hashDoUid(uid) },
    lineItems: [
      {
        productId: produto,
        expiryTime: new Date(Date.now() + dias * DIA).toISOString(),
        autoRenewingPlan: { autoRenewEnabled: estado === "ACTIVE" },
      },
    ],
  };
}
const publicar = (token, dados) => respostasGoogle.set(token, dados);

function mensagemRtdn(token, tipo = 2) {
  const dados = {
    version: "1.0",
    packageName: "com.onzemotores.orcamento",
    eventTimeMillis: String(Date.now()),
    subscriptionNotification: { version: "1.0", notificationType: tipo, purchaseToken: token, subscriptionId: "onze_motores_mensal" },
  };
  return { message: { data: Buffer.from(JSON.stringify(dados)).toString("base64"), messageId: "1" }, subscription: "projects/x/subscriptions/y" };
}
const rtdn = (corpo, token = RTDN) => api("POST", `/api/google-play/rtdn${token === null ? "" : `?token=${token}`}`, { corpo });
const ativar = (uid, produto, token) =>
  api("POST", "/api/v2/assinatura/google-play", { token: fb(uid), corpo: { productId: produto, purchaseToken: token } });

before(async () => {
  assert.ok(process.env.MONGODB_URI.endsWith(`/${BANCO}`));
  await mongoose.connect(process.env.MONGODB_URI);
  await mongoose.connection.dropDatabase();
  await mongoose.syncIndexes();
  definirFonteCertificados(emissor.fonte);
  definirClientePlay(clienteFalso);
  await User.create(
    ["alice", "bob", "carol", "dora", "del", "outro", "func", "adm", "volta"].map((uid) => ({
      uid,
      email: `${uid}@t.com`,
      name: uid,
      ...(uid === "adm" ? { role: "admin" } : {}),
    }))
  );
  await AppConfig.create({ key: "settings", pricing: { monthly: 29.9, annual: 288 }, freeTier: { maxMotors: 3 }, general: { minVersion: "2.0.0" } });
  const regs = [{ m: "WEG", t: "m", cv: 1.5, p: 2, z: 24, v: "110/220", hz: 60, cf: "a", e: [], th: "h1" }];
  const chaves = gerarChaves(regs);
  await AcervoMotor.insertMany(regs.map((r, i) => registroParaDoc(r, chaves[i], "teste-1")));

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
  definirProvedorArmazenamento();
  delete process.env.GOOGLE_PLAY_RTDN_TOKEN;
  delete process.env.ADMOB_APP_ADS_TXT;
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

// ---------------------------------------------------------------- planoUtils

test("calcularEstadoPlano: com purchaseToken da Play o trial local não vale; token pendente não conta", () => {
  const agora = new Date("2026-06-01T12:00:00Z");
  const futuro = new Date("2026-06-10T12:00:00Z");
  const trial = { isTrial: true, trialEndDate: futuro, trialUsed: true };
  assert.equal(calcularEstadoPlano({ status: "active", endDate: futuro, trial }, agora).plano, "trial");
  const play = { status: "active", endDate: futuro, trial, googlePlay: { purchaseToken: "t", state: "SUBSCRIPTION_STATE_ACTIVE" } };
  assert.deepEqual(calcularEstadoPlano(play, agora), { isPremium: true, isTrial: false, plano: "premium" });
  const vencida = { status: "expired", endDate: new Date("2026-05-01T00:00:00Z"), trial, googlePlay: { purchaseToken: "t" } };
  assert.equal(calcularEstadoPlano(vencida, agora).plano, "free");
  const pend = { status: "active", endDate: futuro, trial, googlePlay: { purchaseToken: "t", state: "SUBSCRIPTION_STATE_PENDING" } };
  assert.equal(calcularEstadoPlano(pend, agora).plano, "trial");
});

// ---------------------------------------------------------------- assinatura pela Play

test("POST /v2/assinatura/google-play: exige login e valida o corpo", async () => {
  assert.equal((await api("POST", "/api/v2/assinatura/google-play", { corpo: { productId: "x", purchaseToken: "tok-0123456789" } })).status, 401);
  const r = await api("POST", "/api/v2/assinatura/google-play", { token: fb("alice"), corpo: { productId: "", purchaseToken: "" } });
  assert.equal(r.status, 400);
  assert.equal(r.json.codigo, "DADOS_INVALIDOS");
  const r2 = await ativar("alice", "onze_motores_mensal", "token-que-o-google-nao-conhece");
  assert.equal(r2.status, 400);
  assert.equal(r2.json.codigo, "COMPRA_INVALIDA");
});

test("ativação mensal: ativa, reconhece a compra, zera o trial e gera um recibo só", async () => {
  await Subscription.create({
    uid: "alice",
    status: "active",
    endDate: new Date(Date.now() + 5 * DIA),
    trial: { isTrial: true, trialUsed: true, trialEndDate: new Date(Date.now() + 5 * DIA) },
  });
  publicar("tok-alice-mensal-0001", compra({ uid: "alice" }));
  const r = await ativar("alice", "onze_motores_mensal", "tok-alice-mensal-0001");
  assert.equal(r.status, 200);
  assert.equal(r.json.success, true);
  assert.equal(r.json.data.status, "active");
  assert.equal(r.json.data.plan, "monthly");
  assert.equal(r.json.data.provider, "google_play");
  assert.equal(r.json.data.trial.isTrial, false);
  assert.equal(r.json.data.trial.trialUsed, true);
  assert.ok(new Date(r.json.data.endDate) > new Date(Date.now() + 29 * DIA));
  assert.deepEqual(reconhecidas.at(-1), ["onze_motores_mensal", "tok-alice-mensal-0001"]);

  const me = await api("GET", "/api/v2/me", { token: fb("alice") });
  assert.equal(me.json.plano.pago, true);
  assert.equal(me.json.plano.tipo, "mensal");

  // repetir não duplica recibo nem reconhece de novo
  const antes = reconhecidas.length;
  assert.equal((await ativar("alice", "onze_motores_mensal", "tok-alice-mensal-0001")).status, 200);
  assert.equal(reconhecidas.length, antes);
  const recibos = await PaymentReceipt.find({ uid: "alice" }).lean();
  assert.equal(recibos.length, 1);
  assert.equal(recibos[0].amount, 2990);
  assert.equal(recibos[0].amountFormatted, "R$ 29,90");
  assert.equal(recibos[0].planType, "monthly");
  assert.equal(recibos[0].googlePlayOrderId, "GPA.1111-2222-3333-44444");
  assert.equal(recibos[0].provider, "google_play");

  // renovação (pedido novo) gera o segundo recibo
  publicar("tok-alice-mensal-0001", compra({ uid: "alice", ack: true, ordem: "GPA.1111-2222-3333-44444..0" }));
  await ativar("alice", "onze_motores_mensal", "tok-alice-mensal-0001");
  assert.equal(await PaymentReceipt.countDocuments({ uid: "alice" }), 2);
});

test("ativação anual usa o preço anual e o corpo nunca escolhe o uid", async () => {
  publicar("tok-bob-anual-00001", compra({ uid: "bob", produto: "onze_motores_anual", dias: 365, ordem: "GPA.2222" }));
  // uid de outra conta no corpo é barrado pela camada de autenticação (o uid vale o do token)
  const outro = await api("POST", "/api/v2/assinatura/google-play", {
    token: fb("bob"),
    corpo: { uid: "alice", productId: "onze_motores_anual", purchaseToken: "tok-bob-anual-00001" },
  });
  assert.equal(outro.status, 403);
  const r = await ativar("bob", "onze_motores_anual", "tok-bob-anual-00001");
  assert.equal(r.status, 200);
  assert.equal(r.json.data.uid, "bob");
  assert.equal(r.json.data.plan, "annual");
  const rec = await PaymentReceipt.findOne({ uid: "bob" }).lean();
  assert.equal(rec.amount, 28800);
  assert.equal(rec.planType, "annual");
});

test("compra de outra conta -> 403; token já ligado a outro uid -> 409", async () => {
  publicar("tok-de-dora-000001", compra({ uid: "dora", ordem: "GPA.3333" }));
  const r = await ativar("carol", "onze_motores_mensal", "tok-de-dora-000001");
  assert.equal(r.status, 403);
  assert.equal(await Subscription.countDocuments({ uid: "carol" }), 0);

  // o token da alice já está salvo para ela; bob (mesmo com o Google dizendo que é dele) é barrado
  publicar("tok-alice-mensal-0001", compra({ uid: "bob", ack: true }));
  const r2 = await ativar("bob", "onze_motores_mensal", "tok-alice-mensal-0001");
  assert.equal(r2.status, 409);
  assert.equal(r2.json.codigo, "COMPRA_DE_OUTRA_CONTA");
  publicar("tok-alice-mensal-0001", compra({ uid: "alice", ack: true, ordem: "GPA.1111-2222-3333-44444..0" }));
});

test("Google fora do ar -> 502; sem credencial configurada -> 503", async () => {
  falharConsulta = true;
  const r = await ativar("carol", "onze_motores_mensal", "tok-qualquer-0001");
  falharConsulta = false;
  assert.equal(r.status, 502);
  definirClientePlay(); // sem cliente injetado e sem GOOGLE_PLAY_SERVICE_ACCOUNT_FILE
  try {
    const r2 = await ativar("carol", "onze_motores_mensal", "tok-qualquer-0001");
    assert.equal(r2.status, 503);
    assert.match(r2.json.message, /Google Play/);
  } finally {
    definirClientePlay(clienteFalso);
  }
});

test("compra PENDENTE: 202, guarda token->uid sem ativar, e o RTDN ativa depois", async () => {
  publicar("tok-carol-pendente-1", compra({ uid: "carol", estado: "PENDING", ordem: "GPA.4444" }));
  const r = await ativar("carol", "onze_motores_mensal", "tok-carol-pendente-1");
  assert.equal(r.status, 202);
  assert.equal(r.json.success, true);
  assert.equal(r.json.pendente, true);
  assert.equal(r.json.data.status, "free");
  const sub = await Subscription.findOne({ uid: "carol" }).lean();
  assert.equal(sub.googlePlay.purchaseToken, "tok-carol-pendente-1");
  assert.equal(sub.googlePlay.state, "SUBSCRIPTION_STATE_PENDING");
  assert.equal(sub.plan, null);
  assert.equal(sub.endDate, undefined);
  assert.equal(await PaymentReceipt.countDocuments({ uid: "carol" }), 0);
  assert.equal(reconhecidas.some(([, t]) => t === "tok-carol-pendente-1"), false);
  assert.equal((await api("GET", "/api/v2/me", { token: fb("carol") })).json.plano.pago, false);

  // o Pix compensou: o Google avisa
  process.env.GOOGLE_PLAY_RTDN_TOKEN = RTDN;
  publicar("tok-carol-pendente-1", compra({ uid: "carol", estado: "ACTIVE", ordem: "GPA.4444" }));
  assert.equal((await rtdn(mensagemRtdn("tok-carol-pendente-1", 4))).status, 204);
  const depois = await Subscription.findOne({ uid: "carol" }).lean();
  assert.equal(depois.status, "active");
  assert.equal(depois.plan, "monthly");
  assert.equal(await PaymentReceipt.countDocuments({ uid: "carol" }), 1);
  assert.ok(reconhecidas.some(([, t]) => t === "tok-carol-pendente-1"));
});

// ---------------------------------------------------------------- RTDN

test("RTDN: sem variável 503; token ausente/errado 401; teste e desconhecido 204; lixo 400; Google fora 500", async () => {
  delete process.env.GOOGLE_PLAY_RTDN_TOKEN;
  assert.equal((await rtdn(mensagemRtdn("x"), RTDN)).status, 503);
  process.env.GOOGLE_PLAY_RTDN_TOKEN = RTDN;
  assert.equal((await rtdn(mensagemRtdn("x"), "errado")).status, 401);
  assert.equal((await rtdn(mensagemRtdn("x"), null)).status, 401);
  const teste = {
    message: { data: Buffer.from(JSON.stringify({ version: "1.0", packageName: "com.onzemotores.orcamento", testNotification: { version: "1.0" } })).toString("base64") },
  };
  assert.equal((await rtdn(teste)).status, 204);
  publicar("token-que-ninguem-conhece", compra({ uid: "ninguem" }));
  assert.equal((await rtdn(mensagemRtdn("token-que-ninguem-conhece"))).status, 204);
  assert.equal(await Subscription.countDocuments({ "googlePlay.purchaseToken": "token-que-ninguem-conhece" }), 0);
  assert.equal((await rtdn({ foo: 1 })).status, 400);
  assert.equal((await rtdn({ message: { data: "@@@" } })).status, 400);
  falharConsulta = true;
  const r500 = await rtdn(mensagemRtdn("tok-bob-anual-00001"));
  falharConsulta = false;
  assert.equal(r500.status, 500);
});

test("RTDN com token certo: cancelada com validade futura = canceled; vencida = expired; em espera = past_due", async () => {
  process.env.GOOGLE_PLAY_RTDN_TOKEN = RTDN;
  const ordem = "GPA.1111-2222-3333-44444..0";
  publicar("tok-alice-mensal-0001", compra({ uid: "alice", estado: "CANCELED", ack: true, ordem }));
  assert.equal((await rtdn(mensagemRtdn("tok-alice-mensal-0001", 3))).status, 204);
  let s = await Subscription.findOne({ uid: "alice" }).lean();
  assert.equal(s.status, "canceled");
  assert.equal(s.googlePlay.autoRenewing, false);
  const me = await api("GET", "/api/v2/me", { token: fb("alice") });
  assert.equal(me.json.plano.situacao, "cancelado");
  assert.equal(me.json.plano.pago, true); // continua premium até o fim

  publicar("tok-alice-mensal-0001", compra({ uid: "alice", estado: "EXPIRED", dias: -1, ack: true, ordem }));
  assert.equal((await rtdn(mensagemRtdn("tok-alice-mensal-0001", 13))).status, 204);
  s = await Subscription.findOne({ uid: "alice" }).lean();
  assert.equal(s.status, "expired");
  assert.equal((await api("GET", "/api/v2/me", { token: fb("alice") })).json.plano.pago, false);

  publicar("tok-alice-mensal-0001", compra({ uid: "alice", estado: "ON_HOLD", dias: -1, ack: true, ordem }));
  await rtdn(mensagemRtdn("tok-alice-mensal-0001", 5));
  assert.equal((await Subscription.findOne({ uid: "alice" }).lean()).status, "past_due");

  publicar("tok-alice-mensal-0001", compra({ uid: "alice", estado: "CANCELED", dias: -2, ack: true, ordem }));
  await rtdn(mensagemRtdn("tok-alice-mensal-0001", 3));
  assert.equal((await Subscription.findOne({ uid: "alice" }).lean()).status, "expired");
});

test("linkedPurchaseToken (troca de plano): o token novo herda a conta do antigo", async () => {
  process.env.GOOGLE_PLAY_RTDN_TOKEN = RTDN;
  publicar("tok-dora-mensal-0001", compra({ uid: "dora", ordem: "GPA.5555", ack: true }));
  assert.equal((await ativar("dora", "onze_motores_mensal", "tok-dora-mensal-0001")).status, 200);
  // upgrade para o anual: chega primeiro o aviso, com token novo e sem uid
  publicar("tok-dora-anual-00001", compra({ uid: "dora", produto: "onze_motores_anual", dias: 365, ordem: "GPA.6666", linked: "tok-dora-mensal-0001" }));
  assert.equal((await rtdn(mensagemRtdn("tok-dora-anual-00001", 4))).status, 204);
  const s = await Subscription.findOne({ uid: "dora" }).lean();
  assert.equal(s.plan, "annual");
  assert.equal(s.googlePlay.purchaseToken, "tok-dora-anual-00001");
  assert.equal(s.googlePlay.linkedPurchaseToken, "tok-dora-mensal-0001");
  assert.equal(await Subscription.countDocuments({ uid: "dora" }), 1);
  // o app confirma depois com o token novo: mesma conta, sem 409
  assert.equal((await ativar("dora", "onze_motores_anual", "tok-dora-anual-00001")).status, 200);
});

test("reconferência periódica: reconsulta quem vence em até 24 h", async () => {
  publicar("tok-func-0000000001", compra({ uid: "func", dias: 0.5, ordem: "GPA.7777", ack: true }));
  assert.equal((await ativar("func", "onze_motores_mensal", "tok-func-0000000001")).status, 200);
  publicar("tok-func-0000000001", compra({ uid: "func", dias: 30, ordem: "GPA.7777..0", ack: true }));
  const r = await reconferirAssinaturasPlay();
  assert.ok(r.conferidas >= 1);
  const s = await Subscription.findOne({ uid: "func" }).lean();
  assert.ok(new Date(s.endDate) > new Date(Date.now() + 29 * DIA));
  // func volta a ser grátis para os testes seguintes
  await Subscription.deleteOne({ uid: "func" });
});

// ---------------------------------------------------------------- config, /v2/app e anúncios

test("GET /v2/app traz assinaturaPlay e anuncios; o admin grava googlePlay e ads com validação", async () => {
  const app = await api("GET", "/api/v2/app");
  assert.deepEqual(Object.keys(app.json).sort(), [
    "anuncios",
    "assinaturaPlay",
    "bloquearMotoresGratis",
    "cobranca",
    "forcarAtualizacao",
    "manutencao",
    "mensagemManutencao",
    "versaoMinima",
  ]);
  assert.deepEqual(app.json.assinaturaPlay, { mensal: "onze_motores_mensal", anual: "onze_motores_anual" });
  assert.deepEqual(app.json.anuncios, { ativo: false, banner: true, intersticialMinutos: 0, intersticialUsos: 5, bannerId: null, intersticialId: null, premiadoId: null });

  const adm = fb("adm");
  assert.equal((await api("POST", "/api/config", { token: fb("alice"), corpo: { ads: { enabled: true } } })).status, 403);
  for (const ruim of [
    { googlePlay: { monthlyProductId: "Com Espaço" } },
    { googlePlay: { annualProductId: "" } },
    { googlePlay: { monthlyProductId: "a".repeat(101) } },
    { ads: { enabled: "sim" } },
    { ads: { interstitialEveryMinutes: 2 } },
    { ads: { interstitialEveryMinutes: 121 } },
    { ads: { interstitialEveryMinutes: 5.5 } },
    { ads: { interstitialEveryUses: 1 } },
    { ads: { interstitialEveryUses: 51 } },
    { ads: { interstitialEveryUses: "5" } },
    { ads: { bannerUnitId: "qualquer-coisa" } },
    { ads: { interstitialUnitId: `ca-app-pub-1/${"9".repeat(100)}` } },
  ]) {
    const r = await api("POST", "/api/config", { token: adm, corpo: ruim });
    assert.equal(r.status, 400, JSON.stringify(ruim));
    assert.equal(r.json.codigo, "CONFIG_INVALIDA");
  }
  const ok = await api("POST", "/api/config", {
    token: adm,
    corpo: {
      googlePlay: { monthlyProductId: "premium.mensal_v2", annualProductId: "premium.anual_v2" },
      ads: { enabled: true, banner: false, interstitialEveryMinutes: 10, interstitialEveryUses: 8, bannerUnitId: "ca-app-pub-123/456", interstitialUnitId: "ca-app-pub-123/789" },
    },
  });
  assert.equal(ok.status, 200);
  const dep = await api("GET", "/api/v2/app");
  assert.deepEqual(dep.json.assinaturaPlay, { mensal: "premium.mensal_v2", anual: "premium.anual_v2" });
  assert.deepEqual(dep.json.anuncios, { ativo: true, banner: false, intersticialMinutos: 10, intersticialUsos: 8, bannerId: "ca-app-pub-123/456", intersticialId: "ca-app-pub-123/789", premiadoId: null });
  // 0 = o app novo também vai pelo tempo
  assert.equal((await api("POST", "/api/config", { token: adm, corpo: { ads: { interstitialEveryUses: 0 } } })).status, 200);
  assert.equal((await api("GET", "/api/v2/app")).json.anuncios.intersticialUsos, 0);
  await api("POST", "/api/config", { token: adm, corpo: { ads: { interstitialEveryUses: 5 } } });
  await api("POST", "/api/config", { token: adm, corpo: { ads: { bannerUnitId: "", interstitialUnitId: "" } } });
  assert.equal((await api("GET", "/api/v2/app")).json.anuncios.bannerId, null);
  // volta os produtos padrão para os outros testes
  await api("POST", "/api/config", { token: adm, corpo: { googlePlay: { monthlyProductId: "onze_motores_mensal", annualProductId: "onze_motores_anual" } } });
});

test("mostrarAnuncios em /v2/me (plano.mostrarAnuncios): grátis vê; pago, admin e funcionário de conta paga não", async () => {
  // anúncios ligados pelo teste anterior; alice está vencida (grátis) e bob tem anual ativo
  assert.equal((await api("GET", "/api/v2/me", { token: fb("alice") })).json.plano.mostrarAnuncios, true);
  assert.equal((await api("GET", "/api/v2/me", { token: fb("bob") })).json.plano.mostrarAnuncios, false);
  assert.equal((await api("GET", "/api/v2/me", { token: fb("adm") })).json.plano.mostrarAnuncios, false);

  await Funcionario.create({ uid: "bob", nome: "F", email: "func@t.com", ativo: true });
  assert.equal((await api("GET", "/api/v2/me", { token: fb("func") })).json.plano.mostrarAnuncios, false);
  await Funcionario.deleteMany({});
  await Funcionario.create({ uid: "alice", nome: "F", email: "func@t.com", ativo: true });
  assert.equal((await api("GET", "/api/v2/me", { token: fb("func") })).json.plano.mostrarAnuncios, true);
  await Funcionario.deleteMany({});

  await api("POST", "/api/config", { token: fb("adm"), corpo: { ads: { enabled: false } } });
  assert.equal((await api("GET", "/api/v2/me", { token: fb("alice") })).json.plano.mostrarAnuncios, false);
});

test("/app-ads.txt: 404 sem variável; com ela devolve text/plain", async () => {
  delete process.env.ADMOB_APP_ADS_TXT;
  assert.equal((await api("GET", "/app-ads.txt")).status, 404);
  process.env.ADMOB_APP_ADS_TXT = "google.com, pub-1234, DIRECT, f08c47fec0942fa0";
  const r = await api("GET", "/app-ads.txt");
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type"), /^text\/plain/);
  assert.equal(r.texto.trim(), "google.com, pub-1234, DIRECT, f08c47fec0942fa0");
});

test("endereço que não existe (a raiz inclusive): navegador vê a página com o desenho; o app recebe JSON; o resto continua", async () => {
  const NAVEGADOR = { Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" };
  for (const caminho of ["/", "/qualquer-coisa", "/wp-admin/", "/api/rota-que-nao-existe"]) {
    const r = await api("GET", caminho, { headers: NAVEGADOR });
    assert.equal(r.status, 404, caminho);
    assert.match(r.headers.get("content-type"), /^text\/html/, caminho);
    assert.match(r.texto, /Esta página não existe/, caminho);
    assert.match(r.texto, /<svg[^>]+role="img"/, caminho);
    assert.doesNotMatch(r.texto, /API Onze Motores|endpoints|webhook/, caminho);
    const nonce = r.headers.get("content-security-policy").match(/'nonce-([^']+)'/)[1];
    assert.ok(r.texto.includes(`<script nonce="${nonce}">`), caminho);
    assert.equal(r.headers.get("cache-control"), "no-store");
  }
  // O app (axios) e programas recebem JSON curto, sem a lista de rotas.
  for (const [metodo, caminho, accept] of [["GET", "/", "application/json, text/plain, */*"], ["GET", "/api/rota-que-nao-existe", "application/json, text/plain, */*"], ["GET", "/", "*/*"], ["POST", "/qualquer-coisa", "text/html"]]) {
    const r = await api(metodo, caminho, { headers: { Accept: accept } });
    assert.equal(r.status, 404, `${metodo} ${caminho}`);
    assert.deepEqual(r.json, { success: false, codigo: "NAO_ENCONTRADO", message: "Endereço não encontrado." });
  }
  // O que precisa ficar no ar continua: API, páginas da Google Play e o painel.
  assert.equal((await api("GET", "/api/health")).status, 200);
  assert.equal((await api("GET", "/privacidade", { headers: NAVEGADOR })).status, 200);
  assert.equal((await api("GET", "/termos", { headers: NAVEGADOR })).status, 200);
  assert.equal((await api("GET", "/excluir-conta", { headers: NAVEGADOR })).status, 200);
  assert.notEqual((await api("GET", "/painel-admin/", { headers: NAVEGADOR })).status, 404);
});

// ---------------------------------------------------------------- exclusão de conta

// Imagens mínimas que passam na conferência de tipo (os primeiros bytes de um PNG e de um JPEG).
const png = () => `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 1)]).toString("base64")}`;
const jpeg = () => `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 2)]).toString("base64")}`;
const prova = (extra = {}) => ({
  confirmacao: "EXCLUIR",
  assinatura: png(),
  nomeAssinatura: "Fulano de Tal",
  selfie: jpeg(),
  provaDeVida: { gestos: ["center", "blink", "turnLeft"], concluidaEm: new Date().toISOString() },
  app: { versao: "2.0.0", plataforma: "android" },
  ...extra,
});

test("POST /v2/conta/excluir: pede assinatura e prova de vida; esconde a conta e só apaga depois de 30 dias", async () => {
  const apagados = [];
  definirProvedorArmazenamento({ disponivel: () => true, enviar: async () => ({ id: "x" }), apagar: async (id) => void apagados.push(id) });
  await Subscription.create({
    uid: "del",
    status: "active",
    plan: "monthly",
    provider: "google_play",
    endDate: new Date(Date.now() + 10 * DIA),
    googlePlay: { purchaseToken: "tok-del-0000000001", autoRenewing: true },
  });
  // fotos guardadas no banco: a do motor A só o "del" usa; a do cliente também está no motor C de outra conta (fica)
  const so = "a".repeat(32);
  const compartilhada = "b".repeat(32);
  const url = (id) => `https://api.onzemotores.com.br/api/v2/midia/arquivo?id=${id}`;
  await Motor.create([{ uid: "del", marca: "A", fotoPlacaUrl: url(so) }, { uid: "del", marca: "B" }, { uid: "outro", marca: "C", fotosMotorUrls: [url(compartilhada)] }]);
  await Client.create([{ uid: "del", nome: "Cliente", fotos: [url(compartilhada)] }, { uid: "outro", nome: "Outro" }]);
  await Arquivo.create({ uid: "del", driveId: "drive-del-1", url: "http://x", finalidade: "logo", mime: "image/png", tamanho: 1 });
  await UsoDiario.create({ uid: "del", dia: "2026-12-05", recurso: "gerarPdf", total: 1 });
  await UserPushToken.create({ userId: "del", expoPushToken: "ExponentPushToken[del-1]" });
  // Catálogo com os motores de todas as contas (como na produção), para ver o do "del" sumir.
  await AppConfig.updateOne({ key: "settings" }, { $set: { "freeTier.canOnlySeeOwnMotors": false } });
  await PaymentReceipt.collection.insertOne({
    uid: "del",
    planType: "monthly",
    planName: "Plano Mensal",
    amount: 2990,
    amountFormatted: "R$ 29,90",
    paymentDate: new Date(),
    receiptNumber: "R-1",
    email: "del@t.com",
    nome: "Del",
    stripeCustomerId: "cus_1",
  });
  const acervoAntes = await AcervoMotor.countDocuments();

  // Sem login, sem a palavra, admin e app antigo (só a palavra): nada muda.
  assert.equal((await api("POST", "/api/v2/conta/excluir", { corpo: prova() })).status, 401);
  assert.equal((await api("POST", "/api/v2/conta/excluir", { token: fb("del"), corpo: {} })).status, 400);
  assert.equal((await api("POST", "/api/v2/conta/excluir", { token: fb("del"), corpo: prova({ confirmacao: "excluir" }) })).status, 400);
  assert.equal((await api("POST", "/api/v2/conta/excluir", { token: fb("adm"), corpo: prova() })).status, 400);
  assert.ok(await User.exists({ uid: "adm" }));
  const antigo = await api("POST", "/api/v2/conta/excluir", { token: fb("del"), corpo: { confirmacao: "EXCLUIR" } });
  assert.equal(antigo.status, 400);
  assert.equal(antigo.json.codigo, "PROVA_OBRIGATORIA");
  // Imagens que não são o que dizem, prova de vida com um gesto só.
  const falsa = await api("POST", "/api/v2/conta/excluir", { token: fb("del"), corpo: prova({ assinatura: `data:image/png;base64,${Buffer.alloc(300, 7).toString("base64")}` }) });
  assert.equal(falsa.json.codigo, "ASSINATURA_INVALIDA");
  assert.equal((await api("POST", "/api/v2/conta/excluir", { token: fb("del"), corpo: prova({ selfie: png() }) })).json.codigo, "FOTO_INVALIDA");
  assert.equal((await api("POST", "/api/v2/conta/excluir", { token: fb("del"), corpo: prova({ provaDeVida: { gestos: ["center"], concluidaEm: new Date().toISOString() } }) })).status, 400);
  assert.equal(await ExclusaoConta.countDocuments({ uid: "del" }), 0);

  // O catálogo de outra conta ainda mostra o motor do "del".
  const catalogo = async () => (await api("GET", "/api/v2/motores?mostrar=todos&limite=100", { token: fb("outro") })).json;
  const marcas = (j) => JSON.stringify(j);
  assert.match(marcas(await catalogo()), /"marca":"A"/);

  const r = await api("POST", "/api/v2/conta/excluir", { token: fb("del"), corpo: prova() });
  assert.equal(r.status, 200);
  assert.equal(r.json.agendada, true);
  assert.equal(r.json.diasParaApagar, 30);
  assert.equal(r.json.assinaturaPlayAtiva, true);
  const apagarEm = new Date(r.json.apagarEm);
  assert.ok(Math.abs(apagarEm - Date.now() - 30 * DIA) < 60_000);
  // Repetir não cria outro pedido nem muda a data.
  const r2 = await api("POST", "/api/v2/conta/excluir", { token: fb("del"), corpo: prova() });
  assert.equal(r2.json.apagarEm, r.json.apagarEm);
  assert.equal(await ExclusaoConta.countDocuments({ uid: "del" }), 1);

  // Nada foi apagado ainda; a conta some: /me avisa, o resto recusa, o catálogo esconde, os avisos param.
  for (const M of [Motor, Client, Arquivo, UsoDiario, Subscription, User]) assert.ok((await M.countDocuments({ uid: "del" })) > 0, M.modelName);
  assert.equal(await UserPushToken.countDocuments({ userId: "del" }), 0);
  const me = await api("GET", "/api/v2/me", { token: fb("del") });
  assert.equal(me.status, 200);
  assert.equal(me.json.exclusao.apagarEm, r.json.apagarEm);
  const bloqueado = await api("GET", "/api/v2/motores", { token: fb("del") });
  assert.equal(bloqueado.status, 403);
  assert.equal(bloqueado.json.codigo, "CONTA_EM_EXCLUSAO");
  assert.doesNotMatch(marcas(await catalogo()), /"marca":"A"/);
  assert.match(marcas(await catalogo()), /"marca":"C"/);
  const pedido = await ExclusaoConta.findOne({ uid: "del" }).lean();
  assert.equal(pedido.situacao, "agendada");
  assert.equal(pedido.email, "del@t.com");
  assert.equal(pedido.nomeAssinatura, "Fulano de Tal");
  assert.equal(pedido.assinatura.mime, "image/png");
  assert.equal(pedido.selfie.mime, "image/jpeg");
  assert.deepEqual(pedido.provaDeVida.gestos, ["center", "blink", "turnLeft"]);

  // Antes do prazo, a tarefa não apaga nada.
  assert.deepEqual(await executarExclusoesVencidas(new Date(Date.now() + 29 * DIA)), { apagadas: 0, falhas: 0 });
  assert.ok(await User.exists({ uid: "del" }));

  // Depois dos 30 dias: tudo do uid sai, o recibo fica sem nome, a prova fica por 5 anos.
  assert.deepEqual(await executarExclusoesVencidas(new Date(Date.now() + 31 * DIA)), { apagadas: 1, falhas: 0 });
  for (const M of [Motor, Client, Arquivo, UsoDiario, Subscription, User]) assert.equal(await M.countDocuments({ uid: "del" }), 0, M.modelName);
  assert.deepEqual(apagados, ["drive-del-1", "a".repeat(32)]);
  assert.equal(await Motor.countDocuments({ uid: "outro" }), 1);
  assert.equal(await Client.countDocuments({ uid: "outro" }), 1);
  assert.equal(await AcervoMotor.countDocuments(), acervoAntes);
  const recibo = await PaymentReceipt.collection.findOne({ receiptNumber: "R-1" });
  assert.ok(recibo, "recibo mantido");
  assert.notEqual(recibo.uid, "del");
  assert.equal(recibo.anonimizado, true);
  assert.equal(recibo.email, undefined);
  assert.equal(recibo.nome, undefined);
  assert.equal(recibo.stripeCustomerId, undefined);
  const feito = await ExclusaoConta.findOne({ uid: "del" }).lean();
  assert.equal(feito.situacao, "apagada");
  assert.equal(feito.resumo.motores, 2);
  assert.equal(feito.resumo.usuarios, 1);
  assert.equal(feito.resumo.arquivosMantidosPorOutraConta, 1);
  assert.ok(feito.assinatura?.dados && feito.selfie?.dados, "a prova fica");
  const anos = (new Date(feito.guardarAte) - new Date(feito.apagadaEm)) / (365 * DIA);
  assert.ok(anos > 4.99 && anos < 5.01);
  // Rodar de novo não apaga nada a mais.
  assert.deepEqual(await executarExclusoesVencidas(new Date(Date.now() + 40 * DIA)), { apagadas: 0, falhas: 0 });

  const denovo = await apagarDadosDaConta("del"); // idempotente
  assert.ok(Object.values(denovo).every((v) => v === 0));
  await AppConfig.updateOne({ key: "settings" }, { $unset: { "freeTier.canOnlySeeOwnMotors": "" } });
  definirProvedorArmazenamento();
});

test("POST /v2/conta/excluir/cancelar: dentro dos 30 dias tudo volta e a assinatura e a foto saem do registro", async () => {
  await Motor.create({ uid: "volta", marca: "Volta" });
  const r = await api("POST", "/api/v2/conta/excluir", { token: fb("volta"), corpo: prova() });
  assert.equal(r.status, 200);
  assert.equal((await api("GET", "/api/v2/motores", { token: fb("volta") })).status, 403);

  const c = await api("POST", "/api/v2/conta/excluir/cancelar", { token: fb("volta"), corpo: {} });
  assert.equal(c.status, 200);
  assert.equal(c.json.cancelada, true);
  const me = await api("GET", "/api/v2/me", { token: fb("volta") });
  assert.equal(me.json.exclusao, null);
  assert.equal((await api("GET", "/api/v2/motores", { token: fb("volta") })).status, 200);
  const reg = await ExclusaoConta.findOne({ uid: "volta" }).lean();
  assert.equal(reg.situacao, "cancelada");
  assert.equal(reg.assinatura, undefined);
  assert.equal(reg.selfie, undefined);
  assert.ok(reg.guardarAte > new Date());
  // Cancelar de novo não quebra; a tarefa não apaga quem voltou.
  assert.equal((await api("POST", "/api/v2/conta/excluir/cancelar", { token: fb("volta"), corpo: {} })).json.cancelada, false);
  assert.deepEqual(await executarExclusoesVencidas(new Date(Date.now() + 31 * DIA)), { apagadas: 0, falhas: 0 });
  assert.ok(await User.exists({ uid: "volta" }));
  assert.equal(await Motor.countDocuments({ uid: "volta" }), 1);
  // Pode pedir de novo depois de voltar.
  assert.equal((await api("POST", "/api/v2/conta/excluir", { token: fb("volta"), corpo: prova() })).status, 200);
  assert.equal(await ExclusaoConta.countDocuments({ uid: "volta" }), 2);
  await api("POST", "/api/v2/conta/excluir/cancelar", { token: fb("volta"), corpo: {} });
});

// ---------------------------------------------------------------- pedido de exclusão

test("pedido público de exclusão + conclusão pelo admin", async () => {
  assert.equal((await api("POST", "/api/public/pedido-exclusao", { corpo: { email: "nao-e-email" } })).status, 400);
  assert.equal((await api("POST", "/api/public/pedido-exclusao", { corpo: { email: "a@t.com", motivo: "x".repeat(1001) } })).status, 400);
  assert.equal((await api("POST", "/api/public/pedido-exclusao", { corpo: { email: `${"a".repeat(200)}@t.com` } })).status, 400);

  const a = await api("POST", "/api/public/pedido-exclusao", { corpo: { email: "Outro@T.com", motivo: "não uso mais" } });
  assert.equal(a.status, 201);
  // Envio repetido do mesmo e-mail (clique duplo) devolve o pedido pendente, sem criar outro.
  const a2 = await api("POST", "/api/public/pedido-exclusao", { corpo: { email: "outro@t.com" } });
  assert.equal(a2.status, 201);
  assert.equal(a2.json.data.id, a.json.data.id);
  const b = await api("POST", "/api/public/pedido-exclusao", { corpo: { email: "fantasma@t.com" } });
  assert.equal(b.status, 201);

  assert.equal((await api("GET", "/api/v2/admin/pedidos-exclusao", { token: fb("alice") })).status, 403);
  assert.equal((await api("GET", "/api/v2/admin/pedidos-exclusao")).status, 401);
  const lista = await api("GET", "/api/v2/admin/pedidos-exclusao", { token: fb("adm") });
  assert.equal(lista.status, 200);
  assert.equal(lista.json.data.length, 2);
  assert.equal(lista.json.data[0].email, "fantasma@t.com"); // mais novo primeiro
  assert.equal(lista.json.data[0].status, "pendente");
  assert.equal(lista.json.data[0].origem, "web");

  assert.equal((await api("POST", "/api/v2/admin/pedidos-exclusao/xyz/concluir", { token: fb("adm"), corpo: {} })).status, 400);
  assert.equal((await api("POST", `/api/v2/admin/pedidos-exclusao/${a.json.data.id}/concluir`, { token: fb("alice"), corpo: {} })).status, 403);

  const nf = await api("POST", `/api/v2/admin/pedidos-exclusao/${b.json.data.id}/concluir`, { token: fb("adm"), corpo: { apagarDados: true } });
  assert.equal(nf.json.data.status, "nao-encontrado");

  const ok = await api("POST", `/api/v2/admin/pedidos-exclusao/${a.json.data.id}/concluir`, { token: fb("adm"), corpo: { apagarDados: true } });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.data.status, "concluido");
  assert.equal(ok.json.data.uid, "outro");
  assert.equal(ok.json.data.resumo.motores, 1);
  assert.equal(await User.countDocuments({ uid: "outro" }), 0);
  assert.equal(await Motor.countDocuments({ uid: "outro" }), 0);
  assert.ok((await PedidoExclusao.findById(a.json.data.id)).concluidoEm);
});

// ---------------------------------------------------------------- páginas públicas

test("páginas públicas: 200 em HTML com o título certo, sem login e com CSS embutido", async () => {
  const casos = [
    ["/privacidade", "Política de Privacidade"],
    ["/termos", "Termos de Serviço"],
    ["/excluir-conta", "Excluir minha conta"],
  ];
  for (const [caminho, titulo] of casos) {
    const r = await api("GET", caminho);
    assert.equal(r.status, 200, caminho);
    assert.match(r.headers.get("content-type"), /^text\/html/);
    assert.ok(r.texto.includes(`<h1>${titulo}</h1>`), caminho);
    assert.ok(r.texto.includes("<style>"));
    assert.equal(/<script|src=|href="https?:/.test(r.texto), false, "sem recursos externos");
    assert.match(r.headers.get("content-security-policy"), /style-src 'unsafe-inline'/);
  }
  assert.ok((await api("GET", "/excluir-conta")).texto.includes("Mais, Perfil, Excluir minha conta"));
});

test("POST /excluir-conta (formulário): cria o pedido, escapa o que foi digitado e valida", async () => {
  const ok = await api("POST", "/excluir-conta", { form: { email: "form@t.com", motivo: "<b>teste</b>" } });
  assert.equal(ok.status, 201);
  assert.ok(ok.texto.includes("Pedido recebido"));
  const p = await PedidoExclusao.findOne({ email: "form@t.com" }).lean();
  assert.equal(p.origem, "web");
  assert.equal(p.status, "pendente");
  assert.equal(p.motivo, "<b>teste</b>");
  const de2 = await api("POST", "/excluir-conta", { form: { email: "form@t.com", motivo: "de novo" } });
  assert.equal(de2.status, 201);
  assert.equal(await PedidoExclusao.countDocuments({ email: "form@t.com" }), 1);

  const ruim = await api("POST", "/excluir-conta", { form: { email: "<script>x</script>", motivo: "m" } });
  assert.equal(ruim.status, 400);
  assert.equal(ruim.texto.includes("<script>x"), false);
  assert.ok(ruim.texto.includes("&lt;script&gt;x"));
});

test("modo estrito: RTDN e pedido público de exclusão seguem abertos (sem login)", async () => {
  process.env.AUTH_MODO = "estrito";
  process.env.GOOGLE_PLAY_RTDN_TOKEN = RTDN;
  try {
    assert.equal((await rtdn(mensagemRtdn("token-que-ninguem-conhece"))).status, 204);
    assert.equal((await api("POST", "/api/public/pedido-exclusao", { corpo: { email: "estrito@t.com" } })).status, 201);
    assert.equal((await api("GET", "/privacidade")).status, 200);
    assert.equal((await api("POST", "/api/v2/assinatura/google-play", { corpo: {} })).status, 401);
  } finally {
    process.env.AUTH_MODO = "transicao";
  }
});
