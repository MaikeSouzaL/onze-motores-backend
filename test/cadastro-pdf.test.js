/**
 * Cadastro por PDF (09/12/2026): o PDF é lido em segundo plano pela IA falsa e todos os motores dele são cadastrados.
 * Banco próprio (onze-motores-test-pdf).
 */
import './_suporte/ambiente-pdf.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import { buildApp } from '../src/app.js';
import { definirFonteCertificados } from '../src/services/firebaseAuth.service.js';
import { ErroLeituraIA } from '../src/services/leituraIA.service.js';
import { definirChamadaGemini } from '../src/services/leituraVideo.service.js';
import { MAX_BYTES_PDF, esperarLeiturasDePdf, pastaDosPdfs, retomarLeiturasDePdf } from '../src/services/cadastroPorPdf.service.js';
import { INSTRUCAO_PDF, MAX_MOTORES_POR_PDF, chaveDoMotor, motoresDoPdf, observacaoDoPdf, rotuloDoMotor } from '../src/utils/leituraPdf.js';
import User from '../src/models/User.js';
import Motor from '../src/models/Motor.js';
import LeituraPdf from '../src/models/LeituraPdf.js';
import Subscription from '../src/models/Subscription.js';
import AppConfig from '../src/models/AppConfig.js';
import UsoDiario from '../src/models/UsoDiario.js';
import { diaDeHoje } from '../src/constants/recursos.js';
import { criarEmissor } from './_suporte/firebase.js';

const BANCO = 'onze-motores-test-pdf';
let servidor;
let base;
const emissor = criarEmissor();
const fb = (uid) => emissor.emitir({ sub: uid, email: `${uid}@t.com` });

async function api(metodo, caminho, { token, cru, tipo, cabecalhos = {} } = {}) {
  const resp = await fetch(base + caminho, {
    method: metodo,
    headers: { ...(cru !== undefined ? { 'Content-Type': tipo } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cabecalhos },
    body: cru,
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

const PDF = Buffer.from('%PDF-1.4\n% tabela de bobinagem de teste\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n', 'latin1');
const enviar = (uid, cru = PDF, tipo = 'application/pdf', nome = 'Tabela Dancor.pdf') =>
  api('POST', '/api/v2/motores/ler-pdf', { token: fb(uid), cru, tipo, cabecalhos: { 'X-Nome-Arquivo': encodeURIComponent(nome) } });
const verLeitura = (uid, id) => api('GET', `/api/v2/motores/ler-pdf/${id}`, { token: fb(uid) });

const MOTORES = [
  { marca: 'Dancor', modelo: 'MA21810B08', potencia: '1 cv', fase: 'Monofásico', canal: '24', espiras: '42', bitolaFio: '1x22 AWG' },
  { marca: 'Dancor', modelo: 'MA22010B10', potencia: '1,5 cv', fase: 'trifasico', canal: '24', passe: '1-6', campoEstranho: 'x' },
  // O mesmo motor repetido no PDF (outro jeito de escrever o modelo): entra uma vez.
  { marca: 'DANCOR', modelo: 'ma-22010-b10', potencia: '1,5 cv' },
  // Só a marca: não dá para cadastrar.
  { marca: 'Dancor' },
  { marca: 'Dancor', modelo: 'MA22210B11', potencia: '2 cv', observacoes: 'Original em alumínio: 2x21 AWG.' },
];

let pedidos = [];
let respostas = {};
const padrao = () => ({ pdf: async () => '```json\n' + JSON.stringify({ motores: MOTORES, duvidas: ['espiras do MA22210B11'] }) + '\n```' });

before(async () => {
  assert.ok(process.env.MONGODB_URI.endsWith(`/${BANCO}`));
  await mongoose.connect(process.env.MONGODB_URI);
  await mongoose.connection.dropDatabase();
  await mongoose.syncIndexes();
  definirFonteCertificados(emissor.fonte);
  respostas = padrao();
  definirChamadaGemini(async (p) => {
    pedidos.push(p);
    return { texto: await respostas[p.tipo](p), modelo: 'gemini-falso' };
  });
  await User.create(['ana', 'beto', 'caio', 'adm'].map((uid) => ({ uid, email: `${uid}@t.com`, name: uid, ...(uid === 'adm' ? { role: 'admin' } : {}) })));
  await Subscription.create({ uid: 'ana', status: 'active', plan: 'monthly', endDate: new Date('2099-01-01') });
  await AppConfig.create({ key: 'settings', pricing: { monthly: 29.9, annual: 288 }, freeTier: { maxMotors: 3 }, general: { minVersion: '2.0.0' } });
  const app = buildApp();
  servidor = await new Promise((ok) => {
    const s = app.listen(0, '127.0.0.1', () => ok(s));
  });
  base = `http://127.0.0.1:${servidor.address().port}`;
});

after(async () => {
  await esperarLeiturasDePdf();
  definirChamadaGemini();
  await new Promise((ok) => servidor?.close(ok));
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  await fs.rm(process.env.VIDEO_IA_PASTA, { recursive: true, force: true }).catch(() => undefined);
});

test('resposta da IA vira a lista de motores: campos validados, repetidos e motores sem dados ficam de fora', () => {
  const { motores, naoTemMotor, passou } = motoresDoPdf({ motores: MOTORES });
  assert.equal(naoTemMotor, false);
  assert.equal(passou, false);
  assert.deepEqual(
    motores.map((m) => m.modelo),
    ['MA21810B08', 'MA22010B10', 'MA22210B11'],
  );
  assert.equal(motores[0].fase, 'Monofásico');
  assert.equal(motores[1].fase, 'Trifásico');
  assert.equal(motores[1].campoEstranho, undefined);
  assert.equal(motores[2].observacoes, 'Original em alumínio: 2x21 AWG.');

  assert.deepEqual(motoresDoPdf({ naoTemMotor: true }), { motores: [], naoTemMotor: true, passou: false });
  assert.deepEqual(motoresDoPdf(null), { motores: [], naoTemMotor: false, passou: false });
  assert.deepEqual(motoresDoPdf({ motores: 'x' }).motores, []);

  const muitos = Array.from({ length: MAX_MOTORES_POR_PDF + 5 }, (_, i) => ({ marca: 'WEG', modelo: `M${i}` }));
  const r = motoresDoPdf({ motores: muitos });
  assert.equal(r.motores.length, MAX_MOTORES_POR_PDF);
  assert.equal(r.passou, true);

  assert.equal(chaveDoMotor({ marca: 'Dancor', modelo: 'MA-220 10B10' }), chaveDoMotor({ marca: ' DANCOR', modelo: 'ma22010b10' }));
  assert.equal(chaveDoMotor({ marca: 'WEG' }), null);
  assert.equal(rotuloDoMotor({ marca: 'WEG', modelo: 'W22', potencia: '1 cv' }), 'WEG W22 1 cv');
  assert.equal(rotuloDoMotor({}), 'Motor sem nome');
  assert.match(observacaoDoPdf('Tabela.pdf'), /PDF "Tabela\.pdf"/);
  assert.match(INSTRUCAO_PDF, /"bitolaFio"/);
  assert.match(INSTRUCAO_PDF, /TODOS os motores/);
});

test('pedido: não é PDF, grande demais, IA desligada, função paga, limite de motores, sem login', async () => {
  let r = await enviar('ana', Buffer.from('não sou PDF'), 'text/plain');
  assert.deepEqual([r.status, r.json.codigo], [415, 'NAO_E_PDF']);
  r = await enviar('ana', Buffer.from('diz que é PDF, mas não é'), 'application/pdf');
  assert.deepEqual([r.status, r.json.codigo], [415, 'NAO_E_PDF']);
  r = await enviar('ana', Buffer.concat([PDF, Buffer.alloc(MAX_BYTES_PDF)]));
  assert.deepEqual([r.status, r.json.codigo, r.json.limiteBytes], [413, 'ARQUIVO_GRANDE', MAX_BYTES_PDF]);

  process.env.GEMINI_API_KEY = '';
  try {
    r = await enviar('ana');
    assert.deepEqual([r.status, r.json.codigo], [503, 'IA_DESLIGADA']);
  } finally {
    process.env.GEMINI_API_KEY = 'chave-de-teste';
  }

  // Quem não paga: a função começa paga.
  r = await enviar('beto');
  assert.deepEqual([r.status, r.json.codigo, r.json.recurso], [403, 'RECURSO_PAGO', 'motorPorPdf']);

  // Plano gratuito cheio (3 motores): nem lê, porque não daria para cadastrar nada.
  await AppConfig.updateOne({ key: 'settings' }, { $set: { 'freeFeatures.motorPorPdf': { mode: 'livre' } } });
  await Motor.create([1, 2, 3].map((i) => ({ uid: 'caio', marca: `M${i}` })));
  try {
    r = await enviar('caio');
    assert.deepEqual([r.status, r.json.codigo], [403, 'LIMITE_MOTORES']);
  } finally {
    await Motor.deleteMany({ uid: 'caio' });
    await AppConfig.updateOne({ key: 'settings' }, { $unset: { freeFeatures: 1 } });
  }

  assert.equal((await api('POST', '/api/v2/motores/ler-pdf', { cru: PDF, tipo: 'application/pdf' })).status, 401);
  assert.equal(await LeituraPdf.countDocuments({}), 0);
  // Nada ficou na pasta dos PDFs.
  assert.deepEqual(await fs.readdir(pastaDosPdfs()).catch(() => []), []);
  assert.equal(pedidos.length, 0);
});

test('PDF com vários motores: a IA lê o arquivo inteiro e cada motor novo é cadastrado; o que a conta já tem fica como está', async () => {
  pedidos = [];
  const jaTinha = await Motor.create({ uid: 'ana', marca: 'dancor', modelo: 'MA 218 10B08', potencia: '1 cv', observacoes: 'meu' });
  await Motor.create({ uid: 'beto', marca: 'Dancor', modelo: 'MA22010B10' }); // de outra conta: não conta
  const antes = jaTinha.updatedAt.getTime();

  const r = await enviar('ana', PDF, 'application/octet-stream');
  assert.equal(r.status, 202);
  assert.deepEqual([r.json.leitura.estado, r.json.leitura.nomeArquivo, r.json.leitura.tamanho], ['na-fila', 'Tabela Dancor.pdf', PDF.length]);
  assert.equal(JSON.stringify(r.json).includes('arquivoTemp'), false);
  await esperarLeiturasDePdf();

  // A IA recebeu o PDF inteiro, como PDF.
  assert.equal(pedidos.length, 1);
  assert.equal(pedidos[0].tipo, 'pdf');
  assert.equal(pedidos[0].sistema, INSTRUCAO_PDF);
  assert.deepEqual(pedidos[0].partes[0], { inlineData: { mimeType: 'application/pdf', data: PDF.toString('base64') } });

  const l = (await verLeitura('ana', r.json.leitura.id)).json.leitura;
  assert.equal(l.estado, 'pronto');
  assert.equal(l.etapa, 'Pronto');
  assert.deepEqual(
    l.motores.map((m) => [m.rotulo, m.situacao]),
    [
      ['Dancor MA21810B08 1 cv', 'ja-tinha'],
      ['Dancor MA22010B10 1,5 cv', 'cadastrado'],
      ['Dancor MA22210B11 2 cv', 'cadastrado'],
    ],
  );
  assert.deepEqual(l.totais, { cadastrados: 2, jaTinha: 1, semVaga: 0 });
  assert.deepEqual(l.duvidas, ['espiras do MA22210B11']);
  assert.equal(l.motores[0].motorId, String(jaTinha._id));

  // Os motores novos estão na conta, com a nota de onde vieram; o que já existia não mudou.
  const novos = await Motor.find({ uid: 'ana', _id: { $ne: jaTinha._id } })
    .sort({ modelo: 1 })
    .lean();
  assert.deepEqual(
    novos.map((m) => String(m._id)),
    l.motores.filter((m) => m.situacao === 'cadastrado').map((m) => m.motorId),
  );
  assert.deepEqual([novos[0].fase, novos[0].canal, novos[0].passe], ['Trifásico', '24', '1-6']);
  assert.match(novos[0].observacoes, /^Cadastrado a partir do PDF "Tabela Dancor\.pdf"/);
  assert.match(novos[1].observacoes, /^Original em alumínio: 2x21 AWG\.\n\nCadastrado a partir do PDF/);
  const depois = await Motor.findById(jaTinha._id).lean();
  assert.deepEqual([depois.observacoes, depois.updatedAt.getTime()], ['meu', antes]);

  // O PDF foi apagado e a leitura não guarda o caminho dele.
  assert.deepEqual(await fs.readdir(pastaDosPdfs()), []);
  assert.equal((await LeituraPdf.findById(l.id).lean()).arquivoTemp, undefined);

  // A lista das leituras da conta; outra conta não vê; o admin vê.
  const lista = (await api('GET', '/api/v2/motores/ler-pdf', { token: fb('ana') })).json.leituras;
  assert.deepEqual(
    lista.map((x) => x.id),
    [l.id],
  );
  assert.equal((await verLeitura('beto', l.id)).status, 404);
  assert.equal((await verLeitura('adm', l.id)).status, 200);
  assert.equal((await verLeitura('ana', 'x')).status, 404);

  // O mesmo PDF de novo: a conta já tem todos, nada é cadastrado duas vezes.
  const r2 = await enviar('ana');
  await esperarLeiturasDePdf();
  const l2 = (await verLeitura('ana', r2.json.leitura.id)).json.leitura;
  assert.deepEqual(l2.totais, { cadastrados: 0, jaTinha: 3, semVaga: 0 });
  assert.equal(await Motor.countDocuments({ uid: 'ana' }), 3);
  await Motor.deleteMany({});
  await LeituraPdf.deleteMany({});
});

test('plano gratuito: cadastra até o limite de motores e conta um acesso; sem nada novo, o acesso volta; a IA que falha também devolve', async () => {
  await AppConfig.updateOne({ key: 'settings' }, { $set: { 'freeFeatures.motorPorPdf': { mode: 'limite', perDay: 1 } } });
  await UsoDiario.createIndexes();
  const usados = async () => (await UsoDiario.findOne({ uid: 'caio', recurso: 'motorPorPdf' }).lean())?.total ?? 0;
  try {
    // A IA falhou: erro e o acesso volta.
    respostas.pdf = async () => {
      throw new ErroLeituraIA('ia-falhou', 'Estamos analisando muitos vídeos agora.', 502, { ocupado: true });
    };
    let r = await enviar('caio');
    assert.equal(r.status, 202);
    await esperarLeiturasDePdf();
    let l = (await verLeitura('caio', r.json.leitura.id)).json.leitura;
    assert.deepEqual([l.estado, l.erro.codigo], ['erro', 'IA_FALHOU']);
    // A mensagem fala de arquivo, não de vídeo.
    assert.doesNotMatch(l.erro.mensagem, /vídeo/);
    assert.equal(await usados(), 0);

    // O PDF não tem motor: erro e o acesso volta.
    respostas.pdf = async () => JSON.stringify({ naoTemMotor: true });
    r = await enviar('caio');
    await esperarLeiturasDePdf();
    l = (await verLeitura('caio', r.json.leitura.id)).json.leitura;
    assert.deepEqual([l.estado, l.erro.codigo, l.erro.mensagem], ['erro', 'SEM_MOTOR', 'Não encontramos dados de motor neste PDF.']);
    assert.equal(await usados(), 0);

    // A conta já tem o único motor do PDF: pronto, nada novo, e o acesso volta.
    await Motor.create({ uid: 'caio', marca: 'Dancor', modelo: 'MA21810B08' });
    respostas.pdf = async () => JSON.stringify({ motores: [MOTORES[0]] });
    r = await enviar('caio');
    await esperarLeiturasDePdf();
    l = (await verLeitura('caio', r.json.leitura.id)).json.leitura;
    assert.deepEqual([l.estado, l.totais], ['pronto', { cadastrados: 0, jaTinha: 1, semVaga: 0 }]);
    assert.equal(await usados(), 0);

    // Três motores novos e vaga para dois (o plano gratuito guarda 3): o último fica sem vaga; o acesso conta.
    respostas = padrao();
    respostas.pdf = async () => JSON.stringify({ motores: [MOTORES[1], MOTORES[4], { marca: 'WEG', modelo: 'W22', potencia: '1 cv' }] });
    r = await enviar('caio');
    await esperarLeiturasDePdf();
    l = (await verLeitura('caio', r.json.leitura.id)).json.leitura;
    assert.deepEqual(
      l.motores.map((m) => [m.rotulo, m.situacao]),
      [
        ['Dancor MA22010B10 1,5 cv', 'cadastrado'],
        ['Dancor MA22210B11 2 cv', 'cadastrado'],
        ['WEG W22 1 cv', 'sem-vaga'],
      ],
    );
    assert.equal(l.motores[2].motorId, undefined);
    assert.equal(await Motor.countDocuments({ uid: 'caio' }), 3);
    assert.equal(await usados(), 1);

    // A conta encheu: o próximo PDF nem é lido.
    r = await enviar('caio');
    assert.deepEqual([r.status, r.json.codigo], [403, 'LIMITE_MOTORES']);
    await Motor.deleteMany({ uid: 'caio' });
    r = await enviar('caio');
    assert.deepEqual([r.status, r.json.codigo, r.json.limite], [403, 'LIMITE_DIARIO', 1]);
  } finally {
    respostas = padrao();
    await AppConfig.updateOne({ key: 'settings' }, { $unset: { freeFeatures: 1 } });
    await UsoDiario.deleteMany({});
    await Motor.deleteMany({});
    await LeituraPdf.deleteMany({});
  }
});

test('no máximo 2 PDFs ao mesmo tempo por conta', async () => {
  await LeituraPdf.create([1, 2].map((i) => ({ uid: 'ana', estado: i === 1 ? 'lendo' : 'na-fila', nomeArquivo: `p${i}.pdf` })));
  try {
    const r = await enviar('ana');
    assert.deepEqual([r.status, r.json.codigo], [429, 'MUITAS_LEITURAS']);
  } finally {
    await LeituraPdf.deleteMany({});
  }
});

test('servidor reiniciou: o que estava na fila volta; o que estava no meio vira erro e devolve o acesso do dia', async () => {
  const dia = diaDeHoje();
  await UsoDiario.create({ uid: 'beto', dia, recurso: 'motorPorPdf', total: 1 });
  await fs.mkdir(pastaDosPdfs(), { recursive: true });
  const arquivo = path.join(pastaDosPdfs(), 'na-fila.pdf');
  await fs.writeFile(arquivo, PDF);
  const naFila = await LeituraPdf.create({ uid: 'ana', nomeArquivo: 'a.pdf', arquivoTemp: arquivo });
  const noMeio = await LeituraPdf.create({ uid: 'beto', nomeArquivo: 'b.pdf', estado: 'lendo', diaDoUso: dia, arquivoTemp: path.join(pastaDosPdfs(), 'sumiu.pdf') });
  const semArquivo = await LeituraPdf.create({ uid: 'beto', nomeArquivo: 'c.pdf', arquivoTemp: path.join(pastaDosPdfs(), 'tambem-sumiu.pdf') });

  await retomarLeiturasDePdf();
  await esperarLeiturasDePdf();

  const fila = await LeituraPdf.findById(naFila._id).lean();
  assert.deepEqual([fila.estado, fila.motores.length, fila.arquivoTemp], ['pronto', 3, undefined]);
  const meio = await LeituraPdf.findById(noMeio._id).lean();
  assert.deepEqual([meio.estado, meio.erro.codigo, meio.diaDoUso, meio.arquivoTemp], ['erro', 'SERVIDOR_REINICIOU', undefined, undefined]);
  assert.equal((await UsoDiario.findOne({ uid: 'beto', recurso: 'motorPorPdf' }).lean()).total, 0);
  assert.equal((await LeituraPdf.findById(semArquivo._id).lean()).erro.codigo, 'SERVIDOR_REINICIOU');
  await fs.access(arquivo).then(
    () => assert.fail('o PDF da fila devia ter sido apagado'),
    () => undefined,
  );
  await UsoDiario.deleteMany({});
  await Motor.deleteMany({});
});
