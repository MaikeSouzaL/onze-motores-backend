/**
 * Backup diário: nunca escreve a senha do banco no log e acha o banco certo na URI.
 * Não roda o mongodump nem fala com o Drive.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { ocultarSegredos, bancoDaUri } = require("../src/services/backup.service.cjs");

test("backup: a senha do banco some de qualquer texto que vai para o log", () => {
  const msg = 'Command failed: mongodump --uri="mongodb://onze_api:S3nh@F0rte@127.0.0.1:27017/onze-motores?authSource=admin" --gzip';
  const limpo = ocultarSegredos(msg);
  assert.ok(!limpo.includes("S3nh"), limpo);
  assert.ok(!limpo.includes("F0rte"), limpo);
  assert.ok(!limpo.includes("onze_api"), limpo);
  assert.ok(limpo.includes("mongodb://<oculto>@127.0.0.1:27017/onze-motores"), limpo);
  assert.equal(ocultarSegredos("mongodb+srv://u:p@cluster.x.net/db"), "mongodb+srv://<oculto>@cluster.x.net/db");
  assert.equal(ocultarSegredos("sem endereço"), "sem endereço");
  assert.equal(ocultarSegredos(undefined), "");
});

test("backup: lê o nome do banco do caminho da URI só quando existe", () => {
  assert.equal(bancoDaUri("mongodb://u:p@127.0.0.1:27017/onze-motores?authSource=admin"), "onze-motores");
  assert.equal(bancoDaUri("mongodb://127.0.0.1:27017"), null);
  assert.equal(bancoDaUri("mongodb://127.0.0.1:27017/"), null);
  assert.equal(bancoDaUri(""), null);
});

test("backup: envia ao Drive em partes, do disco para a rede, sem ler o arquivo inteiro na memória", async () => {
  const http = await import("node:http");
  const fsp = await import("node:fs/promises");
  const os = await import("node:os");
  const path = await import("node:path");
  const crypto = await import("node:crypto");
  const { BackupService } = require("../src/services/backup.service.cjs");

  const pasta = await fsp.mkdtemp(path.join(os.tmpdir(), "backup-envio-"));
  const arquivo = path.join(pasta, "backup-teste.archive.gz");
  const conteudo = crypto.randomBytes(3 * 1024 * 1024 + 17);
  await fsp.writeFile(arquivo, conteudo);

  const pedidos = [];
  const servidor = http.createServer((req, res) => {
    const partes = [];
    req.on("data", (p) => partes.push(p));
    req.on("end", () => {
      const corpo = Buffer.concat(partes);
      pedidos.push({ metodo: req.method, url: req.url, headers: req.headers, corpo });
      if (req.method === "POST") {
        res.writeHead(200, { Location: `http://127.0.0.1:${servidor.address().port}/sessao/abc` });
        return res.end();
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ id: "arquivo-no-drive" }));
    });
  });
  await new Promise((ok) => servidor.listen(0, "127.0.0.1", ok));
  try {
    const servico = new BackupService();
    servico.accessToken = "token-de-teste";
    servico.tokenExpiry = Date.now() + 60_000;
    servico.driveConfig.folderId = "pasta-de-teste";
    servico.urlEnvioDrive = `http://127.0.0.1:${servidor.address().port}/upload`;

    const r = await servico.uploadToDrive(arquivo, "backup-teste.archive.gz");
    assert.equal(r.fileId, "arquivo-no-drive");
    assert.equal(r.size, conteudo.length);

    assert.equal(pedidos.length, 2);
    const [inicio, envio] = pedidos;
    assert.equal(inicio.metodo, "POST");
    assert.match(inicio.url, /uploadType=resumable/);
    assert.equal(inicio.headers.authorization, "Bearer token-de-teste");
    assert.equal(inicio.headers["x-upload-content-length"], String(conteudo.length));
    assert.deepEqual(JSON.parse(inicio.corpo.toString()).parents, ["pasta-de-teste"]);

    assert.equal(envio.metodo, "PUT");
    assert.equal(envio.url, "/sessao/abc");
    assert.equal(envio.headers["content-length"], String(conteudo.length));
    assert.ok(envio.corpo.equals(conteudo), "o arquivo chegou diferente");
  } finally {
    servidor.close();
    await fsp.rm(pasta, { recursive: true, force: true });
  }
});
