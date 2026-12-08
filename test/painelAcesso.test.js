/**
 * Controle de acesso do painel admin: só o dono (PAINEL_DONO_EMAIL) e os e-mails que ele liberou são admin.
 * Com os pedidos ligados, quem entra com outra conta Google vira pedido para o dono aceitar; desligados (o padrão desde
 * 08/12/2026), só vê que o painel é da administração. Nada cria conta no app.
 * Banco próprio (onze-motores-test-painel-acesso).
 */
import "./_suporte/ambiente-painel-acesso.js";
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { buildApp } from "../src/app.js";
import { definirFonteCertificados } from "../src/services/firebaseAuth.service.js";
import { esquecerCache } from "../src/services/acessoPainel.service.js";
import User from "../src/models/User.js";
import AcessoPainel from "../src/models/AcessoPainel.js";
import AppConfig from "../src/models/AppConfig.js";
import { criarEmissor } from "./_suporte/firebase.js";

const BANCO = "onze-motores-test-painel-acesso";
let servidor;
let base;
const emissor = criarEmissor();
/** Conta Google: e-mail confirmado. `extra` troca o e-mail, a confirmação, o nome ou a foto. */
const fb = (uid, extra = {}) => emissor.emitir({ sub: uid, email: `${uid}@t.com`, ...extra });
const dono = () => fb("dono", { name: "Dono" });

async function api(metodo, caminho, { token, corpo } = {}) {
  const resp = await fetch(base + caminho, {
    method: metodo,
    headers: { ...(corpo !== undefined ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
  });
  let json = null;
  try {
    json = await resp.json();
  } catch {
    /* sem corpo */
  }
  return { status: resp.status, json };
}

before(async () => {
  assert.ok(process.env.MONGODB_URI.endsWith(`/${BANCO}`));
  await mongoose.connect(process.env.MONGODB_URI);
  await mongoose.connection.dropDatabase();
  await mongoose.syncIndexes();
  definirFonteCertificados(emissor.fonte);
  await User.create([
    { uid: "dono", email: "dono@t.com", name: "Dono", role: "user" },
    { uid: "velho", email: "velho@t.com", name: "Admin antigo", role: "admin" },
    { uid: "ana", email: "ana@t.com", name: "Ana" },
  ]);
  await AppConfig.create({ key: "settings", pricing: { monthly: 29.9, annual: 288 } });
  servidor = await new Promise((ok) => {
    const s = buildApp().listen(0, "127.0.0.1", () => ok(s));
  });
  base = `http://127.0.0.1:${servidor.address().port}`;
});

after(async () => {
  servidor.closeAllConnections();
  await new Promise((ok) => servidor.close(ok));
  definirFonteCertificados();
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test("dono entra pelo e-mail do .env (maiúsculas não importam), mesmo sem admin no banco", async () => {
  assert.equal((await api("GET", "/api/painel/eu")).status, 401);
  const r = await api("GET", "/api/painel/eu", { token: dono() });
  assert.equal(r.status, 200);
  assert.equal(r.json.data.email, "dono@t.com");
  assert.equal(r.json.data.dono, true);
  assert.equal(r.json.data.controleDeAcesso, true);
  assert.equal((await api("GET", "/api/admin/users", { token: dono() })).status, 200);
  // Sem conta no app também entra (e nada é criado).
  const semConta = fb("dono-sem-conta", { email: "dono@t.com" });
  assert.equal((await api("GET", "/api/painel/eu", { token: semConta })).status, 200);
  assert.equal(await User.countDocuments({ uid: "dono-sem-conta" }), 0);
});

test("e-mail do dono sem confirmação não entra nem vira pedido", async () => {
  const falso = fb("impostor", { email: "dono@t.com", email_verified: false });
  const r = await api("GET", "/api/painel/eu", { token: falso });
  assert.equal(r.status, 403);
  assert.equal(r.json.codigo, "PAINEL_EMAIL_NAO_CONFIRMADO");
  assert.equal((await api("GET", "/api/admin/users", { token: falso })).status, 403);
  assert.equal(await AcessoPainel.countDocuments(), 0);
});

test("admin antigo fora da lista perde as rotas de admin e vira pedido", async () => {
  assert.equal((await api("GET", "/api/admin/users", { token: fb("velho") })).status, 403);
  assert.equal((await api("POST", "/api/config", { token: fb("velho"), corpo: { general: { maintenanceMode: true } } })).status, 403);
  const r = await api("GET", "/api/painel/eu", { token: fb("velho") });
  assert.equal(r.status, 403);
  assert.equal(r.json.codigo, "PAINEL_AGUARDANDO");
  const p = await AcessoPainel.findOne({ email: "velho@t.com" }).lean();
  assert.equal(p.estado, "pendente");
  assert.equal((await AppConfig.findOne({ key: "settings" }).lean()).general?.maintenanceMode ?? false, false);
});

test("conta Google estranha vira pedido com nome e foto, sem criar conta; tentar de novo só conta", async () => {
  const token = fb("estranho", { email: "Estranho@Gmail.com", name: "Pessoa Estranha", picture: "https://lh3.googleusercontent.com/a/foto" });
  const r1 = await api("GET", "/api/painel/eu", { token });
  assert.equal(r1.status, 403);
  assert.equal(r1.json.codigo, "PAINEL_AGUARDANDO");
  await api("GET", "/api/painel/eu", { token });
  const p = await AcessoPainel.findOne({ email: "estranho@gmail.com" }).lean();
  assert.equal(p.estado, "pendente");
  assert.equal(p.nome, "Pessoa Estranha");
  assert.equal(p.foto, "https://lh3.googleusercontent.com/a/foto");
  assert.equal(p.tentativas, 2);
  assert.equal(await User.countDocuments({ uid: "estranho" }), 0);
  assert.equal(await AcessoPainel.countDocuments({ email: "estranho@gmail.com" }), 1);
});

test("só o dono vê e muda a lista; liberar dá acesso de admin, recusar tira", async () => {
  assert.equal((await api("GET", "/api/painel/acessos", { token: fb("ana") })).status, 403);
  const lista = await api("GET", "/api/painel/acessos", { token: dono() });
  assert.equal(lista.status, 200);
  assert.deepEqual(lista.json.data.donos, ["dono@t.com"]);
  const pedido = lista.json.data.lista.find((x) => x.email === "estranho@gmail.com");
  assert.equal(pedido.estado, "pendente");

  const lib = await api("POST", `/api/painel/acessos/${pedido._id}/liberar`, { token: dono() });
  assert.equal(lib.status, 200);
  assert.equal(lib.json.data.estado, "liberado");
  assert.equal(lib.json.data.decididoPor, "dono@t.com");
  const token = fb("estranho", { email: "estranho@gmail.com" });
  const eu = await api("GET", "/api/painel/eu", { token });
  assert.equal(eu.status, 200);
  assert.equal(eu.json.data.dono, false);
  assert.equal((await api("GET", "/api/admin/users", { token })).status, 200);
  // Liberado entra, mas não mexe na lista.
  assert.equal((await api("GET", "/api/painel/acessos", { token })).status, 403);
  assert.equal((await api("POST", "/api/painel/acessos", { token, corpo: { email: "x@t.com" } })).json.codigo, "SO_DONO");
  await new Promise((ok) => setTimeout(ok, 50));
  assert.ok((await AcessoPainel.findOne({ email: "estranho@gmail.com" }).lean()).ultimoAcessoEm);

  const rec = await api("POST", `/api/painel/acessos/${pedido._id}/recusar`, { token: dono() });
  assert.equal(rec.json.data.estado, "recusado");
  const de = await api("GET", "/api/painel/eu", { token });
  assert.equal(de.status, 403);
  assert.equal(de.json.codigo, "PAINEL_RECUSADO");
  assert.equal((await api("GET", "/api/admin/users", { token })).status, 403);
  assert.equal((await AcessoPainel.findOne({ email: "estranho@gmail.com" }).lean()).estado, "recusado");
});

test("dono adiciona e-mail à mão; apagar faz a próxima tentativa voltar como pedido", async () => {
  assert.equal((await api("POST", "/api/painel/acessos", { token: dono(), corpo: { email: "não é e-mail" } })).json.codigo, "EMAIL_INVALIDO");
  assert.equal((await api("POST", "/api/painel/acessos", { token: dono(), corpo: { email: "DONO@t.com" } })).json.codigo, "JA_E_DONO");
  const add = await api("POST", "/api/painel/acessos", { token: dono(), corpo: { email: " Ana@T.com " } });
  assert.equal(add.status, 200);
  assert.equal(add.json.data.email, "ana@t.com");
  assert.equal(add.json.data.origem, "manual");
  assert.equal((await api("GET", "/api/painel/eu", { token: fb("ana") })).status, 200);
  assert.equal((await api("GET", "/api/admin/users", { token: fb("ana") })).status, 200);

  assert.equal((await api("DELETE", `/api/painel/acessos/xyz`, { token: dono() })).status, 400);
  assert.equal((await api("DELETE", `/api/painel/acessos/${new mongoose.Types.ObjectId()}`, { token: dono() })).status, 404);
  assert.equal((await api("DELETE", `/api/painel/acessos/${add.json.data._id}`, { token: dono() })).status, 200);
  assert.equal((await api("GET", "/api/admin/users", { token: fb("ana") })).status, 403);
  const de = await api("GET", "/api/painel/eu", { token: fb("ana") });
  assert.equal(de.json.codigo, "PAINEL_AGUARDANDO");
  assert.equal((await AcessoPainel.findOne({ email: "ana@t.com" }).lean()).estado, "pendente");
});

test("em produção sem dono no .env ninguém é admin; fora de produção sem dono vale o banco", async () => {
  const antes = { dono: process.env.PAINEL_DONO_EMAIL, env: process.env.NODE_ENV };
  try {
    process.env.PAINEL_DONO_EMAIL = "";
    esquecerCache();
    assert.equal((await api("GET", "/api/admin/users", { token: fb("velho") })).status, 200);
    assert.equal((await api("GET", "/api/admin/users", { token: dono() })).status, 403);
    process.env.NODE_ENV = "production";
    assert.equal((await api("GET", "/api/admin/users", { token: fb("velho") })).status, 403);
    assert.equal((await api("GET", "/api/painel/eu", { token: fb("velho") })).json.codigo, "PAINEL_AGUARDANDO");
  } finally {
    process.env.PAINEL_DONO_EMAIL = antes.dono;
    process.env.NODE_ENV = antes.env;
    esquecerCache();
  }
});

test("pedidos desligados (padrão): outra conta só vê que o painel é da administração e nada é gravado", async () => {
  const antes = process.env.PAINEL_PEDIDOS_DE_ACESSO;
  try {
    delete process.env.PAINEL_PEDIDOS_DE_ACESSO;
    esquecerCache();
    const token = fb("curioso", { email: "Curioso@Gmail.com", name: "Curioso" });
    const r = await api("GET", "/api/painel/eu", { token });
    assert.equal(r.status, 403);
    assert.equal(r.json.codigo, "SEM_PERMISSAO");
    assert.match(r.json.message, /só para a administração da Onze Motores/);
    // E-mail sem confirmação e admin antigo fora da lista também só levam o "sem permissão".
    assert.equal((await api("GET", "/api/painel/eu", { token: fb("sem-confirmar", { email_verified: false }) })).json.codigo, "SEM_PERMISSAO");
    assert.equal((await api("GET", "/api/painel/eu", { token: fb("velho") })).json.codigo, "SEM_PERMISSAO");
    assert.equal(await AcessoPainel.countDocuments({ email: { $in: ["curioso@gmail.com", "sem-confirmar@t.com"] } }), 0);
    assert.equal(await User.countDocuments({ uid: "curioso" }), 0);
    assert.equal((await api("GET", "/api/admin/users", { token })).status, 403);

    // A tela Acessos continua: o dono vê que os pedidos estão desligados e libera alguém da equipe pelo e-mail.
    const lista = await api("GET", "/api/painel/acessos", { token: dono() });
    assert.equal(lista.status, 200);
    assert.equal(lista.json.data.pedidos, false);
    const add = await api("POST", "/api/painel/acessos", { token: dono(), corpo: { email: "curioso@gmail.com" } });
    assert.equal(add.status, 200);
    const eu = await api("GET", "/api/painel/eu", { token });
    assert.equal(eu.status, 200);
    assert.equal(eu.json.data.dono, false);
    assert.equal((await api("GET", "/api/painel/eu", { token: dono() })).status, 200);

    process.env.PAINEL_PEDIDOS_DE_ACESSO = "1";
    assert.equal((await api("GET", "/api/painel/acessos", { token: dono() })).json.data.pedidos, true);
  } finally {
    if (antes === undefined) delete process.env.PAINEL_PEDIDOS_DE_ACESSO;
    else process.env.PAINEL_PEDIDOS_DE_ACESSO = antes;
    esquecerCache();
  }
});
