/**
 * Fotos do acervo guardadas no banco: rota pública da imagem (grande e miniatura), cache, 304,
 * campo `foto` na lista/ficha/pacote e versão do pacote que muda quando chegam as fotos.
 */
import "./_suporte/ambiente-fotos.js";
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { buildApp } from "../src/app.js";
import { definirFonteCertificados } from "../src/services/firebaseAuth.service.js";
import User from "../src/models/User.js";
import AcervoMotor from "../src/models/AcervoMotor.js";
import AcervoFoto from "../src/models/AcervoFoto.js";
import AppConfig from "../src/models/AppConfig.js";
import { criarEmissor } from "./_suporte/firebase.js";

const emissor = criarEmissor();
const token = () => emissor.emitir({ sub: "edu", email: "edu@t.com" });
const ID = "0123456789abcdef";
// JPEG mínimo válido o bastante para o teste (o servidor não decodifica: só entrega os bytes)
const GRANDE = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(3000, 7), Buffer.from([0xff, 0xd9])]);
const MINI = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 3), Buffer.from([0xff, 0xd9])]);
let servidor;
let base;

before(async () => {
  assert.ok(process.env.MONGODB_URI.endsWith("/onze-motores-test-fotos"), "teste deve usar o banco dele");
  await mongoose.connect(process.env.MONGODB_URI);
  await mongoose.connection.dropDatabase();
  await mongoose.syncIndexes();
  definirFonteCertificados(emissor.fonte);
  await User.create({ uid: "edu", email: "edu@t.com" });
  await AppConfig.create({ key: "settings", pricing: { monthly: 29.9, annual: 288 }, freeTier: { maxMotors: 50 }, general: { minVersion: "2.0.0" } });
  await AcervoMotor.create([
    { chave: "a_1111111111111111", seedVersao: "s1", marca: "WEG", carcaca: "90S", busca: "weg 90s" },
    { chave: "a_2222222222222222", seedVersao: "s1", marca: "Voges", carcaca: "71", busca: "voges 71" },
  ]);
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

const comToken = (caminho, extra = {}) => fetch(base + caminho, { headers: { Authorization: `Bearer ${token()}`, "Accept-Encoding": "identity", ...extra } });

test("sem fotos: ficha com foto null e versão do pacote no formato antigo", async () => {
  const v = await (await comToken("/api/v2/acervo/pacote/versao")).json();
  assert.equal(v.versao, "s1:2:o1");
  const lista = await (await comToken("/api/v2/acervo")).json();
  assert.deepEqual(lista.itens.map((i) => i.foto), [null, null]);
});

test("com fotos: lista, ficha e pacote trazem o id da foto e a versão do pacote muda", async () => {
  await AcervoFoto.create({ _id: ID, largura: 900, altura: 600, grande: GRANDE, mini: MINI, versao: "lote1" });
  await AcervoMotor.updateOne({ chave: "a_1111111111111111" }, { $set: { foto: ID, fotoVersao: "lote1" } });
  await AcervoMotor.updateOne({ chave: "a_2222222222222222" }, { $set: { fotoVersao: "lote1" } });

  const v = await (await comToken("/api/v2/acervo/pacote/versao")).json();
  assert.equal(v.versao, "s1:2:flote1:o1");
  const pacote = await (await comToken("/api/v2/acervo/pacote")).json();
  assert.equal(pacote.versao, "s1:2:flote1:o1");
  const porId = Object.fromEntries(pacote.motores.map((m) => [m.id, m.foto]));
  assert.deepEqual(porId, { a_1111111111111111: ID, a_2222222222222222: null });
  const ficha = await (await comToken("/api/v2/acervo/a_1111111111111111")).json();
  assert.equal(ficha.motor.foto, ID);
  const lista = await (await comToken("/api/v2/acervo?q=weg")).json();
  assert.equal(lista.itens[0].foto, ID);
});

for (const modo of ["transicao", "estrito"]) {
  test(`imagem do acervo (${modo}): abre sem token, grande e miniatura, com cache de 1 ano e 304`, async () => {
    const antes = process.env.AUTH_MODO;
    process.env.AUTH_MODO = modo;
    try {
      const g = await fetch(`${base}/api/v2/midia/acervo/${ID}.jpg`);
      assert.equal(g.status, 200);
      assert.match(g.headers.get("content-type") || "", /^image\/jpeg/);
      assert.match(g.headers.get("cache-control") || "", /max-age=31536000/);
      assert.deepEqual(Buffer.from(await g.arrayBuffer()), GRANDE);
      const etag = g.headers.get("etag");

      const m = await fetch(`${base}/api/v2/midia/acervo/${ID}-mini.jpg`);
      assert.equal(m.status, 200);
      assert.deepEqual(Buffer.from(await m.arrayBuffer()), MINI);
      assert.notEqual(m.headers.get("etag"), etag);

      const r304 = await fetch(`${base}/api/v2/midia/acervo/${ID}.jpg`, { headers: { "If-None-Match": etag } });
      assert.equal(r304.status, 304);
    } finally {
      process.env.AUTH_MODO = antes;
    }
  });
}

test("imagem do acervo: id inexistente ou fora do formato dá 404 sem vazar nada", async () => {
  for (const arq of ["ffffffffffffffff.jpg", `${ID}.png`, `${ID}-grande.jpg`, "..%2F..%2Fpackage.json", `${ID.toUpperCase()}.jpg`]) {
    const r = await fetch(`${base}/api/v2/midia/acervo/${arq}`);
    assert.notEqual(r.status, 200, arq);
    const t = await r.text();
    assert.ok(!t.includes("\"dependencies\""), arq);
  }
});
