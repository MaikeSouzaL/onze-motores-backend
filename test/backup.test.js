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
