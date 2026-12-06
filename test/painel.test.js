/**
 * Painel admin na web (/painel-admin): só admin entra; números da visão geral; motores de todas as contas;
 * cadastro e edição de motor com o mesmo formulário do painel (painel-web/src/lib/motorForm.js) passando pelo
 * validador real; um usuário; ganho do AdMob (OAuth e relatório com a Google trocada por um dublê).
 * Banco próprio (onze-motores-test-painel).
 */
import "./_suporte/ambiente-painel.js";
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { buildApp } from "../src/app.js";
import { definirFonteCertificados } from "../src/services/firebaseAuth.service.js";
import { cifrar, decifrar, definirClienteAdmob, diaBR, lerRelatorio, limparCacheAdmob, montarResumo } from "../src/services/admob.service.js";
import { situacaoDaConta } from "../src/controllers/v2/painel.js";
import User from "../src/models/User.js";
import Subscription from "../src/models/Subscription.js";
import Motor from "../src/models/Motor.js";
import Integracao from "../src/models/Integracao.js";
import AppConfig from "../src/models/AppConfig.js";
import AcervoMotor from "../src/models/AcervoMotor.js";
import UsoDiario from "../src/models/UsoDiario.js";
import { criarEmissor } from "./_suporte/firebase.js";
import { formVazio, formDeMotor, mudancasDoMotor, payloadDeForm } from "../painel-web/src/lib/motorForm.js";

const BANCO = "onze-motores-test-painel";
let servidor;
let base;
const emissor = criarEmissor();
const fb = (uid) => emissor.emitir({ sub: uid, email: `${uid}@t.com` });

async function api(metodo, caminho, { token, corpo, seguir = true } = {}) {
  const resp = await fetch(base + caminho, {
    method: metodo,
    redirect: seguir ? "follow" : "manual",
    headers: { ...(corpo !== undefined ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
  });
  const txt = await resp.text();
  let json = null;
  try {
    json = JSON.parse(txt);
  } catch {
    /* texto */
  }
  return { status: resp.status, json, texto: txt, headers: resp.headers };
}

before(async () => {
  assert.ok(process.env.MONGODB_URI.endsWith(`/${BANCO}`));
  await mongoose.connect(process.env.MONGODB_URI);
  await mongoose.connection.dropDatabase();
  await mongoose.syncIndexes();
  definirFonteCertificados(emissor.fonte);
  await User.create([
    { uid: "adm", email: "adm@t.com", name: "Admin", role: "admin" },
    { uid: "ana", email: "ana@t.com", name: "Ana" },
    { uid: "paga", email: "paga@t.com", name: "Paga" },
  ]);
  await Subscription.create([
    { uid: "paga", status: "active", plan: "monthly", endDate: new Date("2099-01-01") },
    { uid: "ana", status: "free", plan: null },
  ]);
  await AppConfig.create({ key: "settings", pricing: { monthly: 29.9, annual: 288 }, freeTier: { maxMotors: 3 } });
  await Motor.create([
    { uid: "ana", marca: "WEG", modelo: "90L", potencia: "2 cv", bobinagem: { fases: 3, polos: 4, ranhuras: 36 } },
    { uid: "ana", marca: "Kohlbach", modelo: "B56", potencia: "1/2 CV", fase: "Monofásico", passe: "1-4-6", temEsquema: true },
    { uid: "adm", marca: "Eberle", modelo: "71", potencia: "0,5 cv", tags: ["bomba"] },
  ]);
  servidor = await new Promise((ok) => {
    const s = buildApp().listen(0, "127.0.0.1", () => ok(s));
  });
  base = `http://127.0.0.1:${servidor.address().port}`;
});

after(async () => {
  servidor.closeAllConnections();
  await new Promise((ok) => servidor.close(ok));
  definirFonteCertificados();
  definirClienteAdmob({ api: () => null, troca: async () => null });
  for (const k of ["ADMOB_OAUTH_CLIENT_ID", "ADMOB_OAUTH_CLIENT_SECRET"]) delete process.env[k];
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test("/api/painel/eu: sem login 401; conta Google que não é admin 403 sem criar usuário; admin 200", async () => {
  assert.equal((await api("GET", "/api/painel/eu")).status, 401);
  const r = await api("GET", "/api/painel/eu", { token: fb("estranho") });
  assert.equal(r.status, 403);
  assert.equal(await User.countDocuments({ uid: "estranho" }), 0, "entrar no painel não cria conta");
  assert.equal((await api("GET", "/api/painel/eu", { token: fb("ana") })).status, 403);
  const ok = await api("GET", "/api/painel/eu", { token: fb("adm") });
  assert.equal(ok.status, 200);
  // Sem PAINEL_DONO_EMAIL (fora de produção) vale o User.role e não há lista de acesso.
  assert.deepEqual(ok.json.data, { uid: "adm", nome: "Admin", email: "adm@t.com", foto: null, dono: false, controleDeAcesso: false });
  // JWT antigo do app (sem prova) não entra; com prova (token de teste local) entra.
  const legado = jwt.sign({ uid: "adm" }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "5m" });
  assert.equal((await api("GET", "/api/painel/eu", { token: legado })).status, 403);
  const comProva = jwt.sign({ uid: "adm", prova: true }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "5m" });
  assert.equal((await api("GET", "/api/painel/eu", { token: comProva })).status, 200);
});

test("rotas do painel: só admin", async () => {
  for (const [metodo, caminho] of [
    ["GET", "/api/v2/admin/painel/resumo"],
    ["GET", "/api/v2/admin/painel/motores"],
    ["GET", "/api/v2/admin/painel/usuarios/ana"],
    ["GET", "/api/v2/admin/admob"],
    ["POST", "/api/v2/admin/admob/conectar"],
    ["POST", "/api/v2/admin/admob/desconectar"],
  ]) {
    assert.equal((await api(metodo, caminho)).status, 401, caminho);
    assert.equal((await api(metodo, caminho, { token: fb("ana"), corpo: metodo === "POST" ? {} : undefined })).status, 403, caminho);
  }
});

test("situacaoDaConta segue a regra do app", () => {
  const agora = new Date("2026-12-05T12:00:00Z");
  assert.equal(situacaoDaConta({ admin: true }, agora), "admin");
  assert.equal(situacaoDaConta({ status: "active", plan: "monthly", endDate: new Date("2027-01-01") }, agora), "pago");
  assert.equal(situacaoDaConta({ status: "past_due", plan: "monthly" }, agora), "atraso");
  assert.equal(situacaoDaConta({ status: "free", plan: null }, agora), "gratis");
});

test("resumo: contas, pagantes, motores e séries de 30 dias", async () => {
  const r = await api("GET", "/api/v2/admin/painel/resumo", { token: fb("adm") });
  assert.equal(r.status, 200);
  const d = r.json.data;
  assert.equal(d.contas.total, 3);
  assert.equal(d.contas.admin, 1);
  assert.equal(d.contas.pago, 1);
  assert.equal(d.pagantes.mensal, 1);
  assert.equal(d.motores.total, 3);
  assert.equal(d.motores.daContaAdmin, 1);
  assert.equal(d.motores.contasComMotor, 2);
  assert.equal(d.series.contasNovas.length, 30);
  assert.equal(d.series.contasNovas.at(-1).n, 3);
  assert.equal(typeof d.sistema.manutencao, "boolean");
});

test("motores: todas as contas, só os do admin, de uma pessoa, busca e paginação", async () => {
  const adm = fb("adm");
  const todos = await api("GET", "/api/v2/admin/painel/motores", { token: adm });
  assert.equal(todos.status, 200);
  assert.equal(todos.json.data.total, 3);
  const eberle = todos.json.data.itens.find((m) => m.marca === "Eberle");
  assert.deepEqual(eberle.dono, { uid: "adm", nome: "Admin", email: "adm@t.com", admin: true, eu: true });
  const weg = todos.json.data.itens.find((m) => m.marca === "WEG");
  assert.deepEqual([weg.fase, weg.polos, weg.ranhuras, weg.dono.eu], [3, 4, 36, false]);
  const legado = todos.json.data.itens.find((m) => m.marca === "Kohlbach");
  assert.equal(legado.fase, 1, "fase do texto antigo");

  assert.deepEqual(
    (await api("GET", "/api/v2/admin/painel/motores?dono=admin", { token: adm })).json.data.itens.map((m) => m.marca),
    ["Eberle"],
  );
  assert.equal((await api("GET", "/api/v2/admin/painel/motores?uid=ana", { token: adm })).json.data.total, 2);
  assert.deepEqual(
    (await api("GET", "/api/v2/admin/painel/motores?q=bomba", { token: adm })).json.data.itens.map((m) => m.marca),
    ["Eberle"],
  );
  assert.equal((await api("GET", "/api/v2/admin/painel/motores?q=.*", { token: adm })).json.data.total, 0, "busca é texto, não expressão");
  const p2 = await api("GET", "/api/v2/admin/painel/motores?limite=2&pagina=2", { token: adm });
  assert.deepEqual([p2.json.data.total, p2.json.data.pagina, p2.json.data.limite, p2.json.data.itens.length], [3, 2, 2, 1]);
});

test("motor: como está gravado, sem o desenho antigo; 400 e 404", async () => {
  const adm = fb("adm");
  assert.equal((await api("GET", "/api/v2/admin/painel/motores/nao-e-id", { token: adm })).status, 400);
  assert.equal((await api("GET", `/api/v2/admin/painel/motores/${new mongoose.Types.ObjectId()}`, { token: adm })).status, 404);
  const k = await Motor.findOne({ marca: "Kohlbach" }).lean();
  const r = await api("GET", `/api/v2/admin/painel/motores/${k._id}`, { token: adm });
  assert.equal(r.status, 200);
  assert.equal(r.json.data.motor.id, String(k._id));
  assert.equal(r.json.data.motor.passe, "1-4-6");
  assert.equal(r.json.data.motor.esquemaLigacao, undefined);
  assert.equal(r.json.data.temDesenhoAntigo, true);
  assert.equal(r.json.data.dono.uid, "ana");
});

test("desenho feito à mão no app antigo: SVG só para ver, null sem desenho; só admin; 400 e 404", async () => {
  const adm = fb("adm");
  const [comDesenho, soMarcado, semDesenho] = await Motor.create([
    {
      uid: "ana",
      marca: "Arno",
      modelo: "Desenho à mão",
      temEsquema: true,
      esquemaLigacao: {
        paths: [{ path: "M 10 10 L 120 80", color: "#ff0000", strokeWidth: 3 }],
        textos: [{ x: 40, y: 40, texto: "U1 <b> & V1", color: "#000000", fontSize: 14 }],
        legendConfig: { visible: true, marca: "Arno <i>" },
        symbols: [],
        canvasSize: { width: 400, height: 300 },
      },
    },
    { uid: "ana", marca: "Arno", modelo: "Marcado sem traço", temEsquema: true, esquemaLigacao: { paths: [], textos: [], symbols: [] } },
    { uid: "ana", marca: "Arno", modelo: "Sem desenho" },
  ]);
  try {
    const caminho = (m) => `/api/v2/admin/painel/motores/${m._id}/desenho-antigo`;
    assert.equal((await api("GET", caminho(comDesenho))).status, 401);
    assert.equal((await api("GET", caminho(comDesenho), { token: fb("ana") })).status, 403, "a dona do motor não é admin");
    assert.equal((await api("GET", "/api/v2/admin/painel/motores/nao-e-id/desenho-antigo", { token: adm })).status, 400);
    assert.equal((await api("GET", `/api/v2/admin/painel/motores/${new mongoose.Types.ObjectId()}/desenho-antigo`, { token: adm })).status, 404);

    const r = await api("GET", caminho(comDesenho), { token: adm });
    assert.equal(r.status, 200);
    const svg = r.json.data.svg;
    assert.match(svg, /^<svg /);
    assert.match(svg, /<path d="M 10 10 L 120 80"/);
    assert.ok(svg.includes("U1 &lt;b&gt; &amp; V1") && !svg.includes("<b>"), "texto do desenho escapado");
    assert.ok(svg.includes("Marca: Arno &lt;i&gt;") && !svg.includes("<i>"), "legenda escapada");
    assert.equal((await api("GET", caminho(soMarcado), { token: adm })).json.data.svg, null, "marcado mas vazio");
    assert.equal((await api("GET", caminho(semDesenho), { token: adm })).json.data.svg, null);

    // Ler o desenho não muda o motor.
    const depois = await Motor.findById(comDesenho._id).lean();
    assert.equal(depois.esquemaLigacao.paths.length, 1);
    assert.equal(String(depois.updatedAt), String(comDesenho.updatedAt));
  } finally {
    await Motor.deleteMany({ _id: { $in: [comDesenho._id, soMarcado._id, semDesenho._id] } });
  }
});

test("acervo pelo painel: admin lista e abre fichas sem plano e sem gastar acesso do dia", async () => {
  const adm = fb("adm");
  await AcervoMotor.create([
    { chave: "a_1111111111111111", seedVersao: "s1", marca: "WEG", carcaca: "90S", fase: 3, polos: 4, ranhuras: 36, busca: "weg 90s" },
    { chave: "a_2222222222222222", seedVersao: "s1", marca: "Voges", carcaca: "71", fase: 1, polos: 2, ranhuras: 24, busca: "voges 71" },
  ]);
  try {
    const usosAntes = await UsoDiario.countDocuments({});
    const l = await api("GET", "/api/v2/acervo?fase=3&limite=10", { token: adm });
    assert.equal(l.status, 200);
    assert.equal(l.json.total, 1);
    assert.equal(l.json.itens[0].marca, "WEG");
    const f = await api("GET", "/api/v2/acervo/a_2222222222222222", { token: adm });
    assert.equal(f.status, 200);
    assert.equal(f.json.motor.marca, "Voges");
    assert.equal(await UsoDiario.countDocuments({}), usosAntes, "ver pelo painel não conta acesso de ninguém");
  } finally {
    await AcervoMotor.deleteMany({ chave: { $in: ["a_1111111111111111", "a_2222222222222222"] } });
  }
});

test("cadastro pelo painel: o formulário passa no validador, vai para a conta do admin e a edição manda só o que mudou", async () => {
  const adm = fb("adm");
  const f = {
    ...formVazio(),
    marca: "WEG",
    modelo: "W22 100L",
    potencia: "5",
    rotacao: "1740",
    voltagem: "220/380",
    amperagem: "13,8/8",
    polos: "4",
    ranhuras: "36",
    diametro: "102",
    pacote: "110",
    sb: "4",
    sh: "15",
    camada: "conc",
    passosTri: ["8", "10", "12"],
    espirasTri: "28",
    fioTri: { k: "2", awg: "18" },
    ligacao: "D",
    pontas: "12",
    ramos: "2",
    etiquetas: ["bomba"],
    etiquetaNova: "compressor",
    observacoes: "Cadastrado pelo painel",
  };
  const criado = await api("POST", "/api/v2/motores", { token: adm, corpo: payloadDeForm(f) });
  assert.equal(criado.status, 201, criado.texto);
  const id = criado.json.motor.id;
  const salvo = await Motor.findById(id).lean();
  assert.equal(salvo.uid, "adm", "motor novo na conta do admin");
  assert.equal(salvo.potencia, "5 cv");
  assert.equal(salvo.rotacao, "1740 rpm");
  assert.equal(salvo.diametro, "102mm");
  assert.equal(salvo.area, "Ranhura: fundo 4 · boca — · altura 15 mm");
  assert.equal(salvo.passe, "8-10-12");
  assert.equal(salvo.bitolaFio, "2×18 AWG");
  assert.equal(salvo.ligacao, "Triângulo, 12 pontas, paralelo");
  assert.deepEqual(salvo.tags, ["bomba", "compressor"]);
  assert.deepEqual(
    {
      fases: salvo.bobinagem.fases,
      polos: salvo.bobinagem.polos,
      ranhuras: salvo.bobinagem.ranhuras,
      passos: salvo.bobinagem.passos,
      ligacao: salvo.bobinagem.ligacao,
      tipo: salvo.bobinagem.tipoEnrolamento,
    },
    { fases: 3, polos: 4, ranhuras: 36, passos: [8, 10, 12], ligacao: "lig=D;ramos=2;pontas=12", tipo: "conc" },
  );

  // Abrir para editar devolve o mesmo formulário (ida e volta).
  const lido = (await api("GET", `/api/v2/admin/painel/motores/${id}`, { token: adm })).json.data.motor;
  const inicial = formDeMotor(lido);
  assert.deepEqual([inicial.potencia, inicial.rotacao, inicial.sb, inicial.st, inicial.sh, inicial.pontas, inicial.ramos], ["5", "1740", "4", "", "15", "12", "2"]);
  assert.deepEqual(mudancasDoMotor(inicial, structuredClone(inicial), { original: lido.bobinagem }), {});

  const corpo = mudancasDoMotor(inicial, { ...structuredClone(inicial), modelo: "W22 112M", espirasTri: "30" }, { original: lido.bobinagem });
  assert.deepEqual(Object.keys(corpo).sort(), ["bobinagem", "espiras", "modelo"]);
  const editado = await api("PUT", `/api/v2/motores/${id}`, { token: adm, corpo });
  assert.equal(editado.status, 200, editado.texto);
  const depois = await Motor.findById(id).lean();
  assert.deepEqual([depois.modelo, depois.espiras, depois.bobinagem.espiras, depois.marca, depois.observacoes], ["W22 112M", "30", [30], "WEG", "Cadastrado pelo painel"]);

  // Admin edita motor de outra conta (só a placa num motor antigo) e apaga.
  const k = await Motor.findOne({ marca: "Kohlbach" }).lean();
  const kf = formDeMotor({ ...k, id: String(k._id) });
  const kc = mudancasDoMotor(kf, { ...structuredClone(kf), observacoes: "Conferido", ranhuras: "24" }, { soPlaca: true });
  assert.deepEqual(kc, { observacoes: "Conferido" });
  assert.equal((await api("PUT", `/api/v2/motores/${k._id}`, { token: adm, corpo: kc })).status, 200);
  const k2 = await Motor.findById(k._id).lean();
  assert.deepEqual([k2.uid, k2.observacoes, k2.passe, k2.temEsquema], ["ana", "Conferido", "1-4-6", true]);

  assert.equal((await api("DELETE", `/api/v2/motores/${id}`, { token: adm })).status, 200);
  assert.equal(await Motor.countDocuments({ _id: id }), 0);
});

test("usuário: plano, motores e 404", async () => {
  const adm = fb("adm");
  assert.equal((await api("GET", "/api/v2/admin/painel/usuarios/ninguem", { token: adm })).status, 404);
  const r = await api("GET", "/api/v2/admin/painel/usuarios/paga", { token: adm });
  assert.equal(r.status, 200);
  assert.equal(r.json.data.usuario.email, "paga@t.com");
  assert.equal(r.json.data.situacao, "pago");
  assert.equal(r.json.data.assinatura.plan, "monthly");
  const ana = await api("GET", "/api/v2/admin/painel/usuarios/ana", { token: adm });
  assert.equal(ana.json.data.motores, 2);
});

test("AdMob: relatório lido e resumido por dia e por formato", () => {
  const resposta = [
    { header: {} },
    {
      row: { dimensionValues: { DATE: { value: "20261205" } }, metricValues: { ESTIMATED_EARNINGS: { microsValue: "1500000" }, IMPRESSIONS: { integerValue: "300" }, CLICKS: { integerValue: "4" } } },
    },
    { row: { dimensionValues: { DATE: { value: "20261204" } }, metricValues: { ESTIMATED_EARNINGS: { microsValue: "2250000" }, IMPRESSIONS: { integerValue: "500" } } } },
    { row: { dimensionValues: { DATE: { value: "20261101" } }, metricValues: { ESTIMATED_EARNINGS: { microsValue: "999000000" } } } },
    { footer: {} },
  ];
  const porDia = lerRelatorio(resposta, "DATE");
  assert.deepEqual(porDia[0], { chave: "2026-12-05", ganho: 1.5, impressoes: 300, cliques: 4, pedidos: 0 });
  const agora = new Date("2026-12-05T15:00:00-03:00");
  assert.equal(diaBR(agora), "2026-12-05");
  const r = montarResumo(porDia, lerRelatorio([{ row: { dimensionValues: { FORMAT: { value: "REWARDED" } }, metricValues: { ESTIMATED_EARNINGS: { microsValue: "3000000" } } } }], "FORMAT"), agora);
  assert.deepEqual(r.hoje, { ganho: 1.5, impressoes: 300, cliques: 4 });
  assert.deepEqual(r.ontem, { ganho: 2.25, impressoes: 500, cliques: 0 });
  assert.equal(r.seteDias.ganho, 3.75);
  assert.equal(r.mes.ganho, 3.75, "dia 1º de novembro fica fora do mês");
  assert.equal(r.trintaDias.ganho, 3.75);
  assert.equal(r.porDia.length, 30);
  assert.deepEqual(r.porDia.at(-1), { dia: "2026-12-05", ganho: 1.5, impressoes: 300, cliques: 4 });
  assert.deepEqual(r.porFormato, [{ formato: "REWARDED", ganho: 3, impressoes: 0, cliques: 0 }]);
});

test("AdMob: segredo cifrado; JWT_SECRET trocado vale como desconectado", () => {
  const c = cifrar("1//refresh-token");
  assert.notEqual(c, "1//refresh-token");
  assert.ok(!c.includes("refresh"));
  assert.equal(decifrar(c), "1//refresh-token");
  assert.equal(decifrar(c.replace(/^./, (x) => (x === "A" ? "B" : "A"))), null);
  assert.equal(decifrar("lixo"), null);
});

test("AdMob: sem cliente OAuth mostra o que falta; conectar, voltar da Google, ler e desconectar", async () => {
  const adm = fb("adm");
  let r = await api("GET", "/api/v2/admin/admob", { token: adm });
  assert.deepEqual([r.status, r.json.data.configurado, r.json.data.conectado], [200, false, false]);
  assert.equal(r.json.data.retorno, "https://api.onzemotores.com.br/api/admob/oauth");
  assert.equal((await api("POST", "/api/v2/admin/admob/conectar", { token: adm, corpo: {} })).status, 409);

  process.env.ADMOB_OAUTH_CLIENT_ID = "cliente-teste.apps.googleusercontent.com";
  process.env.ADMOB_OAUTH_CLIENT_SECRET = "segredo-teste";
  r = await api("GET", "/api/v2/admin/admob", { token: adm });
  assert.deepEqual([r.json.data.configurado, r.json.data.conectado], [true, false]);
  const c = await api("POST", "/api/v2/admin/admob/conectar", { token: adm, corpo: {} });
  assert.equal(c.status, 200);
  const url = new URL(c.json.data.url);
  assert.equal(url.host, "accounts.google.com");
  assert.equal(url.searchParams.get("scope"), "https://www.googleapis.com/auth/admob.readonly");
  assert.equal(url.searchParams.get("access_type"), "offline");
  const state = url.searchParams.get("state");

  const volta = async (qs) => {
    const x = await api("GET", `/api/admob/oauth?${qs}`, { seguir: false });
    assert.equal(x.status, 302);
    return x.headers.get("location");
  };
  assert.equal(await volta("error=access_denied"), "/painel-admin/#/receita?admob=cancelado");
  assert.equal(await volta("code=abc"), "/painel-admin/#/receita?admob=erro");
  assert.equal(await volta(`code=abc&state=${encodeURIComponent("forjado")}`), "/painel-admin/#/receita?admob=expirou");
  const deAna = jwt.sign({ uid: "ana", fim: "admob" }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "5m" });
  assert.equal(await volta(`code=abc&state=${deAna}`), "/painel-admin/#/receita?admob=negado");
  const outroFim = jwt.sign({ uid: "adm", fim: "outra-coisa" }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "5m" });
  assert.equal(await volta(`code=abc&state=${outroFim}`), "/painel-admin/#/receita?admob=expirou");

  const pedidos = [];
  definirClienteAdmob({
    troca: async (_oauth, code) => (code === "bom" ? { refresh_token: "1//rt-teste", access_token: "at" } : { access_token: "so-acesso" }),
    api: () => ({
      accounts: {
        list: async () => ({ data: { account: [{ name: "accounts/pub-123", publisherId: "pub-123", currencyCode: "BRL", reportingTimeZone: "America/Sao_Paulo" }] } }),
        networkReport: {
          generate: async (p) => {
            pedidos.push(p);
            const dim = p.requestBody.reportSpec.dimensions[0];
            const hoje = diaBR().replaceAll("-", "");
            return {
              data: [
                { header: {} },
                {
                  row: {
                    dimensionValues: { [dim]: { value: dim === "DATE" ? hoje : "BANNER" } },
                    metricValues: { ESTIMATED_EARNINGS: { microsValue: "4200000" }, IMPRESSIONS: { integerValue: "1000" } },
                  },
                },
              ],
            };
          },
        },
      },
    }),
  });
  assert.equal(await volta(`code=ruim&state=${encodeURIComponent(state)}`), "/painel-admin/#/receita?admob=sem-refresh");
  assert.equal(await volta(`code=bom&state=${encodeURIComponent(state)}`), "/painel-admin/#/receita?admob=ok");
  const i = await Integracao.findOne({ chave: "admob" }).select("+segredo").lean();
  assert.equal(i.conta, "accounts/pub-123");
  assert.equal(i.conectadoPor, "adm");
  assert.ok(!i.segredo.includes("rt-teste"), "token guardado cifrado");
  assert.equal(decifrar(i.segredo), "1//rt-teste");

  limparCacheAdmob();
  r = await api("GET", "/api/v2/admin/admob", { token: adm });
  assert.deepEqual([r.json.data.conectado, r.json.data.publisherId, r.json.data.ganhos.hoje.ganho, r.json.data.ganhos.porFormato[0].formato], [true, "pub-123", 4.2, "BANNER"]);
  assert.ok(!JSON.stringify(r.json).includes("rt-teste"), "o token nunca sai pela API");
  assert.equal(pedidos.length, 2);
  assert.equal(pedidos[0].parent, "accounts/pub-123");
  await api("GET", "/api/v2/admin/admob", { token: adm });
  assert.equal(pedidos.length, 2, "10 minutos de cache");
  await api("GET", "/api/v2/admin/admob?atualizar=1", { token: adm });
  assert.equal(pedidos.length, 4, "Ler de novo ignora o cache");

  assert.equal((await api("POST", "/api/v2/admin/admob/desconectar", { token: adm, corpo: {} })).status, 200);
  assert.equal(await Integracao.countDocuments({}), 0);
  r = await api("GET", "/api/v2/admin/admob", { token: adm });
  assert.equal(r.json.data.conectado, false);
});

test("arquivos do painel (React, painel-web/pronto): CSP própria, config sem chave, assets com cache longo e nada fora da pasta", async () => {
  const pagina = await api("GET", "/painel-admin/");
  assert.equal(pagina.status, 200);
  assert.match(pagina.headers.get("content-type"), /text\/html/);
  assert.match(pagina.texto, /Painel/);
  assert.equal(pagina.headers.get("cache-control"), "no-cache", "a página é conferida a cada visita");
  const csp = pagina.headers.get("content-security-policy");
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /script-src 'self' https:\/\/www\.gstatic\.com/);
  assert.equal(pagina.headers.get("x-robots-tag"), "noindex, nofollow");
  assert.doesNotMatch(pagina.texto, /<script(?![^>]*\ssrc=)[^>]*>/i, "sem script embutido (a CSP não deixa)");
  assert.doesNotMatch(pagina.texto, /(src|href)="https?:\/\//i, "nada de CDN: tudo vem do próprio painel");

  const sem = await api("GET", "/painel-admin");
  assert.equal(sem.status, 200, "redireciona para a barra e abre");

  const cfg = await api("GET", "/painel-admin/config.json");
  assert.equal(cfg.status, 200);
  assert.deepEqual(cfg.json, { firebase: null, tokenDeTeste: true });
  process.env.FIREBASE_WEB_API_KEY = "chave-web-teste";
  const cfg2 = await api("GET", "/painel-admin/config.json");
  assert.deepEqual(cfg2.json.firebase, { apiKey: "chave-web-teste", authDomain: "projeto-teste.firebaseapp.com", projectId: "projeto-teste" });
  delete process.env.FIREBASE_WEB_API_KEY;

  const js = readdirSync(new URL("../painel-web/pronto/assets/", import.meta.url)).find((n) => /^index-.*\.js$/.test(n));
  assert.ok(js, "o build do painel está no repositório");
  const arquivo = await api("GET", `/painel-admin/assets/${js}`);
  assert.equal(arquivo.status, 200);
  assert.match(arquivo.headers.get("cache-control"), /immutable/);
  assert.equal((await api("GET", "/painel-admin/icone.svg")).headers.get("cache-control"), "no-cache", "fora de assets/ não ganha cache longo");

  for (const caminho of ["/painel-admin/../package.json", "/painel-admin/%2e%2e/package.json", "/painel-admin/%2e%2e/src/main.tsx", "/painel-admin/.env", "/painel-admin/nao-existe.js"]) {
    const x = await api("GET", caminho);
    assert.ok(x.status === 404 || x.status === 400, `${caminho} → ${x.status}`);
    assert.ok(!x.texto.includes('"dependencies"') && !x.texto.includes("createRoot"), caminho);
  }
  // O painel antigo (JS puro) saiu em 06/12/2026: os arquivos dele não existem mais.
  for (const caminho of ["/painel-admin/js/app.js", "/painel-admin/js/motorForm.js", "/painel-admin/painel.css"]) assert.equal((await api("GET", caminho)).status, 404, caminho);
});

test("o endereço de teste /painel-admin-novo leva ao painel, com o mesmo caminho e a mesma busca", async () => {
  const ir = async (c) => {
    const r = await fetch(`${base}${c}`, { redirect: "manual" });
    return { status: r.status, destino: r.headers.get("location") };
  };
  assert.deepEqual(await ir("/painel-admin-novo"), { status: 301, destino: "/painel-admin/" });
  assert.deepEqual(await ir("/painel-admin-novo/"), { status: 301, destino: "/painel-admin/" });
  assert.deepEqual(await ir("/painel-admin-novo/config.json"), { status: 301, destino: "/painel-admin/config.json" });
  assert.deepEqual(await ir("/painel-admin-novo/?x=1"), { status: 301, destino: "/painel-admin/?x=1" });
  const fim = await fetch(`${base}/painel-admin-novo/`);
  assert.equal(fim.status, 200);
  assert.match(fim.url, /\/painel-admin\/$/);
});
