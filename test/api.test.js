/**
 * Testes de integração da API (Express real + MongoDB LOCAL no banco separado
 * "onze-motores-test", apagado ao final). Sem Stripe, push, Drive nem e-mail.
 */
import "./_suporte/ambiente.js";
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { buildApp } from "../src/app.js";
import { definirFonteCertificados } from "../src/services/firebaseAuth.service.js";
import { definirProvedorArmazenamento } from "../src/services/armazenamento.service.js";
import { definirMotorDeRender } from "../src/services/pdfRender.service.js";
import User from "../src/models/User.js";
import Motor from "../src/models/Motor.js";
import Subscription from "../src/models/Subscription.js";
import AppConfig from "../src/models/AppConfig.js";
import AcervoMotor from "../src/models/AcervoMotor.js";
import Client from "../src/models/Client.js";
import Arquivo from "../src/models/Arquivo.js";
import SavedPDF from "../src/models/SavedPDF.js";
import UsoDiario from "../src/models/UsoDiario.js";
import EsquemaPedido from "../src/models/EsquemaPedido.js";
import Favorite from "../src/models/Favorite.js";
import { corrigirIndicesFavoritos } from "../src/services/indicesFavoritos.service.js";
import { separarPotencia } from "../src/utils/buscaPotencia.js";
import { gerarChaves, registroParaDoc } from "../src/utils/acervoNormalizacao.js";
import { criarEmissor } from "./_suporte/firebase.js";

const BANCO = "onze-motores-test";
let servidor;
let base;
const emissor = criarEmissor();

const fb = (uid, email) => emissor.emitir({ sub: uid, email });
const legado = (uid, extra = {}) => jwt.sign({ uid, email: `${uid}@t.com`, ...extra }, process.env.JWT_SECRET, { expiresIn: "1h" });

async function api(metodo, caminho, { token, corpo, headers = {} } = {}) {
  const resp = await fetch(base + caminho, {
    method: metodo,
    headers: {
      ...(corpo !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
  });
  const txt = await resp.text();
  let json = null;
  try {
    json = JSON.parse(txt);
  } catch {
    /* corpo não-JSON */
  }
  return { status: resp.status, json, texto: txt, headers: resp.headers };
}
const modo = (m) => {
  process.env.AUTH_MODO = m;
  delete process.env.AUTH_ACEITAR_LEGADO;
};

before(async () => {
  assert.ok(process.env.MONGODB_URI.endsWith(`/${BANCO}`), "teste deve usar o banco de teste");
  await mongoose.connect(process.env.MONGODB_URI);
  await mongoose.connection.dropDatabase();
  // O banco apagado leva junto os índices que o Mongoose criou ao conectar; a contagem por dia (e os
  // favoritos) dependem dos índices únicos. Sem recriar aqui, o teste fica instável.
  await mongoose.syncIndexes();
  definirFonteCertificados(emissor.fonte);

  await User.create([
    { uid: "alice", email: "alice@t.com", name: "Alice" },
    { uid: "bob", email: "bob@t.com", name: "Bob" },
    { uid: "adm", email: "adm@t.com", name: "Admin", role: "admin" },
  ]);
  await AppConfig.create({
    key: "settings",
    pricing: { monthly: 29.9, annual: 288 },
    freeTier: { maxMotors: 3 },
    general: { minVersion: "2.0.0" },
  });

  // acervo de teste (registros no formato do protótipo)
  const regs = [
    { m: "WEG", t: "m", cv: 1.5, p: 2, z: 24, v: "110/220", hz: 60, cf: "a", e: [{ n: "prin", f: [[2, 20]], es: [23], ps: [6, 8] }], th: "h1" },
    { m: "WEG", t: "t", cv: 5, p: 4, z: 36, v: "220/380", hz: 60, cf: "a", e: [{ n: "trif", f: [[1, 20]], es: [40], ps: [8, 10] }], th: "h2" },
    { m: "Hercules", t: "t", cv: 10, p: 4, z: 48, cf: "a", e: [], th: "h3" },
    { m: "Leão", t: "m", cv: 0.5, p: 2, z: 24, cf: "m", e: [], th: "h4" },
  ];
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
  definirProvedorArmazenamento();
  definirMotorDeRender(null);
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

// ---------------------------------------------------------------- autenticação

test("transição: sem token a rota antiga é atendida como antes", async () => {
  modo("transicao");
  const r = await api("GET", "/api/motors?uid=alice");
  assert.equal(r.status, 200);
  assert.equal(r.json.success, true);
});

test("estrito: sem token -> 401; rotas públicas seguem abertas", async () => {
  modo("estrito");
  try {
    assert.equal((await api("GET", "/api/motors?uid=alice")).status, 401);
    assert.equal((await api("GET", "/api/health")).status, 200);
    assert.equal((await api("GET", "/api/config")).status, 200);
    assert.equal((await api("GET", "/api/v2/app")).status, 200);
    assert.equal((await api("GET", "/api/v2/me")).status, 401);
    // JWT legado não vale em estrito por padrão
    assert.equal((await api("GET", "/api/motors?uid=alice", { token: legado("alice") })).status, 401);
  } finally {
    modo("transicao");
  }
});

test("JWT legado válido + uid de outro usuário -> 403 (query, body e params)", async () => {
  modo("transicao");
  const t = legado("alice");
  assert.equal((await api("GET", "/api/motors?uid=bob", { token: t })).status, 403);
  assert.equal((await api("POST", "/api/motors", { token: t, corpo: { uid: "bob", marca: "X" } })).status, 403);
  assert.equal((await api("GET", "/api/subscriptions/bob", { token: t })).status, 403);
  assert.equal((await api("GET", "/api/users/bob/favorites", { token: t })).status, 403);
  assert.equal((await api("GET", "/api/subscriptions/alice", { token: t })).status, 200);
  assert.equal((await api("GET", "/api/motors?uid=alice", { token: t })).status, 200);
});

test("estrito: o uid vem do token (injetado) e mismatch é 403", async () => {
  modo("estrito");
  try {
    const t = fb("alice", "alice@t.com");
    const r = await api("GET", "/api/motors", { token: t }); // sem uid na requisição
    assert.equal(r.status, 200);
    assert.equal((await api("GET", "/api/motors?uid=bob", { token: t })).status, 403);
  } finally {
    modo("transicao");
  }
});

test("admin: usuário comum 403, sem token 401, admin legado sem prova 403, admin Firebase 200 (nos 2 modos)", async () => {
  for (const m of ["transicao", "estrito"]) {
    modo(m);
    try {
      assert.equal((await api("GET", "/api/admin/users")).status, 401, m);
      assert.equal((await api("GET", "/api/admin/users", { token: fb("alice", "alice@t.com") })).status, 403, m);
      const r = await api("GET", "/api/admin/users", { token: fb("adm", "adm@t.com") });
      assert.equal(r.status, 200, m);
      assert.ok(r.json.count >= 3);
    } finally {
      modo("transicao");
    }
  }
  assert.equal((await api("GET", "/api/admin/users", { token: legado("adm", { prova: false }) })).status, 403);
  assert.equal((await api("GET", "/api/admin/users", { token: legado("adm", { prova: true }) })).status, 200);
  // o "role" do token é ignorado: vale o do banco
  assert.equal((await api("GET", "/api/admin/users", { token: legado("alice", { role: "admin", prova: true }) })).status, 403);
  // backup também é só admin
  assert.equal((await api("GET", "/api/admin/backup/status")).status, 401);
  assert.equal((await api("POST", "/api/admin/backup/execute", { token: fb("alice", "alice@t.com") })).status, 403);
});

test("estrito: admin sem uid continua vendo os pedidos de todos (igual à transição)", async () => {
  await EsquemaPedido.deleteMany({});
  await EsquemaPedido.create([
    { uid: "alice", motorDados: { marca: "A" } },
    { uid: "bob", motorDados: { marca: "B" } },
  ]);
  for (const m of ["transicao", "estrito"]) {
    modo(m);
    try {
      const adm = await api("GET", "/api/satellites/esquema-pedidos", { token: fb("adm", "adm@t.com") });
      assert.equal(adm.status, 200, m);
      assert.deepEqual(adm.json.data.map((p) => p.uid).sort(), ["alice", "bob"], m);
      // usuário comum sem uid: só os dele
      const alice = await api("GET", "/api/satellites/esquema-pedidos", { token: fb("alice", "alice@t.com") });
      assert.deepEqual(alice.json.data.map((p) => p.uid), ["alice"], m);
    } finally {
      modo("transicao");
    }
  }
  await EsquemaPedido.deleteMany({});
});

test("operadores Mongo e ids não-string -> 400 (D-009)", async () => {
  assert.equal((await api("GET", "/api/clients?uid[$ne]=x")).status, 400);
  assert.equal((await api("GET", "/api/funcionarios?uid[$gt]=")).status, 400);
  assert.equal((await api("PUT", "/api/clients/abc", { corpo: { uid: { $ne: "" } } })).status, 400);
  assert.equal((await api("GET", "/api/motors?uid=a&uid=b")).status, 400); // array
});

test("caracteres de regex em buscas -> 200 (D-128)", async () => {
  const t = fb("alice", "alice@t.com");
  assert.equal((await api("GET", "/api/clients?uid=alice&nome=(a%2B)%2B%24", { token: t })).status, 200);
  assert.equal((await api("GET", "/api/motors?uid=alice&marca=.*%5B(", { token: t })).status, 200);
  assert.equal((await api("GET", "/api/saved-schemas/alice/schemas?search=((", { token: t })).status, 200);
  assert.equal((await api("GET", "/api/v2/motores?q=(%5B*&marca=((", { token: t })).status, 200);
  assert.equal((await api("GET", "/api/v2/acervo?q=.*(&marca=%5C", { token: t })).status, 200);
});

test("ID token Firebase: aud/assinatura/expiração inválidos -> sem acesso a /v2", async () => {
  const bom = fb("alice", "alice@t.com");
  assert.equal((await api("GET", "/api/v2/me", { token: bom })).status, 200);
  assert.equal((await api("GET", "/api/v2/me", { token: emissor.emitir({ sub: "alice", aud: "outro" }) })).status, 401);
  assert.equal((await api("GET", "/api/v2/me", { token: criarEmissor().emitir({ sub: "alice" }) })).status, 401);
  const agora = Math.floor(Date.now() / 1000);
  assert.equal((await api("GET", "/api/v2/me", { token: emissor.emitir({ sub: "alice", iat: agora - 7200, exp: agora - 3600 }) })).status, 401);
  assert.equal((await api("GET", "/api/v2/me", { token: "lixo" })).status, 401);
});

test("POST /auth/google: Firebase vincula ao token; legado só em transição; sequestro por e-mail barrado", async () => {
  // com ID token: identidade vem do token, o corpo é ignorado
  let r = await api("POST", "/api/auth/google", { token: fb("novo1", "novo1@t.com"), corpo: { uid: "alice", email: "alice@t.com", name: "Novo" } });
  assert.equal(r.status, 200);
  assert.equal(r.json.user.uid, "novo1");
  assert.equal(r.json.verificado, true);
  assert.equal(r.json.novo, true);
  // idToken no corpo
  r = await api("POST", "/api/auth/google", { corpo: { idToken: fb("novo2", "novo2@t.com") } });
  assert.equal(r.status, 200);
  assert.equal(r.json.user.uid, "novo2");
  // token enviado e inválido: nunca cai no fluxo antigo
  r = await api("POST", "/api/auth/google", { token: emissor.emitir({ sub: "x", aud: "outro" }), corpo: { uid: "x", email: "x@t.com" } });
  assert.equal(r.status, 401);
  // transição: corpo antigo continua funcionando (app de loja antigo)
  r = await api("POST", "/api/auth/google", { corpo: { uid: "velho1", email: "velho1@t.com", name: "Velho" } });
  assert.equal(r.status, 200);
  assert.ok(r.json.token);
  assert.equal(r.json.verificado, false);
  // takeover: e-mail da Alice com outro uid -> 409, sem token
  r = await api("POST", "/api/auth/google", { corpo: { uid: "atacante", email: "alice@t.com" } });
  assert.equal(r.status, 409);
  // admin com login sem prova não vira admin nas rotas admin
  r = await api("POST", "/api/auth/google", { corpo: { uid: "adm", email: "adm@t.com" } });
  assert.equal(r.status, 200);
  assert.equal((await api("GET", "/api/admin/users", { token: r.json.token })).status, 403);
  // objetos no lugar de string -> 400
  assert.equal((await api("POST", "/api/auth/google", { corpo: { uid: "a", email: { $ne: null } } })).status, 400);
  // estrito: sem token 401
  modo("estrito");
  try {
    assert.equal((await api("POST", "/api/auth/google", { corpo: { uid: "velho1", email: "velho1@t.com" } })).status, 401);
    assert.equal((await api("POST", "/api/auth/google", { token: fb("novo1", "novo1@t.com"), corpo: {} })).status, 200);
  } finally {
    modo("transicao");
  }
});

// ---------------------------------------------------------------- rotas antigas endurecidas

test("POST /config: só admin; bloco api é ignorado", async () => {
  const corpo = { general: { maintenanceMode: false, minVersion: "2.1.0" }, api: { production: { url: "https://evil.example" } } };
  assert.equal((await api("POST", "/api/config", { corpo })).status, 401);
  assert.equal((await api("POST", "/api/config", { token: fb("alice", "alice@t.com"), corpo })).status, 403);
  const r = await api("POST", "/api/config", { token: fb("adm", "adm@t.com"), corpo });
  assert.equal(r.status, 200);
  assert.equal(r.json.data.general.minVersion, "2.1.0");
  assert.notEqual(r.json.data.api?.production?.url, "https://evil.example");
  await AppConfig.updateOne({ key: "settings" }, { "general.minVersion": "2.0.0" });
});

test("mensagem de manutenção: admin grava, /v2/app devolve aparada; texto longo é recusado", async () => {
  const adm = fb("adm", "adm@t.com");
  const atual = (await api("GET", "/api/config")).json.data.general;
  const r = await api("POST", "/api/config", { token: adm, corpo: { general: { ...atual, maintenanceMessage: "  Volta às 14 h.  " } } });
  assert.equal(r.status, 200);
  assert.equal((await api("GET", "/api/v2/app")).json.mensagemManutencao, "Volta às 14 h.");
  const longo = await api("POST", "/api/config", { token: adm, corpo: { general: { ...atual, maintenanceMessage: "x".repeat(301) } } });
  assert.notEqual(longo.status, 200);
  assert.equal((await api("GET", "/api/v2/app")).json.mensagemManutencao, "Volta às 14 h.");
  await AppConfig.updateOne({ key: "settings" }, { "general.maintenanceMessage": "" });
  assert.equal((await api("GET", "/api/v2/app")).json.mensagemManutencao, null);
});

test("oferta: desligada por padrão; só admin grava; texto aparado e limites recusados", async () => {
  const adm = fb("adm", "adm@t.com");
  const antes = (await api("GET", "/api/config")).json.data.offer;
  assert.equal(antes.enabled, false);
  assert.equal(antes.everyDays, 0); // padrão: sempre que abrir o app
  const oferta = { enabled: true, title: "  Anual com desconto  ", text: "Só esta semana.", endsAt: "2099-01-31T00:00:00.000Z", everyDays: 5 };
  assert.equal((await api("POST", "/api/config", { token: fb("alice", "alice@t.com"), corpo: { offer: oferta } })).status, 403);
  const r = await api("POST", "/api/config", { token: adm, corpo: { offer: oferta } });
  assert.equal(r.status, 200);
  const publica = (await api("GET", "/api/config")).json.data.offer;
  assert.equal(publica.enabled, true);
  assert.equal(publica.title, "Anual com desconto");
  assert.equal(publica.everyDays, 5);
  assert.equal(new Date(publica.endsAt).toISOString(), "2099-01-31T00:00:00.000Z");
  assert.notEqual((await api("POST", "/api/config", { token: adm, corpo: { offer: { ...oferta, title: "x".repeat(61) } } })).status, 200);
  assert.notEqual((await api("POST", "/api/config", { token: adm, corpo: { offer: { ...oferta, everyDays: -1 } } })).status, 200);
  assert.notEqual((await api("POST", "/api/config", { token: adm, corpo: { offer: { ...oferta, everyDays: 31 } } })).status, 200);
  assert.equal((await api("GET", "/api/config")).json.data.offer.title, "Anual com desconto");
  // 0 volta para "sempre que abrir o app".
  assert.equal((await api("POST", "/api/config", { token: adm, corpo: { offer: { ...oferta, everyDays: 0 } } })).status, 200);
  assert.equal((await api("GET", "/api/config")).json.data.offer.everyDays, 0);
  await AppConfig.updateOne({ key: "settings" }, { offer: { enabled: false, title: "", text: "", endsAt: null, everyDays: 0 } });
});

test("assinaturas: não dá para se dar premium; status só admin; trial usa dias do servidor", async () => {
  const t = fb("bob", "bob@t.com");
  assert.equal((await api("POST", "/api/subscriptions/status", { token: t, corpo: { uid: "bob", status: "active", plan: "annual", endDate: "2099-01-01" } })).status, 403);
  assert.equal((await api("POST", "/api/subscriptions/status", { corpo: { uid: "bob", status: "active" } })).status, 401);
  const r = await api("POST", "/api/subscriptions/trial", { token: t, corpo: { uid: "bob", days: 36500 } });
  assert.equal(r.status, 200);
  const dias = (new Date(r.json.data.trial.trialEndDate) - Date.now()) / 86400000;
  assert.ok(dias > 6 && dias < 8, `dias=${dias}`);
  const me = await api("GET", "/api/v2/me", { token: t });
  assert.equal(me.json.plano.tipo, "teste");
  assert.equal(me.json.plano.pago, false);
  // segundo trial recusado
  assert.equal((await api("POST", "/api/subscriptions/trial", { token: t, corpo: { uid: "bob" } })).status, 400);
  await Subscription.deleteOne({ uid: "bob" });
});

test("checkout: preço/produto só do servidor (price do cliente é descartado)", async () => {
  const { validateCheckoutRequest } = await import("../src/validators/stripe.validator.js");
  const req = { body: { planType: "annual", userId: "x", price: 0.5, useDynamicPricing: true, userEmail: "a@b.com" } };
  let seguiu = false;
  validateCheckoutRequest(req, { status: () => ({ json: () => {} }) }, () => (seguiu = true));
  assert.equal(seguiu, true);
  assert.equal("price" in req.body, false);
  assert.equal("useDynamicPricing" in req.body, false);
  assert.equal(req.body.userEmail, "a@b.com");
});

test("webhook do Stripe segue verificando assinatura (corpo cru, sem exigir token)", async () => {
  modo("estrito");
  try {
    const r = await api("POST", "/api/stripe/webhook", { corpo: { type: "x" }, headers: { "stripe-signature": "t=1,v1=abc" } });
    assert.equal(r.status, 400); // assinatura inválida, e NÃO 401
  } finally {
    modo("transicao");
  }
});

test("export: só os motores do próprio usuário (D-010)", async () => {
  await Motor.create([{ uid: "alice", marca: "MARCA_DA_ALICE" }, { uid: "bob", marca: "MARCA_DO_BOB" }]);
  const t = fb("alice", "alice@t.com");
  const csv = await api("GET", "/api/export/motors/csv?uid=alice", { token: t });
  assert.equal(csv.status, 200);
  assert.ok(csv.texto.includes("MARCA_DA_ALICE"));
  assert.equal(csv.texto.includes("MARCA_DO_BOB"), false);
  assert.equal((await api("GET", "/api/export/motors/csv?uid=bob", { token: t })).status, 403);
  const adm = await api("GET", "/api/export/motors/csv?uid=adm", { token: fb("adm", "adm@t.com") });
  assert.ok(adm.texto.includes("MARCA_DO_BOB"));
  await Motor.deleteMany({});
});

test("export CSV: colunas com os dados de rebobinagem, ponto e vírgula e sem o bloco interno", async () => {
  await Motor.create({
    uid: "alice",
    marca: "WEG",
    modelo: "80",
    potencia: "1,5",
    rotacao: "1720",
    voltagem: "220/380",
    canal: "36",
    passe: "1-8-10",
    espiras: "42",
    bitolaFio: "2 x 20",
    ligacao: "Triângulo",
    observacoes: "Cliente pediu urgência\n\n[[onze:interno]]",
    bobinagem: { fases: 3, polos: 4 },
  });
  const r = await api("GET", "/api/export/motors/csv?uid=alice", { token: fb("alice", "alice@t.com") });
  assert.equal(r.status, 200);
  const [cab, linha] = r.texto.replace(/^﻿/, "").split("\r\n");
  const col = cab.split(";");
  const val = linha.split(";");
  const de = (nome) => val[col.indexOf(nome)];
  assert.equal(de("Ranhuras"), "36");
  assert.equal(de("Espiras"), "42");
  assert.equal(de("Passo"), "1-8-10");
  assert.equal(de("Polos"), "4");
  assert.equal(de("Fase"), "Trifásico");
  assert.equal(de("Potência"), "\"1,5\"");
  assert.equal(de("Observações"), "Cliente pediu urgência");
  assert.ok(de("Cadastrado em").match(/^\d{2}\/\d{2}\/\d{4}$/));
  assert.equal(col.includes("Conta (uid)"), false);
  await Motor.deleteMany({});
});

test("PUT /motors/:id antigo não transfere o motor para outro uid", async () => {
  const m = await Motor.create({ uid: "alice", marca: "A" });
  const r = await api("PUT", `/api/motors/${m._id}`, { token: legado("alice"), corpo: { marca: "B", uid: "alice" } });
  assert.equal(r.status, 200);
  const depois = await Motor.findById(m._id);
  assert.equal(depois.uid, "alice");
  assert.equal(depois.marca, "B");
  const outro = await api("PUT", `/api/motors/${m._id}`, { token: legado("bob"), corpo: { marca: "C" } });
  assert.equal(outro.status, 403);
  await Motor.deleteMany({});
});

test("/pdfs/render-html exige login; opções do cliente não chegam ao Chromium", async () => {
  let opcoesRecebidas = null;
  definirMotorDeRender(async (html, opcoes) => ((opcoesRecebidas = opcoes), Buffer.from("%PDF-falso")));
  try {
    assert.equal((await api("POST", "/api/pdfs/render-html", { corpo: { html: "<p>x</p>" } })).status, 401);
    const r = await api("POST", "/api/pdfs/render-html", {
      token: legado("alice"),
      corpo: { html: "<p>x</p>", options: { args: ["--no-sandbox"], path: "C:/x.pdf", format: "A4" } },
    });
    assert.equal(r.status, 200);
    assert.equal(Buffer.from(r.json.pdfBase64, "base64").toString(), "%PDF-falso");
    assert.equal("args" in opcoesRecebidas || "path" in opcoesRecebidas, false);
  } finally {
    definirMotorDeRender(null);
  }
});

test("cabeçalhos de segurança presentes; JSON inválido -> 400", async () => {
  const r = await api("GET", "/api/health");
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  assert.equal(r.headers.get("x-powered-by"), null);
  const resp = await fetch(`${base}/api/clients`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{xx" });
  assert.equal(resp.status, 400);
});

// ---------------------------------------------------------------- v2

test("GET /v2/app é público e /v2/me devolve o contrato completo", async () => {
  const app = await api("GET", "/api/v2/app");
  assert.deepEqual(Object.keys(app.json).sort(), ["anuncios", "assinaturaPlay", "bloquearMotoresGratis", "cobranca", "forcarAtualizacao", "manutencao", "mensagemManutencao", "versaoMinima"]);
  assert.equal(app.json.versaoMinima, "2.0.0");
  // Sem frase gravada o app usa a padrão.
  assert.equal(app.json.mensagemManutencao, null);

  const r = await api("GET", "/api/v2/me", { token: fb("alice", "alice@t.com") });
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.json).sort(), ["app", "exclusao", "limites", "permissoes", "plano", "recompensa", "recursos", "usuario"]);
  assert.equal(r.json.exclusao, null); // sem pedido de exclusão aberto
  // Funções do plano gratuito: sem escolha do admin, vale o freeTier (PDF pago) e o resto livre.
  assert.deepEqual(r.json.recursos.gerarPdf, { modo: "pago" });
  assert.deepEqual(r.json.recursos.abrirFicha, { modo: "livre" });
  assert.equal(r.json.recursosPlanoGratis, undefined);
  assert.equal(r.json.usuario.uid, "alice");
  assert.equal(r.json.usuario.papel, "dono");
  assert.equal(r.json.plano.tipo, "gratis");
  assert.equal(r.json.plano.situacao, "gratis");
  assert.equal(r.json.permissoes.soMeusMotores, true);
  assert.equal(r.json.permissoes.gerarPdf, false);
  assert.equal(r.json.limites.motores.maximo, 3);
  assert.equal(r.json.limites.motores.podeAdicionar, true);

  const adm = await api("GET", "/api/v2/me", { token: fb("adm", "adm@t.com") });
  assert.equal(adm.json.usuario.papel, "admin");
  assert.equal(adm.json.permissoes.admin, true);
  assert.equal(adm.json.limites.motores.maximo, null);
  // O admin usa tudo e recebe como está o plano gratuito (para a tela de funções pagas).
  assert.deepEqual(adm.json.recursos.gerarPdf, { modo: "livre" });
  assert.deepEqual(adm.json.recursosPlanoGratis.gerarPdf, { modo: "pago" });
});

test("/v2/me cria o usuário no primeiro acesso com ID token", async () => {
  const r = await api("GET", "/api/v2/me", { token: fb("recem", "recem@t.com") });
  assert.equal(r.status, 200);
  assert.ok(await User.exists({ uid: "recem" }));
  // mesmo e-mail com outro uid não é vinculado
  assert.equal((await api("GET", "/api/v2/me", { token: fb("intruso", "recem@t.com") })).status, 409);
});

test("aceite dos termos: grava versão e data, repetir não muda a data, versão inválida 400, sem token 401", async () => {
  const t = fb("tereza", "tereza@t.com");
  assert.equal((await api("POST", "/api/v2/me/aceite-termos", { corpo: { versao: "2026-12-04" } })).status, 401);
  assert.equal((await api("POST", "/api/v2/me/aceite-termos", { token: t, corpo: { versao: "ontem" } })).status, 400);
  assert.equal((await api("POST", "/api/v2/me/aceite-termos", { token: t, corpo: { versao: { $gt: "" } } })).status, 400);

  const r1 = await api("POST", "/api/v2/me/aceite-termos", { token: t, corpo: { versao: "2026-12-04" } });
  assert.equal(r1.status, 200);
  const salvo1 = (await User.findOne({ uid: "tereza" }).lean()).aceiteTermos;
  assert.equal(salvo1.versao, "2026-12-04");
  assert.ok(salvo1.em instanceof Date);

  await api("POST", "/api/v2/me/aceite-termos", { token: t, corpo: { versao: "2026-12-04" } });
  const salvo2 = (await User.findOne({ uid: "tereza" }).lean()).aceiteTermos;
  assert.equal(salvo2.em.getTime(), salvo1.em.getTime());

  await api("POST", "/api/v2/me/aceite-termos", { token: t, corpo: { versao: "2027-01-10" } });
  assert.equal((await User.findOne({ uid: "tereza" }).lean()).aceiteTermos.versao, "2027-01-10");
});

test("v2 motores: criar, listar, detalhar, atualizar, limite do plano e excluir", async () => {
  const t = fb("carol", "carol@t.com");
  await User.create({ uid: "carol", email: "carol@t.com" });

  // uid de outra pessoa no corpo é recusado; o dono sempre vem do token
  assert.equal((await api("POST", "/api/v2/motores", { token: t, corpo: { marca: "X", uid: "bob" } })).status, 403);
  const novo = await api("POST", "/api/v2/motores", {
    token: t,
    corpo: {
      marca: "WEG", modelo: "W22", potencia: "1/3 cv", rotacao: "1750 RPM", fase: "Trifásico", canal: "36",
      esquemaLigacao: { paths: [{ d: "x" }] },
      bobinagem: { fases: 3, polos: 4, ranhuras: 36, camadas: "dupla", passos: [8, 10], espiras: [40], fios: [{ quantidade: 2, awg: 19 }] },
    },
  });
  assert.equal(novo.status, 201);
  const m = novo.json.motor;
  assert.equal(m.uid, "carol"); // uid do corpo ignorado
  assert.equal(m.polos, 4);
  assert.equal(m.ranhuras, 36);
  assert.equal(m.fase, 3);
  assert.equal(m.faseTexto, "Trifásico");
  assert.equal(m.potenciaCv, 0.333);
  assert.equal(m.potencia, "1/3 cv");
  assert.equal(m.bobinagem.passos.length, 2);
  assert.equal("esquemaLigacao" in m, false);
  assert.equal(m.temDesenhoAntigo, false);

  // dado inválido
  assert.equal((await api("POST", "/api/v2/motores", { token: t, corpo: { bobinagem: { fases: 2 } } })).status, 400);
  assert.equal((await api("POST", "/api/v2/motores", { token: t, corpo: {} })).status, 400);

  // motor antigo com desenho gravado direto no banco
  const antigo = await Motor.create({
    uid: "carol", marca: "Antigo", potencia: "15,0 kva", rotacao: "3520", canal: "24", temEsquema: true,
    esquemaLigacao: { paths: [{ d: "M0 0" }], textos: [], symbols: [] }, fotoPlacaUrl: "https://x/a.jpg", fotosMotorUrls: ["https://x/b.jpg", "https://x/a.jpg"],
  });

  const lista = await api("GET", "/api/v2/motores?mostrar=meus", { token: t });
  assert.equal(lista.status, 200);
  assert.equal(lista.json.meus.total, 2);
  assert.equal(lista.json.acervo.total, 0);
  const itemAntigo = lista.json.meus.itens.find((i) => i.id === String(antigo._id));
  assert.equal(itemAntigo.temDesenhoAntigo, true);
  assert.equal(itemAntigo.tipo, "gerador");
  assert.equal(itemAntigo.potenciaKva, 15);
  assert.equal(itemAntigo.polos, 2);
  // A foto do motor primeiro e a da placa por último: o app usa a primeira como miniatura da lista (nunca o selo).
  assert.deepEqual(itemAntigo.fotos, ["https://x/b.jpg", "https://x/a.jpg"]);
  assert.equal(itemAntigo.miniatura, "https://x/b.jpg");
  assert.equal(JSON.stringify(lista.json).includes("esquemaLigacao"), false);

  // filtros dos meus
  assert.equal((await api("GET", "/api/v2/motores?mostrar=meus&polos=4", { token: t })).json.meus.total, 1);
  assert.equal((await api("GET", "/api/v2/motores?mostrar=meus&fase=3&ranhuras=36", { token: t })).json.meus.total, 1);
  assert.equal((await api("GET", "/api/v2/motores?mostrar=meus&q=weg", { token: t })).json.meus.total, 1);
  assert.equal((await api("GET", "/api/v2/motores?mostrar=meus&ordem=marca", { token: t })).json.meus.itens[0].marca, "Antigo");

  // detalhe: sem esquemaLigacao, com indicador
  const det = await api("GET", `/api/v2/motores/${antigo._id}`, { token: t });
  assert.equal(det.status, 200);
  assert.equal("esquemaLigacao" in det.json.motor, false);
  assert.equal(det.json.motor.temDesenhoAntigo, true);
  // outro usuário não vê; admin vê
  assert.equal((await api("GET", `/api/v2/motores/${antigo._id}`, { token: fb("alice", "alice@t.com") })).status, 403);
  assert.equal((await api("GET", `/api/v2/motores/${antigo._id}`, { token: fb("adm", "adm@t.com") })).status, 200);
  assert.equal((await api("GET", "/api/v2/motores/xyz", { token: t })).status, 400);
  assert.equal((await api("GET", `/api/v2/motores/${"0".repeat(24)}`, { token: t })).status, 404);

  // atualizar: não mexe no desenho antigo nem no dono
  const up = await api("PUT", `/api/v2/motores/${antigo._id}`, { token: t, corpo: { modelo: "Novo" } });
  assert.equal(up.status, 200);
  const doBanco = await Motor.findById(antigo._id);
  assert.equal(doBanco.uid, "carol");
  assert.equal(doBanco.modelo, "Novo");
  assert.equal(doBanco.esquemaLigacao.paths.length, 1);
  assert.equal((await api("PUT", `/api/v2/motores/${antigo._id}`, { token: fb("alice", "alice@t.com"), corpo: { modelo: "X" } })).status, 403);

  // etiquetas: texto, até 30 de até 40 letras; a busca acha por elas; o formato antigo (objeto) é recusado
  const comTags = await api("PUT", `/api/v2/motores/${antigo._id}`, { token: t, corpo: { tags: [" Bomba d'água ", "cliente Zé"] } });
  assert.equal(comTags.status, 200);
  assert.deepEqual(comTags.json.motor.tags, ["Bomba d'água", "cliente Zé"]);
  assert.equal((await api("GET", "/api/v2/motores?mostrar=meus&q=agua", { token: t })).json.meus.total, 1);
  assert.equal((await api("GET", "/api/v2/motores?mostrar=meus&q=cliente%20ze", { token: t })).json.meus.total, 1);
  assert.equal((await api("PUT", `/api/v2/motores/${antigo._id}`, { token: t, corpo: { tags: [{ label: "x", bg: "#f00" }] } })).status, 400);
  assert.equal((await api("PUT", `/api/v2/motores/${antigo._id}`, { token: t, corpo: { tags: ["a".repeat(41)] } })).status, 400);
  assert.equal((await api("PUT", `/api/v2/motores/${antigo._id}`, { token: t, corpo: { tags: Array.from({ length: 31 }, (_, i) => `e${i}`) } })).status, 400);
  assert.deepEqual((await Motor.findById(antigo._id)).tags, ["Bomba d'água", "cliente Zé"]);

  // limite do plano grátis (3): terceiro entra, quarto não
  assert.equal((await api("POST", "/api/v2/motores", { token: t, corpo: { marca: "3o" } })).status, 201);
  const quarto = await api("POST", "/api/v2/motores", { token: t, corpo: { marca: "4o" } });
  assert.equal(quarto.status, 403);
  assert.deepEqual([quarto.json.codigo, quarto.json.maximo], ["LIMITE_MOTORES", 3]);
  const me = await api("GET", "/api/v2/me", { token: t });
  assert.deepEqual([me.json.limites.motores.usados, me.json.limites.motores.podeAdicionar], [3, false]);
  // rota antiga também devolve o código
  const leg = await api("POST", "/api/motors", { token: t, corpo: { uid: "carol", marca: "x" } });
  assert.equal(leg.status, 403);
  assert.equal(leg.json.codigo, "LIMITE_MOTORES");

  // excluir: só o dono (ou admin)
  assert.equal((await api("DELETE", `/api/v2/motores/${antigo._id}`, { token: fb("alice", "alice@t.com") })).status, 403);
  assert.equal((await api("DELETE", `/api/v2/motores/${antigo._id}`, { token: t })).status, 200);
  assert.equal(await Motor.exists({ _id: antigo._id }), null);
  assert.equal((await api("POST", "/api/v2/motores", { token: t, corpo: { marca: "de novo" } })).status, 201);
});

test("v2: plano sem permissão -> PLANO_SEM_PERMISSAO com a chave", async () => {
  await AppConfig.updateOne({ key: "settings" }, { "freeTier.canEditMotors": false, "freeTier.canRegisterMotors": false });
  try {
    const t = fb("dave", "dave@t.com");
    await User.create({ uid: "dave", email: "dave@t.com" });
    const c = await api("POST", "/api/v2/motores", { token: t, corpo: { marca: "x" } });
    assert.equal(c.status, 403);
    assert.deepEqual([c.json.codigo, c.json.permissao], ["PLANO_SEM_PERMISSAO", "cadastrarMotores"]);
    const m = await Motor.create({ uid: "dave", marca: "y" });
    const e = await api("PUT", `/api/v2/motores/${m._id}`, { token: t, corpo: { marca: "z" } });
    assert.deepEqual([e.status, e.json.permissao], [403, "editarMotores"]);
    const d = await api("DELETE", `/api/v2/motores/${m._id}`, { token: t });
    assert.deepEqual([d.status, d.json.permissao], [403, "excluirMotores"]);
    // Fotos e excluir seguem "editar" enquanto o admin não escolhe...
    const f = await api("PUT", `/api/v2/motores/${m._id}`, { token: t, corpo: { fotoPlacaUrl: "https://x/p.jpg" } });
    assert.deepEqual([f.status, f.json.codigo, f.json.recurso], [403, "RECURSO_PAGO", "fotosMotor"]);
    let me = (await api("GET", "/api/v2/me", { token: t })).json;
    assert.deepEqual([me.recursos.fotosMotor.modo, me.recursos.excluirMotores.modo, me.recursos.duplicarMotor.modo, me.permissoes.excluirMotores], ["pago", "pago", "pago", false]);
    // ...e valem sozinhas quando ele escolhe: fotos e excluir livres com editar pago.
    await AppConfig.updateOne({ key: "settings" }, { $set: { "freeFeatures.fotosMotor": { mode: "livre" }, "freeFeatures.excluirMotores": { mode: "livre" } } });
    me = (await api("GET", "/api/v2/me", { token: t })).json;
    assert.deepEqual([me.recursos.fotosMotor.modo, me.recursos.excluirMotores.modo, me.recursos.editarMotores.modo, me.permissoes.excluirMotores], ["livre", "livre", "pago", true]);
    assert.equal((await api("PUT", `/api/v2/motores/${m._id}`, { token: t, corpo: { fotoPlacaUrl: "https://x/p.jpg" } })).status, 200);
    assert.equal((await api("PUT", `/api/v2/motores/${m._id}`, { token: t, corpo: { fotoPlacaUrl: "https://x/p.jpg", marca: "z" } })).status, 403);
    assert.equal((await Motor.findById(m._id)).marca, "y");
    assert.equal((await api("DELETE", `/api/v2/motores/${m._id}`, { token: t })).status, 200);
    // PDF/documento antigo: laudo desligado no plano grátis
    const termo = await api("POST", "/api/pdfs", { token: t, corpo: { uid: "dave", category: "laudo", clientName: "c", fileName: "f", fileUrl: "https://x" } });
    assert.deepEqual([termo.status, termo.json.codigo, termo.json.permissao], [403, "PLANO_SEM_PERMISSAO", "laudo"]);
  } finally {
    await AppConfig.updateOne({ key: "settings" }, { $set: { "freeTier.canEditMotors": true, "freeTier.canRegisterMotors": true }, $unset: { freeFeatures: 1 } });
  }
});

test("lista completa: desenhos seguem a aba de ligações e a ficha digitada segue o cálculo, até o admin escolher", async () => {
  await AppConfig.updateOne({ key: "settings" }, { $set: { "freeTier.canAccessEsquemas": false, "freeFeatures.calcular": { mode: "limite", perDay: 3 } } });
  try {
    const t = fb("fred", "fred@t.com");
    await User.create({ uid: "fred", email: "fred@t.com" });
    let r = (await api("GET", "/api/v2/me", { token: t })).json.recursos;
    for (const k of ["esquemas", "desenhoPlanificado", "desenhoCircular", "esquemaEletrico", "placaBornes", "vista3d", "telaCheia", "esquemasParecidos"]) assert.equal(r[k].modo, "pago", k);
    assert.deepEqual([r.fichaAvulsa.modo, r.fichaAvulsa.porDia], ["limite", 3]);
    assert.equal(r.verPdf.modo, "livre");
    // Escolha própria vence o "segue"; a contagem de cada uma é separada.
    await AppConfig.updateOne({ key: "settings" }, { $set: { "freeFeatures.vista3d": { mode: "limite", perDay: 1 }, "freeFeatures.fichaAvulsa": { mode: "livre" } } });
    r = (await api("GET", "/api/v2/me", { token: t })).json.recursos;
    assert.deepEqual([r.vista3d.modo, r.vista3d.porDia, r.desenhoPlanificado.modo, r.fichaAvulsa.modo], ["limite", 1, "pago", "livre"]);
    assert.equal((await api("POST", "/api/v2/uso/vista3d", { token: t, corpo: { item: "m1" } })).status, 200);
    assert.equal((await api("POST", "/api/v2/uso/vista3d", { token: t, corpo: { item: "m2" } })).json.codigo, "LIMITE_DIARIO");
    assert.equal((await api("POST", "/api/v2/uso/desenhoPlanificado", { token: t, corpo: { item: "m1" } })).json.codigo, "RECURSO_PAGO");
  } finally {
    await AppConfig.updateOne({ key: "settings" }, { $set: { "freeTier.canAccessEsquemas": true }, $unset: { freeFeatures: 1 } });
  }
});

test("acervo: filtros, busca, detalhe e favoritos", async () => {
  const t = fb("alice", "alice@t.com");
  const todos = await api("GET", "/api/v2/acervo", { token: t });
  assert.equal(todos.json.total, 4);
  assert.equal((await api("GET", "/api/v2/acervo?fase=3", { token: t })).json.total, 2);
  assert.equal((await api("GET", "/api/v2/acervo?polos=2", { token: t })).json.total, 2);
  assert.equal((await api("GET", "/api/v2/acervo?ranhuras=24&fase=1", { token: t })).json.total, 2);
  assert.equal((await api("GET", "/api/v2/acervo?marca=weg", { token: t })).json.total, 2);
  assert.equal((await api("GET", "/api/v2/acervo?q=leao", { token: t })).json.total, 1); // sem acento
  assert.equal((await api("GET", "/api/v2/acervo?ordem=potencia&limite=1", { token: t })).json.itens[0].potenciaCv, 0.5);
  const pag = await api("GET", "/api/v2/acervo?limite=3&pagina=2", { token: t });
  assert.equal(pag.json.itens.length, 1);

  const unif = await api("GET", "/api/v2/motores?mostrar=acervo&polos=4", { token: t });
  assert.equal(unif.json.acervo.total, 2);
  assert.equal(unif.json.meus.total, 0);
  const item = unif.json.acervo.itens[0];

  const det = await api("GET", `/api/v2/acervo/${item.id}`, { token: t });
  assert.equal(det.status, 200);
  assert.ok(Array.isArray(det.json.motor.enrolamentos));
  assert.equal((await api("GET", "/api/v2/acervo/a_0000000000000000", { token: t })).status, 404);
  assert.equal((await api("GET", "/api/v2/acervo/xx", { token: t })).status, 400);

  // favoritos
  assert.deepEqual((await api("GET", "/api/v2/favoritos", { token: t })).json, { motores: [], acervo: [] });
  let f = await api("POST", "/api/v2/favoritos", { token: t, corpo: { tipo: "acervo", id: item.id } });
  assert.deepEqual(f.json.acervo, [item.id]);
  f = await api("POST", "/api/v2/favoritos", { token: t, corpo: { tipo: "acervo", id: item.id } }); // idempotente
  assert.equal(f.json.acervo.length, 1);
  const m = await Motor.create({ uid: "alice", marca: "Fav" });
  f = await api("POST", "/api/v2/favoritos", { token: t, corpo: { tipo: "motor", id: String(m._id) } });
  assert.deepEqual(f.json.motores, [String(m._id)]);
  assert.equal((await api("POST", "/api/v2/favoritos", { token: fb("bob", "bob@t.com"), corpo: { tipo: "motor", id: String(m._id) } })).status, 403);
  assert.equal((await api("POST", "/api/v2/favoritos", { token: t, corpo: { tipo: "acervo", id: "a_ffffffffffffffff" } })).status, 404);

  const soFav = await api("GET", "/api/v2/motores?favoritos=1", { token: t });
  assert.equal(soFav.json.acervo.total, 1);
  assert.equal(soFav.json.meus.total, 1);
  assert.equal(soFav.json.acervo.itens[0].favorito, true);

  f = await api("DELETE", `/api/v2/favoritos/acervo/${item.id}`, { token: t });
  assert.deepEqual(f.json.acervo, []);
  f = await api("DELETE", `/api/v2/favoritos?tipo=motor&id=${m._id}`, { token: t });
  assert.deepEqual(f.json.motores, []);
  await Motor.deleteMany({});
});

test("favoritos: banco antigo com uid_1 único não finge que gravou e a correção libera vários (QA D-004)", async () => {
  const col = mongoose.connection.db.collection("favoritos");
  // Como está na produção: o índice uid_1 ficou ÚNICO de uma versão antiga.
  await col.dropIndex("uid_1").catch(() => {});
  await col.createIndex({ uid: 1 }, { unique: true, name: "uid_1" });
  const t = fb("alice", "alice@t.com");
  const [m1, m2] = await Motor.create([{ uid: "alice", marca: "F1" }, { uid: "alice", marca: "F2" }]);
  assert.equal((await api("POST", "/api/v2/favoritos", { token: t, corpo: { tipo: "motor", id: String(m1._id) } })).status, 200);
  // O 2º batia no índice errado: antes respondia 200 sem gravar. Agora é erro.
  assert.notEqual((await api("POST", "/api/v2/favoritos", { token: t, corpo: { tipo: "motor", id: String(m2._id) } })).status, 200);
  assert.equal(await Favorite.countDocuments({ uid: "alice" }), 1);

  assert.equal(await corrigirIndicesFavoritos(), true);
  assert.equal(await corrigirIndicesFavoritos(), false); // de novo: nada a fazer
  const uid1 = (await col.indexes()).find((i) => i.name === "uid_1");
  assert.ok(uid1 && !uid1.unique);

  const f = await api("POST", "/api/v2/favoritos", { token: t, corpo: { tipo: "motor", id: String(m2._id) } });
  assert.equal(f.status, 200);
  assert.deepEqual(new Set(f.json.motores), new Set([String(m1._id), String(m2._id)]));
  // O mesmo motor de novo continua "já favoritado" (200, sem duplicar), na v2 e na rota antiga.
  assert.equal((await api("POST", "/api/v2/favoritos", { token: t, corpo: { tipo: "motor", id: String(m2._id) } })).status, 200);
  assert.equal((await api("POST", "/api/users/alice/favorites", { token: t, corpo: { motorId: String(m1._id) } })).status, 200);
  assert.equal(await Favorite.countDocuments({ uid: "alice" }), 2);
  await Favorite.deleteMany({});
  await Motor.deleteMany({});
});

test("busca por potência: '5 cv', '5cv' e '1/2 cv' filtram pelo número, no acervo e nos cadastrados (QA D-007)", async () => {
  assert.deepEqual(separarPotencia("WEG 5 cv"), { termos: ["weg"], potenciaCv: 5 });
  assert.deepEqual(separarPotencia("weg 1,5cv 2p"), { termos: ["weg", "2p"], potenciaCv: 1.5 });
  assert.deepEqual(separarPotencia("leão 1/2 hp"), { termos: ["leao"], potenciaCv: 0.5 });
  assert.deepEqual(separarPotencia("b112 cv"), { termos: ["b112", "cv"], potenciaCv: null }); // sem número antes: texto
  assert.deepEqual(separarPotencia("100"), { termos: ["100"], potenciaCv: null });

  const t = fb("alice", "alice@t.com");
  const total = async (q) => (await api("GET", `/api/v2/acervo?q=${encodeURIComponent(q)}`, { token: t })).json.total;
  assert.equal(await total("weg 5 cv"), 1); // antes: 0 (o texto do acervo não tem "cv")
  assert.equal(await total("weg 1,5cv"), 1);
  assert.equal(await total("leao 1/2 cv"), 1);
  assert.equal(await total("10 cv"), 1); // só o Hercules; "10" sozinho também casaria com outros números
  assert.equal(await total("weg 7 cv"), 0);

  await Motor.create([
    { uid: "alice", marca: "WEG", modelo: "B112", potencia: "1 cv" },
    { uid: "alice", marca: "WEG", modelo: "W22", potencia: "10cv", rotacao: "1720 rpm" },
  ]);
  const meus = await api("GET", `/api/v2/motores?mostrar=meus&q=${encodeURIComponent("weg 1 cv")}`, { token: t });
  assert.deepEqual(meus.json.meus.itens.map((m) => m.modelo), ["B112"]); // antes: os dois ("1" em "10cv" e "1720")
  await Motor.deleteMany({});
});

test("acervo/pacote: ETag/versão, 304 e gzip", async () => {
  const t = fb("alice", "alice@t.com");
  const v = await api("GET", "/api/v2/acervo/pacote/versao", { token: t });
  assert.equal(v.json.total, 4);
  const r1 = await fetch(`${base}/api/v2/acervo/pacote`, { headers: { Authorization: `Bearer ${t}`, "Accept-Encoding": "identity" } });
  assert.equal(r1.status, 200);
  const etag = r1.headers.get("etag");
  assert.equal(etag, `"${v.json.versao}"`);
  const corpo = await r1.json();
  assert.equal(corpo.total, 4);
  assert.equal(corpo.motores.length, 4);
  assert.equal(corpo.versao, v.json.versao);
  const r2 = await fetch(`${base}/api/v2/acervo/pacote`, { headers: { Authorization: `Bearer ${t}`, "If-None-Match": etag } });
  assert.equal(r2.status, 304);
  const r3 = await fetch(`${base}/api/v2/acervo/pacote`, { headers: { Authorization: `Bearer ${t}`, "Accept-Encoding": "gzip" } });
  assert.equal(r3.headers.get("content-encoding"), "gzip");
  assert.equal(JSON.parse(await r3.text()).total, 4); // o fetch já descompacta
  assert.equal(JSON.parse(zlib.gunzipSync(zlib.gzipSync("{}")).toString()).constructor, Object);
  assert.equal((await api("GET", "/api/v2/acervo/pacote")).status, 401);
});

test("v2 arquivos: validação, 503 sem armazenamento, upload, posse e exclusão", async () => {
  const t = fb("alice", "alice@t.com");
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100, 1)]).toString("base64");
  const pdf = Buffer.from("%PDF-1.4\n" + "x".repeat(200)).toString("base64");
  const corpo = { base64: jpeg, mime: "image/jpeg", nome: "placa.jpg", finalidade: "motor-placa" };

  // sem armazenamento configurado -> 503 (sem derrubar o servidor)
  definirProvedorArmazenamento({ disponivel: () => false });
  const sem = await api("POST", "/api/v2/arquivos", { token: t, corpo });
  assert.equal(sem.status, 503);
  assert.equal(sem.json.codigo, "ARMAZENAMENTO_INDISPONIVEL");

  const enviados = [];
  const apagados = [];
  definirProvedorArmazenamento({
    disponivel: () => true,
    enviar: async (a) => (enviados.push(a), { id: `drive${enviados.length}abcdef` }),
    apagar: async (id) => apagados.push(id),
  });

  assert.equal((await api("POST", "/api/v2/arquivos", { corpo })).status, 401);
  const ok = await api("POST", "/api/v2/arquivos", { token: t, corpo });
  assert.equal(ok.status, 201);
  assert.deepEqual(Object.keys(ok.json).sort(), ["id", "url"]);
  // endereço do armazenamento da API (no banco desde dez/2026), com o "?id=" que o app usa para apagar
  assert.equal(ok.json.url, `https://api.onzemotores.com.br/api/v2/midia/arquivo?id=${ok.json.id}`);
  assert.equal(enviados[0].mime, "image/jpeg");

  // magic bytes não conferem com o mime declarado
  const falso = await api("POST", "/api/v2/arquivos", { token: t, corpo: { ...corpo, base64: pdf } });
  assert.equal(falso.status, 415);
  // PDF só em finalidade de PDF/documento; imagem não vira motor-pdf
  assert.equal((await api("POST", "/api/v2/arquivos", { token: t, corpo: { ...corpo, base64: pdf, mime: "application/pdf" } })).status, 400);
  assert.equal((await api("POST", "/api/v2/arquivos", { token: t, corpo: { ...corpo, finalidade: "motor-pdf" } })).status, 400);
  const pdfOk = await api("POST", "/api/v2/arquivos", { token: t, corpo: { base64: pdf, mime: "application/pdf", nome: "ficha", finalidade: "motor-pdf" } });
  assert.equal(pdfOk.status, 201);
  assert.ok(enviados[1].nome.endsWith(".pdf"));
  // mime fora da lista, base64 inválido
  assert.equal((await api("POST", "/api/v2/arquivos", { token: t, corpo: { ...corpo, mime: "image/gif" } })).status, 400);
  assert.equal((await api("POST", "/api/v2/arquivos", { token: t, corpo: { ...corpo, base64: "!!!não-é-base64!!!" } })).status, 400);
  // imagem acima de 6 MB
  const grande = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(6 * 1024 * 1024 + 10, 1)]).toString("base64");
  assert.equal((await api("POST", "/api/v2/arquivos", { token: t, corpo: { ...corpo, base64: grande } })).status, 413);
  // 'documento' exige gerarPdf (plano grátis não tem)
  const doc = await api("POST", "/api/v2/arquivos", { token: t, corpo: { base64: pdf, mime: "application/pdf", nome: "d", finalidade: "documento" } });
  assert.deepEqual([doc.status, doc.json.codigo, doc.json.permissao], [403, "PLANO_SEM_PERMISSAO", "gerarPdf"]);

  // exclusão: só o dono (ou admin)
  assert.equal((await api("DELETE", `/api/v2/arquivos/${ok.json.id}`, { token: fb("bob", "bob@t.com") })).status, 403);
  const del = await api("DELETE", `/api/v2/arquivos/${ok.json.id}`, { token: t });
  assert.deepEqual([del.status, del.json], [200, { ok: true }]);
  assert.deepEqual(apagados, [ok.json.id]);
  assert.equal((await api("DELETE", `/api/v2/arquivos/${pdfOk.json.id}`, { token: fb("adm", "adm@t.com") })).status, 200);

  // arquivo do app ANTIGO (sem registro): só se algum documento do usuário referencia a URL
  const antigoId = "1AbCdEfGhIjKlMnOp";
  assert.equal((await api("DELETE", `/api/v2/arquivos/${antigoId}`, { token: t })).status, 403);
  await Motor.create({ uid: "alice", marca: "ref", fotoPlacaUrl: `https://drive.google.com/uc?export=view&id=${antigoId}` });
  assert.equal((await api("DELETE", `/api/v2/arquivos/${antigoId}`, { token: t })).status, 200);
  assert.equal((await api("DELETE", `/api/v2/arquivos/${antigoId}`, { token: fb("bob", "bob@t.com") })).status, 403);
  await Client.create({ uid: "bob", nome: "c", fotos: ["https://drive.google.com/uc?export=view&id=ClienteFoto12345"] });
  assert.equal((await api("DELETE", "/api/v2/arquivos/ClienteFoto12345", { token: fb("bob", "bob@t.com") })).status, 200);
  await Motor.deleteMany({});

  // também aceita o _id do registro Arquivo
  const outro = await api("POST", "/api/v2/arquivos", { token: t, corpo });
  const reg = await Arquivo.findOne({ driveId: outro.json.id });
  assert.equal((await api("DELETE", `/api/v2/arquivos/${reg._id}`, { token: t })).status, 200);
});

test("PDF antigo: renomear limpa o nome, exige ser o dono e recusa nome vazio", async () => {
  const pdf = await SavedPDF.create({ uid: "alice", category: "orcamento", clientName: "c", fileName: "Orcamento_1.pdf", fileUrl: "https://x" });
  const caminho = `/api/pdfs/${pdf._id}/rename`;
  const t = fb("alice", "alice@t.com");

  const ok = await api("PATCH", caminho, { token: t, corpo: { uid: "alice", fileName: '  ../Orçamento: "João"\n.pdf ' } });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.data.fileName, ".. Orçamento João .pdf");

  const deOutro = await api("PATCH", caminho, { token: fb("bob", "bob@t.com"), corpo: { uid: "bob", fileName: "roubado.pdf" } });
  assert.equal(deOutro.status, 403);

  const vazio = await api("PATCH", caminho, { token: t, corpo: { uid: "alice", fileName: " /// " } });
  assert.equal(vazio.status, 400);

  const longo = await api("PATCH", caminho, { token: t, corpo: { uid: "alice", fileName: "a".repeat(400) } });
  assert.equal(longo.json.data.fileName.length, 150);

  assert.equal((await SavedPDF.findById(pdf._id).lean()).fileName, "a".repeat(150));
  await SavedPDF.deleteMany({});
});

// ---------------------------------------------------------------- funções pagas e limite por dia

test("funções do plano gratuito: só admin grava, valida modo e limite, espelha no freeTier do app antigo", async () => {
  const adm = fb("adm", "adm@t.com");
  const corpo = { freeFeatures: { abrirFicha: { mode: "limite", perDay: 2 }, gerarPdf: { mode: "limite", perDay: 1 }, orcamento: { mode: "livre" }, cadastrarMotores: { mode: "pago" }, editarMotores: { mode: "limite", perDay: 4 } } };
  try {
    assert.equal((await api("POST", "/api/config", { token: fb("alice", "alice@t.com"), corpo })).status, 403);
    for (const ruim of [
      { abrirFicha: { mode: "talvez" } },
      { editarMotores: { mode: "limite" } }, // por dia sem o número
      { abrirFicha: { mode: "limite", perDay: 0 } },
      { abrirFicha: { mode: "limite", perDay: 1001 } },
      { abrirFicha: { mode: "limite", perDay: 2.5 } },
      { naoExiste: { mode: "livre" } },
      ["abrirFicha"],
    ]) {
      const r = await api("POST", "/api/config", { token: adm, corpo: { freeFeatures: ruim } });
      assert.equal(r.status, 400, JSON.stringify(ruim));
      assert.equal(r.json.codigo, "RECURSOS_INVALIDOS");
    }
    assert.equal((await api("POST", "/api/config", { token: adm, corpo })).status, 200);
    const cfg = (await api("GET", "/api/config")).json.data;
    assert.deepEqual(cfg.freeFeatures.abrirFicha, { mode: "limite", perDay: 2 });
    // App antigo: PDF por dia e orçamento livre ficam liberados; cadastrar pago fica desligado.
    assert.equal(cfg.freeTier.canGeneratePDF, true);
    assert.equal(cfg.freeTier.canGenerateOrcamento, true);
    assert.equal(cfg.freeTier.canRegisterMotors, false);
    assert.equal(cfg.freeTier.maxMotors, 3); // o resto do freeTier não muda

    const me = (await api("GET", "/api/v2/me", { token: fb("alice", "alice@t.com") })).json;
    assert.deepEqual(me.recursos.abrirFicha, { modo: "limite", porDia: 2, usadosHoje: 0 });
    assert.deepEqual(me.recursos.cadastrarMotores, { modo: "pago" });
    assert.equal(me.permissoes.cadastrarMotores, false);
    assert.equal(me.permissoes.gerarPdf, true);
    // Toda função aceita por dia; no app antigo, por dia vale como liberada.
    assert.deepEqual(me.recursos.editarMotores, { modo: "limite", porDia: 4, usadosHoje: 0 });
    assert.equal(me.permissoes.editarMotores, true);

    // Admin do app antigo desliga o PDF direto no freeTier: vale o desligado.
    await AppConfig.updateOne({ key: "settings" }, { "freeTier.canGeneratePDF": false });
    const me2 = (await api("GET", "/api/v2/me", { token: fb("alice", "alice@t.com") })).json;
    assert.deepEqual(me2.recursos.gerarPdf, { modo: "pago" });

    // Planos e limites do app 2.0 manda só o limite de motores: o resto do freeTier e as funções ficam.
    assert.equal((await api("POST", "/api/config", { token: adm, corpo: { freeTier: { maxMotors: 7 } } })).status, 200);
    const cfg2 = (await api("GET", "/api/config")).json.data;
    assert.equal(cfg2.freeTier.maxMotors, 7);
    assert.equal(cfg2.freeTier.canGenerateOrcamento, true);
    assert.equal(cfg2.freeTier.canRegisterMotors, false);
    assert.deepEqual(cfg2.freeFeatures.abrirFicha, { mode: "limite", perDay: 2 });

    // freeTier e freeFeatures juntos: a escolha da função vale sobre o booleano mandado junto.
    const junto = { freeTier: { maxMotors: 3, canGenerateLaudo: true }, freeFeatures: { laudo: { mode: "pago" } } };
    assert.equal((await api("POST", "/api/config", { token: adm, corpo: junto })).status, 200);
    const cfg3 = (await api("GET", "/api/config")).json.data;
    assert.equal(cfg3.freeTier.maxMotors, 3);
    assert.equal(cfg3.freeTier.canGenerateLaudo, false);
    assert.deepEqual(cfg3.freeFeatures.laudo, { mode: "pago" });
  } finally {
    await AppConfig.updateOne(
      { key: "settings" },
      { $unset: { freeFeatures: 1 }, $set: { "freeTier.canEditMotors": true, "freeTier.canGeneratePDF": false, "freeTier.canGenerateOrcamento": false, "freeTier.canGenerateLaudo": false, "freeTier.canRegisterMotors": true, "freeTier.maxMotors": 3 } }
    );
  }
});

test("uso por dia: conta, não conta a mesma ficha de novo, para no limite; pago e livre não contam", async () => {
  await UsoDiario.createIndexes();
  await AppConfig.updateOne({ key: "settings" }, { $set: { "freeFeatures.abrirFicha": { mode: "limite", perDay: 2 }, "freeFeatures.calcular": { mode: "limite", perDay: 1 } } });
  await User.create({ uid: "erin", email: "erin@t.com" });
  const t = fb("erin", "erin@t.com");
  const usar = (recurso, item) => api("POST", `/api/v2/uso/${recurso}`, { token: t, corpo: item ? { item } : {} });
  try {
    assert.equal((await api("POST", "/api/v2/uso/abrirFicha", {})).status, 401);
    assert.equal((await usar("naoExiste")).status, 400);

    let r = await usar("abrirFicha", "f1");
    assert.deepEqual([r.status, r.json.modo, r.json.limite, r.json.usados], [200, "limite", 2, 1]);
    r = await usar("abrirFicha", "f1"); // a mesma ficha no mesmo dia
    assert.deepEqual([r.status, r.json.usados, r.json.jaContado], [200, 1, true]);
    r = await usar("abrirFicha", "f2");
    assert.deepEqual([r.status, r.json.usados], [200, 2]);
    r = await usar("abrirFicha", "f3");
    assert.deepEqual([r.status, r.json.codigo, r.json.recurso, r.json.limite, r.json.usados], [403, "LIMITE_DIARIO", "abrirFicha", 2, 2]);
    r = await usar("abrirFicha", "f2"); // já aberta hoje continua abrindo
    assert.equal(r.status, 200);

    // Sem item: cada uso conta.
    assert.equal((await usar("calcular")).status, 200);
    assert.equal((await usar("calcular")).json.codigo, "LIMITE_DIARIO");

    // Pago (laudo, padrão do freeTier) e livre (induzido) não contam.
    r = await usar("laudo");
    assert.deepEqual([r.status, r.json.codigo, r.json.recurso], [403, "RECURSO_PAGO", "laudo"]);
    r = await usar("induzido");
    assert.deepEqual([r.status, r.json.modo], [200, "livre"]);

    const me = (await api("GET", "/api/v2/me", { token: t })).json;
    assert.deepEqual(me.recursos.abrirFicha, { modo: "limite", porDia: 2, usadosHoje: 2 });
    assert.equal(await UsoDiario.countDocuments({ uid: "erin" }), 2);

    // Quem paga e o admin usam sem contar.
    await Subscription.create({ uid: "erin", status: "active", plan: "monthly", endDate: new Date("2099-01-01") });
    r = await usar("abrirFicha", "f9");
    assert.deepEqual([r.status, r.json.modo], [200, "livre"]);
    r = await api("POST", "/api/v2/uso/laudo", { token: fb("adm", "adm@t.com"), corpo: {} });
    assert.deepEqual([r.status, r.json.modo], [200, "livre"]);
    assert.equal((await UsoDiario.findOne({ uid: "erin", recurso: "abrirFicha" }).lean()).total, 2);
  } finally {
    await AppConfig.updateOne({ key: "settings" }, { $unset: { freeFeatures: 1 } });
    await Subscription.deleteMany({ uid: "erin" });
    await UsoDiario.deleteMany({});
  }
});

// QA 04/12/2026: entrada inválida nas rotas antigas de funcionários e avisos dava 500 com a mensagem interna do banco.
test("rotas antigas: nome em branco e id malformado dão 400, não 500", async () => {
  const { default: Funcionario } = await import("../src/models/Funcionario.js");
  const { default: Notification } = await import("../src/models/Notification.js");
  modo("transicao");
  const t = fb("alice", "alice@t.com");
  try {
    let r = await api("POST", "/api/funcionarios", { token: t, corpo: { uid: "alice", nome: "   " } });
    assert.equal(r.status, 400);
    r = await api("POST", "/api/funcionarios", { token: t, corpo: { uid: "alice", nome: "  Zé  " } });
    assert.equal(r.status, 201);
    assert.equal(r.json.data.nome, "Zé");
    const id = r.json.data._id;
    r = await api("PUT", `/api/funcionarios/${id}?uid=alice`, { token: t, corpo: { nome: " " } });
    assert.equal(r.status, 400);
    assert.equal((await Funcionario.findById(id).lean()).nome, "Zé");
    for (const [m, caminho] of [
      ["PUT", "/api/funcionarios/nao-e-id?uid=alice"],
      ["DELETE", "/api/funcionarios/nao-e-id?uid=alice"],
      ["PUT", "/api/in-app-notifications/alice/nao-e-id/read"],
      ["DELETE", "/api/in-app-notifications/alice/nao-e-id"],
    ]) {
      r = await api(m, caminho, { token: t, corpo: m === "PUT" ? { nome: "x" } : undefined });
      assert.equal(r.status, 400, `${m} ${caminho}`);
      assert.ok(!/Cast to ObjectId/.test(r.texto), `${m} ${caminho} vaza a mensagem do banco`);
    }
    // Id bem formado que não existe continua 404.
    r = await api("DELETE", "/api/in-app-notifications/alice/000000000000000000000000", { token: t });
    assert.equal(r.status, 404);
  } finally {
    await Funcionario.deleteMany({ uid: "alice" });
    await Notification.deleteMany({ uid: "alice" });
  }
});

// QA 04/12/2026: JSON malformado (400) ia para o log de erro com a pilha do body-parser e sem o caminho.
test("JSON malformado: 400 registrado como WARN com método e caminho, sem console.error", async () => {
  const erros = [];
  const avisos = [];
  const [erroOriginal, logOriginal] = [console.error, console.log];
  console.error = (...a) => erros.push(a);
  console.log = (...a) => avisos.push(a);
  let r;
  try {
    r = await fetch(base + "/api/health", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{x" });
  } finally {
    console.error = erroOriginal;
    console.log = logOriginal;
  }
  assert.equal(r.status, 400);
  assert.equal(erros.filter((a) => String(a[0]).includes("Erro capturado")).length, 0);
  const warn = avisos.find((a) => a[0] === "WARN" && a[1]?.status === 400);
  assert.ok(warn, "o 400 deve aparecer como WARN");
  assert.equal(warn[1].path, "/api/health");
  assert.equal(warn[1].method, "POST");
});

test("termo de entrada e de saída: a conta grátis cria e envia sem o plano pago de PDF (decisão do dono, 08/12/2026)", async () => {
  const antes = (await AppConfig.findOne({ key: "settings" }).lean())?.freeTier?.canGeneratePDF;
  await AppConfig.updateOne({ key: "settings" }, { $set: { "freeTier.canGeneratePDF": false } });
  const pdf = Buffer.from("%PDF-1.4\n" + "x".repeat(200)).toString("base64");
  let n = 0;
  definirProvedorArmazenamento({ disponivel: () => true, enviar: async () => ({ id: `termo${++n}abcdef` }), apagar: async () => undefined });
  try {
    const t = fb("termo-gratis", "termo-gratis@t.com");
    await User.updateOne({ uid: "termo-gratis" }, { $set: { email: "termo-gratis@t.com" } }, { upsert: true });
    // Receber motor (cria o reparo com o termo de entrada): passa sem "gerar PDF".
    const reparo = { uid: "termo-gratis", nomeCliente: "Cliente", telefoneCliente: "69999990000", nomeMotor: "WEG 1 cv", defeitoEncontrado: "queimado", dataRetirada: new Date().toISOString() };
    assert.equal((await api("POST", "/api/termos", { token: t, corpo: reparo })).status, 201);
    // O PDF do termo sobe e é registrado; os outros documentos continuam pedindo o plano.
    const up = (tipoDocumento) => api("POST", "/api/v2/arquivos", { token: t, corpo: { base64: pdf, mime: "application/pdf", nome: "termo.pdf", finalidade: "documento", tipoDocumento } });
    assert.equal((await up("entrada")).status, 201);
    assert.equal((await up("saida")).status, 201);
    const orc = await up("orcamento");
    assert.deepEqual([orc.status, orc.json.permissao], [403, "gerarPdf"]);
    const semTipo = await up(undefined);
    assert.deepEqual([semTipo.status, semTipo.json.permissao], [403, "gerarPdf"]);
    const termo = await api("POST", "/api/pdfs", { token: t, corpo: { uid: "termo-gratis", category: "termo", clientName: "c", fileName: "f.pdf", fileUrl: "https://x" } });
    assert.equal(termo.status, 201);
    const ficha = await api("POST", "/api/pdfs", { token: t, corpo: { uid: "termo-gratis", category: "ficha", clientName: "c", fileName: "f.pdf", fileUrl: "https://x" } });
    assert.deepEqual([ficha.status, ficha.json.permissao], [403, "gerarPdf"]);
    // Se o admin tornar "Receber motor" pago, o termo de entrada para junto.
    await AppConfig.updateOne({ key: "settings" }, { $set: { "freeFeatures.receberMotor": { mode: "pago" } } });
    const pago = await api("POST", "/api/termos", { token: t, corpo: reparo });
    assert.deepEqual([pago.status, pago.json.codigo, pago.json.recurso], [403, "RECURSO_PAGO", "receberMotor"]);
  } finally {
    await AppConfig.updateOne({ key: "settings" }, antes === undefined ? { $unset: { "freeTier.canGeneratePDF": 1, freeFeatures: 1 } } : { $set: { "freeTier.canGeneratePDF": antes }, $unset: { freeFeatures: 1 } });
  }
});

// Carimbo da empresa nos PDFs do app (08/12/2026): a foto recortada e a escolha de carimbar à mão ficam na empresa.
test("empresa guarda a foto do carimbo e a escolha de carimbar à mão; recusa o que não é imagem", async () => {
  const { default: Empresa } = await import("../src/models/Empresa.js");
  modo("transicao");
  const t = fb("alice", "alice@t.com");
  const foto = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD=";
  try {
    let r = await api("POST", "/api/empresas", { token: t, corpo: { uid: "alice", nomeFantasia: "Oficina da Alice", carimbo: foto, carimboPdf: "a-mao" } });
    assert.equal(r.status, 200);
    r = await api("GET", "/api/empresas/alice", { token: t });
    assert.equal(r.status, 200);
    assert.equal(r.json.data.carimbo, foto);
    assert.equal(r.json.data.carimboPdf, "a-mao");
    // Tirar a foto e voltar a sair carimbado.
    r = await api("POST", "/api/empresas", { token: t, corpo: { uid: "alice", carimbo: "", carimboPdf: "" } });
    assert.equal(r.status, 200);
    assert.equal(r.json.data.carimbo, "");
    assert.equal(r.json.data.carimboPdf, "");
    for (const corpo of [
      { carimbo: "javascript:alert(1)" },
      { carimbo: "https://exemplo.com/carimbo.png" },
      { carimbo: `data:image/png;base64,${"A".repeat(400001)}` },
      { carimboPdf: "talvez" },
    ]) {
      r = await api("POST", "/api/empresas", { token: t, corpo: { uid: "alice", ...corpo } });
      assert.equal(r.status, 400, JSON.stringify(corpo).slice(0, 60));
    }
    assert.equal((await Empresa.findOne({ uid: "alice" }).lean()).nomeFantasia, "Oficina da Alice");
  } finally {
    await Empresa.deleteMany({ uid: "alice" });
  }
});

test("busca pelas medidas do pacote (90x70): motores da conta, acervo e painel", async () => {
  await User.create({ uid: "mede", email: "mede@t.com" });
  const t = fb("mede", "mede@t.com");
  const adm = fb("adm", "adm@t.com");
  await Motor.create([
    { uid: "mede", marca: "WEG", modelo: "56H 90x70", pacote: "90mm", diametro: "70mm" },
    { uid: "mede", marca: "Eberle", modelo: "B56", pacote: "92 mm", diametro: "71mm" }, // dentro dos 3%
    { uid: "mede", marca: "Voges", modelo: "Trocado", pacote: "70mm", diametro: "90mm" }, // ordem trocada
    { uid: "mede", marca: "Kohlbach", modelo: "G56H 90×70", pacote: "", diametro: "" }, // só escrito no nome
    { uid: "mede", marca: "WEG", modelo: "Outro", pacote: "120mm", diametro: "70mm", observacoes: "fio 1×24" },
  ]);
  const nomes = (r) => r.json.meus.itens.map((i) => `${i.marca} ${i.modelo}`);
  const motores = (q) => api("GET", `/api/v2/motores?mostrar=meus&${q}`, { token: t });
  try {
    // A medida mais perto primeiro; a ordem trocada e a só escrita no nome vêm depois.
    const esperado = ["WEG 56H 90x70", "Eberle B56", "Voges Trocado", "Kohlbach G56H 90×70"];
    assert.deepEqual(nomes(await motores("q=90x70")), esperado);
    assert.deepEqual(nomes(await motores(`q=${encodeURIComponent("90 × 70 mm")}`)), esperado);
    assert.deepEqual(nomes(await motores(`q=${encodeURIComponent("90mm x 70mm")}`)), esperado);
    assert.deepEqual(nomes(await motores("q=weg%2090x70")), ["WEG 56H 90x70"]);
    assert.deepEqual(nomes(await motores("q=90x70&ordem=marca")), ["Eberle B56", "Kohlbach G56H 90×70", "Voges Trocado", "WEG 56H 90x70"]);
    // Fio "1x24" continua busca de texto (e acha o "1×24" anotado).
    assert.deepEqual(nomes(await motores("q=1x24")), ["WEG Outro"]);
    // Folha "Achar pelas medidas": campos com nome, na ordem certa.
    assert.deepEqual(nomes(await motores("pacote=90&diametro=70")), ["WEG 56H 90x70", "Eberle B56"]);
    assert.deepEqual(nomes(await motores("pacote=120")), ["WEG Outro"]);
    assert.deepEqual(nomes(await motores("diametro=70")).sort(), ["Eberle B56", "WEG 56H 90x70", "WEG Outro"]);
    assert.equal((await motores("q=200x200")).json.meus.total, 0);

    // Acervo: medidas em número (comprimento e diâmetro interno), com 3% de folga.
    await AcervoMotor.updateOne({ marca: "WEG", potenciaCv: 5 }, { $set: { comprimento: 90, diametroInterno: 70, diametroExterno: 150 } });
    await AcervoMotor.updateOne({ marca: "WEG", potenciaCv: 1.5 }, { $set: { comprimento: 89, diametroInterno: 70 } });
    await AcervoMotor.updateOne({ marca: "Hercules" }, { $set: { comprimento: 70, diametroInterno: 91 } });
    const fichas = (r) => r.json.itens.map((i) => `${i.marca} ${i.potenciaCv}`);
    assert.deepEqual(fichas(await api("GET", "/api/v2/acervo?q=90x70", { token: t })), ["WEG 5", "WEG 1.5", "Hercules 10"]);
    assert.deepEqual(fichas(await api("GET", "/api/v2/acervo?q=90x70&ordem=marca", { token: t })), ["Hercules 10", "WEG 1.5", "WEG 5"]);
    assert.deepEqual(fichas(await api("GET", "/api/v2/acervo?pacote=90&diametro=70", { token: t })), ["WEG 5", "WEG 1.5"]);
    // Terceiro número = diâmetro externo: só conta onde a ficha tem essa medida.
    assert.deepEqual(fichas(await api("GET", "/api/v2/acervo?q=90x70x120", { token: t })), ["WEG 1.5", "Hercules 10"]);
    const unif = await api("GET", "/api/v2/motores?q=90x70", { token: t });
    assert.deepEqual(nomes(unif), esperado);
    assert.deepEqual(unif.json.acervo.itens.map((i) => `${i.marca} ${i.potenciaCv}`), ["WEG 5", "WEG 1.5", "Hercules 10"]);
    assert.deepEqual(
      (await api("GET", "/api/v2/motores?mostrar=acervo&pacote=90&diametro=70", { token: t })).json.acervo.itens.map((i) => i.potenciaCv),
      [5, 1.5],
    );

    // Painel: motores das contas pela medida (a mais perto primeiro) e o acervo logo depois.
    const painel = await api("GET", "/api/v2/admin/painel/motores?q=90x70&uid=mede", { token: adm });
    assert.equal(painel.status, 200);
    assert.deepEqual(painel.json.data.itens.map((i) => `${i.marca} ${i.modelo}`), esperado);
    const painelTodos = await api("GET", "/api/v2/admin/painel/motores?q=90x70&origem=acervo", { token: adm });
    assert.deepEqual(painelTodos.json.data.itens.map((i) => `${i.marca} ${i.potenciaCv}`), ["WEG 5", "WEG 1.5", "Hercules 10"]);
  } finally {
    await Motor.deleteMany({ uid: "mede" });
    await User.deleteMany({ uid: "mede" });
    await AcervoMotor.updateMany({ marca: { $in: ["WEG", "Hercules"] } }, { $unset: { comprimento: 1, diametroInterno: 1, diametroExterno: 1 } });
  }
});
