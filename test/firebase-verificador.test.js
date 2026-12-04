import "./_suporte/ambiente.js";
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import jwt from "jsonwebtoken";
import { verificarIdTokenFirebase, definirFonteCertificados, ErroToken, zerarAvisosDeProjeto } from "../src/services/firebaseAuth.service.js";
import { criarEmissor } from "./_suporte/firebase.js";

const emissor = criarEmissor();
test.beforeEach(() => definirFonteCertificados(emissor.fonte));
test.after(() => definirFonteCertificados());

test("aceita ID token válido e devolve o uid em sub", async () => {
  const p = await verificarIdTokenFirebase(emissor.emitir({ sub: "u1" }));
  assert.equal(p.sub, "u1");
});

test("recusa aud diferente do projeto", async () => {
  await assert.rejects(verificarIdTokenFirebase(emissor.emitir({ sub: "u1", aud: "outro-projeto" })), ErroToken);
});

test("token de outro projeto: avisa no log uma vez; token forjado não gera aviso", async () => {
  zerarAvisosDeProjeto();
  const avisos = [];
  const original = console.warn;
  console.warn = (...a) => avisos.push(a.join(" "));
  try {
    const outroProjeto = emissor.emitir({ sub: "u1", aud: "projeto-cloud", iss: "https://securetoken.google.com/projeto-cloud" });
    await assert.rejects(verificarIdTokenFirebase(outroProjeto), ErroToken);
    await assert.rejects(verificarIdTokenFirebase(outroProjeto), ErroToken);
    const forjado = criarEmissor("kid-teste-1").emitir({ sub: "u1", aud: "projeto-forjado" });
    await assert.rejects(verificarIdTokenFirebase(forjado), ErroToken);
  } finally {
    console.warn = original;
  }
  assert.equal(avisos.length, 1);
  assert.match(avisos[0], /"projeto-cloud".*FIREBASE_PROJECT_ID="projeto-teste"/);
  assert.ok(!avisos.some((a) => a.includes("projeto-forjado")));
});

test("recusa iss errado", async () => {
  await assert.rejects(verificarIdTokenFirebase(emissor.emitir({ sub: "u1", iss: "https://securetoken.google.com/outro" })), ErroToken);
});

test("recusa token expirado", async () => {
  const agora = Math.floor(Date.now() / 1000);
  await assert.rejects(verificarIdTokenFirebase(emissor.emitir({ sub: "u1", iat: agora - 7200, exp: agora - 3600 })), ErroToken);
});

test("recusa iat no futuro e sub vazio", async () => {
  const agora = Math.floor(Date.now() / 1000);
  await assert.rejects(verificarIdTokenFirebase(emissor.emitir({ sub: "u1", iat: agora + 3600, exp: agora + 7200 })), ErroToken);
  await assert.rejects(verificarIdTokenFirebase(emissor.emitir({ sub: "" })), ErroToken);
});

test("recusa assinatura de outra chave e kid desconhecido", async () => {
  const outro = criarEmissor("kid-teste-1"); // mesmo kid, chave diferente
  await assert.rejects(verificarIdTokenFirebase(outro.emitir({ sub: "u1" })), ErroToken);
  await assert.rejects(verificarIdTokenFirebase(emissor.emitir({ sub: "u1" }, { kid: "desconhecido" })), ErroToken);
});

test("recusa alg none/HS256 e nunca aceita sem projectId", async () => {
  const hs = jwt.sign({ sub: "u1", aud: "projeto-teste" }, "x", { algorithm: "HS256" });
  await assert.rejects(verificarIdTokenFirebase(hs), ErroToken);
  await assert.rejects(verificarIdTokenFirebase(emissor.emitir({ sub: "u1" }), { projectId: "" }), ErroToken);
});

test("cache: certificados são buscados uma vez dentro do max-age", async () => {
  let chamadas = 0;
  definirFonteCertificados(async () => {
    chamadas += 1;
    return emissor.fonte();
  });
  await verificarIdTokenFirebase(emissor.emitir({ sub: "a" }));
  await verificarIdTokenFirebase(emissor.emitir({ sub: "b" }));
  assert.equal(chamadas, 1);
});

test("aceita certificado x509 (formato real do Google), se houver openssl", (t) => {
  let certPem;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cert-"));
  try {
    const chave = path.join(dir, "k.pem");
    fs.writeFileSync(chave, emissor.privateKey.export({ type: "pkcs8", format: "pem" }));
    certPem = execFileSync("openssl", ["req", "-new", "-x509", "-key", chave, "-subj", "/CN=teste", "-days", "2"], {
      stdio: ["ignore", "pipe", "ignore"],
    }).toString();
  } catch {
    return t.skip("openssl indisponível");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  definirFonteCertificados(async () => ({ certs: { [emissor.kid]: certPem }, maxAgeS: 60 }));
  return verificarIdTokenFirebase(emissor.emitir({ sub: "u-cert" })).then((p) => assert.equal(p.sub, "u-cert"));
});
