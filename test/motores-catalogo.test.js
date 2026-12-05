/**
 * Catálogo de motores (função do app antigo, "Vê apenas próprios motores" desligado no plano):
 * quem tem o catálogo vê os motores de todas as contas, sem o uid do dono, e só edita os seus.
 */
import "./_suporte/ambiente-catalogo.js";
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { buildApp } from "../src/app.js";
import { definirFonteCertificados } from "../src/services/firebaseAuth.service.js";
import User from "../src/models/User.js";
import Motor from "../src/models/Motor.js";
import AppConfig from "../src/models/AppConfig.js";
import { criarEmissor } from "./_suporte/firebase.js";

const emissor = criarEmissor();
const fb = (uid) => emissor.emitir({ sub: uid, email: `${uid}@t.com` });
let servidor;
let base;
let motorDaCarol;
let motorDoDan;

async function api(metodo, caminho, { token, corpo } = {}) {
  const r = await fetch(base + caminho, {
    method: metodo,
    headers: { ...(corpo ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const txt = await r.text();
  let json = null;
  try {
    json = JSON.parse(txt);
  } catch {
    /* corpo não-JSON */
  }
  return { status: r.status, json };
}

async function catalogo(ligado) {
  await AppConfig.updateOne({ key: "settings" }, { $set: { "freeTier.canOnlySeeOwnMotors": !ligado } });
}

before(async () => {
  assert.ok(process.env.MONGODB_URI.endsWith("/onze-motores-test-catalogo"), "teste deve usar o banco dele");
  await mongoose.connect(process.env.MONGODB_URI);
  await mongoose.connection.dropDatabase();
  await mongoose.syncIndexes();
  definirFonteCertificados(emissor.fonte);
  await User.create([
    { uid: "carol", email: "carol@t.com" },
    { uid: "dan", email: "dan@t.com" },
    { uid: "adm", email: "adm@t.com", role: "admin" },
  ]);
  await AppConfig.create({ key: "settings", pricing: { monthly: 29.9, annual: 288 }, freeTier: { maxMotors: 50, canOnlySeeOwnMotors: true }, general: { minVersion: "2.0.0" } });
  motorDaCarol = await Motor.create({ uid: "carol", marca: "WEG", modelo: "W22", potencia: "5 cv", canal: "36", observacoes: "da carol" });
  motorDoDan = await Motor.create({ uid: "dan", marca: "Voges", modelo: "V1", potencia: "2 cv", canal: "24" });
  servidor = await new Promise((ok) => {
    const s = buildApp().listen(0, "127.0.0.1", () => ok(s));
  });
  base = `http://127.0.0.1:${servidor.address().port}`;
});

after(async () => {
  await new Promise((ok) => servidor.close(ok));
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test("catálogo desligado: cada um vê só os seus motores", async () => {
  await catalogo(false);
  const r = await api("GET", "/api/v2/motores?mostrar=todos", { token: fb("dan") });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.meus.itens.map((m) => m.marca), ["Voges"]);
  assert.equal(r.json.meus.deTodos, false);
  assert.equal(r.json.meus.seus, 1);
  assert.equal((await api("GET", `/api/v2/motores/${motorDaCarol._id}`, { token: fb("dan") })).status, 403);
  assert.equal((await api("POST", "/api/v2/favoritos", { token: fb("dan"), corpo: { tipo: "motor", id: String(motorDaCarol._id) } })).status, 403);
});

test("catálogo ligado: vê os motores de todos, sem o uid do dono; 'meus' continua só os seus", async () => {
  await catalogo(true);
  const r = await api("GET", "/api/v2/motores?mostrar=todos", { token: fb("dan") });
  assert.equal(r.status, 200);
  assert.equal(r.json.meus.total, 2);
  assert.equal(r.json.meus.deTodos, true);
  assert.equal(r.json.meus.seus, 1);
  const daCarol = r.json.meus.itens.find((m) => m.marca === "WEG");
  const doDan = r.json.meus.itens.find((m) => m.marca === "Voges");
  assert.equal(daCarol.seu, false);
  assert.equal("uid" in daCarol, false);
  assert.equal(daCarol.observacoes, "da carol");
  assert.equal(doDan.seu, true);
  assert.equal(doDan.uid, "dan");

  const meus = await api("GET", "/api/v2/motores?mostrar=meus", { token: fb("dan") });
  assert.deepEqual(meus.json.meus.itens.map((m) => m.marca), ["Voges"]);
  assert.equal(meus.json.meus.deTodos, false);

  // busca também acha o motor da outra conta
  assert.equal((await api("GET", "/api/v2/motores?mostrar=todos&q=w22", { token: fb("dan") })).json.meus.total, 1);
});

test("catálogo ligado: abre o detalhe e favorita o motor de outra conta, mas não edita nem exclui", async () => {
  await catalogo(true);
  const det = await api("GET", `/api/v2/motores/${motorDaCarol._id}`, { token: fb("dan") });
  assert.equal(det.status, 200);
  assert.equal(det.json.motor.seu, false);
  assert.equal("uid" in det.json.motor, false);
  const fav = await api("POST", "/api/v2/favoritos", { token: fb("dan"), corpo: { tipo: "motor", id: String(motorDaCarol._id) } });
  assert.equal(fav.status, 200);
  assert.ok(fav.json.motores.includes(String(motorDaCarol._id)));
  assert.equal((await api("PUT", `/api/v2/motores/${motorDaCarol._id}`, { token: fb("dan"), corpo: { marca: "X" } })).status, 403);
  assert.equal((await api("DELETE", `/api/v2/motores/${motorDaCarol._id}`, { token: fb("dan") })).status, 403);
  assert.equal((await Motor.findById(motorDaCarol._id).lean()).marca, "WEG");
  // o dono continua vendo o seu com seu = true
  const dono = await api("GET", `/api/v2/motores/${motorDaCarol._id}`, { token: fb("carol") });
  assert.equal(dono.json.motor.seu, true);
});

test("admin vê o catálogo mesmo com ele desligado para o plano grátis", async () => {
  await catalogo(false);
  const r = await api("GET", "/api/v2/motores?mostrar=todos", { token: fb("adm") });
  assert.equal(r.json.meus.total, 2);
  assert.equal(r.json.meus.deTodos, true);
  assert.equal(r.json.meus.seus, 0);
});
