/**
 * Cadastro de motor pela foto da anotação (IA do opencode.ai, do Gemini ou do DeepSeek, 06/12/2026), com a IA falsa.
 * Banco próprio (onze-motores-test-leitura).
 */
import "./_suporte/ambiente-leitura.js";
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { buildApp } from "../src/app.js";
import { definirFonteCertificados } from "../src/services/firebaseAuth.service.js";
import { ErroLeituraIA, configDaIA, definirChamadaIA, extrairJson, lerImagemComIA, modelosDaIA, provedorIA, provedoresDaIA } from "../src/services/leituraIA.service.js";
import { CAMPOS_PARA_IA, ligacaoDaIA, motorDaLeitura } from "../src/utils/leituraMotor.js";
import User from "../src/models/User.js";
import Motor from "../src/models/Motor.js";
import Subscription from "../src/models/Subscription.js";
import AppConfig from "../src/models/AppConfig.js";
import UsoDiario from "../src/models/UsoDiario.js";
import { criarEmissor } from "./_suporte/firebase.js";

const BANCO = "onze-motores-test-leitura";
// Foto PNG de 1x1 (a IA falsa não olha a imagem).
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
let servidor;
let base;
const emissor = criarEmissor();
const fb = (uid) => emissor.emitir({ sub: uid, email: `${uid}@t.com` });

async function api(metodo, caminho, { token, corpo } = {}) {
  const resp = await fetch(base + caminho, {
    method: metodo,
    headers: { ...(corpo !== undefined ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
  });
  const txt = await resp.text();
  let json = null;
  try {
    json = JSON.parse(txt);
  } catch {
    /* não é JSON */
  }
  return { status: resp.status, json };
}
const ler = (uid, corpo = { base64: PNG, mime: "image/png" }) => api("POST", "/api/v2/motores/ler-anotacao", { token: fb(uid), corpo });

const RESPOSTA_IA = [
  "Aqui está:",
  "```json",
  JSON.stringify({
    marca: "WEG",
    potencia: "1 cv",
    rotacao: "1730 rpm",
    voltagem: "220/380 V",
    fase: "trifasico",
    canal: 36,
    passe: "1-8-10",
    espiras: "40",
    bitolaFio: "2x19 AWG",
    ligacao: "Estrela",
    observacoes: "Cliente João",
    bobinagem: { fases: 3, polos: 4, ranhuras: 36, camadas: "dupla", passos: [8, 10], espiras: [40, 40], fios: [{ quantidade: 2, awg: 19 }] },
    duvidas: ["espiras", "naoExiste"],
    campoEstranho: "ignorar",
  }),
  "```",
].join("\n");

let pedidos = [];
let resposta = async () => RESPOSTA_IA;

before(async () => {
  assert.ok(process.env.MONGODB_URI.endsWith(`/${BANCO}`));
  await mongoose.connect(process.env.MONGODB_URI);
  await mongoose.connection.dropDatabase();
  await mongoose.syncIndexes();
  definirFonteCertificados(emissor.fonte);
  definirChamadaIA(async (p) => {
    pedidos.push(p);
    return resposta(p);
  });
  await User.create(["ana", "beto", "caio", "adm"].map((uid) => ({ uid, email: `${uid}@t.com`, name: uid, ...(uid === "adm" ? { role: "admin" } : {}) })));
  await Subscription.create({ uid: "ana", status: "active", plan: "monthly", endDate: new Date("2099-01-01") });
  await AppConfig.create({ key: "settings", pricing: { monthly: 29.9, annual: 288 }, freeTier: { maxMotors: 3 }, general: { minVersion: "2.0.0" } });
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
  definirChamadaIA();
  delete process.env.DEEPSEEK_API_KEY;
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test("resposta da IA vira os campos do motor: tira o JSON do texto, ajusta a fase e deixa de fora o que não vale", () => {
  assert.deepEqual(extrairJson('```json\n{"a":1}\n```'), { a: 1 });
  assert.equal(extrairJson("não li nada"), null);
  assert.equal(extrairJson("[1,2]"), null);

  const r = motorDaLeitura(extrairJson(RESPOSTA_IA));
  assert.equal(r.motor.marca, "WEG");
  assert.equal(r.motor.fase, "Trifásico");
  assert.equal(r.motor.canal, "36");
  assert.equal(r.motor.observacoes, "Cliente João");
  assert.equal(r.motor.campoEstranho, undefined);
  assert.deepEqual(r.motor.bobinagem, { fases: 3, polos: 4, ranhuras: 36, camadas: "dupla", passos: [8, 10], espiras: [40, 40], fios: [{ quantidade: 2, awg: 19 }], origem: "manual" });
  assert.deepEqual(r.duvidas, ["espiras"]);
  assert.equal(r.maisDeUmMotor, false);

  // Bobinagem fora da regra (polos ímpar, ranhuras demais) e texto longo demais não travam o resto.
  const ruim = motorDaLeitura({ marca: "  Eberle ", ip: "IP55 ".repeat(20), bobinagem: { polos: 5, ranhuras: 999 }, auxiliar: { capacitor: "40 uF" } });
  assert.equal(ruim.motor.marca, "Eberle");
  assert.equal(ruim.motor.ip, "IP55 IP55 IP55 IP55");
  assert.equal(ruim.motor.bobinagem, undefined);
  assert.deepEqual([ruim.motor.possuiAuxiliar, ruim.motor.auxiliar], [true, { capacitor: "40 uF" }]);

  assert.deepEqual(motorDaLeitura({ naoEMotor: true }), { naoEMotor: true });
  assert.deepEqual(motorDaLeitura({}).motor, {});
});

test("a IA sabe tudo o que se cadastra: formato, ligação, cabos, ramos, grupos, partidas, duas velocidades, Steinmetz e polo sombreado", () => {
  for (const termo of ["tipoEnrolamento", "imbc", "fechamento", "pontas", "ramos", "opostos", "partidaTri", "estrela-triângulo", "part winding", "Dahlander", "dois enrolamentos", "polos2", "rede monofásica com capacitor", "polo sombreado", "cabosSaida", "bivolt", "1, 2, 3, 4, 5 ou mais"]) {
    assert.ok(CAMPOS_PARA_IA.includes(termo), termo);
  }
  // Trifásico: vira o mesmo texto de ligação que o app e o painel gravam.
  const tri = motorDaLeitura({
    fase: "Trifásico",
    bobinagem: { fases: 3, polos: 4, ranhuras: 36, tipoEnrolamento: "IMBC", passos: [8, 10, 12], espiras: [30, 28, 26], fios: [{ quantidade: 3, awg: 20 }], fechamento: "D", pontas: 12, ramos: 2, grupos: "opostos", partidaTri: "yd", tipoMotor: "2e", polos2: 8 },
  });
  assert.deepEqual(tri.motor.bobinagem, {
    fases: 3,
    tipoEnrolamento: "imbc",
    polos: 4,
    ranhuras: 36,
    passos: [8, 10, 12],
    espiras: [30, 28, 26],
    fios: [{ quantidade: 3, awg: 20 }],
    ligacao: "lig=D;ramos=2;pontas=12;g=o;pt=yd;t=2e;p2=8",
    origem: "manual",
  });
  // Monofásico: partida, rede, cabos, bivolt e polo sombreado; o que é do trifásico fica de fora.
  assert.equal(ligacaoDaIA({ partida: "PSC", rede: "ff", cabosSaida: 4, bivolt: true, tipoMotor: "ps", partidaTri: "yd", fechamento: "Y" }, 1), "partida=psc;rede=ff;saida=4;bivolt=1;t=ps");
  // Código desconhecido, cabos que não existem e polo sombreado no trifásico não entram.
  assert.equal(ligacaoDaIA({ fechamento: "X", pontas: 7, partidaTri: "turbo", tipoMotor: "ps", cabosSaida: 3 }, 3), "");
  // Com bobina auxiliar na anotação, não é polo sombreado (o desenho é o do principal com o auxiliar).
  const mono = { fases: 1, ranhuras: 36, polos: 4, passos: [3, 5, 7, 9], tipoMotor: "ps", partida: "cp" };
  assert.equal(motorDaLeitura({ bobinagem: { ...mono, auxiliar: { passos: [6, 8, 10] } } }).motor.bobinagem.ligacao, "partida=cp");
  assert.equal(motorDaLeitura({ auxiliar: { passe: "6-8-10" }, bobinagem: mono }).motor.bobinagem.ligacao, "partida=cp");
  assert.equal(motorDaLeitura({ bobinagem: mono }).motor.bobinagem.ligacao, "partida=cp;t=ps");
  // Sem nada estruturado, o texto lido continua como estava.
  assert.equal(motorDaLeitura({ bobinagem: { fases: 3, ranhuras: 36, ligacao: "YY" } }).motor.bobinagem.ligacao, "YY");
});

test("fio de alumínio: a IA sabe e grava al=1 (motor do vídeo do dono: Nova 7,5 cv, 3x20 alumínio, série 12 cabos)", () => {
  assert.ok(CAMPOS_PARA_IA.includes("alumínio"));
  assert.ok(CAMPOS_PARA_IA.includes('"aluminio"'));
  const r = motorDaLeitura({
    marca: "Nova",
    fase: "Trifásico",
    bitolaFio: "3x20 AWG alumínio",
    bobinagem: { fases: 3, polos: 2, ranhuras: 36, tipoEnrolamento: "polos", passos: [14, 16, 18], espiras: [25, 27, 26], fios: [{ quantidade: 3, awg: 20 }], fechamento: "D", pontas: 12, aluminio: true },
  });
  assert.equal(r.motor.bobinagem.ligacao, "lig=D;pontas=12;al=1");
  assert.equal(r.motor.bitolaFio, "3x20 AWG alumínio");
  // Cobre (ou sem dizer) não grava nada a mais; "aluminio" que não é true não vale.
  assert.equal(ligacaoDaIA({ fechamento: "Y", aluminio: "talvez" }, 3), "lig=Y");
});

test("provedor da IA: vale o escolhido quando tem chave; senão opencode, Gemini e DeepSeek; a chamada vai para o endereço dele e passa ao próximo quando um recusa", async () => {
  const guardar = [
    "IA_PROVEDOR",
    "OPENCODE_API_KEY",
    "OPENCODE_MODEL",
    "OPENCODE_BASE_URL",
    "GEMINI_API_KEY",
    "GEMINI_MODEL",
    "GEMINI_BASE_URL",
    "GEMINI_MODELOS_RESERVA",
    "DEEPSEEK_API_KEY",
    "DEEPSEEK_MODEL",
    "DEEPSEEK_BASE_URL",
  ];
  const antes = Object.fromEntries(guardar.map((k) => [k, process.env[k]]));
  const fetchDeVerdade = globalThis.fetch;
  try {
    for (const k of guardar) delete process.env[k];
    assert.equal(provedorIA(), null);
    assert.equal(configDaIA(), null);

    process.env.DEEPSEEK_API_KEY = "sk-deepseek";
    assert.equal(provedorIA(), "deepseek");
    process.env.OPENCODE_API_KEY = "  oc-chave  ";
    assert.equal(provedorIA(), "opencode");
    assert.deepEqual(configDaIA(), { provedor: "opencode", nome: "opencode.ai", base: "https://opencode.ai/inference/openai/v1", modelo: "deepseek-v4.1-flash", chave: "oc-chave" });

    // IA_PROVEDOR escolhe; sem a chave dele, vale a ordem.
    process.env.IA_PROVEDOR = " DeepSeek ";
    assert.equal(provedorIA(), "deepseek");
    assert.deepEqual(configDaIA(), { provedor: "deepseek", nome: "DeepSeek", base: "https://api.deepseek.com", modelo: "deepseek-flash", chave: "sk-deepseek" });
    delete process.env.DEEPSEEK_API_KEY;
    assert.equal(provedorIA(), "opencode");
    process.env.IA_PROVEDOR = "outro";
    assert.equal(provedorIA(), "opencode");

    process.env.OPENCODE_MODEL = "deepseek-v4.1-flash-free";
    process.env.OPENCODE_BASE_URL = "https://exemplo.test/v1///";
    assert.deepEqual([configDaIA().modelo, configDaIA().base], ["deepseek-v4.1-flash-free", "https://exemplo.test/v1"]);

    // A chamada de verdade (com o fetch falso): endereço, modelo e chave do provedor; 402 vira "sem saldo".
    const chamadas = [];
    let status = 200;
    globalThis.fetch = async (url, op) => {
      chamadas.push({ url, op });
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ marca: "WEG" }), reasoning_content: "pensando" } }] }), { status });
    };
    definirChamadaIA();
    assert.deepEqual(await lerImagemComIA({ sistema: "s", texto: "t", imagemDataUrl: "data:image/png;base64,AA" }), { marca: "WEG" });
    assert.equal(chamadas[0].url, "https://exemplo.test/v1/chat/completions");
    assert.equal(chamadas[0].op.headers.Authorization, "Bearer oc-chave");
    const corpo = JSON.parse(chamadas[0].op.body);
    assert.equal(corpo.model, "deepseek-v4.1-flash-free");
    assert.equal(corpo.messages[1].content[1].image_url.url, "data:image/png;base64,AA");

    status = 402;
    await assert.rejects(lerImagemComIA({ sistema: "s", texto: "t", imagemDataUrl: "data:image/png;base64,AA" }), (e) => e.codigo === "ia-desligada" && /sem saldo/.test(e.message));

    // Gemini: entra depois do opencode; com IA_PROVEDOR=gemini vai primeiro.
    delete process.env.OPENCODE_MODEL;
    delete process.env.OPENCODE_BASE_URL;
    process.env.GEMINI_API_KEY = "AIza-teste";
    assert.deepEqual(provedoresDaIA(), ["opencode", "gemini"]);
    process.env.IA_PROVEDOR = "gemini";
    assert.deepEqual(provedoresDaIA(), ["gemini", "opencode"]);
    assert.deepEqual(configDaIA(), {
      provedor: "gemini",
      nome: "Gemini (Google)",
      base: "https://generativelanguage.googleapis.com/v1beta/openai",
      modelo: "gemini-3.6-flash",
      chave: "AIza-teste",
    });
    // Modelos reserva do Gemini (mesma chave): os medidos em 07/12, sem repetir o principal; trocáveis pelo .env.
    assert.deepEqual(modelosDaIA("gemini"), ["gemini-3.6-flash", "gemini-3.5-flash", "gemini-3.5-flash-lite", "gemini-3.8-flash"]);
    process.env.GEMINI_MODEL = "gemini-3.8-flash";
    assert.deepEqual(modelosDaIA("gemini"), ["gemini-3.8-flash", "gemini-3.5-flash", "gemini-3.5-flash-lite"]);
    delete process.env.GEMINI_MODEL;
    assert.deepEqual(modelosDaIA("opencode"), ["deepseek-v4.1-flash"]);
    process.env.GEMINI_MODELOS_RESERVA = " gemini-reserva , ";
    assert.deepEqual(modelosDaIA("gemini"), ["gemini-3.6-flash", "gemini-reserva"]);

    // Quando um recusa (limite grátis, chave, saldo), a leitura tenta o próximo; o limite (429) é de cada modelo, então
    // antes tenta o reserva do mesmo provedor. O Gemini vai sem "detail" na imagem.
    const respostas = { gemini: 429, opencode: 200 };
    chamadas.length = 0;
    globalThis.fetch = async (url, op) => {
      const p = url.includes("googleapis") ? "gemini" : "opencode";
      chamadas.push({ p, corpo: JSON.parse(op.body) });
      const st = respostas[p];
      if (st === 200) return new Response(JSON.stringify({ choices: [{ message: { content: '{"marca":"Kohlbach"}' } }] }), { status: 200 });
      if (st === 400) return new Response('[{"error":{"code":400,"message":"Please pass a valid API key","status":"INVALID_ARGUMENT"}}]', { status: 400 });
      return new Response('{"error":{"message":"limite"}}', { status: st });
    };
    assert.deepEqual(await lerImagemComIA({ sistema: "s", texto: "t", imagemDataUrl: "data:image/png;base64,AA" }), { marca: "Kohlbach" });
    assert.deepEqual(
      chamadas.map((c) => c.p),
      ["gemini", "gemini", "opencode"],
    );
    assert.deepEqual(
      chamadas.map((c) => c.corpo.model),
      ["gemini-3.6-flash", "gemini-reserva", "deepseek-v4.1-flash"],
    );
    assert.deepEqual(chamadas[0].corpo.messages[1].content[1].image_url, { url: "data:image/png;base64,AA" });
    assert.equal(chamadas[2].corpo.messages[1].content[1].image_url.detail, "high");

    // Todos recusam: vale o erro do último (o opencode sem saldo).
    respostas.gemini = 400;
    respostas.opencode = 402;
    await assert.rejects(lerImagemComIA({ sistema: "s", texto: "t", imagemDataUrl: "data:image/png;base64,AA" }), (e) => e.codigo === "ia-desligada" && /sem saldo/.test(e.message));
    // Só o Gemini, com a chave recusada (400 "valid API key"): avisa que a chave não foi aceita.
    delete process.env.OPENCODE_API_KEY;
    await assert.rejects(lerImagemComIA({ sistema: "s", texto: "t", imagemDataUrl: "data:image/png;base64,AA" }), (e) => e.codigo === "ia-desligada" && /não foi aceita/.test(e.message));
    process.env.OPENCODE_API_KEY = "oc-chave";

    // Muita procura (503) ou fora do ar (5xx) num modelo: tenta o reserva do mesmo provedor, depois o próximo provedor.
    const ler = () => lerImagemComIA({ sistema: "s", texto: "t", imagemDataUrl: "data:image/png;base64,AA" });
    const porModelo = { "gemini-3.6-flash": 503, "gemini-reserva": 200, "deepseek-v4.1-flash": 200 };
    const modelos = [];
    globalThis.fetch = async (url, op) => {
      const { model } = JSON.parse(op.body);
      modelos.push(model);
      const st = porModelo[model];
      if (st === "tempo") throw new DOMException("demorou", "TimeoutError");
      if (st === 200) return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ marca: model }) } }] }), { status: 200 });
      return new Response('{"error":{"message":"This model is currently experiencing high demand"}}', { status: st });
    };
    assert.deepEqual(await ler(), { marca: "gemini-reserva" });
    assert.deepEqual(modelos, ["gemini-3.6-flash", "gemini-reserva"]);
    // Os dois modelos do Gemini ocupados: passa ao opencode.
    porModelo["gemini-reserva"] = 500;
    modelos.length = 0;
    assert.deepEqual(await ler(), { marca: "deepseek-v4.1-flash" });
    assert.deepEqual(modelos, ["gemini-3.6-flash", "gemini-reserva", "deepseek-v4.1-flash"]);
    // Gemini ocupado e opencode sem saldo: o erro é o da procura (dá para tentar de novo), não o "sem saldo".
    porModelo["deepseek-v4.1-flash"] = 402;
    await assert.rejects(ler(), (e) => e.codigo === "ia-falhou" && e.ocupado && /muita procura/.test(e.message));
    // Demorou demais num modelo: tenta o reserva.
    porModelo["gemini-3.6-flash"] = "tempo";
    porModelo["gemini-reserva"] = 200;
    modelos.length = 0;
    assert.deepEqual(await ler(), { marca: "gemini-reserva" });
    assert.deepEqual(modelos, ["gemini-3.6-flash", "gemini-reserva"]);
    // Modelo que saiu do ar (404): tenta o reserva.
    porModelo["gemini-3.6-flash"] = 404;
    modelos.length = 0;
    assert.deepEqual(await ler(), { marca: "gemini-reserva" });
    assert.deepEqual(modelos, ["gemini-3.6-flash", "gemini-reserva"]);
    // Erro que não é de chave, saldo, limite, procura nem modelo (aqui um 400 qualquer) não passa adiante.
    porModelo["gemini-3.6-flash"] = 400;
    modelos.length = 0;
    await assert.rejects(ler(), (e) => e.codigo === "ia-falhou" && !e.ocupado);
    assert.deepEqual(modelos, ["gemini-3.6-flash"]);
  } finally {
    globalThis.fetch = fetchDeVerdade;
    for (const k of guardar) {
      if (antes[k] === undefined) delete process.env[k];
      else process.env[k] = antes[k];
    }
    definirChamadaIA(async (p) => {
      pedidos.push(p);
      return resposta(p);
    });
  }
});

test("ler a foto: precisa de login, de poder cadastrar e da função liberada; sem chave da IA avisa", async () => {
  assert.equal((await api("POST", "/api/v2/motores/ler-anotacao", { corpo: { base64: PNG, mime: "image/png" } })).status, 401);

  // Padrão: só quem assina (beto não paga).
  let r = await ler("beto");
  assert.deepEqual([r.status, r.json.codigo, r.json.recurso], [403, "RECURSO_PAGO", "motorPorFoto"]);

  // Sem a chave no servidor: avisa e não chama a IA.
  delete process.env.DEEPSEEK_API_KEY;
  r = await ler("ana");
  assert.deepEqual([r.status, r.json.codigo], [503, "IA_DESLIGADA"]);
  assert.equal(pedidos.length, 0);
});

test("ler a foto: confere a imagem, devolve os campos lidos e não grava motor nenhum", async () => {
  process.env.DEEPSEEK_API_KEY = "sk-teste";
  pedidos = [];
  resposta = async () => RESPOSTA_IA;

  assert.equal((await ler("ana", { base64: PNG, mime: "application/pdf" })).status, 400);
  assert.equal((await ler("ana", { base64: "!!!", mime: "image/png" })).json.codigo, "BASE64_INVALIDO");
  assert.equal((await ler("ana", { base64: Buffer.from("isto não é uma foto").toString("base64"), mime: "image/jpeg" })).json.codigo, "MIME_NAO_CONFERE");
  assert.equal(pedidos.length, 0);

  const r = await ler("ana");
  assert.equal(r.status, 200);
  assert.equal(r.json.motor.marca, "WEG");
  assert.equal(r.json.motor.bobinagem.ranhuras, 36);
  assert.deepEqual([r.json.motor.fase, r.json.motor.faseTexto, r.json.motor.polos, r.json.motor.ranhuras, r.json.motor.potenciaCv], [3, "Trifásico", 4, 36, 1]);
  assert.deepEqual(r.json.duvidas, ["espiras"]);
  assert.equal(r.json.uso, undefined);
  assert.equal(pedidos.length, 1);
  assert.ok(pedidos[0].imagemDataUrl.startsWith("data:image/png;base64,iVBOR"));
  assert.match(pedidos[0].sistema, /rebobinadores/);
  assert.equal(await Motor.countDocuments({}), 0);

  // O admin também lê.
  assert.equal((await ler("adm")).status, 200);
});

test("ler a foto: foto sem motor, IA que não entende ou cai: erro claro", async () => {
  process.env.DEEPSEEK_API_KEY = "sk-teste";
  resposta = async () => '{"naoEMotor": true}';
  let r = await ler("ana");
  assert.deepEqual([r.status, r.json.codigo], [422, "FOTO_SEM_MOTOR"]);

  resposta = async () => "não consegui ler";
  r = await ler("ana");
  assert.deepEqual([r.status, r.json.codigo], [422, "FOTO_NAO_ENTENDIDA"]);

  resposta = async () => {
    throw new ErroLeituraIA("ia-falhou", "A IA demorou demais para responder. Tente de novo.", 502);
  };
  r = await ler("ana");
  assert.deepEqual([r.status, r.json.codigo], [502, "IA_FALHOU"]);
  resposta = async () => RESPOSTA_IA;
});

test("ler a foto: acessos por dia de quem não paga; falha da IA devolve o acesso; limite de motores", async () => {
  process.env.DEEPSEEK_API_KEY = "sk-teste";
  await UsoDiario.createIndexes();
  await AppConfig.updateOne({ key: "settings" }, { $set: { "freeFeatures.motorPorFoto": { mode: "limite", perDay: 1 } } });
  try {
    resposta = async () => {
      throw new ErroLeituraIA("ia-falhou", "A IA está ocupada agora.", 502);
    };
    assert.equal((await ler("beto")).status, 502);
    assert.equal((await UsoDiario.findOne({ uid: "beto", recurso: "motorPorFoto" }).lean())?.total ?? 0, 0);

    resposta = async () => RESPOSTA_IA;
    let r = await ler("beto");
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.uso, { limite: 1, usados: 1 });
    r = await ler("beto");
    assert.deepEqual([r.status, r.json.codigo, r.json.limite, r.json.usados], [403, "LIMITE_DIARIO", 1, 1]);

    // Plano gratuito cheio (3 motores): nem lê, porque não daria para salvar.
    await Motor.create([1, 2, 3].map((i) => ({ uid: "caio", marca: `M${i}` })));
    r = await ler("caio");
    assert.deepEqual([r.status, r.json.codigo], [403, "LIMITE_MOTORES"]);
  } finally {
    await AppConfig.updateOne({ key: "settings" }, { $unset: { freeFeatures: 1 } });
    await UsoDiario.deleteMany({});
    await Motor.deleteMany({ uid: "caio" });
  }
});
