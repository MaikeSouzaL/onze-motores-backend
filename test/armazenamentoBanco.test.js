/**
 * Fotos e PDFs no banco da API (fora do Google Drive): envio, rota pública, funções antigas, PDF e a cópia do
 * Drive (simular, aplicar, repetir, desfazer). Banco próprio (onze-motores-test-armazenamento).
 */
import "./_suporte/ambiente-armazenamento.js";
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { buildApp } from "../src/app.js";
import { definirFonteCertificados } from "../src/services/firebaseAuth.service.js";
import { definirProvedorArmazenamento, obterProvedorArmazenamento, armazenamentoNoDrive, infoArquivoGuardado, idDaUrlGuardada } from "../src/services/armazenamento.service.js";
import { uploadImageBase64AsPublicFile, deleteDriveFile, renameDriveFile } from "../src/services/googleDriveService.js";
import { baixarSeguro } from "../src/services/pdfRender.service.js";
import { copiarArquivosDoDrive, desfazerCopiaDoDrive, idDoDrive } from "../src/services/copiaDoDrive.service.js";
import AppConfig from "../src/models/AppConfig.js";
import Arquivo from "../src/models/Arquivo.js";
import { criarEmissor } from "./_suporte/firebase.js";

const BANCO = "onze-motores-test-armazenamento";
const BASE_URL = "https://api.onzemotores.com.br/api/v2/midia/arquivo?id=";
let servidor;
let base;
const emissor = criarEmissor();
const fb = (uid) => emissor.emitir({ sub: uid, email: `${uid}@t.com` });

const jpeg = (marca = 1) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, marca)]);
const pdf = (marca = "a") => Buffer.from(`%PDF-1.4\n${marca.repeat(400)}`);

async function api(metodo, caminho, { token, corpo, cabecalhos = {} } = {}) {
  const resp = await fetch(base + caminho, {
    method: metodo,
    headers: { ...(corpo !== undefined ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cabecalhos },
    body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
  });
  const buf = Buffer.from(await resp.arrayBuffer());
  let json = null;
  try {
    json = JSON.parse(buf.toString());
  } catch {
    /* binário */
  }
  return { status: resp.status, json, buf, h: resp.headers };
}

const col = (nome) => mongoose.connection.db.collection(nome);

before(async () => {
  assert.ok(process.env.MONGODB_URI.endsWith(`/${BANCO}`));
  await mongoose.connect(process.env.MONGODB_URI);
  await mongoose.connection.dropDatabase();
  await mongoose.syncIndexes();
  definirFonteCertificados(emissor.fonte);
  definirProvedorArmazenamento();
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
  definirProvedorArmazenamento();
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test("o padrão é guardar no banco: envio, endereço público com ?id=, cache, 304 e exclusão", async () => {
  assert.equal(obterProvedorArmazenamento().nome, "banco");
  assert.equal(armazenamentoNoDrive(), false);
  const t = fb("alice");
  const conteudo = jpeg(7);
  const ok = await api("POST", "/api/v2/arquivos", { token: t, corpo: { base64: conteudo.toString("base64"), mime: "image/jpeg", nome: "logo oficina.jpg", finalidade: "logo" } });
  assert.equal(ok.status, 201);
  assert.match(ok.json.id, /^[a-f0-9]{32}$/);
  assert.equal(ok.json.url, BASE_URL + ok.json.id);
  // o app tira o id do "?id=" para apagar depois
  assert.equal(ok.json.url.match(/[?&]id=([a-zA-Z0-9_-]+)/)[1], ok.json.id);
  assert.equal(idDaUrlGuardada(ok.json.url), ok.json.id);
  const reg = await Arquivo.findOne({ driveId: ok.json.id }).lean();
  assert.deepEqual([reg.uid, reg.finalidade, reg.mime, reg.tamanho], ["alice", "logo", "image/jpeg", conteudo.length]);

  // rota pública (sem token), igual ao link do Drive
  const g = await api("GET", `/api/v2/midia/arquivo?id=${ok.json.id}`);
  assert.equal(g.status, 200);
  assert.ok(g.buf.equals(conteudo));
  assert.equal(g.h.get("content-type"), "image/jpeg");
  assert.equal(g.h.get("content-length"), String(conteudo.length));
  assert.match(g.h.get("cache-control"), /immutable/);
  assert.equal(g.h.get("x-content-type-options"), "nosniff");
  assert.match(g.h.get("content-disposition"), /^inline; filename=".*logo_oficina\.jpg"/);
  const c = await api("GET", `/api/v2/midia/arquivo?id=${ok.json.id}`, { cabecalhos: { "If-None-Match": g.h.get("etag") } });
  assert.equal(c.status, 304);
  assert.equal((await api("GET", `/api/v2/midia/arquivo?id=${"0".repeat(32)}`)).status, 404);
  assert.equal((await api("GET", "/api/v2/midia/arquivo?id=../../etc")).status, 404);
  assert.equal((await api("GET", "/api/v2/midia/arquivo")).status, 404);

  // só o dono apaga; depois some da rota
  assert.equal((await api("DELETE", `/api/v2/arquivos/${ok.json.id}`, { token: fb("bob") })).status, 403);
  assert.equal((await api("DELETE", `/api/v2/arquivos/${ok.json.id}`, { token: t })).status, 200);
  assert.equal((await api("GET", `/api/v2/midia/arquivo?id=${ok.json.id}`)).status, 404);
  assert.equal(await infoArquivoGuardado(ok.json.id), null);
});

test("PDF guardado vai como application/pdf; conteúdo que não é foto nem PDF não entra", async () => {
  const t = fb("alice");
  const conteudo = pdf("q");
  const p = await obterProvedorArmazenamento().enviar({ buffer: conteudo, mime: "application/pdf", nome: "Orçamento João.pdf" });
  const g = await api("GET", `/api/v2/midia/arquivo?id=${p.id}`, { token: t });
  assert.equal(g.status, 200);
  assert.equal(g.h.get("content-type"), "application/pdf");
  assert.match(g.h.get("content-disposition"), /filename\*=UTF-8''Or%C3%A7amento%20Jo%C3%A3o\.pdf$/);
  await assert.rejects(obterProvedorArmazenamento().enviar({ buffer: Buffer.from("<html><script>x</script>"), mime: "image/jpeg", nome: "x.jpg" }), /não suportado/);
});

test("funções antigas do Drive (miniatura do termo, apagar, renomear) usam o banco e não tocam no Drive", async () => {
  const conteudo = jpeg(3);
  const up = await uploadImageBase64AsPublicFile({ base64Data: conteudo.toString("base64"), fileName: "thumb_termo_x.jpg", mimeType: "image/jpeg" });
  assert.equal(up.url, BASE_URL + up.fileId);
  assert.equal((await infoArquivoGuardado(up.fileId)).tamanho, conteudo.length);
  await renameDriveFile(up.fileId, "novo-nome.jpg");
  assert.equal((await infoArquivoGuardado(up.fileId)).nome, "novo-nome.jpg");
  await deleteDriveFile("1AbCdEfGhIjKlMnOpQrStUv"); // id antigo do Drive: a cópia de lá fica como reserva
  await deleteDriveFile(up.fileId);
  assert.equal(await infoArquivoGuardado(up.fileId), null);
});

test("gerador de PDF lê o arquivo guardado direto do banco (logo e anexo)", async () => {
  const conteudo = jpeg(9);
  const { id } = await obterProvedorArmazenamento().enviar({ buffer: conteudo, mime: "image/jpeg", nome: "logo.jpg" });
  const r = await baixarSeguro(BASE_URL + id);
  assert.ok(Buffer.from(r.data).equals(conteudo));
  assert.equal(r.headers["content-type"], "image/jpeg");
  await assert.rejects(baixarSeguro(BASE_URL + "f".repeat(32)), /não encontrado/);
  await assert.rejects(baixarSeguro(BASE_URL + id, { maxBytes: 10 }), /limite/);
});

test("cópia do Drive: simula sem gravar, aplica, repete sem baixar de novo e desfaz", async () => {
  const drive = (id) => `https://drive.google.com/uc?export=view&id=${id}`;
  const [D1, D2, D3, D4, D5, D6] = ["1AAAAAAAAAAAAAAAAAAAAA", "1BBBBBBBBBBBBBBBBBBBBB", "1CCCCCCCCCCCCCCCCCCCCC", "1DDDDDDDDDDDDDDDDDDDDD", "1EEEEEEEEEEEEEEEEEEEEE", "1FFFFFFFFFFFFFFFFFFFFF"];
  const conteudos = { [D1]: jpeg(1), [D2]: jpeg(2), [D3]: pdf("m"), [D4]: pdf("d"), [D5]: jpeg(5) };
  const baixados = [];
  const falso = {
    metadados: async (id) => {
      if (!conteudos[id]) throw new Error("File not found");
      return { nome: `${id}.bin`, tamanho: conteudos[id].length };
    },
    baixar: async (id) => {
      baixados.push(id);
      if (!conteudos[id]) throw new Error("File not found");
      return { buffer: conteudos[id], nome: `arquivo-${id.slice(1, 4)}` };
    },
  };
  const quando = new Date("2026-01-02T03:04:05Z");
  const { insertedId: motorId } = await col("motors").insertOne({
    uid: "alice",
    marca: "WEG",
    fotoPlacaUrl: drive(D1),
    fotosMotorUrls: [drive(D2), drive(D1), "https://outro.site/foto.jpg"],
    pdfMotorUrl: `https://drive.google.com/uc?export=download&id=${D3}`,
    pdfMotorId: D3,
    updatedAt: quando,
  });
  const { insertedId: pdfId } = await col("savedpdfs").insertOne({ uid: "alice", fileUrl: drive(D4), driveFileId: D4, fileName: "orc.pdf", updatedAt: quando });
  const { insertedId: clienteId } = await col("clients").insertOne({ uid: "bob", nome: "C", fotos: [drive(D2)] });
  const { insertedId: empresaId } = await col("empresas").insertOne({ uid: "alice", logo: `https://drive.google.com/file/d/${D5}/view?usp=sharing` });
  const { insertedId: termoId } = await col("termoretiradas").insertOne({ uid: "alice", thumbUrl: drive(D6), thumbDriveFileId: D6 });
  const { insertedId: avatarId } = await col("users").insertOne({ uid: "carla", photoUrl: "https://lh3.googleusercontent.com/a/ACg8ocK" });
  assert.equal(idDoDrive(`https://drive.google.com/file/d/${D5}/view`), D5);
  assert.equal(idDoDrive("https://drive.google.com.evil.com/uc?id=1AAAAAAAAAAAAAAAAAAAAA"), null);

  // 1) simulação: nada muda
  const sim = await copiarArquivosDoDrive({ drive: falso });
  assert.equal(sim.modo, "simulacao");
  assert.equal(sim.arquivos, 6);
  assert.equal(sim.citacoes, 8);
  assert.equal(sim.falhas.length, 1);
  assert.equal(sim.falhas[0].driveId, D6);
  assert.equal(baixados.length, 0);
  assert.equal((await col("motors").findOne({ _id: motorId })).fotoPlacaUrl, drive(D1));
  assert.equal(await col("midia.files").countDocuments({ "metadata.origem": "drive" }), 0);

  // 2) aplicar
  const ap = await copiarArquivosDoDrive({ aplicar: true, drive: falso });
  assert.deepEqual([ap.copiados, ap.reaproveitados, ap.enderecosTrocados, ap.falhas.length], [5, 0, 7, 1]);
  const m = await col("motors").findOne({ _id: motorId });
  const novo = (url) => idDaUrlGuardada(url);
  assert.ok(novo(m.fotoPlacaUrl));
  assert.equal(novo(m.fotosMotorUrls[1]), novo(m.fotoPlacaUrl), "mesmo arquivo do Drive, mesma cópia");
  assert.equal(m.fotosMotorUrls[2], "https://outro.site/foto.jpg");
  assert.equal(m.pdfMotorId, novo(m.pdfMotorUrl));
  assert.equal(m.updatedAt.toISOString(), quando.toISOString(), "não conta como edição");
  const sp = await col("savedpdfs").findOne({ _id: pdfId });
  assert.equal(sp.driveFileId, novo(sp.fileUrl));
  const cli = await col("clients").findOne({ _id: clienteId });
  assert.equal(novo(cli.fotos[0]), novo(m.fotosMotorUrls[0]));
  const emp = await col("empresas").findOne({ _id: empresaId });
  assert.ok(novo(emp.logo));
  assert.equal((await col("termoretiradas").findOne({ _id: termoId })).thumbUrl, drive(D6), "o que falhou fica como estava");
  assert.equal((await col("users").findOne({ _id: avatarId })).photoUrl, "https://lh3.googleusercontent.com/a/ACg8ocK", "foto da conta Google não é arquivo do Drive");
  // conteúdo servido pela rota pública e dono registrado
  const g = await api("GET", `/api/v2/midia/arquivo?id=${novo(m.pdfMotorUrl)}`);
  assert.equal(g.h.get("content-type"), "application/pdf");
  assert.ok(g.buf.equals(conteudos[D3]));
  assert.equal((await Arquivo.findOne({ driveId: novo(sp.fileUrl) }).lean()).finalidade, "documento");
  assert.equal((await Arquivo.findOne({ driveId: novo(cli.fotos[0]) }).lean()).uid, "alice");
  assert.equal(baixados.filter((id) => id !== D6).length, 5);

  // 3) de novo: não baixa outra vez nem troca nada
  baixados.length = 0;
  const de2 = await copiarArquivosDoDrive({ aplicar: true, drive: falso });
  assert.deepEqual([de2.copiados, de2.reaproveitados, de2.enderecosTrocados], [0, 0, 0]);
  assert.equal(de2.arquivos, 1, "só o que falhou ainda cita o Drive");
  assert.deepEqual(baixados, [D6]);

  // 4) desfazer: os endereços voltam a ser os do Drive, exatamente como eram
  const des = await desfazerCopiaDoDrive();
  assert.equal(des.enderecosVoltados, 7);
  const m2 = await col("motors").findOne({ _id: motorId });
  assert.deepEqual(
    [m2.fotoPlacaUrl, m2.fotosMotorUrls, m2.pdfMotorUrl, m2.pdfMotorId],
    [drive(D1), [drive(D2), drive(D1), "https://outro.site/foto.jpg"], `https://drive.google.com/uc?export=download&id=${D3}`, D3],
  );
  assert.equal((await col("savedpdfs").findOne({ _id: pdfId })).driveFileId, D4);
  assert.equal((await col("empresas").findOne({ _id: empresaId })).logo, `https://drive.google.com/file/d/${D5}/view?usp=sharing`);

  // 5) aplicar de novo reaproveita as cópias (sem baixar)
  baixados.length = 0;
  const de3 = await copiarArquivosDoDrive({ aplicar: true, drive: falso });
  assert.deepEqual([de3.copiados, de3.reaproveitados, de3.enderecosTrocados], [0, 5, 7]);
  assert.deepEqual(baixados, [D6]);
  assert.equal(await col("midia.files").countDocuments({ "metadata.origem": "drive" }), 5);
});
