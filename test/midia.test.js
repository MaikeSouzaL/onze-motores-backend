/**
 * Imagens de conteúdo servidas pela API (o app 2.0 não embute foto de conteúdo).
 * Rotas públicas: funcionam sem token nos dois modos. Não usa banco.
 */
import "./_suporte/ambiente.js";
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { buildApp } from "../src/app.js";
import { FOTOS_TIPO_MOTOR } from "../src/controllers/v2/midia.js";

let servidor;
let base;

before(async () => {
  servidor = await new Promise((ok) => {
    const s = buildApp().listen(0, "127.0.0.1", () => ok(s));
  });
  base = `http://127.0.0.1:${servidor.address().port}`;
});

after(() => new Promise((ok) => servidor.close(ok)));

for (const modo of ["transicao", "estrito"]) {
  test(`mídia (${modo}): lista das fotos por tipo com créditos e cada imagem abre sem token`, async () => {
    const antes = process.env.AUTH_MODO;
    process.env.AUTH_MODO = modo;
    try {
      const r = await fetch(`${base}/api/v2/midia/tipos-motor`);
      assert.equal(r.status, 200);
      const j = await r.json();
      assert.equal(j.success, true);
      assert.equal(j.data.fotos.length, FOTOS_TIPO_MOTOR.length);
      for (const f of j.data.fotos) {
        assert.ok(f.tipo && f.autor && f.licenca && f.pagina.startsWith("https://"), JSON.stringify(f));
        const img = await fetch(base + f.url);
        assert.equal(img.status, 200, f.url);
        assert.match(img.headers.get("content-type") || "", /^image\/jpeg/);
        assert.match(img.headers.get("cache-control") || "", /max-age=604800/);
        assert.ok((await img.arrayBuffer()).byteLength > 5000, f.url);
      }
    } finally {
      process.env.AUTH_MODO = antes;
    }
  });
}

test("mídia: arquivo fora da lista, oculto ou com ../ não sai da pasta", async () => {
  for (const caminho of ["/api/v2/midia/tipos-motor/nao-existe.jpg", "/api/v2/midia/tipos-motor/..%2F..%2Fpackage.json", "/api/v2/midia/tipos-motor/.env"]) {
    const r = await fetch(base + caminho);
    assert.notEqual(r.status, 200, caminho);
    const t = await r.text();
    assert.ok(!t.includes("\"dependencies\""), caminho);
  }
});
