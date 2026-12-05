/**
 * Anúncio premiado: assistir N anúncios até o fim libera 1 uso da função travada (limite do dia ou função paga).
 * O AdMob avisa o servidor com a URL assinada (aqui, por uma chave de teste no lugar da chave da Google).
 * Banco próprio (onze-motores-test-premiado).
 */
import "./_suporte/ambiente-premiado.js";
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import mongoose from "mongoose";
import { buildApp } from "../src/app.js";
import { definirFonteCertificados } from "../src/services/firebaseAuth.service.js";
import { calcularLiberacoes, configPremiado, definirFonteChavesSsv } from "../src/services/anuncioPremiado.service.js";
import User from "../src/models/User.js";
import Subscription from "../src/models/Subscription.js";
import AppConfig from "../src/models/AppConfig.js";
import RecompensaAnuncio from "../src/models/RecompensaAnuncio.js";
import { criarEmissor } from "./_suporte/firebase.js";

const BANCO = "onze-motores-test-premiado";
const BLOCO = "ca-app-pub-1111111111111111/2222222222";
let servidor;
let base;
const emissor = criarEmissor();
const fb = (uid) => emissor.emitir({ sub: uid, email: `${uid}@t.com` });

// Chave de teste no papel da chave do AdMob (ECDSA P-256, como a da Google).
const { privateKey: chavePrivada, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const KEY_ID = "3335741209";
const pemPublico = publicKey.export({ type: "spki", format: "pem" });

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
    /* texto */
  }
  return { status: resp.status, json, texto: txt };
}

let seq = 0;
/** URL que o AdMob chamaria, assinada como a Google assina (tudo antes de &signature=). */
function urlDoAdmob({ uid, recurso, transacao = `tx-${++seq}`, assinarCom = chavePrivada, keyId = KEY_ID, semUsuario = false } = {}) {
  const p = new URLSearchParams();
  p.set("ad_network", "5450213213286189855");
  p.set("ad_unit", "2222222222");
  if (recurso) p.set("custom_data", recurso);
  p.set("reward_amount", "1");
  p.set("reward_item", "uso");
  p.set("timestamp", String(Date.now()));
  p.set("transaction_id", transacao);
  if (!semUsuario && uid) p.set("user_id", uid);
  const msg = p.toString();
  const sig = crypto.sign("sha256", Buffer.from(msg), { key: assinarCom, dsaEncoding: "der" }).toString("base64url");
  return `/api/admob/recompensa?${msg}&signature=${sig}&key_id=${keyId}`;
}
const assistir = (uid, recurso, extra) => api("GET", urlDoAdmob({ uid, recurso, ...extra }));
const me = async (uid) => (await api("GET", "/api/v2/me", { token: fb(uid) })).json;
const usar = (uid, recurso) => api("POST", `/api/v2/uso/${recurso}`, { token: fb(uid), corpo: {} });

before(async () => {
  assert.ok(process.env.MONGODB_URI.endsWith(`/${BANCO}`));
  await mongoose.connect(process.env.MONGODB_URI);
  await mongoose.connection.dropDatabase();
  await mongoose.syncIndexes();
  definirFonteCertificados(emissor.fonte);
  definirFonteChavesSsv(async () => [{ id: KEY_ID, pem: pemPublico }]);
  await User.create(["ana", "bia", "caio", "paga", "adm"].map((uid) => ({ uid, email: `${uid}@t.com`, name: uid, ...(uid === "adm" ? { role: "admin" } : {}) })));
  await Subscription.create({ uid: "paga", status: "active", plan: "monthly", endDate: new Date("2099-01-01") });
  await AppConfig.create({
    key: "settings",
    pricing: { monthly: 29.9, annual: 288 },
    freeTier: { maxMotors: 3, canGeneratePDF: false },
    general: { minVersion: "2.0.0" },
    freeFeatures: { gerarPdf: { mode: "pago" }, abrirFicha: { mode: "limite", perDay: 1 }, induzido: { mode: "livre" } },
    ads: { rewardedEnabled: true, rewardedUnitId: BLOCO, rewardedAdsPerUnlock: 3, rewardedMaxPerDay: 2 },
  });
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
  definirFonteChavesSsv();
  delete process.env.RECOMPENSA_SEM_VERIFICACAO;
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test("calcularLiberacoes: a cada N anúncios da mesma função, 1 uso; teto por dia somando todas; livres não contam", () => {
  const ev = (recurso, s) => ({ recurso, em: new Date(2026, 11, 5, 10, 0, s) });
  const eventos = [ev("a", 1), ev("b", 2), ev("a", 3), ev("a", 4), ev("b", 5), ev("livre", 6), ev("b", 7), ev("a", 8)];
  const r = calcularLiberacoes(eventos, { porLiberacao: 3, maxPorDia: 5 }, (k) => k !== "livre");
  assert.deepEqual(r, { creditos: { a: 1, b: 1 }, progresso: { a: 1 }, liberadas: 2 });
  // Teto: depois de 1 liberação no dia, o resto não conta.
  assert.deepEqual(calcularLiberacoes(eventos, { porLiberacao: 3, maxPorDia: 1 }, (k) => k !== "livre").creditos, { a: 1 });
  // Fora de ordem: vale a hora em que foi assistido.
  assert.deepEqual(calcularLiberacoes([ev("a", 9), ev("a", 1)], { porLiberacao: 2, maxPorDia: 3 }).creditos, { a: 1 });
});

test("configPremiado: padrões e limites", () => {
  assert.deepEqual(configPremiado(null), { ativo: false, unitId: null, porLiberacao: 3, maxPorDia: 3, funcoesPagas: true });
  const c = configPremiado({ ads: { rewardedEnabled: true, rewardedUnitId: "lixo", rewardedAdsPerUnlock: 50, rewardedMaxPerDay: 2, rewardedPaidFunctions: false } });
  assert.deepEqual(c, { ativo: true, unitId: null, porLiberacao: 3, maxPorDia: 2, funcoesPagas: false });
});

test("aviso do AdMob: assinatura errada ou ausente 400; certo grava uma vez só; sem usuário (teste do AdMob) 200 sem gravar", async () => {
  const outra = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey;
  assert.equal((await api("GET", "/api/admob/recompensa")).status, 400);
  assert.equal((await api("GET", "/api/admob/recompensa?user_id=ana&custom_data=gerarPdf")).status, 400);
  assert.equal((await assistir("ana", "gerarPdf", { assinarCom: outra })).status, 400);
  assert.equal((await assistir("ana", "gerarPdf", { keyId: "999" })).status, 400);
  // Mexer em qualquer campo depois de assinado derruba a assinatura.
  const adulterada = urlDoAdmob({ uid: "ana", recurso: "gerarPdf" }).replace("user_id=ana", "user_id=bia");
  assert.equal((await api("GET", adulterada)).status, 400);
  assert.equal(await RecompensaAnuncio.countDocuments({}), 0);

  const url = urlDoAdmob({ uid: "caio", recurso: "gerarPdf", transacao: "tx-unica" });
  const r = await api("GET", url);
  assert.deepEqual([r.status, r.texto], [200, "ok"]);
  assert.equal((await api("GET", url)).status, 200); // o AdMob repetiu o aviso
  assert.equal(await RecompensaAnuncio.countDocuments({ uid: "caio" }), 1);

  assert.equal((await assistir("caio", "gerarPdf", { semUsuario: true })).status, 200);
  assert.equal((await assistir("caio", "funcaoQueNaoExiste")).status, 200);
  assert.equal(await RecompensaAnuncio.countDocuments({ uid: "caio" }), 1);
  await RecompensaAnuncio.deleteMany({});
});

test("3 anúncios liberam 1 uso da função paga (e a permissão antiga do PDF); depois de usar volta a travar", async () => {
  let m = await me("ana");
  assert.deepEqual(m.recompensa, { disponivel: true, porLiberacao: 3, maxPorDia: 2, liberadasHoje: 0, progresso: {}, funcoesPagas: true });
  assert.equal(m.recursos.gerarPdf.modo, "pago");
  assert.equal(m.permissoes.gerarPdf, false);
  assert.equal(m.app.anuncios.premiadoId, BLOCO);

  await assistir("ana", "gerarPdf");
  await assistir("ana", "gerarPdf");
  m = await me("ana");
  assert.deepEqual(m.recompensa.progresso, { gerarPdf: 2 });
  assert.equal(m.recursos.gerarPdf.modo, "pago");
  assert.equal((await usar("ana", "gerarPdf")).json.codigo, "RECURSO_PAGO");

  await assistir("ana", "gerarPdf");
  m = await me("ana");
  assert.deepEqual(m.recursos.gerarPdf, { modo: "limite", porDia: 1, usadosHoje: 0, porAnuncio: 1 });
  assert.equal(m.permissoes.gerarPdf, true);
  assert.deepEqual([m.recompensa.liberadasHoje, m.recompensa.progresso, m.recompensa.disponivel], [1, {}, true]);

  assert.equal((await usar("ana", "gerarPdf")).status, 200);
  const r = await usar("ana", "gerarPdf");
  assert.deepEqual([r.status, r.json.codigo], [403, "LIMITE_DIARIO"]);
  m = await me("ana");
  assert.deepEqual(m.recursos.gerarPdf, { modo: "limite", porDia: 1, usadosHoje: 1, porAnuncio: 1 });
});

test("limite do dia acabado: 3 anúncios dão +1; teto do dia desliga o botão e anúncio a mais não libera", async () => {
  assert.equal((await usar("ana", "abrirFicha")).status, 200);
  assert.equal((await usar("ana", "abrirFicha")).json.codigo, "LIMITE_DIARIO");
  for (let i = 0; i < 3; i++) await assistir("ana", "abrirFicha");
  let m = await me("ana");
  assert.deepEqual(m.recursos.abrirFicha, { modo: "limite", porDia: 2, usadosHoje: 1, porAnuncio: 1 });
  assert.deepEqual([m.recompensa.liberadasHoje, m.recompensa.disponivel], [2, false]); // teto de 2 por dia
  assert.equal((await usar("ana", "abrirFicha")).status, 200);
  assert.equal((await usar("ana", "abrirFicha")).json.codigo, "LIMITE_DIARIO");

  for (let i = 0; i < 3; i++) await assistir("ana", "gerarPdf");
  m = await me("ana");
  assert.equal(m.recursos.gerarPdf.porDia, 1); // passou do teto: não ganhou outro
  // Função livre não precisa de anúncio e não conta.
  for (let i = 0; i < 3; i++) await assistir("bia", "induzido");
  assert.deepEqual((await me("bia")).recompensa.progresso, {});
});

test("sem liberar funções pagas: só o limite do dia aceita anúncio; quem paga, admin e premiado desligado não veem", async () => {
  await AppConfig.updateOne({ key: "settings" }, { $set: { "ads.rewardedPaidFunctions": false } });
  for (let i = 0; i < 3; i++) await assistir("bia", "gerarPdf");
  let m = await me("bia");
  assert.equal(m.recursos.gerarPdf.modo, "pago");
  assert.deepEqual([m.recompensa.liberadasHoje, m.recompensa.funcoesPagas], [0, false]);
  await AppConfig.updateOne({ key: "settings" }, { $set: { "ads.rewardedPaidFunctions": true } });

  m = await me("paga");
  assert.equal(m.recompensa.disponivel, false);
  assert.equal((await me("adm")).recompensa.disponivel, false);

  await AppConfig.updateOne({ key: "settings" }, { $set: { "ads.rewardedEnabled": false } });
  m = await me("bia");
  assert.equal(m.recompensa.disponivel, false);
  // O que já foi ganho hoje continua valendo mesmo com o premiado desligado.
  assert.equal(m.recursos.gerarPdf.modo, "limite");
  await AppConfig.updateOne({ key: "settings" }, { $set: { "ads.rewardedEnabled": true, "ads.rewardedUnitId": "" } });
  assert.equal((await me("caio")).recompensa.disponivel, false); // sem bloco não há anúncio de verdade para assistir
  await AppConfig.updateOne({ key: "settings" }, { $set: { "ads.rewardedUnitId": BLOCO } });
});

test("recompensa de teste: só com RECOMPENSA_SEM_VERIFICACAO=1 fora de produção", async () => {
  const pedir = () => api("POST", "/api/v2/anuncios/recompensa-teste", { token: fb("caio"), corpo: { recurso: "abrirFicha" } });
  assert.equal((await pedir()).status, 404);
  process.env.RECOMPENSA_SEM_VERIFICACAO = "1";
  try {
    assert.equal((await api("POST", "/api/v2/anuncios/recompensa-teste", { token: fb("caio"), corpo: { recurso: "x" } })).status, 400);
    assert.equal((await pedir()).status, 201);
    assert.deepEqual((await me("caio")).recompensa.progresso, { abrirFicha: 1 });
    process.env.NODE_ENV = "production";
    assert.equal((await pedir()).status, 404);
  } finally {
    process.env.NODE_ENV = "test";
    delete process.env.RECOMPENSA_SEM_VERIFICACAO;
  }
  assert.equal((await api("POST", "/api/v2/anuncios/recompensa-teste", { corpo: { recurso: "abrirFicha" } })).status, 401);
});

test("admin grava o premiado com validação; /v2/app mostra o bloco", async () => {
  const salvar = (ads) => api("POST", "/api/config", { token: fb("adm"), corpo: { ads } });
  assert.equal((await salvar({ rewardedAdsPerUnlock: 0 })).status, 400);
  assert.equal((await salvar({ rewardedAdsPerUnlock: 11 })).status, 400);
  assert.equal((await salvar({ rewardedMaxPerDay: 21 })).status, 400);
  assert.equal((await salvar({ rewardedUnitId: "ca-app-pub-1~2" })).status, 400);
  assert.equal((await salvar({ rewardedEnabled: "sim" })).status, 400);
  const r = await salvar({ rewardedEnabled: true, rewardedUnitId: " ca-app-pub-3/4 ", rewardedAdsPerUnlock: 2, rewardedMaxPerDay: 5, rewardedPaidFunctions: false });
  assert.equal(r.status, 200);
  const a = r.json.data.ads;
  assert.deepEqual([a.rewardedEnabled, a.rewardedUnitId, a.rewardedAdsPerUnlock, a.rewardedMaxPerDay, a.rewardedPaidFunctions], [true, "ca-app-pub-3/4", 2, 5, false]);
  assert.equal((await api("GET", "/api/v2/app")).json.anuncios.premiadoId, "ca-app-pub-3/4");
  assert.equal((await api("POST", "/api/config", { token: fb("ana"), corpo: { ads: { rewardedEnabled: false } } })).status, 403);
});
