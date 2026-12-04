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
  assert.deepEqual(Object.keys(app.json).sort(), ["bloquearMotoresGratis", "forcarAtualizacao", "manutencao", "mensagemManutencao", "versaoMinima"]);
  assert.equal(app.json.versaoMinima, "2.0.0");
  // Sem frase gravada o app usa a padrão.
  assert.equal(app.json.mensagemManutencao, null);

  const r = await api("GET", "/api/v2/me", { token: fb("alice", "alice@t.com") });
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.json).sort(), ["app", "limites", "permissoes", "plano", "usuario"]);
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
});

test("/v2/me cria o usuário no primeiro acesso com ID token", async () => {
  const r = await api("GET", "/api/v2/me", { token: fb("recem", "recem@t.com") });
  assert.equal(r.status, 200);
  assert.ok(await User.exists({ uid: "recem" }));
  // mesmo e-mail com outro uid não é vinculado
  assert.equal((await api("GET", "/api/v2/me", { token: fb("intruso", "recem@t.com") })).status, 409);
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
  assert.deepEqual(itemAntigo.fotos, ["https://x/a.jpg", "https://x/b.jpg"]);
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
    // PDF/documento antigo: laudo desligado no plano grátis
    const termo = await api("POST", "/api/pdfs", { token: t, corpo: { uid: "dave", category: "laudo", clientName: "c", fileName: "f", fileUrl: "https://x" } });
    assert.deepEqual([termo.status, termo.json.codigo, termo.json.permissao], [403, "PLANO_SEM_PERMISSAO", "laudo"]);
  } finally {
    await AppConfig.updateOne({ key: "settings" }, { "freeTier.canEditMotors": true, "freeTier.canRegisterMotors": true });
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
  assert.equal(ok.json.url, `https://drive.google.com/uc?export=view&id=${ok.json.id}`);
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
