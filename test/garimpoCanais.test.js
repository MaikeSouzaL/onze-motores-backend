/**
 * Canais preferidos do garimpo do YouTube (16/12/2026), de ponta a ponta no banco de teste. Pedido do dono: "um lugar
 * no painel onde passamos o link de canais que quero que ele garimpe primeiro; quando não tiver, ele vai em busca de
 * outros automaticamente; quero apenas dados de rebobinagem de motores".
 *
 * O YouTube e a IA são falsos (definirApiYoutube e definirChamadaGemini): nenhum endereço de verdade é chamado.
 */
import './_suporte/ambiente-garimpo-canais.js';
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { buildApp } from '../src/app.js';
import BuscaGarimpo from '../src/models/BuscaGarimpo.js';
import CanalGarimpo from '../src/models/CanalGarimpo.js';
import User from '../src/models/User.js';
import VideoGarimpo from '../src/models/VideoGarimpo.js';
import { definirFonteCertificados } from '../src/services/firebaseAuth.service.js';
import { definirChamadaGemini } from '../src/services/leituraVideo.service.js';
import { definirApiYoutube, estadoDoGarimpo, lerProximoVideo, passoDoGarimpo, zerarEstadoDoGarimpo } from '../src/services/garimpoYoutube.service.js';
import { canalDaApi, canalDoLink, motivoDeFora, NOTA_MINIMA_PREFERIDO } from '../src/utils/garimpoYoutube.js';
import { criarEmissor } from './_suporte/firebase.js';

const BANCO = 'onze-motores-test-garimpo-canais';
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

const ZE = 'UCzezezezezezezezezezeze';
const ANA = 'UCanaanaanaanaanaanaanaa';
const OUTRO = 'UCoutrooutrooutrooutrooo';
const CANAIS = {
  [ZE]: { titulo: 'Oficina do Zé', handle: '@oficinadoze', usuario: 'oficinadoze', videos: 120 },
  [ANA]: { titulo: 'Ana Bobinadora', handle: '@anabobinadora', videos: 40 },
};
const v = (titulo, canalId, { duracao = 'PT8M', descricao = '' } = {}) => ({ titulo, canalId, duracao, descricao });
const VIDEOS = {
  // Oficina do Zé: duas páginas na lista de envios
  ze000000001: v('Rebobinando motor de esmeril', ZE), // nota 2: serve só porque o canal é preferido
  ze000000002: v('Rebobinagem motor WEG 1 cv dados de bobinagem espiras', ZE),
  ze000000003: v('Vlog: churrasco da oficina', ZE), // não parece de rebobinagem nem para canal preferido
  ze000000004: v('Rebobinagem motor 2 cv trifásico espiras passo fio', ZE),
  // Ana Bobinadora
  ana00000001: v('Rebobinagem motor 1/2 cv monofásico espiras fio', ANA),
  // Achado pela busca das palavras (nota alta, mas não é de canal preferido)
  busca000001: v('Rebobinagem motor dados de bobinagem espiras passo fio ranhuras 4 polos 1 cv', OUTRO, { descricao: 'bobina, enrolamento, dados' }),
};
const ENVIOS = {
  [`UU${ZE.slice(2)}`]: { '': { ids: ['ze000000001', 'ze000000002', 'ze000000003'], proxima: 'pag2' }, pag2: { ids: ['ze000000004'] } },
  [`UU${ANA.slice(2)}`]: { '': { ids: ['ana00000001'] } },
};
let pedidosYoutube = [];

const canalItem = (id) => ({
  id,
  snippet: { title: CANAIS[id].titulo, customUrl: CANAIS[id].handle, thumbnails: { default: { url: `https://yt3.ggpht.com/${id}=s88` } } },
  contentDetails: { relatedPlaylists: { uploads: `UU${id.slice(2)}` } },
  statistics: { videoCount: String(CANAIS[id].videos) },
});

async function youtubeFalso(caminho, p) {
  pedidosYoutube.push({ caminho, ...p });
  if (caminho === 'channels') {
    const id = p.id ?? Object.keys(CANAIS).find((k) => CANAIS[k].handle === p.forHandle || (p.forUsername && CANAIS[k].usuario === p.forUsername));
    return { items: id && CANAIS[id] ? [canalItem(id)] : [] };
  }
  if (caminho === 'playlistItems') {
    const pagina = ENVIOS[p.playlistId]?.[p.pageToken ?? ''];
    if (!pagina) return { items: [] };
    return { items: pagina.ids.map((id) => ({ contentDetails: { videoId: id } })), ...(pagina.proxima ? { nextPageToken: pagina.proxima } : {}) };
  }
  if (caminho === 'search') return { items: [{ id: { kind: 'youtube#video', videoId: 'busca000001' } }] };
  if (caminho === 'videos') {
    return {
      items: String(p.id)
        .split(',')
        .filter((id) => VIDEOS[id])
        .map((id) => ({
          id,
          snippet: {
            title: VIDEOS[id].titulo,
            description: VIDEOS[id].descricao,
            channelTitle: CANAIS[VIDEOS[id].canalId]?.titulo ?? 'Outro canal',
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

const COM_DADOS = { motor: { marca: 'WEG', potencia: '1 cv', fase: 'trifasico', canal: 36, passe: '1:8 1:10', espiras: '40', bitolaFio: '2x20' } };
const LEITURAS = {
  ze000000001: { motor: { marca: 'Bosch', potencia: '1/2 cv', fase: 'monofasico', canal: 24, passe: '1:3 1:5', espiras: '60 70', bitolaFio: '24' } },
  ze000000002: COM_DADOS,
  // Só a placa: não é dado de rebobinagem
  ze000000004: { motor: { marca: 'WEG', potencia: '2 cv', fase: 'trifasico', voltagem: '220/380 V', rotacao: '1720' } },
  ana00000001: { motor: { marca: 'Arno', potencia: '1/2 cv', fase: 'monofasico', canal: 24, passe: '1:3 1:5 1:7', espiras: '30 40 50', bitolaFio: '22' } },
  busca000001: COM_DADOS,
};
let lidosPelaIA = [];

before(async () => {
  assert.ok(process.env.MONGODB_URI.endsWith(`/${BANCO}`));
  await mongoose.connect(process.env.MONGODB_URI);
  await mongoose.connection.dropDatabase();
  await mongoose.syncIndexes();
  definirFonteCertificados(emissor.fonte);
  definirApiYoutube(youtubeFalso);
  definirChamadaGemini(async (p) => {
    const id = (p.partes?.[0]?.fileData?.fileUri ?? '').split('v=')[1];
    lidosPelaIA.push(id);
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
  lidosPelaIA = [];
  zerarEstadoDoGarimpo();
});

/* ---------- partes sem rede ---------- */

test('o link do canal de vários jeitos', () => {
  assert.deepEqual(canalDoLink('https://www.youtube.com/@oficinadoze'), { handle: '@oficinadoze' });
  assert.deepEqual(canalDoLink('youtube.com/@oficinadoze/videos'), { handle: '@oficinadoze' });
  assert.deepEqual(canalDoLink('https://m.youtube.com/@oficinadoze?si=abc'), { handle: '@oficinadoze' });
  assert.deepEqual(canalDoLink('@oficinadoze'), { handle: '@oficinadoze' });
  assert.deepEqual(canalDoLink(`https://www.youtube.com/channel/${ZE}`), { id: ZE });
  assert.deepEqual(canalDoLink(ZE), { id: ZE });
  assert.deepEqual(canalDoLink('https://www.youtube.com/user/oficinadoze'), { usuario: 'oficinadoze' });
  assert.deepEqual(canalDoLink('https://www.youtube.com/c/OficinaDoZe'), { nome: 'OficinaDoZe' });
  assert.deepEqual(canalDoLink('https://www.youtube.com/OficinaDoZe'), { nome: 'OficinaDoZe' });
  assert.deepEqual(canalDoLink('https://youtu.be/ze000000002'), { video: 'ze000000002' });
  assert.deepEqual(canalDoLink('https://www.youtube.com/watch?v=ze000000002&t=30s'), { video: 'ze000000002' });
  assert.equal(canalDoLink('https://www.youtube.com/watch'), null);
  assert.equal(canalDoLink('https://exemplo.com/@oficinadoze'), null);
  assert.equal(canalDoLink('javascript:alert(1)'), null);
  assert.equal(canalDoLink(''), null);
  assert.equal(canalDoLink('oficina do zé'), null);
});

test('o canal da API do YouTube vira o canal da lista', () => {
  const c = canalDaApi(canalItem(ZE));
  assert.deepEqual(c, { canalId: ZE, titulo: 'Oficina do Zé', handle: '@oficinadoze', foto: `https://yt3.ggpht.com/${ZE}=s88`, videosNoCanal: 120, listaDeEnvios: `UU${ZE.slice(2)}` });
});

test('canal preferido aceita título mais curto, mas vlog continua de fora', () => {
  const base = { publico: true, aoVivo: false, duracaoSeg: 480 };
  assert.equal(motivoDeFora({ ...base, titulo: 'Rebobinando motor de esmeril' }), 'não parece de rebobinagem');
  assert.equal(motivoDeFora({ ...base, titulo: 'Rebobinando motor de esmeril' }, NOTA_MINIMA_PREFERIDO), null);
  assert.equal(motivoDeFora({ ...base, titulo: 'Vlog: churrasco da oficina' }, NOTA_MINIMA_PREFERIDO), 'não parece de rebobinagem');
});

/* ---------- painel ---------- */

test('pôr canal pela tela: só o admin, pelo link do canal ou de um vídeo, sem repetir', async () => {
  assert.equal((await api('POST', '/api/v2/admin/garimpo/canais', { token: fb('ana'), corpo: { link: '@oficinadoze' } })).status, 403);
  assert.equal((await api('GET', '/api/v2/admin/garimpo/canais', { token: fb('ana') })).status, 403);

  let r = await api('POST', '/api/v2/admin/garimpo/canais', { token: fb('adm'), corpo: { link: 'https://www.youtube.com/@oficinadoze' } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.data.titulo, 'Oficina do Zé');
  assert.equal(r.json.data.ordem, 1);
  assert.match(r.json.message, /Oficina do Zé/);
  assert.equal(pedidosYoutube[0].caminho, 'channels');
  assert.equal(pedidosYoutube[0].forHandle, '@oficinadoze');

  // O mesmo canal de novo, agora pelo link de um vídeo dele
  r = await api('POST', '/api/v2/admin/garimpo/canais', { token: fb('adm'), corpo: { link: 'https://youtu.be/ze000000002' } });
  assert.equal(r.status, 409);
  assert.equal(r.json.codigo, 'CANAL_JA_ESTA');

  r = await api('POST', '/api/v2/admin/garimpo/canais', { token: fb('adm'), corpo: { link: 'https://www.youtube.com/watch?v=ana00000001' } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.data.titulo, 'Ana Bobinadora');
  assert.equal(r.json.data.ordem, 2);

  assert.equal((await api('POST', '/api/v2/admin/garimpo/canais', { token: fb('adm'), corpo: { link: 'qualquer coisa' } })).json.codigo, 'LINK_INVALIDO');
  assert.equal((await api('POST', '/api/v2/admin/garimpo/canais', { token: fb('adm'), corpo: { link: '' } })).json.codigo, 'LINK_VAZIO');
  r = await api('POST', '/api/v2/admin/garimpo/canais', { token: fb('adm'), corpo: { link: '@canalquenaoexiste' } });
  assert.equal(r.status, 404);
  assert.equal(r.json.codigo, 'CANAL_NAO_ENCONTRADO');

  r = await api('GET', '/api/v2/admin/garimpo/canais', { token: fb('adm') });
  assert.deepEqual(
    r.json.data.map((c) => [c.posicao, c.titulo]),
    [
      [1, 'Oficina do Zé'],
      [2, 'Ana Bobinadora'],
    ],
  );
});

/* ---------- o passo do garimpo ---------- */

test('canal preferido vem antes: o passo vê a 1ª página do 1º canal e a IA lê os vídeos dele antes da busca', async () => {
  // Um vídeo da busca das palavras já está na fila, com nota bem maior
  await VideoGarimpo.create({ videoId: 'busca000001', titulo: VIDEOS.busca000001.titulo, canalId: OUTRO, situacao: 'achado', nota: 50, duracaoSeg: 480 });

  // 1º passo: sem vídeo de canal preferido na fila, vê a lista de envios do Zé (não lê, não procura pelas palavras)
  let feito = await passoDoGarimpo();
  assert.match(feito, /^viu 3 vídeo\(s\) do canal preferido "Oficina do Zé": 2 servem/);
  assert.equal(lidosPelaIA.length, 0);
  assert.equal(
    pedidosYoutube.some((p) => p.caminho === 'search'),
    false,
  );
  const lista = pedidosYoutube.find((p) => p.caminho === 'playlistItems');
  assert.equal(lista.playlistId, `UU${ZE.slice(2)}`);
  assert.equal(lista.pageToken, undefined);
  const ze = await CanalGarimpo.findOne({ canalId: ZE }).lean();
  assert.equal(ze.proximaPagina, 'pag2');
  assert.equal(ze.vistos, 3);
  assert.equal(ze.vistoTudo, false);
  const vlog = await VideoGarimpo.findOne({ videoId: 'ze000000003' }).lean();
  assert.equal(vlog.situacao, 'fora');

  // 2º e 3º passos: a IA lê os dois do Zé, mesmo com a nota menor que a do vídeo da busca
  feito = await passoDoGarimpo();
  assert.match(feito, /^leu "Rebobina/);
  feito = await passoDoGarimpo();
  assert.match(feito, /^leu "Rebobina/);
  assert.deepEqual(lidosPelaIA.sort(), ['ze000000001', 'ze000000002']);
  assert.equal((await VideoGarimpo.findOne({ videoId: 'ze000000001' }).lean()).situacao, 'pendente');

  // 4º passo: acabou a 1ª página; vê a 2ª do Zé
  pedidosYoutube = [];
  feito = await passoDoGarimpo();
  assert.match(feito, /canal preferido "Oficina do Zé"/);
  assert.equal(pedidosYoutube.find((p) => p.caminho === 'playlistItems').pageToken, 'pag2');
  assert.equal((await CanalGarimpo.findOne({ canalId: ZE }).lean()).vistoTudo, true);

  // 5º: lê o vídeo da 2ª página. Só a placa do motor: não é dado de rebobinagem, fica "sem dados"
  feito = await passoDoGarimpo();
  const placa = await VideoGarimpo.findOne({ videoId: 'ze000000004' }).lean();
  assert.equal(placa.situacao, 'sem-dados');
  assert.match(placa.motivo, /falta espiras, fio/);

  // 6º: o Zé acabou; vê a Ana (2º da lista)
  feito = await passoDoGarimpo();
  assert.match(feito, /canal preferido "Ana Bobinadora"/);
  // 7º: lê o vídeo da Ana
  lidosPelaIA = [];
  await passoDoGarimpo();
  assert.deepEqual(lidosPelaIA, ['ana00000001']);

  // 8º: todos os preferidos vistos e lidos: agora sim, a IA lê o vídeo da busca
  lidosPelaIA = [];
  feito = await passoDoGarimpo();
  assert.deepEqual(lidosPelaIA, ['busca000001']);

  const e = await estadoDoGarimpo();
  assert.equal(e.hoje.paginasCanais, 3);
  assert.equal(e.hoje.buscas, 0);
});

test('todos os preferidos vistos e a fila vazia: o garimpo volta a procurar sozinho pelas palavras', async () => {
  pedidosYoutube = [];
  const feito = await passoDoGarimpo();
  assert.match(feito, /^procurou "/);
  assert.ok(pedidosYoutube.some((p) => p.caminho === 'search'));
  assert.equal(
    pedidosYoutube.some((p) => p.caminho === 'playlistItems'),
    false,
  );
});

test('canal todo visto é conferido de novo depois de um dia (vídeo novo entra na frente)', async () => {
  VIDEOS.ze000000005 = v('Rebobinagem motor 3 cv dados espiras passo fio', ZE);
  LEITURAS.ze000000005 = COM_DADOS;
  ENVIOS[`UU${ZE.slice(2)}`][''] = { ids: ['ze000000005', 'ze000000001'], proxima: 'pag2' };
  const amanha = Date.now() + 25 * 3600_000;
  const feito = await passoDoGarimpo(amanha);
  assert.match(feito, /canal preferido "Oficina do Zé": 1 servem/);
  // Canal todo visto: só a 1ª página, sem continuar
  assert.equal(pedidosYoutube.find((p) => p.caminho === 'playlistItems').pageToken, undefined);
  const ze = await CanalGarimpo.findOne({ canalId: ZE }).lean();
  assert.equal(ze.vistoTudo, true);
  assert.equal(ze.vistos, 4);
  const novo = await VideoGarimpo.findOne({ videoId: 'ze000000005' }).lean();
  assert.equal(novo.situacao, 'achado');
  assert.equal(novo.preferido, true);
});

test('mudar a ordem: o canal que sobe tem os vídeos lidos antes', async () => {
  VIDEOS.ana00000002 = v('Rebobinagem motor 1 cv monofásico espiras fio', ANA);
  await VideoGarimpo.create({ videoId: 'ana00000002', titulo: VIDEOS.ana00000002.titulo, canalId: ANA, situacao: 'achado', nota: 1, duracaoSeg: 480, preferido: true, prioridade: 999 });
  const ana = await CanalGarimpo.findOne({ canalId: ANA }).lean();
  const r = await api('POST', `/api/v2/admin/garimpo/canais/${ana._id}/mover`, { token: fb('adm'), corpo: { direcao: 'subir' } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(
    r.json.data.map((c) => c.titulo),
    ['Ana Bobinadora', 'Oficina do Zé'],
  );
  assert.equal((await VideoGarimpo.findOne({ videoId: 'ana00000002' }).lean()).prioridade, 1000);
  assert.equal((await VideoGarimpo.findOne({ videoId: 'ze000000005' }).lean()).prioridade, 999);
  const lido = await lerProximoVideo();
  assert.equal(lido.videoId, 'ana00000002');
  assert.equal((await api('POST', `/api/v2/admin/garimpo/canais/${ana._id}/mover`, { token: fb('adm'), corpo: { direcao: 'lado' } })).json.codigo, 'DIRECAO_INVALIDA');
});

test('pausar o canal: o garimpo não lê os vídeos dele até retomar', async () => {
  const ze = await CanalGarimpo.findOne({ canalId: ZE }).lean();
  let r = await api('POST', `/api/v2/admin/garimpo/canais/${ze._id}/pausar`, { token: fb('adm'), corpo: { pausado: true } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.match(r.json.message, /pausado/);
  assert.equal(await lerProximoVideo(), null); // o único na fila é do Zé
  assert.equal((await VideoGarimpo.findOne({ videoId: 'ze000000005' }).lean()).situacao, 'achado');
  r = await api('POST', `/api/v2/admin/garimpo/canais/${ze._id}/pausar`, { token: fb('adm'), corpo: { pausado: false } });
  assert.match(r.json.message, /voltou/);
  assert.equal((await api('POST', `/api/v2/admin/garimpo/canais/${ze._id}/pausar`, { token: fb('adm'), corpo: {} })).status, 400);
});

test('ver o canal agora pelo painel: uma página, sem a IA', async () => {
  VIDEOS.ana00000003 = v('Rebobinagem motor ventilador dados espiras fio', ANA);
  ENVIOS[`UU${ANA.slice(2)}`][''] = { ids: ['ana00000003'] };
  const ana = await CanalGarimpo.findOne({ canalId: ANA }).lean();
  const r = await api('POST', `/api/v2/admin/garimpo/canais/${ana._id}/ver`, { token: fb('adm') });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.match(r.json.message, /1 servem/);
  assert.equal(lidosPelaIA.length, 0);
  assert.equal((await VideoGarimpo.findOne({ videoId: 'ana00000003' }).lean()).situacao, 'achado');
  assert.equal((await api('POST', '/api/v2/admin/garimpo/canais/nao-e-id/ver', { token: fb('adm') })).status, 400);
});

test('tirar o canal da lista: os vídeos dele que esperavam saem da fila; as fichas ficam', async () => {
  const ze = await CanalGarimpo.findOne({ canalId: ZE }).lean();
  const r = await api('DELETE', `/api/v2/admin/garimpo/canais/${ze._id}`, { token: fb('adm') });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(await CanalGarimpo.countDocuments({ canalId: ZE }), 0);
  const esperando = await VideoGarimpo.findOne({ videoId: 'ze000000005' }).lean();
  assert.equal(esperando.situacao, 'fora');
  assert.equal(esperando.motivo, 'o canal saiu da lista de preferidos');
  assert.equal((await VideoGarimpo.findOne({ videoId: 'ze000000001' }).lean()).situacao, 'pendente');
  // A Ana sobe para o 1º lugar
  assert.equal((await VideoGarimpo.findOne({ videoId: 'ana00000003' }).lean()).prioridade, 1000);
  assert.equal((await api('DELETE', `/api/v2/admin/garimpo/canais/${ze._id}`, { token: fb('adm') })).status, 404);
  // As páginas de canal não contam no limite das buscas pelas palavras
  const e = await estadoDoGarimpo();
  assert.equal(e.hoje.buscas, await BuscaGarimpo.countDocuments({ tipo: { $ne: 'preferido' } }));
});
