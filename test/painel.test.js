/**
 * Painel admin na web (/painel-admin): só admin entra; números da visão geral; motores de todas as contas;
 * cadastro e edição de motor com o mesmo formulário do painel (painel-web/src/lib/motorForm.js) passando pelo
 * validador real; um usuário; ganho do AdMob (OAuth e relatório com a Google trocada por um dublê).
 * Banco próprio (onze-motores-test-painel).
 */
import "./_suporte/ambiente-painel.js";
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { buildApp } from "../src/app.js";
import { definirFonteCertificados } from "../src/services/firebaseAuth.service.js";
import { cifrar, decifrar, definirClienteAdmob, diaBR, lerRelatorio, limparCacheAdmob, montarResumo } from "../src/services/admob.service.js";
import { cobrancaDe, situacaoDaConta } from "../src/controllers/v2/painel.js";
import User from "../src/models/User.js";
import Subscription from "../src/models/Subscription.js";
import Motor from "../src/models/Motor.js";
import Integracao from "../src/models/Integracao.js";
import AppConfig from "../src/models/AppConfig.js";
import AcervoMotor from "../src/models/AcervoMotor.js";
import UsoDiario from "../src/models/UsoDiario.js";
import VideoGarimpo from "../src/models/VideoGarimpo.js";
import { criarEmissor } from "./_suporte/firebase.js";
import { formVazio, formDeMotor, mudancasDoMotor, payloadDeForm, linkDoYoutube, validar } from "../painel-web/src/lib/motorForm.js";
import { semearAcervo } from "../src/utils/acervoSeed.js";
import { gerarChaves } from "../src/utils/acervoNormalizacao.js";

const BANCO = "onze-motores-test-painel";
let servidor;
let base;
const emissor = criarEmissor();
const fb = (uid) => emissor.emitir({ sub: uid, email: `${uid}@t.com` });

async function api(metodo, caminho, { token, corpo, seguir = true } = {}) {
  const resp = await fetch(base + caminho, {
    method: metodo,
    redirect: seguir ? "follow" : "manual",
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
  return { status: resp.status, json, texto: txt, headers: resp.headers };
}

before(async () => {
  assert.ok(process.env.MONGODB_URI.endsWith(`/${BANCO}`));
  await mongoose.connect(process.env.MONGODB_URI);
  await mongoose.connection.dropDatabase();
  await mongoose.syncIndexes();
  definirFonteCertificados(emissor.fonte);
  await User.create([
    { uid: "adm", email: "adm@t.com", name: "Admin", role: "admin" },
    { uid: "ana", email: "ana@t.com", name: "Ana" },
    { uid: "paga", email: "paga@t.com", name: "Paga" },
  ]);
  await Subscription.create([
    { uid: "paga", status: "active", plan: "monthly", endDate: new Date("2099-01-01") },
    { uid: "ana", status: "free", plan: null },
  ]);
  await AppConfig.create({ key: "settings", pricing: { monthly: 29.9, annual: 288 }, freeTier: { maxMotors: 3 } });
  await Motor.create([
    { uid: "ana", marca: "WEG", modelo: "90L", potencia: "2 cv", bobinagem: { fases: 3, polos: 4, ranhuras: 36 } },
    { uid: "ana", marca: "Kohlbach", modelo: "B56", potencia: "1/2 CV", fase: "Monofásico", passe: "1-4-6", temEsquema: true },
    { uid: "adm", marca: "Eberle", modelo: "71", potencia: "0,5 cv", tags: ["bomba"] },
  ]);
  servidor = await new Promise((ok) => {
    const s = buildApp().listen(0, "127.0.0.1", () => ok(s));
  });
  base = `http://127.0.0.1:${servidor.address().port}`;
});

after(async () => {
  servidor.closeAllConnections();
  await new Promise((ok) => servidor.close(ok));
  definirFonteCertificados();
  definirClienteAdmob({ api: () => null, troca: async () => null });
  for (const k of ["ADMOB_OAUTH_CLIENT_ID", "ADMOB_OAUTH_CLIENT_SECRET"]) delete process.env[k];
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test("/api/painel/eu: sem login 401; conta Google que não é admin 403 sem criar usuário; admin 200", async () => {
  assert.equal((await api("GET", "/api/painel/eu")).status, 401);
  const r = await api("GET", "/api/painel/eu", { token: fb("estranho") });
  assert.equal(r.status, 403);
  assert.equal(await User.countDocuments({ uid: "estranho" }), 0, "entrar no painel não cria conta");
  assert.equal((await api("GET", "/api/painel/eu", { token: fb("ana") })).status, 403);
  const ok = await api("GET", "/api/painel/eu", { token: fb("adm") });
  assert.equal(ok.status, 200);
  // Sem PAINEL_DONO_EMAIL (fora de produção) vale o User.role e não há lista de acesso.
  assert.deepEqual(ok.json.data, { uid: "adm", nome: "Admin", email: "adm@t.com", foto: null, dono: false, controleDeAcesso: false });
  // JWT antigo do app (sem prova) não entra; com prova (token de teste local) entra.
  const legado = jwt.sign({ uid: "adm" }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "5m" });
  assert.equal((await api("GET", "/api/painel/eu", { token: legado })).status, 403);
  const comProva = jwt.sign({ uid: "adm", prova: true }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "5m" });
  assert.equal((await api("GET", "/api/painel/eu", { token: comProva })).status, 200);
});

test("rotas do painel: só admin", async () => {
  for (const [metodo, caminho] of [
    ["GET", "/api/v2/admin/painel/resumo"],
    ["GET", "/api/v2/admin/painel/motores"],
    ["GET", "/api/v2/admin/painel/usuarios/ana"],
    ["GET", "/api/v2/admin/painel/acervo/a_1111111111111111"],
    ["PUT", "/api/v2/admin/painel/acervo/a_1111111111111111"],
    ["GET", "/api/v2/admin/admob"],
    ["POST", "/api/v2/admin/admob/conectar"],
    ["POST", "/api/v2/admin/admob/desconectar"],
  ]) {
    assert.equal((await api(metodo, caminho)).status, 401, caminho);
    assert.equal((await api(metodo, caminho, { token: fb("ana"), corpo: metodo === "POST" || metodo === "PUT" ? {} : undefined })).status, 403, caminho);
  }
});

test("situacaoDaConta segue a regra do app", () => {
  const agora = new Date("2026-12-05T12:00:00Z");
  assert.equal(situacaoDaConta({ admin: true }, agora), "admin");
  assert.equal(situacaoDaConta({ status: "active", plan: "monthly", endDate: new Date("2027-01-01") }, agora), "pago");
  assert.equal(situacaoDaConta({ status: "past_due", plan: "monthly" }, agora), "atraso");
  assert.equal(situacaoDaConta({ status: "free", plan: null }, agora), "gratis");
});

test("cobrancaDe: Play, Stripe, cortesia do admin e nenhuma no plano grátis", () => {
  const agora = new Date("2026-12-05T12:00:00Z");
  const futuro = new Date("2027-01-01");
  assert.equal(cobrancaDe(null, agora), null);
  assert.equal(cobrancaDe({ status: "free", plan: null }, agora), null);
  assert.equal(cobrancaDe({ status: "expired", plan: "monthly", endDate: new Date("2026-11-01") }, agora), null);
  assert.equal(cobrancaDe({ status: "active", plan: "monthly", endDate: futuro }, agora), "cortesia");
  assert.equal(cobrancaDe({ status: "active", plan: null, endDate: futuro }, agora), "cortesia");
  assert.equal(cobrancaDe({ status: "free", provider: "google_play", googlePlay: { purchaseToken: "t" } }, agora), "google_play");
  assert.equal(cobrancaDe({ status: "active", plan: "annual", stripeSubscriptionId: "sub_x" }, agora), "stripe");
});

test("resumo: contas, pagantes, motores e séries de 30 dias", async () => {
  const r = await api("GET", "/api/v2/admin/painel/resumo", { token: fb("adm") });
  assert.equal(r.status, 200);
  const d = r.json.data;
  assert.equal(d.contas.total, 3);
  assert.equal(d.contas.admin, 1);
  assert.equal(d.contas.pago, 1);
  assert.equal(d.pagantes.mensal, 1);
  assert.equal(d.motores.total, 3);
  assert.equal(d.motores.daContaAdmin, 1);
  assert.equal(d.motores.contasComMotor, 2);
  assert.equal(d.series.contasNovas.length, 30);
  assert.equal(d.series.contasNovas.at(-1).n, 3);
  assert.equal(typeof d.sistema.manutencao, "boolean");
});

test("motores: todas as contas, só os do admin, de uma pessoa, busca e paginação", async () => {
  const adm = fb("adm");
  const todos = await api("GET", "/api/v2/admin/painel/motores", { token: adm });
  assert.equal(todos.status, 200);
  assert.equal(todos.json.data.total, 3);
  const eberle = todos.json.data.itens.find((m) => m.marca === "Eberle");
  assert.deepEqual(eberle.dono, { uid: "adm", nome: "Admin", email: "adm@t.com", admin: true, eu: true });
  const weg = todos.json.data.itens.find((m) => m.marca === "WEG");
  assert.deepEqual([weg.fase, weg.polos, weg.ranhuras, weg.dono.eu], [3, 4, 36, false]);
  const legado = todos.json.data.itens.find((m) => m.marca === "Kohlbach");
  assert.equal(legado.fase, 1, "fase do texto antigo");

  assert.deepEqual(
    (await api("GET", "/api/v2/admin/painel/motores?dono=admin", { token: adm })).json.data.itens.map((m) => m.marca),
    ["Eberle"],
  );
  assert.equal((await api("GET", "/api/v2/admin/painel/motores?uid=ana", { token: adm })).json.data.total, 2);
  assert.deepEqual(
    (await api("GET", "/api/v2/admin/painel/motores?q=bomba", { token: adm })).json.data.itens.map((m) => m.marca),
    ["Eberle"],
  );
  assert.equal((await api("GET", "/api/v2/admin/painel/motores?q=.*", { token: adm })).json.data.total, 0, "busca é texto, não expressão");
  const p2 = await api("GET", "/api/v2/admin/painel/motores?limite=2&pagina=2", { token: adm });
  assert.deepEqual([p2.json.data.total, p2.json.data.pagina, p2.json.data.limite, p2.json.data.itens.length], [3, 2, 2, 1]);
});

test("motor: como está gravado, sem o desenho antigo; 400 e 404", async () => {
  const adm = fb("adm");
  assert.equal((await api("GET", "/api/v2/admin/painel/motores/nao-e-id", { token: adm })).status, 400);
  assert.equal((await api("GET", `/api/v2/admin/painel/motores/${new mongoose.Types.ObjectId()}`, { token: adm })).status, 404);
  const k = await Motor.findOne({ marca: "Kohlbach" }).lean();
  const r = await api("GET", `/api/v2/admin/painel/motores/${k._id}`, { token: adm });
  assert.equal(r.status, 200);
  assert.equal(r.json.data.motor.id, String(k._id));
  assert.equal(r.json.data.motor.passe, "1-4-6");
  assert.equal(r.json.data.motor.esquemaLigacao, undefined);
  assert.equal(r.json.data.temDesenhoAntigo, true);
  assert.equal(r.json.data.dono.uid, "ana");
});

test("acervo pelo painel: admin lista e abre fichas sem plano e sem gastar acesso do dia", async () => {
  const adm = fb("adm");
  await AcervoMotor.create([
    { chave: "a_1111111111111111", seedVersao: "s1", marca: "WEG", carcaca: "90S", fase: 3, polos: 4, ranhuras: 36, busca: "weg 90s" },
    { chave: "a_2222222222222222", seedVersao: "s1", marca: "Voges", carcaca: "71", fase: 1, polos: 2, ranhuras: 24, busca: "voges 71" },
  ]);
  try {
    const usosAntes = await UsoDiario.countDocuments({});
    const l = await api("GET", "/api/v2/acervo?fase=3&limite=10", { token: adm });
    assert.equal(l.status, 200);
    assert.equal(l.json.total, 1);
    assert.equal(l.json.itens[0].marca, "WEG");
    const f = await api("GET", "/api/v2/acervo/a_2222222222222222", { token: adm });
    assert.equal(f.status, 200);
    assert.equal(f.json.motor.marca, "Voges");
    assert.equal(await UsoDiario.countDocuments({}), usosAntes, "ver pelo painel não conta acesso de ninguém");
  } finally {
    await AcervoMotor.deleteMany({ chave: { $in: ["a_1111111111111111", "a_2222222222222222"] } });
  }
});

const FICHAS_TESTE = [
  { chave: "a_aaaaaaaaaaaaaaa1", seedVersao: "s1", marca: "Zztestmarca", tipo: "t", fase: 3, polos: 4, ranhuras: 36, potenciaCv: 5, potenciaCvTexto: "B112M4 5 ZZTESTMARCA", busca: "zztestmarca b112m4 5 4p", enrolamentos: [{ n: "trif", f: [[1, 18]], es: [24], ps: [8, 10], pt: "1:8:10", r: 2.4 }] },
  { chave: "a_aaaaaaaaaaaaaaa2", seedVersao: "s1", marca: "Zztestmarca", tipo: "m", fase: 1, polos: 2, ranhuras: 24, busca: "zztestmarca 2p" },
  { chave: "a_aaaaaaaaaaaaaaa3", seedVersao: "s1", marca: "Outra", tipo: "t", fase: 3, polos: 4, ranhuras: 48, busca: "outra zztestmarca 4p" },
];

test("motores com o acervo: uma lista só (contas primeiro, depois o acervo), origem, filtros e páginas juntas", async () => {
  const adm = fb("adm");
  const [conta] = await Motor.create([{ uid: "ana", marca: "Zztestmarca", modelo: "da conta" }]);
  await AcervoMotor.create(FICHAS_TESTE);
  try {
    const lista = (qs) => api("GET", `/api/v2/admin/painel/motores?${qs}`, { token: adm }).then((r) => r.json.data);
    const todos = await lista("q=zztestmarca");
    assert.deepEqual([todos.total, todos.totalContas, todos.totalAcervo], [4, 1, 3]);
    assert.deepEqual(
      todos.itens.map((m) => [m.origem, m.id]),
      [["conta", String(conta._id)], ["acervo", "a_aaaaaaaaaaaaaaa3"], ["acervo", "a_aaaaaaaaaaaaaaa2"], ["acervo", "a_aaaaaaaaaaaaaaa1"]],
      "contas primeiro; o acervo por marca e potência (sem potência antes)",
    );
    const ficha = todos.itens.find((m) => m.id === "a_aaaaaaaaaaaaaaa1");
    assert.deepEqual([ficha.polos, ficha.ranhuras, ficha.enrolamentos.length, ficha.editadoNoPainel], [4, 36, 1, false]);
    // Páginas juntas: a página 2 de 2 em 2 começa no acervo, sem repetir nem pular.
    const p1 = await lista("q=zztestmarca&limite=2&pagina=1");
    const p2 = await lista("q=zztestmarca&limite=2&pagina=2");
    assert.deepEqual([...p1.itens, ...p2.itens].map((m) => m.id), todos.itens.map((m) => m.id));
    assert.deepEqual((await lista("q=zztestmarca&limite=2&pagina=3")).itens, []);
    // Origem e dono.
    assert.deepEqual([(await lista("q=zztestmarca&origem=contas")).total, (await lista("q=zztestmarca&origem=acervo")).total], [1, 3]);
    const daConta = await lista("q=zztestmarca&uid=ana");
    assert.deepEqual([daConta.total, daConta.totalAcervo], [1, 0], "de uma pessoa: o acervo fica de fora");
    assert.equal((await lista("q=zztestmarca&dono=admin")).totalAcervo, 0, "da minha conta: o acervo fica de fora");
    // Filtros do acervo.
    assert.deepEqual((await lista("q=zztestmarca&origem=acervo&fase=1")).itens.map((m) => m.id), ["a_aaaaaaaaaaaaaaa2"]);
    assert.deepEqual((await lista("q=zztestmarca&origem=acervo&ranhuras=48")).itens.map((m) => m.id), ["a_aaaaaaaaaaaaaaa3"]);
    assert.deepEqual((await lista("origem=acervo&marca=outra")).itens.map((m) => m.id), ["a_aaaaaaaaaaaaaaa3"]);
  } finally {
    await Motor.deleteOne({ _id: conta._id });
    await AcervoMotor.deleteMany({ chave: { $in: FICHAS_TESTE.map((x) => x.chave) } });
  }
});

test("motores do mais novo para o mais velho: as fichas do garimpo e o que ele viu e já temos sobem pela data", async () => {
  const adm = fb("adm");
  const agora = Date.now();
  const esperar = () => new Promise((ok) => setTimeout(ok, 15));
  const dia = 24 * 3600_000;
  // B: motor do app antigo, que o garimpo viu de novo hoje; A: motor do app de agora
  const [b] = await Motor.create([{ uid: "ana", marca: "Zztestmarca", modelo: "visto no youtube" }]);
  await Motor.collection.updateOne({ _id: b._id }, { $set: { updatedAt: new Date(agora - 2 * dia) } });
  const [a] = await Motor.create([{ uid: "ana", marca: "Zztestmarca", modelo: "da conta" }]);
  const yt = (chave, quando) => ({ chave, marca: "Zztestmarca", tipo: "t", fase: 3, polos: 2, ranhuras: 24, busca: "zztestmarca youtube", origem: "youtube", video: "https://www.youtube.com/watch?v=abcdefghijk", aprovadoEm: new Date(quando) });
  await AcervoMotor.create([...FICHAS_TESTE, yt("a_yyyyyyyyyyyyyyy1", agora - dia), yt("a_yyyyyyyyyyyyyyy2", agora + dia)]);
  await esperar();
  // O garimpo achou o motor B e a ficha de fábrica 2 ("Já temos"), nessa ordem
  await VideoGarimpo.create({ videoId: "zztestvid01", situacao: "repetido", parecidoCom: [], parecidoMotor: String(b._id) });
  await esperar();
  await VideoGarimpo.create({ videoId: "zztestvid02", situacao: "repetido", parecidoCom: ["a_aaaaaaaaaaaaaaa2"] });
  try {
    const lista = (qs) => api("GET", `/api/v2/admin/painel/motores?${qs}`, { token: adm }).then((r) => r.json.data);
    const todos = await lista("q=zztestmarca");
    assert.deepEqual([todos.total, todos.totalContas, todos.totalAcervo, todos.totalYoutube, todos.ordem], [7, 2, 5, 3, "data"]);
    assert.deepEqual(
      todos.itens.map((m) => m.id),
      ["a_yyyyyyyyyyyyyyy2", "a_aaaaaaaaaaaaaaa2", String(b._id), String(a._id), "a_yyyyyyyyyyyyyyy1", "a_aaaaaaaaaaaaaaa3", "a_aaaaaaaaaaaaaaa1"],
      "a mais nova primeiro; as fichas de fábrica que ninguém viu no fim, por marca",
    );
    const [y2, f2, vistoB] = todos.itens;
    assert.ok(y2.cadastradoEm && y2.video, "ficha do garimpo: o dia em que entrou e o vídeo");
    assert.ok(f2.vistoNoYoutubeEm && !f2.cadastradoEm, "ficha de fábrica vista no YouTube");
    assert.ok(vistoB.vistoNoYoutubeEm, "motor do app visto no YouTube");
    assert.equal(todos.itens[3].vistoNoYoutubeEm, null);
    // Páginas juntas, sem repetir nem pular.
    const paginas = [];
    for (let p = 1; p <= 4; p++) paginas.push(...(await lista(`q=zztestmarca&limite=2&pagina=${p}`)).itens.map((m) => m.id));
    assert.deepEqual(paginas, todos.itens.map((m) => m.id));
    // Só o acervo: as do garimpo e a vista primeiro, depois as de fábrica por marca.
    assert.deepEqual((await lista("q=zztestmarca&origem=acervo")).itens.map((m) => m.id), ["a_yyyyyyyyyyyyyyy2", "a_aaaaaaaaaaaaaaa2", "a_yyyyyyyyyyyyyyy1", "a_aaaaaaaaaaaaaaa3", "a_aaaaaaaaaaaaaaa1"]);
    // Com medidas na busca, a medida mais perto manda (como antes).
    assert.equal((await lista("q=zztestmarca 90x70")).ordem, "medida");
  } finally {
    await Motor.deleteMany({ _id: { $in: [a._id, b._id] } });
    await AcervoMotor.deleteMany({ chave: { $in: [...FICHAS_TESTE.map((x) => x.chave), "a_yyyyyyyyyyyyyyy1", "a_yyyyyyyyyyyyyyy2"] } });
    await VideoGarimpo.deleteMany({ videoId: { $in: ["zztestvid01", "zztestvid02"] } });
  }
});

test("ficha do acervo pelo painel: abre e corrige só o permitido, marca a correção e recalcula a busca", async () => {
  const adm = fb("adm");
  await AcervoMotor.create(FICHAS_TESTE[0]);
  const id = FICHAS_TESTE[0].chave;
  const caminho = `/api/v2/admin/painel/acervo/${id}`;
  try {
    assert.equal((await api("GET", "/api/v2/admin/painel/acervo/nao-e-id", { token: adm })).status, 400);
    assert.equal((await api("GET", "/api/v2/admin/painel/acervo/a_bbbbbbbbbbbbbbbb", { token: adm })).status, 404);
    const aberta = await api("GET", caminho, { token: adm });
    assert.equal(aberta.status, 200);
    assert.deepEqual([aberta.json.data.ficha.id, aberta.json.data.ficha.marca, aberta.json.data.ficha.editadoNoPainel], [id, "Zztestmarca", false]);

    const usosAntes = await UsoDiario.countDocuments({});
    const put = (corpo) => api("PUT", caminho, { token: adm, corpo });
    // Recusas: nada é gravado.
    for (const [corpo, campo] of [
      [{ polos: 5 }, "polos"],
      [{ ranhuras: 0 }, "ranhuras"],
      [{ potenciaCv: "5" }, "potenciaCv"],
      [{ chave: "a_cccccccccccccccc" }, "chave"],
      [{ seedVersao: "x" }, "seedVersao"],
      [{ foto: "0123456789abcdef" }, "foto"],
      [{ fase: 2 }, "fase"],
      [{ cabos: { "T1/U1": "" } }, "cabos"],
      [{ enrolamentos: [{ n: "trif", f: [[0, 18]] }] }, "enrolamentos"],
      [{ enrolamentos: [{ n: "trif", ps: [8], extra: 1 }] }, "enrolamentos"],
    ]) {
      const r = await put(corpo);
      assert.equal(r.status, 400, JSON.stringify(corpo));
      assert.ok(r.json.erros?.[campo], `erro em ${campo}`);
    }
    assert.equal((await put({})).json.codigo, "SEM_MUDANCAS");
    assert.equal((await AcervoMotor.findOne({ chave: id }).lean()).editadoNoPainel, undefined, "recusa não marca a ficha");

    const enrolamentos = [{ n: "trif", f: [[1, 18], [1, 19, 0.9, 1]], es: [28], ps: [8, 10], pt: "1:8:10", r: 2.4 }];
    const r = await put({ marca: "Kolbach Nova", potenciaCvTexto: null, potenciaCv: 6, fase: 1, capacitor: "", cabos: { "T1/U1": "AZ" }, enrolamentos });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const doc = await AcervoMotor.findOne({ chave: id }).lean();
    assert.equal(doc.chave, id);
    assert.equal(doc.seedVersao, "s1", "a versão do seed não muda");
    assert.deepEqual([doc.marca, doc.potenciaCv, doc.fase, doc.tipo, doc.potenciaCvTexto], ["Kolbach Nova", 6, 1, "m", undefined]);
    assert.deepEqual(doc.cabos, { "T1/U1": "AZ" });
    assert.deepEqual(doc.enrolamentos, enrolamentos);
    assert.equal(doc.editadoNoPainel, true);
    assert.equal(doc.editadoPor, "adm");
    assert.ok(doc.editadoEm instanceof Date);
    assert.equal(doc.busca, "kolbach nova 6 4p", "busca recalculada");
    assert.equal(r.json.data.ficha.editadoPor.nome, "Admin");
    assert.equal((await api("GET", "/api/v2/admin/painel/motores?origem=acervo&q=kolbach", { token: adm })).json.data.itens[0]?.editadoNoPainel, true);
    assert.equal(await UsoDiario.countDocuments({}), usosAntes, "o painel não gasta acesso do dia");
  } finally {
    await AcervoMotor.deleteMany({ chave: id });
  }
});

test("a correção feita no painel chega ao app: a versão do pacote muda e o pacote traz o valor novo", async () => {
  const adm = fb("adm");
  await AcervoMotor.create(FICHAS_TESTE.slice(0, 2));
  const id = FICHAS_TESTE[1].chave;
  try {
    const v1 = (await api("GET", "/api/v2/acervo/pacote/versao", { token: adm })).json.versao;
    const antes = await api("GET", "/api/v2/acervo/pacote", { token: adm });
    assert.equal(antes.status, 200);
    assert.equal(antes.headers.get("etag"), `"${v1}"`);
    assert.equal(JSON.parse(antes.texto).motores.find((m) => m.id === id).ranhuras, 24);

    assert.equal((await api("PUT", `/api/v2/admin/painel/acervo/${id}`, { token: adm, corpo: { ranhuras: 36 } })).status, 200);
    const v2 = (await api("GET", "/api/v2/acervo/pacote/versao", { token: adm })).json.versao;
    assert.notEqual(v2, v1, "a versão muda com a correção");

    // O app manda a versão que tem: não pode receber 304, e o pacote (guardado em memória) vem refeito.
    const resp = await fetch(base + "/api/v2/acervo/pacote", { headers: { Authorization: `Bearer ${adm}`, "If-None-Match": `"${v1}"` } });
    assert.equal(resp.status, 200);
    assert.equal(resp.headers.get("etag"), `"${v2}"`);
    const pacote = await resp.json();
    assert.equal(pacote.versao, v2);
    assert.equal(pacote.motores.find((m) => m.id === id).ranhuras, 36);
    const r304 = await fetch(base + "/api/v2/acervo/pacote", { headers: { Authorization: `Bearer ${adm}`, "If-None-Match": `"${v2}"` } });
    assert.equal(r304.status, 304, "com a versão nova, o app fica em dia");
  } finally {
    await AcervoMotor.deleteMany({ chave: { $in: FICHAS_TESTE.slice(0, 2).map((x) => x.chave) } });
  }
});

test("seed do acervo: não sobrescreve nem apaga (--limpar) a ficha corrigida no painel", async () => {
  const adm = fb("adm");
  const registros = [
    { m: "Zzseed", t: "t", cv: 3, p: 4, z: 36, e: [{ n: "trif", f: [[1, 19]], es: [30], ps: [8, 10] }] },
    { m: "Zzseed", t: "m", cv: 1, p: 2, z: 24 },
    { m: "Zzseed", t: "t", cv: 7.5, p: 4, z: 48 },
  ];
  const [k1, k2, k3] = gerarChaves(registros);
  await AcervoMotor.deleteMany({});
  try {
    assert.deepEqual(await semearAcervo(registros, "v1"), { criados: 3, atualizados: 0, removidos: 0, preservados: 0 });
    assert.equal((await api("PUT", `/api/v2/admin/painel/acervo/${k1}`, { token: adm, corpo: { marca: "Corrigida", ranhuras: 48 } })).status, 200);

    // Rodado de novo (arquivo novo), o seed atualiza as outras e deixa a corrigida como o admin deixou.
    const r2 = await semearAcervo(registros, "v2");
    assert.deepEqual([r2.criados, r2.atualizados, r2.preservados], [0, 2, 1]);
    const corrigida = await AcervoMotor.findOne({ chave: k1 }).lean();
    assert.deepEqual([corrigida.marca, corrigida.ranhuras, corrigida.seedVersao, corrigida.editadoNoPainel], ["Corrigida", 48, "v1", true]);
    assert.equal((await AcervoMotor.findOne({ chave: k2 }).lean()).seedVersao, "v2");

    // Com --limpar e um arquivo sem as fichas 1 e 3: some a 3; a corrigida fica.
    const r3 = await semearAcervo([registros[1]], "v3", { limpar: true });
    assert.deepEqual([r3.removidos, r3.preservados], [1, 1]);
    assert.deepEqual((await AcervoMotor.find({}).select("chave").lean()).map((d) => d.chave).sort(), [k1, k2].sort());
    assert.equal(await AcervoMotor.countDocuments({ chave: k3 }), 0);
  } finally {
    await AcervoMotor.deleteMany({ chave: { $in: [k1, k2, k3] } });
  }
});

test("cadastro pelo painel: o formulário passa no validador, vai para a conta do admin e a edição manda só o que mudou", async () => {
  const adm = fb("adm");
  const f = {
    ...formVazio(),
    marca: "WEG",
    modelo: "W22 100L",
    potencia: "5",
    rotacao: "1740",
    voltagem: "220/380",
    amperagem: "13,8/8",
    polos: "4",
    ranhuras: "36",
    diametro: "102",
    pacote: "110",
    sb: "4",
    sh: "15",
    camada: "conc",
    passosTri: ["8", "10", "12"],
    espirasTri: "28",
    fioTri: { k: "2", awg: "18" },
    ligacao: "D",
    pontas: "12",
    ramos: "2",
    etiquetas: ["bomba"],
    etiquetaNova: "compressor",
    observacoes: "Cadastrado pelo painel",
    video: "youtube.com/watch?v=abc123",
  };
  const criado = await api("POST", "/api/v2/motores", { token: adm, corpo: payloadDeForm(f) });
  assert.equal(criado.status, 201, criado.texto);
  const id = criado.json.motor.id;
  const salvo = await Motor.findById(id).lean();
  assert.equal(salvo.uid, "adm", "motor novo na conta do admin");
  assert.equal(salvo.potencia, "5 cv");
  assert.equal(salvo.rotacao, "1740 rpm");
  assert.equal(salvo.diametro, "102mm");
  assert.equal(salvo.area, "Ranhura: fundo 4 · boca — · altura 15 mm");
  assert.equal(salvo.passe, "8-10-12");
  assert.equal(salvo.bitolaFio, "2×18 AWG");
  assert.equal(salvo.ligacao, "Triângulo, 12 pontas, grupos em paralelo");
  assert.deepEqual(salvo.tags, ["bomba", "compressor"]);
  assert.equal(salvo.videoUrl, "https://youtube.com/watch?v=abc123", "link sem https vira link completo");
  assert.deepEqual(
    {
      fases: salvo.bobinagem.fases,
      polos: salvo.bobinagem.polos,
      ranhuras: salvo.bobinagem.ranhuras,
      passos: salvo.bobinagem.passos,
      ligacao: salvo.bobinagem.ligacao,
      tipo: salvo.bobinagem.tipoEnrolamento,
    },
    { fases: 3, polos: 4, ranhuras: 36, passos: [8, 10, 12], ligacao: "lig=D;ramos=2;pontas=12", tipo: "conc" },
  );

  // Abrir para editar devolve o mesmo formulário (ida e volta).
  const lido = (await api("GET", `/api/v2/admin/painel/motores/${id}`, { token: adm })).json.data.motor;
  const inicial = formDeMotor(lido);
  assert.deepEqual([inicial.potencia, inicial.rotacao, inicial.sb, inicial.st, inicial.sh, inicial.pontas, inicial.ramos], ["5", "1740", "4", "", "15", "12", "2"]);
  assert.equal(inicial.video, "https://youtube.com/watch?v=abc123");
  assert.deepEqual(mudancasDoMotor(inicial, structuredClone(inicial), { original: lido.bobinagem }), {});

  const corpo = mudancasDoMotor(inicial, { ...structuredClone(inicial), modelo: "W22 112M", espirasTri: "30" }, { original: lido.bobinagem });
  assert.deepEqual(Object.keys(corpo).sort(), ["bobinagem", "espiras", "modelo"]);
  const editado = await api("PUT", `/api/v2/motores/${id}`, { token: adm, corpo });
  assert.equal(editado.status, 200, editado.texto);
  const depois = await Motor.findById(id).lean();
  assert.deepEqual([depois.modelo, depois.espiras, depois.bobinagem.espiras, depois.marca, depois.observacoes], ["W22 112M", "30", [30], "WEG", "Cadastrado pelo painel"]);

  // Admin edita motor de outra conta (só a placa num motor antigo) e apaga.
  const k = await Motor.findOne({ marca: "Kohlbach" }).lean();
  const kf = formDeMotor({ ...k, id: String(k._id) });
  const kc = mudancasDoMotor(kf, { ...structuredClone(kf), observacoes: "Conferido", ranhuras: "24" }, { soPlaca: true });
  assert.deepEqual(kc, { observacoes: "Conferido" });
  assert.equal((await api("PUT", `/api/v2/motores/${k._id}`, { token: adm, corpo: kc })).status, 200);
  const k2 = await Motor.findById(k._id).lean();
  assert.deepEqual([k2.uid, k2.observacoes, k2.passe, k2.temEsquema], ["ana", "Conferido", "1-4-6", true]);
  // Vídeo num motor antigo de outra conta: só o link vai ao servidor; link de outro site não passa no formulário.
  assert.deepEqual(validar({ ...structuredClone(kf), video: "https://vimeo.com/123" }).video, "Cole o link do vídeo no YouTube, por exemplo https://youtu.be/…");
  const kv = mudancasDoMotor(kf, { ...structuredClone(kf), video: " https://youtu.be/K0hlb4ch " }, { soPlaca: true });
  assert.deepEqual(kv, { videoUrl: "https://youtu.be/K0hlb4ch" });
  assert.equal((await api("PUT", `/api/v2/motores/${k._id}`, { token: adm, corpo: kv })).status, 200);
  assert.equal((await Motor.findById(k._id).lean()).videoUrl, "https://youtu.be/K0hlb4ch");

  assert.equal((await api("DELETE", `/api/v2/motores/${id}`, { token: adm })).status, 200);
  assert.equal(await Motor.countDocuments({ _id: id }), 0);
});

test("linkDoYoutube: aceita os jeitos de copiar o link e recusa outro site", () => {
  assert.equal(linkDoYoutube(""), "");
  assert.equal(linkDoYoutube("   "), "");
  assert.equal(linkDoYoutube("youtu.be/abc?si=x"), "https://youtu.be/abc?si=x");
  assert.equal(linkDoYoutube("WWW.YouTube.com/watch?v=AbC"), "https://www.youtube.com/watch?v=AbC");
  assert.equal(linkDoYoutube("http://m.youtube.com/shorts/x1"), "https://m.youtube.com/shorts/x1");
  for (const ruim of ["https://vimeo.com/1", "youtube.com", "https://youtube.com/", "javascript:alert(1)", "https://youtube.com.golpe.com/x", "texto qualquer"]) {
    assert.equal(linkDoYoutube(ruim), null, ruim);
  }
});

test("usuário: plano, motores e 404", async () => {
  const adm = fb("adm");
  assert.equal((await api("GET", "/api/v2/admin/painel/usuarios/ninguem", { token: adm })).status, 404);
  const r = await api("GET", "/api/v2/admin/painel/usuarios/paga", { token: adm });
  assert.equal(r.status, 200);
  assert.equal(r.json.data.usuario.email, "paga@t.com");
  assert.equal(r.json.data.situacao, "pago");
  assert.equal(r.json.data.assinatura.plan, "monthly");
  const ana = await api("GET", "/api/v2/admin/painel/usuarios/ana", { token: adm });
  assert.equal(ana.json.data.motores, 2);
});

test("AdMob: relatório lido e resumido por dia e por formato", () => {
  const resposta = [
    { header: {} },
    {
      row: { dimensionValues: { DATE: { value: "20261205" } }, metricValues: { ESTIMATED_EARNINGS: { microsValue: "1500000" }, IMPRESSIONS: { integerValue: "300" }, CLICKS: { integerValue: "4" } } },
    },
    { row: { dimensionValues: { DATE: { value: "20261204" } }, metricValues: { ESTIMATED_EARNINGS: { microsValue: "2250000" }, IMPRESSIONS: { integerValue: "500" } } } },
    { row: { dimensionValues: { DATE: { value: "20261101" } }, metricValues: { ESTIMATED_EARNINGS: { microsValue: "999000000" } } } },
    { footer: {} },
  ];
  const porDia = lerRelatorio(resposta, "DATE");
  assert.deepEqual(porDia[0], { chave: "2026-12-05", ganho: 1.5, impressoes: 300, cliques: 4, pedidos: 0 });
  const agora = new Date("2026-12-05T15:00:00-03:00");
  assert.equal(diaBR(agora), "2026-12-05");
  const r = montarResumo(porDia, lerRelatorio([{ row: { dimensionValues: { FORMAT: { value: "REWARDED" } }, metricValues: { ESTIMATED_EARNINGS: { microsValue: "3000000" } } } }], "FORMAT"), agora);
  assert.deepEqual(r.hoje, { ganho: 1.5, impressoes: 300, cliques: 4 });
  assert.deepEqual(r.ontem, { ganho: 2.25, impressoes: 500, cliques: 0 });
  assert.equal(r.seteDias.ganho, 3.75);
  assert.equal(r.mes.ganho, 3.75, "dia 1º de novembro fica fora do mês");
  assert.equal(r.trintaDias.ganho, 3.75);
  assert.equal(r.porDia.length, 30);
  assert.deepEqual(r.porDia.at(-1), { dia: "2026-12-05", ganho: 1.5, impressoes: 300, cliques: 4 });
  assert.deepEqual(r.porFormato, [{ formato: "REWARDED", ganho: 3, impressoes: 0, cliques: 0 }]);
});

test("AdMob: segredo cifrado; JWT_SECRET trocado vale como desconectado", () => {
  const c = cifrar("1//refresh-token");
  assert.notEqual(c, "1//refresh-token");
  assert.ok(!c.includes("refresh"));
  assert.equal(decifrar(c), "1//refresh-token");
  assert.equal(decifrar(c.replace(/^./, (x) => (x === "A" ? "B" : "A"))), null);
  assert.equal(decifrar("lixo"), null);
});

test("AdMob: sem cliente OAuth mostra o que falta; conectar, voltar da Google, ler e desconectar", async () => {
  const adm = fb("adm");
  let r = await api("GET", "/api/v2/admin/admob", { token: adm });
  assert.deepEqual([r.status, r.json.data.configurado, r.json.data.conectado], [200, false, false]);
  assert.equal(r.json.data.retorno, "https://api.onzemotores.com.br/api/admob/oauth");
  assert.equal((await api("POST", "/api/v2/admin/admob/conectar", { token: adm, corpo: {} })).status, 409);

  process.env.ADMOB_OAUTH_CLIENT_ID = "cliente-teste.apps.googleusercontent.com";
  process.env.ADMOB_OAUTH_CLIENT_SECRET = "segredo-teste";
  r = await api("GET", "/api/v2/admin/admob", { token: adm });
  assert.deepEqual([r.json.data.configurado, r.json.data.conectado], [true, false]);
  const c = await api("POST", "/api/v2/admin/admob/conectar", { token: adm, corpo: {} });
  assert.equal(c.status, 200);
  const url = new URL(c.json.data.url);
  assert.equal(url.host, "accounts.google.com");
  assert.equal(url.searchParams.get("scope"), "https://www.googleapis.com/auth/admob.readonly");
  assert.equal(url.searchParams.get("access_type"), "offline");
  const state = url.searchParams.get("state");

  const volta = async (qs) => {
    const x = await api("GET", `/api/admob/oauth?${qs}`, { seguir: false });
    assert.equal(x.status, 302);
    return x.headers.get("location");
  };
  assert.equal(await volta("error=access_denied"), "/painel-admin/#/receita?admob=cancelado");
  assert.equal(await volta("code=abc"), "/painel-admin/#/receita?admob=erro");
  assert.equal(await volta(`code=abc&state=${encodeURIComponent("forjado")}`), "/painel-admin/#/receita?admob=expirou");
  const deAna = jwt.sign({ uid: "ana", fim: "admob" }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "5m" });
  assert.equal(await volta(`code=abc&state=${deAna}`), "/painel-admin/#/receita?admob=negado");
  const outroFim = jwt.sign({ uid: "adm", fim: "outra-coisa" }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "5m" });
  assert.equal(await volta(`code=abc&state=${outroFim}`), "/painel-admin/#/receita?admob=expirou");

  const pedidos = [];
  definirClienteAdmob({
    troca: async (_oauth, code) => (code === "bom" ? { refresh_token: "1//rt-teste", access_token: "at" } : { access_token: "so-acesso" }),
    api: () => ({
      accounts: {
        list: async () => ({ data: { account: [{ name: "accounts/pub-123", publisherId: "pub-123", currencyCode: "BRL", reportingTimeZone: "America/Sao_Paulo" }] } }),
        networkReport: {
          generate: async (p) => {
            pedidos.push(p);
            const dim = p.requestBody.reportSpec.dimensions[0];
            const hoje = diaBR().replaceAll("-", "");
            return {
              data: [
                { header: {} },
                {
                  row: {
                    dimensionValues: { [dim]: { value: dim === "DATE" ? hoje : "BANNER" } },
                    metricValues: { ESTIMATED_EARNINGS: { microsValue: "4200000" }, IMPRESSIONS: { integerValue: "1000" } },
                  },
                },
              ],
            };
          },
        },
      },
    }),
  });
  assert.equal(await volta(`code=ruim&state=${encodeURIComponent(state)}`), "/painel-admin/#/receita?admob=sem-refresh");
  assert.equal(await volta(`code=bom&state=${encodeURIComponent(state)}`), "/painel-admin/#/receita?admob=ok");
  const i = await Integracao.findOne({ chave: "admob" }).select("+segredo").lean();
  assert.equal(i.conta, "accounts/pub-123");
  assert.equal(i.conectadoPor, "adm");
  assert.ok(!i.segredo.includes("rt-teste"), "token guardado cifrado");
  assert.equal(decifrar(i.segredo), "1//rt-teste");

  limparCacheAdmob();
  r = await api("GET", "/api/v2/admin/admob", { token: adm });
  assert.deepEqual([r.json.data.conectado, r.json.data.publisherId, r.json.data.ganhos.hoje.ganho, r.json.data.ganhos.porFormato[0].formato], [true, "pub-123", 4.2, "BANNER"]);
  assert.ok(!JSON.stringify(r.json).includes("rt-teste"), "o token nunca sai pela API");
  assert.equal(pedidos.length, 2);
  assert.equal(pedidos[0].parent, "accounts/pub-123");
  await api("GET", "/api/v2/admin/admob", { token: adm });
  assert.equal(pedidos.length, 2, "10 minutos de cache");
  await api("GET", "/api/v2/admin/admob?atualizar=1", { token: adm });
  assert.equal(pedidos.length, 4, "Ler de novo ignora o cache");

  assert.equal((await api("POST", "/api/v2/admin/admob/desconectar", { token: adm, corpo: {} })).status, 200);
  assert.equal(await Integracao.countDocuments({}), 0);
  r = await api("GET", "/api/v2/admin/admob", { token: adm });
  assert.equal(r.json.data.conectado, false);
});

test("arquivos do painel (React, painel-web/pronto): CSP própria, config sem chave, assets com cache longo e nada fora da pasta", async () => {
  const pagina = await api("GET", "/painel-admin/");
  assert.equal(pagina.status, 200);
  assert.match(pagina.headers.get("content-type"), /text\/html/);
  assert.match(pagina.texto, /Painel/);
  assert.equal(pagina.headers.get("cache-control"), "no-cache", "a página é conferida a cada visita");
  const csp = pagina.headers.get("content-security-policy");
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /script-src 'self' https:\/\/www\.gstatic\.com/);
  assert.equal(pagina.headers.get("x-robots-tag"), "noindex, nofollow");
  assert.doesNotMatch(pagina.texto, /<script(?![^>]*\ssrc=)[^>]*>/i, "sem script embutido (a CSP não deixa)");
  assert.doesNotMatch(pagina.texto, /(src|href)="https?:\/\//i, "nada de CDN: tudo vem do próprio painel");

  const sem = await api("GET", "/painel-admin");
  assert.equal(sem.status, 200, "redireciona para a barra e abre");

  const cfg = await api("GET", "/painel-admin/config.json");
  assert.equal(cfg.status, 200);
  assert.deepEqual(cfg.json, { firebase: null, tokenDeTeste: true });
  process.env.FIREBASE_WEB_API_KEY = "chave-web-teste";
  const cfg2 = await api("GET", "/painel-admin/config.json");
  assert.deepEqual(cfg2.json.firebase, { apiKey: "chave-web-teste", authDomain: "projeto-teste.firebaseapp.com", projectId: "projeto-teste" });
  delete process.env.FIREBASE_WEB_API_KEY;

  const js = readdirSync(new URL("../painel-web/pronto/assets/", import.meta.url)).find((n) => /^index-.*\.js$/.test(n));
  assert.ok(js, "o build do painel está no repositório");
  const arquivo = await api("GET", `/painel-admin/assets/${js}`);
  assert.equal(arquivo.status, 200);
  assert.match(arquivo.headers.get("cache-control"), /immutable/);
  assert.equal((await api("GET", "/painel-admin/icone.svg")).headers.get("cache-control"), "no-cache", "fora de assets/ não ganha cache longo");

  for (const caminho of ["/painel-admin/../package.json", "/painel-admin/%2e%2e/package.json", "/painel-admin/%2e%2e/src/main.tsx", "/painel-admin/.env", "/painel-admin/nao-existe.js"]) {
    const x = await api("GET", caminho);
    assert.ok(x.status === 404 || x.status === 400, `${caminho} → ${x.status}`);
    assert.ok(!x.texto.includes('"dependencies"') && !x.texto.includes("createRoot"), caminho);
  }
  // O painel antigo (JS puro) saiu em 06/12/2026: os arquivos dele não existem mais.
  for (const caminho of ["/painel-admin/js/app.js", "/painel-admin/js/motorForm.js", "/painel-admin/painel.css"]) assert.equal((await api("GET", caminho)).status, 404, caminho);
});

test("o endereço de teste /painel-admin-novo leva ao painel, com o mesmo caminho e a mesma busca", async () => {
  const ir = async (c) => {
    const r = await fetch(`${base}${c}`, { redirect: "manual" });
    return { status: r.status, destino: r.headers.get("location") };
  };
  assert.deepEqual(await ir("/painel-admin-novo"), { status: 301, destino: "/painel-admin/" });
  assert.deepEqual(await ir("/painel-admin-novo/"), { status: 301, destino: "/painel-admin/" });
  assert.deepEqual(await ir("/painel-admin-novo/config.json"), { status: 301, destino: "/painel-admin/config.json" });
  assert.deepEqual(await ir("/painel-admin-novo/?x=1"), { status: 301, destino: "/painel-admin/?x=1" });
  const fim = await fetch(`${base}/painel-admin-novo/`);
  assert.equal(fim.status, 200);
  assert.match(fim.url, /\/painel-admin\/$/);
});
