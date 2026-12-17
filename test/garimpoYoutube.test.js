/**
 * Garimpo de motores no YouTube, de ponta a ponta no banco de teste: a conversão do motor lido em ficha do acervo,
 * a busca (só pela API oficial, falsa aqui), a leitura pela IA (falsa), a fila "conferir", aprovar e recusar no
 * painel, a ficha nova no pacote do app com o link do vídeo e os limites (cota do YouTube, IA no limite).
 */
import './_suporte/ambiente-garimpo.js';
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { buildApp } from '../src/app.js';
import AcervoMotor from '../src/models/AcervoMotor.js';
import AjusteGarimpo from '../src/models/AjusteGarimpo.js';
import BuscaGarimpo from '../src/models/BuscaGarimpo.js';
import User from '../src/models/User.js';
import VideoGarimpo from '../src/models/VideoGarimpo.js';
import { versaoAtual } from '../src/controllers/v2/acervo.js';
import { definirFonteCertificados } from '../src/services/firebaseAuth.service.js';
import { ErroLeituraIA } from '../src/services/leituraIA.service.js';
import { definirChamadaGemini } from '../src/services/leituraVideo.service.js';
import {
  ErroYoutube,
  aprovarVideo,
  carregarAjustes,
  definirApiYoutube,
  dentroDaJanela,
  diaEHora,
  estadoDoGarimpo,
  lerProximoVideo,
  passoDoGarimpo,
  procurarVideos,
  recusarVideo,
  zerarEstadoDoGarimpo,
} from '../src/services/garimpoYoutube.service.js';
import { docParaItemAcervo, gerarChaves, registroParaDoc } from '../src/utils/acervoNormalizacao.js';
import { semearAcervo } from '../src/utils/acervoSeed.js';
import {
  chaveDoVideo,
  fichaDoVideo,
  fiosDoTexto,
  listaDeConsultas,
  listaDeEnviosDoCanal,
  mesmaFicha,
  motivoDeFora,
  notaDoVideo,
  passosDoTexto,
  resumoDaFicha,
  segundosDaDuracao,
  videoDaApi,
} from '../src/utils/garimpoYoutube.js';
import { criarEmissor } from './_suporte/firebase.js';

const BANCO = 'onze-motores-test-garimpo';
const emissor = criarEmissor();
const fb = (uid) => emissor.emitir({ sub: uid, email: `${uid}@t.com` });
let servidor;
let base;

async function api(metodo, caminho, { token, corpo } = {}) {
  const resp = await fetch(base + caminho, {
    method: metodo,
    headers: { ...(corpo !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
  });
  return { status: resp.status, json: await resp.json().catch(() => null) };
}

/* ---------- YouTube falso ---------- */

const CANAL_BOM = 'UCaaaaaaaaaaaaaaaaaaaaaa';
const VIDEOS = {
  vid00000001: { titulo: 'Rebobinagem motor WEG 1,5 cv trifásico dados de bobinagem', descricao: 'espiras, passo e fio', duracao: 'PT12M3S', canal: 'Oficina do Zé', canalId: CANAL_BOM },
  vid00000002: { titulo: 'Rebobinagem motor 1/2 cv monofásico espiras', descricao: 'bobinagem completa, fio 22', duracao: 'PT8M', canal: 'Bobinador SP', canalId: 'UCbbbbbbbbbbbbbbbbbbbbbb' },
  vid00000003: { titulo: 'Rebobinagem motor bomba dados', descricao: 'passo e espiras do motor', duracao: 'PT6M', canal: 'Canal X', canalId: 'UCcccccccccccccccccccccc' },
  vid00000004: { titulo: 'Gerador de energia livre com motor', descricao: 'energia livre infinita', duracao: 'PT5M', canal: 'Mistérios', canalId: 'UCdddddddddddddddddddddd' },
  vid00000005: { titulo: 'Rebobinagem motor espiras passo fio', descricao: 'dados', duracao: 'PT1H30M', canal: 'Longo', canalId: 'UCeeeeeeeeeeeeeeeeeeeeee' },
  vid00000006: { titulo: 'Rebobinagem do motor 2 cv dados de bobinagem espiras', descricao: 'passo e fio', duracao: 'PT9M', canal: 'Oficina do Zé', canalId: CANAL_BOM },
};
let pedidosYoutube = [];
let falhaYoutube = null;
let resultadoDaBusca = ['vid00000001', 'vid00000002', 'vid00000003', 'vid00000004', 'vid00000005'];

async function youtubeFalso(caminho, p) {
  pedidosYoutube.push({ caminho, ...p });
  if (falhaYoutube) throw falhaYoutube;
  if (caminho === 'search') return { items: resultadoDaBusca.map((id) => ({ id: { kind: 'youtube#video', videoId: id } })) };
  if (caminho === 'playlistItems') return { items: ['vid00000001', 'vid00000006'].map((id) => ({ contentDetails: { videoId: id } })) };
  if (caminho === 'videos') {
    return {
      items: p.id
        .split(',')
        .filter((id) => VIDEOS[id])
        .map((id) => ({
          id,
          snippet: {
            title: VIDEOS[id].titulo,
            description: VIDEOS[id].descricao,
            channelTitle: VIDEOS[id].canal,
            channelId: VIDEOS[id].canalId,
            publishedAt: '2025-03-01T10:00:00Z',
            liveBroadcastContent: 'none',
          },
          contentDetails: { duration: VIDEOS[id].duracao },
          status: { privacyStatus: 'public', uploadStatus: 'processed' },
        })),
    };
  }
  throw new Error(`caminho inesperado: ${caminho}`);
}

/* ---------- IA falsa ---------- */

const LEITURAS = {
  vid00000001: {
    titulo: 'WEG 1,5 cv',
    motor: {
      marca: 'WEG',
      potencia: '1,5 cv',
      fase: 'trifasico',
      rotacao: '1720',
      voltagem: '220/380 V',
      canal: 36,
      pacote: '90 mm',
      diametro: '85 mm',
      passe: '1:8 1:10 1:12',
      espiras: '42',
      bitolaFio: '2x21 AWG',
      ligacao: 'Triângulo',
    },
    duvidas: ['pacote'],
  },
  vid00000002: {
    titulo: 'Monofásico 1/2 cv',
    motor: { marca: 'Arno', potencia: '1/2 cv', fase: 'monofasico', canal: 24, passe: '1:3 1:5 1:7', espiras: '30 40 50', bitolaFio: '22' },
  },
  // Só a placa: sem espiras, sem fio e sem passo
  vid00000003: { titulo: 'Bomba', motor: { marca: 'Dancor', potencia: '1 cv', fase: 'monofasico', voltagem: '220 V' } },
  vid00000006: { titulo: 'WEG 2 cv', motor: { marca: 'WEG', potencia: '2 cv', fase: 'trifasico', canal: 36, passe: '1:8 1:10', espiras: '35', bitolaFio: '2x20' } },
};
let pedidosIA = [];
let falhaIA = null;

before(async () => {
  assert.ok(process.env.MONGODB_URI.endsWith(`/${BANCO}`));
  await mongoose.connect(process.env.MONGODB_URI);
  await mongoose.connection.dropDatabase();
  await mongoose.syncIndexes();
  // Estes testes são da busca geral pelas palavras: desliga o "só os canais da lista" (padrão desde 17/12)
  await AjusteGarimpo.create({ _id: 'garimpo', soCanais: false });
  await carregarAjustes();
  definirFonteCertificados(emissor.fonte);
  definirApiYoutube(youtubeFalso);
  definirChamadaGemini(async (p) => {
    pedidosIA.push(p);
    if (falhaIA) throw falhaIA;
    const url = p.partes?.[0]?.fileData?.fileUri ?? '';
    const id = url.split('v=')[1];
    return { texto: JSON.stringify(LEITURAS[id] ?? { naoEMotor: true }), modelo: 'gemini-falso' };
  });
  await User.create([
    { uid: 'adm', email: 'adm@t.com', name: 'adm', role: 'admin' },
    { uid: 'ana', email: 'ana@t.com', name: 'ana' },
  ]);
  const app = buildApp();
  servidor = await new Promise((ok) => {
    const s = app.listen(0, '127.0.0.1', () => ok(s));
  });
  base = `http://127.0.0.1:${servidor.address().port}`;
});

after(async () => {
  await new Promise((ok) => servidor.close(ok));
  definirApiYoutube();
  definirChamadaGemini();
  definirFonteCertificados();
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

beforeEach(() => {
  pedidosYoutube = [];
  pedidosIA = [];
  falhaYoutube = null;
  falhaIA = null;
});

/* ---------- partes sem rede ---------- */

test('motor trifásico lido do vídeo vira ficha do acervo com espiras, passos, fios e o crédito do canal', () => {
  const { ficha, falta } = fichaDoVideo({ motor: LEITURAS.vid00000001.motor, video: { titulo: 'Rebobinagem WEG', canal: 'Oficina do Zé' } });
  assert.deepEqual(falta, []);
  assert.equal(ficha.m, 'WEG');
  assert.equal(ficha.t, 't');
  assert.equal(ficha.cv, 1.5);
  assert.equal(ficha.p, 4); // pela rotação
  assert.equal(ficha.z, 36);
  assert.equal(ficha.l, 90);
  assert.equal(ficha.di, 85);
  assert.equal(ficha.v, '220/380');
  assert.equal(ficha.cf, 't');
  assert.equal(ficha.arq, 'YouTube · Oficina do Zé');
  // O canal fica só no banco (arq); a ficha do app não cita o garimpo nem o canal (pedido do dono, 17/12)
  assert.deepEqual(ficha.av, ['Dados tirados do vídeo deste motor. Confira no motor antes de rebobinar.']);
  assert.deepEqual(ficha.e, [{ n: 'trif', es: [42], ps: [8, 10, 12], f: [[2, 21]], lg: 'triângulo' }]);
  assert.equal(resumoDaFicha(ficha), 'WEG · trifásico · 1,5 cv · 4 polos · 36 ranhuras · 42 espiras · 2 × AWG 21 · 1:8, 1:10, 1:12');
});

test('motor monofásico com o bloco da bobinagem traz o auxiliar, o capacitor e o fio em mm', () => {
  const motor = {
    marca: 'Arno',
    potencia: '1/2 cv',
    bobinagem: {
      fases: 1,
      polos: 4,
      ranhuras: 24,
      passos: [3, 5, 7],
      espiras: [30, 40, 50],
      fios: [{ quantidade: 1, awg: 22 }],
      auxiliar: { passos: [4, 6], espiras: [40, 50], fios: [{ quantidade: 1, mm: 0.45 }], capacitor: '200 µF' },
    },
  };
  const { ficha, falta } = fichaDoVideo({ motor, video: { canal: 'C' } });
  assert.deepEqual(falta, []);
  assert.equal(ficha.t, 'm');
  assert.equal(ficha.cv, 0.5);
  assert.equal(ficha.cap, '200 µF');
  assert.deepEqual(ficha.e[1], { n: 'auxi', es: [40, 50], ps: [4, 6], f: [[1, 25, 0.45]] });
});

test('ligação do bloco da bobinagem vira o texto das fichas (estrela, ramos e pontas)', () => {
  const motor = { potencia: '5 cv', bobinagem: { fases: 3, polos: 4, ranhuras: 36, passos: [8, 10], espiras: [20], fios: [{ quantidade: 3, awg: 19 }], ligacao: 'lig=Y;ramos=2;pontas=12;al=1' } };
  const { ficha } = fichaDoVideo({ motor });
  assert.equal(ficha.e[0].lg, 'estrela, 2 ramos, 12 pontas');
  assert.deepEqual(ficha.e[0].f, [[3, 19, 0.912, 1]]); // fio de alumínio
});

test('só dados de rebobinagem: sem espiras, fio, passo ou ranhuras e núcleo, o vídeo não vira ficha (diz o que falta)', () => {
  assert.deepEqual(fichaDoVideo({ motor: { marca: 'X', potencia: '1 cv' } }).falta, ['espiras', 'fio', 'passo ou ranhuras', 'ranhuras ou polos']);
  assert.deepEqual(fichaDoVideo({ motor: { potencia: '1 cv', espiras: '40', canal: 24 } }).falta, ['fio']);
  // Espiras e passo sem o fio não bastam para rebobinar
  assert.deepEqual(fichaDoVideo({ motor: { potencia: '1 cv', fase: 'trifasico', rotacao: '1720', espiras: '40', passe: '1:8 1:10' } }).falta, ['fio']);
  // Espiras, fio e polos, sem passo nem ranhuras: falta saber onde a bobina entra
  assert.deepEqual(fichaDoVideo({ motor: { potencia: '1 cv', fase: 'trifasico', rotacao: '1720', espiras: '40', bitolaFio: '20' } }).falta, ['passo ou ranhuras']);
  assert.deepEqual(fichaDoVideo({ motor: { potencia: '1 cv', espiras: '40', bitolaFio: '20', canal: 24 } }).falta, []);
});

test('fios e passos escritos de vários jeitos', () => {
  assert.deepEqual(fiosDoTexto('3 fios 20'), [[3, 20]]);
  assert.deepEqual(fiosDoTexto('1x0,80 mm'), [[1, 20, 0.8]]);
  assert.deepEqual(fiosDoTexto('19+20'), [
    [1, 19],
    [1, 20],
  ]);
  assert.deepEqual(fiosDoTexto('2 x 21 alumínio'), [[2, 21, 0.723, 1]]);
  assert.deepEqual(fiosDoTexto('fio grosso'), []);
  assert.deepEqual(passosDoTexto('1-8-10-12'), [8, 10, 12]);
  assert.deepEqual(passosDoTexto('1:8 1:10'), [8, 10]);
  assert.deepEqual(passosDoTexto('8, 10, 12'), [8, 10, 12]);
});

test('duração, nota e motivo de ficar de fora', () => {
  assert.equal(segundosDaDuracao('PT12M3S'), 723);
  assert.equal(segundosDaDuracao('PT1H2M'), 3720);
  assert.equal(segundosDaDuracao('xyz'), 0);
  assert.ok(notaDoVideo({ titulo: 'Rebobinagem motor 1 cv dados', descricao: 'espiras e passo' }) >= 3);
  assert.ok(notaDoVideo({ titulo: 'Gerador de energia livre', descricao: 'rebobinagem' }) < 3);
  const base = { publico: true, aoVivo: false, duracaoSeg: 600, titulo: 'Rebobinagem motor espiras passo', descricao: 'dados' };
  assert.equal(motivoDeFora(base), null);
  assert.equal(motivoDeFora({ ...base, publico: false }), 'não é público');
  assert.equal(motivoDeFora({ ...base, aoVivo: true }), 'transmissão ao vivo');
  assert.equal(motivoDeFora({ ...base, duracaoSeg: 10 }), 'curto demais');
  assert.equal(motivoDeFora({ ...base, duracaoSeg: 3600 }), 'mais de 25 minutos');
  assert.equal(motivoDeFora({ ...base, titulo: 'Meu gato', descricao: '' }), 'não parece de rebobinagem');
  const v = videoDaApi({ id: 'abc', snippet: { title: 'T', channelTitle: 'C', liveBroadcastContent: 'live' }, contentDetails: { duration: 'PT1M' }, status: { privacyStatus: 'unlisted' } });
  assert.equal(v.publico, false);
  assert.equal(v.aoVivo, true);
});

test('a chave da ficha tem o formato do acervo e é sempre a mesma para o vídeo', () => {
  assert.match(chaveDoVideo('vid00000001'), /^a_[0-9a-f]{16}$/);
  assert.equal(chaveDoVideo('vid00000001'), chaveDoVideo('vid00000001'));
  assert.notEqual(chaveDoVideo('vid00000001'), chaveDoVideo('vid00000002'));
  assert.equal(listaDeEnviosDoCanal(CANAL_BOM), 'UUaaaaaaaaaaaaaaaaaaaaaa');
  assert.equal(listaDeEnviosDoCanal('qualquer'), null);
  const consultas = listaDeConsultas();
  assert.ok(consultas.length > 40);
  assert.equal(new Set(consultas).size, consultas.length);
});

test('mesma ficha: mesmo tipo, ranhuras, polos e espiras', () => {
  const ficha = { t: 't', z: 36, p: 4, cv: 1.5, e: [{ es: [42] }] };
  const doc = { fase: 3, ranhuras: 36, polos: 4, potenciaCv: 1.5, enrolamentos: [{ es: [42] }] };
  assert.equal(mesmaFicha(ficha, doc), true);
  assert.equal(mesmaFicha(ficha, { ...doc, enrolamentos: [{ es: [43] }] }), false);
  assert.equal(mesmaFicha(ficha, { ...doc, potenciaCv: 2 }), false);
  assert.equal(mesmaFicha(ficha, { ...doc, fase: 1 }), false);
  // O caso de 16/12: Eberle 2 cv 15/30/35, pacote 65×100, não é o Voges 2 cv 15, pacote 130×100
  const eberle = { m: 'Eberle', t: 'm', z: 32, p: 4, cv: 2, l: 65, di: 100, e: [{ es: [15, 30, 35], ps: [4, 6, 8] }] };
  const voges = { marca: 'Voges', fase: 1, ranhuras: 32, polos: 4, potenciaCv: 2, comprimento: 130, diametroInterno: 100, enrolamentos: [{ es: [15] }, { es: [8] }] };
  assert.equal(mesmaFicha(eberle, voges), false);
  const outraEberle = { marca: 'EBERLE', fase: 1, ranhuras: 32, polos: 4, potenciaCv: 2, comprimento: 66, diametroInterno: 100, enrolamentos: [{ es: [15, 30, 35], ps: [4, 6, 8] }] };
  assert.equal(mesmaFicha(eberle, outraEberle), true);
  assert.equal(mesmaFicha(eberle, { ...outraEberle, marca: 'Voges' }), false, 'marca diferente');
  assert.equal(mesmaFicha(eberle, { ...outraEberle, comprimento: 130 }), false, 'pacote diferente');
  assert.equal(mesmaFicha(eberle, { ...outraEberle, enrolamentos: [{ es: [15, 30, 35], ps: [4, 6, 9] }] }), false, 'passo diferente');
  assert.equal(mesmaFicha(eberle, { ...outraEberle, marca: undefined, comprimento: undefined }), true, 'o que falta não separa');
});

test('janela da madrugada no horário de Brasília', () => {
  assert.equal(dentroDaJanela(new Date('2026-12-16T05:00:00Z')), true); // 2h em Brasília
  assert.equal(dentroDaJanela(new Date('2026-12-16T08:10:00Z')), false); // 5h10: a cota do Gemini já virou
  assert.equal(dentroDaJanela(new Date('2026-12-16T15:00:00Z')), false); // meio-dia
  assert.equal(diaEHora(new Date('2026-12-16T02:00:00Z')).dia, '2026-12-15'); // 23h do dia 15 em Brasília
});

/* ---------- de ponta a ponta ---------- */

test('procurar: guarda os vídeos, separa os que servem e nunca pede o mesmo vídeo duas vezes', async () => {
  const b = await procurarVideos();
  assert.equal(b.tipo, 'busca');
  assert.equal(b.consulta, listaDeConsultas()[0]);
  assert.equal(b.achados, 5);
  assert.equal(b.servem, 3);
  const busca = pedidosYoutube.find((p) => p.caminho === 'search');
  assert.equal(busca.type, 'video');
  assert.equal(busca.regionCode, 'BR');
  const fora = await VideoGarimpo.find({ situacao: 'fora' }).sort({ videoId: 1 }).lean();
  assert.deepEqual(
    fora.map((v) => [v.videoId, v.motivo]),
    [
      ['vid00000004', 'não parece de rebobinagem'],
      ['vid00000005', 'mais de 25 minutos'],
    ],
  );
  assert.equal(await VideoGarimpo.countDocuments({ situacao: 'achado' }), 3);

  // A segunda busca acha os mesmos: não pede os detalhes de novo e passa para a próxima palavra do rodízio
  pedidosYoutube = [];
  const b2 = await procurarVideos();
  assert.equal(b2.consulta, listaDeConsultas()[1]);
  assert.equal(b2.novos, 0);
  assert.equal(
    pedidosYoutube.some((p) => p.caminho === 'videos'),
    false,
  );
  assert.equal(await BuscaGarimpo.countDocuments({ tipo: 'busca' }), 2);
});

test('ler: a IA assiste pelo link e o melhor vídeo vira ficha para conferir', async () => {
  const v = await lerProximoVideo();
  assert.equal(pedidosIA.length, 1);
  assert.equal(pedidosIA[0].tipo, 'link');
  assert.match(pedidosIA[0].partes[0].fileData.fileUri, /^https:\/\/www\.youtube\.com\/watch\?v=vid0000000[12]$/);
  assert.equal(v.situacao, 'pendente');
  assert.ok(v.ficha.e[0].es.length);
  assert.ok(v.resumo.includes('espiras'));
  assert.equal(v.modeloIA, 'gemini-falso');
  assert.equal(v.lidoDia, diaEHora().dia);
});

test('ler: vídeo só com a placa fica "sem dados" e não vai para a fila', async () => {
  // Lê os dois que faltam (o outro bom e o da bomba)
  await lerProximoVideo();
  await lerProximoVideo();
  const semDados = await VideoGarimpo.findOne({ videoId: 'vid00000003' }).lean();
  assert.equal(semDados.situacao, 'sem-dados');
  assert.match(semDados.motivo, /falta espiras/);
  assert.equal(await VideoGarimpo.countDocuments({ situacao: 'pendente' }), 2);
  assert.equal(await lerProximoVideo(), null); // fila vazia
});

test('ler: IA no limite devolve o vídeo à fila e o garimpo não lê mais hoje', async () => {
  await VideoGarimpo.create({ videoId: 'vidlimite01', titulo: 'Rebobinagem motor', situacao: 'achado', nota: 9, duracaoSeg: 300 });
  falhaIA = new ErroLeituraIA('ia-falhou', 'limite', 502, { trocar: true, outroModelo: true, ocupado: true });
  await assert.rejects(lerProximoVideo(), ErroLeituraIA);
  const v = await VideoGarimpo.findOne({ videoId: 'vidlimite01' }).lean();
  assert.equal(v.situacao, 'achado');
  assert.equal(v.lidoDia, undefined);
  const e = await estadoDoGarimpo();
  assert.ok(e.iaPausadaAte);
  // Com a IA pausada, o passo não lê: procura mais vídeos (a fila não está cheia)
  falhaIA = null;
  pedidosIA = [];
  const feito = await passoDoGarimpo();
  assert.match(feito, /^procurou/);
  assert.equal(pedidosIA.length, 0);
  zerarEstadoDoGarimpo();
  await VideoGarimpo.deleteOne({ videoId: 'vidlimite01' });
});

test('painel: só o admin vê o garimpo e a fila', async () => {
  assert.equal((await api('GET', '/api/v2/admin/garimpo')).status, 401);
  assert.equal((await api('GET', '/api/v2/admin/garimpo', { token: fb('ana') })).status, 403);
  const r = await api('GET', '/api/v2/admin/garimpo', { token: fb('adm') });
  assert.equal(r.status, 200);
  assert.equal(r.json.data.ligado, true);
  assert.equal(r.json.data.porSituacao.pendente, 2);
  assert.equal(r.json.data.hoje.limiteVideos, 6);
  const lista = await api('GET', '/api/v2/admin/garimpo/videos?situacao=pendente', { token: fb('adm') });
  assert.equal(lista.status, 200);
  assert.equal(lista.json.total, 2);
  assert.ok(lista.json.data[0].resumo);
  assert.equal(lista.json.data[0].descricao, undefined);
  assert.equal((await api('POST', `/api/v2/admin/garimpo/videos/${lista.json.data[0]._id}/aprovar`, { token: fb('ana') })).status, 403);
  assert.equal((await api('POST', '/api/v2/admin/garimpo/videos/nao-e-id/aprovar', { token: fb('adm') })).status, 400);
  assert.equal((await api('POST', `/api/v2/admin/garimpo/videos/${new mongoose.Types.ObjectId()}/aprovar`, { token: fb('adm') })).status, 404);
});

test('aprovar: a ficha entra no acervo com o link do vídeo, o pacote do app muda e aprovar de novo não duplica', async () => {
  const antes = await versaoAtual();
  const v = await VideoGarimpo.findOne({ videoId: 'vid00000001' }).lean();
  const r = await api('POST', `/api/v2/admin/garimpo/videos/${v._id}/aprovar`, { token: fb('adm') });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const chave = chaveDoVideo('vid00000001');
  assert.equal(r.json.data.acervoChave, chave);
  assert.equal(r.json.data.decididoPor, 'adm');
  const doc = await AcervoMotor.findOne({ chave }).lean();
  assert.equal(doc.origem, 'youtube');
  assert.equal(doc.video, 'https://www.youtube.com/watch?v=vid00000001');
  assert.equal(doc.marca, 'WEG');
  assert.equal(doc.ranhuras, 36);
  assert.equal(doc.confiabilidade, 't');
  assert.ok(doc.busca.includes('weg'));
  const item = docParaItemAcervo(doc);
  assert.equal(item.id, chave);
  assert.equal(item.video, 'https://www.youtube.com/watch?v=vid00000001');
  const depois = await versaoAtual();
  assert.notEqual(depois.versao, antes.versao);
  assert.equal(depois.total, antes.total + 1);

  const de_novo = await api('POST', `/api/v2/admin/garimpo/videos/${v._id}/aprovar`, { token: fb('adm') });
  assert.equal(de_novo.status, 409);
  assert.equal(await AcervoMotor.countDocuments({ chave }), 1);

  // A ficha nova sai no pacote do app e pela página da ficha
  const pacote = await api('GET', '/api/v2/acervo/pacote', { token: fb('ana') });
  assert.equal(pacote.status, 200);
  const noPacote = pacote.json.motores.find((i) => i.id === chave);
  assert.ok(noPacote, 'a ficha do vídeo está no pacote');
  assert.equal(noPacote.video, 'https://www.youtube.com/watch?v=vid00000001');
});

test('recusar: guarda o motivo e não cria ficha', async () => {
  const v = await VideoGarimpo.findOne({ videoId: 'vid00000002' }).lean();
  const r = await api('POST', `/api/v2/admin/garimpo/videos/${v._id}/recusar`, { token: fb('adm'), corpo: { motivo: 'dados de outro motor' } });
  assert.equal(r.status, 200);
  assert.equal(r.json.data.situacao, 'recusado');
  assert.equal(r.json.data.motivoRecusa, 'dados de outro motor');
  assert.equal(await AcervoMotor.countDocuments({ chave: chaveDoVideo('vid00000002') }), 0);
  await assert.rejects(recusarVideo(String(v._id), 'adm', 'x'), /já foi conferido/);
});

test('canal que deu ficha aprovada é revisitado pela lista de envios (1 unidade, não 100)', async () => {
  const b = await procurarVideos();
  assert.equal(b.tipo, 'canal');
  assert.equal(b.canalId, CANAL_BOM);
  const pedido = pedidosYoutube.find((p) => p.caminho === 'playlistItems');
  assert.equal(pedido.playlistId, 'UUaaaaaaaaaaaaaaaaaaaaaa');
  assert.equal(b.novos, 1); // o 1 já era conhecido; o 6 é novo
  assert.equal((await VideoGarimpo.findOne({ videoId: 'vid00000006' }).lean()).situacao, 'achado');
  // Revisitado há pouco: a próxima volta ao rodízio das palavras
  pedidosYoutube = [];
  const b2 = await procurarVideos();
  assert.equal(b2.tipo, 'busca');
});

test('motor que já está no acervo fica repetido e não vai para a conferência (pedido do dono, 16/12)', async () => {
  // A ficha aprovada do vid1 é trifásica, 36 ranhuras, 4 polos, 42 espiras. Um vídeo novo com a mesma
  await VideoGarimpo.create({ videoId: 'vidparecido', titulo: 'Rebobinagem WEG de novo', situacao: 'achado', nota: 20, duracaoSeg: 300 });
  LEITURAS.vidparecido = LEITURAS.vid00000001;
  const v = await lerProximoVideo();
  assert.equal(v.videoId, 'vidparecido');
  assert.equal(v.situacao, 'repetido');
  assert.equal(v.motivo, 'esta ficha já está no acervo');
  assert.deepEqual(v.parecidoCom, [chaveDoVideo('vid00000001')]);
  assert.equal(await AcervoMotor.countDocuments({ chave: chaveDoVideo('vidparecido') }), 0);
});

test('cota do YouTube acabou: o garimpo para de procurar hoje e o painel mostra', async () => {
  falhaYoutube = new ErroYoutube('cota', 'Acabou a cota grátis do YouTube por hoje.');
  await VideoGarimpo.updateMany({ situacao: 'achado' }, { $set: { situacao: 'fora', motivo: 'teste' } });
  const feito = await passoDoGarimpo();
  assert.match(feito, /^erro: Acabou a cota/);
  const e = await estadoDoGarimpo();
  assert.equal(e.cotaYoutubeAcabouHoje, true);
  falhaYoutube = null;
  pedidosYoutube = [];
  assert.match(await passoDoGarimpo(), /nada a fazer/);
  assert.equal(pedidosYoutube.length, 0);
  zerarEstadoDoGarimpo();
});

test('limite de leituras do dia: com 6 vídeos lidos hoje, o passo não chama a IA', async () => {
  const { dia } = diaEHora();
  const lidosHoje = await VideoGarimpo.countDocuments({ lidoDia: dia });
  await VideoGarimpo.insertMany(
    Array.from({ length: Math.max(0, 6 - lidosHoje) }, (_, i) => ({ videoId: `vidlido${i}`, situacao: 'sem-dados', lidoDia: dia })).concat([
      { videoId: 'videsperando', titulo: 'Rebobinagem', situacao: 'achado', nota: 5, duracaoSeg: 300 },
    ]),
  );
  await passoDoGarimpo();
  assert.equal(pedidosIA.length, 0);
  assert.equal((await VideoGarimpo.findOne({ videoId: 'videsperando' }).lean()).situacao, 'achado');
});

test('sem a chave do YouTube ou desligado, o garimpo não faz nada', async () => {
  const chave = process.env.YOUTUBE_API_KEY;
  process.env.YOUTUBE_API_KEY = '';
  assert.equal(await passoDoGarimpo(), 'sem a chave do YouTube');
  process.env.YOUTUBE_API_KEY = chave;
  process.env.GARIMPO_DESLIGADO = '1';
  assert.equal(await passoDoGarimpo(), 'desligado');
  delete process.env.GARIMPO_DESLIGADO;
  assert.equal(pedidosYoutube.length, 0);
});

test('o seed do acervo com --limpar nunca apaga a ficha que veio do vídeo', async () => {
  const registros = [{ m: 'Teste', t: 't', cv: 1, p: 4, z: 36, e: [{ n: 'trif', es: [40], ps: [8], f: [[1, 20]] }] }];
  await semearAcervo(registros, 'seed-teste', { limpar: true });
  assert.equal(await AcervoMotor.countDocuments({ chave: chaveDoVideo('vid00000001') }), 1);
  assert.equal(await AcervoMotor.countDocuments({ chave: gerarChaves(registros)[0] }), 1);
  // registroParaDoc continua igual para as fichas do arquivo
  assert.equal(registroParaDoc(registros[0], 'a_0000000000000000', 'x').seedVersao, 'x');
});

test('aprovar pela função direta também cria a ficha (sem o servidor)', async () => {
  const { ficha } = fichaDoVideo({ motor: { ...LEITURAS.vid00000006.motor, espiras: '33' }, video: { titulo: 'WEG 2 cv', canal: 'Canal X' } });
  const v = await VideoGarimpo.create({ videoId: 'vidaprovard', titulo: 'WEG 2 cv', canal: 'Canal X', situacao: 'pendente', ficha });
  const r = await aprovarVideo(String(v._id), 'adm');
  assert.equal(r.situacao, 'aprovado');
  assert.equal((await AcervoMotor.findOne({ chave: chaveDoVideo('vidaprovard') }).lean()).video, 'https://www.youtube.com/watch?v=vidaprovard');
});

test('procurar agora pelo painel dá um passo na hora e devolve o estado', async () => {
  assert.equal((await api('POST', '/api/v2/admin/garimpo/procurar', { token: fb('ana') })).status, 403);
  const r = await api('POST', '/api/v2/admin/garimpo/procurar', { token: fb('adm') });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.match(r.json.message, /^(procurou|leu|nada a fazer)/);
  assert.equal(r.json.data.rodando, false);
  assert.ok(r.json.data.ultimoPasso);
});
