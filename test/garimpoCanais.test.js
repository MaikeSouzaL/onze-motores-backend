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
import { createHash } from 'node:crypto';
import http from 'node:http';
import mongoose from 'mongoose';
import { buildApp } from '../src/app.js';
import AcervoFoto from '../src/models/AcervoFoto.js';
import AcervoMotor from '../src/models/AcervoMotor.js';
import AjusteGarimpo from '../src/models/AjusteGarimpo.js';
import BuscaGarimpo from '../src/models/BuscaGarimpo.js';
import CanalGarimpo from '../src/models/CanalGarimpo.js';
import Motor from '../src/models/Motor.js';
import User from '../src/models/User.js';
import VideoGarimpo from '../src/models/VideoGarimpo.js';
import { definirFonteCertificados } from '../src/services/firebaseAuth.service.js';
import { definirChamadaGemini } from '../src/services/leituraVideo.service.js';
import {
  adicionarMotoresAgora,
  carregarAjustes,
  definirApiYoutube,
  esperarLote,
  estadoDoGarimpo,
  fotosQueFaltam,
  lerProximoVideo,
  passoDoGarimpo,
  recalcularPrioridades,
  reverRepetidos,
  zerarEstadoDoGarimpo,
} from '../src/services/garimpoYoutube.service.js';
import { versaoAtual } from '../src/controllers/v2/acervo.js';
import { docParaItemAcervo, registroParaDoc } from '../src/utils/acervoNormalizacao.js';
import { canalDaApi, canalDoLink, chaveDoVideo, fichaDoVideo, juntarMotores, motivoDeFora, notaDoVideo, pedacosDoVideo, trechoDoPedaco } from '../src/utils/garimpoYoutube.js';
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
let pedidosIA = [];

// As imagens do YouTube (a capa às vezes é a própria ficha): um servidor local faz o papel do i.ytimg.com
const CAPA_FALSA = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(6000, 7)]);
// As outras imagens públicas (quadros e as de 320 px): uma imagem diferente para cada nome
const imagemFalsa = (nome) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(nome.padEnd(20, '.')), Buffer.alloc(6000, 9)]);
const IMAGENS_DO_YOUTUBE = new Set(['ze000000010/mqdefault', 'ze000000010/maxres1', 'ze000000010/mq1', 'ze000000010/maxres2', 'ze000000010/mq2', 'ana00000050/maxres3', 'ana00000050/mq3']);
let servidorDeImagens;
// Resposta da IA falsa quando ela escolhe as fotos de uma ficha (fotosQueFaltam)
let fotosPelaIA = { imagens: [] };

before(async () => {
  assert.ok(process.env.MONGODB_URI.endsWith(`/${BANCO}`));
  await mongoose.connect(process.env.MONGODB_URI);
  await mongoose.connection.dropDatabase();
  await mongoose.syncIndexes();
  // Os testes antigos passam pela busca geral; o "só os canais da lista" tem o teste dele (mais abaixo)
  await AjusteGarimpo.create({ _id: 'garimpo', soCanais: false });
  await carregarAjustes();
  definirFonteCertificados(emissor.fonte);
  definirApiYoutube(youtubeFalso);
  definirChamadaGemini(async (p) => {
    if (p.tipo === 'miniatura') {
      pedidosIA.push(p);
      return { texto: JSON.stringify(fotosPelaIA), modelo: 'gemini-falso' };
    }
    const id = (p.partes?.[0]?.fileData?.fileUri ?? '').split('v=')[1];
    lidosPelaIA.push(id);
    pedidosIA.push(p);
    const l = typeof LEITURAS[id] === 'function' ? LEITURAS[id](p) : LEITURAS[id];
    return { texto: JSON.stringify(l ?? { naoEMotor: true }), modelo: 'gemini-falso' };
  });
  servidorDeImagens = await new Promise((ok) => {
    const s = http
      .createServer((req, res) => {
        if (req.url === '/vi/ze000000010/maxresdefault.jpg') {
          res.writeHead(200, { 'Content-Type': 'image/jpeg' });
          return res.end(CAPA_FALSA);
        }
        const nome = /^\/vi\/(.+)\.jpg$/.exec(req.url)?.[1];
        if (IMAGENS_DO_YOUTUBE.has(nome)) {
          res.writeHead(200, { 'Content-Type': 'image/jpeg' });
          return res.end(imagemFalsa(nome));
        }
        res.writeHead(404);
        res.end();
      })
      .listen(0, '127.0.0.1', () => ok(s));
  });
  process.env.YOUTUBE_MINIATURA_URL = `http://127.0.0.1:${servidorDeImagens.address().port}/vi`;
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
  await new Promise((ok) => servidorDeImagens.close(ok));
  definirApiYoutube();
  definirChamadaGemini();
  definirFonteCertificados();
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

beforeEach(() => {
  pedidosYoutube = [];
  lidosPelaIA = [];
  pedidosIA = [];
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

test('canal preferido: todo vídeo público serve, qualquer título e duração (pedido do dono, 16/12)', () => {
  const base = { publico: true, aoVivo: false, duracaoSeg: 480 };
  assert.equal(motivoDeFora({ ...base, titulo: 'Rebobinando motor de esmeril' }), 'não parece de rebobinagem');
  assert.equal(motivoDeFora({ ...base, titulo: 'Rebobinando motor de esmeril' }, { preferido: true }), null);
  assert.equal(motivoDeFora({ ...base, titulo: 'Vlog: churrasco da oficina' }, { preferido: true }), null);
  assert.equal(motivoDeFora({ ...base, titulo: 'PORQUE QUEIMOU 0005', duracaoSeg: 16 }, { preferido: true }), null);
  assert.equal(motivoDeFora({ ...base, titulo: 'Rebobinagem gerador, ao vivo', duracaoSeg: 3660 }, { preferido: true }), null);
  // Privado e transmissão passando agora continuam de fora
  assert.equal(motivoDeFora({ ...base, publico: false }, { preferido: true }), 'não é público');
  assert.equal(motivoDeFora({ ...base, aoVivo: true }, { preferido: true }), 'transmissão ao vivo');
});

test('a nota conta os títulos que são só os dados do motor', () => {
  assert.equal(notaDoVideo({ titulo: 'WEG 2CV MONOFASICO 220V 2 POLOS 90×70' }), 5);
  assert.ok(notaDoVideo({ titulo: 'GERADOR 3,5kva MONOFASICO BRANCO BD4000CF 85×120' }) >= 3);
  assert.ok(notaDoVideo({ titulo: 'MOTOR ESMERIL 1/2CV MONOFASICO 220V  50×90' }) >= 3);
  assert.equal(notaDoVideo({ titulo: 'PORQUE QUEIMOU 0005' }), 0);
  assert.ok(notaDoVideo({ titulo: 'Gerador de energia livre 2cv' }) < 0);
});

test('vídeo longo é lido em pedaços de 25 min (no máximo 6)', () => {
  assert.equal(pedacosDoVideo(480), 1);
  assert.equal(pedacosDoVideo(1500), 1);
  assert.equal(pedacosDoVideo(3660), 3);
  assert.equal(pedacosDoVideo(5 * 3600), 6);
  assert.deepEqual(trechoDoPedaco(0, 3660), { inicio: 0, fim: 1500 });
  assert.deepEqual(trechoDoPedaco(2, 3660), { inicio: 3000, fim: 3660 });
});

test('o mesmo motor lido em pedaços vira um só, completo', () => {
  const r = juntarMotores([
    { motor: { marca: 'WEG', potencia: '2 cv', rotacao: '1720', canal: '36' }, duvidas: [] },
    { motor: { marca: 'WEG', potencia: '2 cv', canal: '36', espiras: '35', bitolaFio: '2x20', passe: '1:8 1:10' }, duvidas: ['espiras'] },
    { motor: { marca: 'Arno', potencia: '1/2 cv', fase: 'monofasico', canal: '24', espiras: '60' }, duvidas: [] },
    { motor: { marca: 'WEG', potencia: '2 cv', canal: '36', rotacao: '1720', espiras: '40' }, duvidas: [] },
  ]);
  assert.equal(r.length, 2);
  assert.deepEqual(r[0].motor, { marca: 'WEG', potencia: '2 cv', rotacao: '1720', canal: '36', espiras: '35', bitolaFio: '2x20', passe: '1:8 1:10' });
  assert.deepEqual(r[0].duvidas, ['espiras']); // 35 e depois 40: fica o 1º e vai para as dúvidas
  assert.equal(r[1].motor.marca, 'Arno');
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

  // 1º passo: sem vídeo de canal preferido na fila, vê a lista de envios do Zé (não lê, não procura pelas palavras).
  // Canal preferido: todos os vídeos servem, até o vlog (a IA é que vê se tem os dados)
  let feito = await passoDoGarimpo();
  assert.match(feito, /^viu 3 vídeo\(s\) do canal preferido "Oficina do Zé": 3 servem/);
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
  assert.equal(vlog.situacao, 'achado');

  // 2º a 4º passos: a IA lê os três do Zé, mesmo com a nota menor que a do vídeo da busca (o de nota maior antes)
  feito = await passoDoGarimpo();
  assert.match(feito, /^leu "Rebobinagem motor WEG 1 cv dados de bobinagem espiras": cadastrou a ficha no acervo/);
  feito = await passoDoGarimpo();
  assert.match(feito, /^leu "Rebobinando motor de esmeril": cadastrou a ficha no acervo/);
  feito = await passoDoGarimpo();
  assert.match(feito, /^leu "Vlog: churrasco da oficina": o vídeo não mostra nem fala os dados de um motor/);
  assert.deepEqual(lidosPelaIA.sort(), ['ze000000001', 'ze000000002', 'ze000000003']);
  // Canal preferido: motor com os dados completos vira ficha do acervo sozinho
  const ze1 = await VideoGarimpo.findOne({ videoId: 'ze000000001' }).lean();
  assert.equal(ze1.situacao, 'aprovado');
  assert.equal(ze1.decididoPor, 'garimpo');
  assert.equal(ze1.acervoChave, chaveDoVideo('ze000000001'));
  const doAcervo = await AcervoMotor.findOne({ chave: chaveDoVideo('ze000000001') }).lean();
  assert.equal(doAcervo.video, 'https://www.youtube.com/watch?v=ze000000001');
  assert.equal(doAcervo.origem, 'youtube');
  assert.equal((await VideoGarimpo.findOne({ videoId: 'ze000000003' }).lean()).situacao, 'sem-dados');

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

  // 8º: todos os preferidos vistos e lidos: agora sim, a IA lê o vídeo da busca. É o mesmo motor do ze000000002, que
  // já virou ficha do acervo: fica "repetido" e não vai para a conferência
  lidosPelaIA = [];
  feito = await passoDoGarimpo();
  assert.deepEqual(lidosPelaIA, ['busca000001']);
  const busca = await VideoGarimpo.findOne({ videoId: 'busca000001' }).lean();
  assert.equal(busca.situacao, 'repetido');
  assert.deepEqual(busca.parecidoCom, [chaveDoVideo('ze000000002')]);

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

test('só os canais da lista (ajuste do painel, padrão): sem busca geral, sem ler o que ela achou, e os vídeos por dia valem', async () => {
  const semToken = await api('PUT', '/api/v2/admin/garimpo/ajustes', { corpo: { soCanais: true } });
  assert.equal(semToken.status, 401);
  assert.equal((await api('PUT', '/api/v2/admin/garimpo/ajustes', { token: fb('ana'), corpo: { soCanais: true } })).status, 403);
  for (const corpo of [{ videosPorDia: 101 }, { videosPorDia: -1 }, { videosPorDia: 2.5 }, { videosPorDia: '10' }, { soCanais: 'sim' }, {}]) {
    const r = await api('PUT', '/api/v2/admin/garimpo/ajustes', { token: fb('adm'), corpo });
    assert.equal(r.status, 400, JSON.stringify(corpo));
  }
  const r = await api('PUT', '/api/v2/admin/garimpo/ajustes', { token: fb('adm'), corpo: { soCanais: true, videosPorDia: 12 } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.data.ajustes.soCanais, true);
  assert.equal(r.json.data.ajustes.videosPorDia, 12);
  assert.equal(r.json.data.hoje.limiteVideos, 12);
  assert.equal((await AjusteGarimpo.findById('garimpo').lean()).atualizadoPor, 'adm');
  // Um vídeo de fora dos canais na fila (achado pela busca geral antes): a IA não assiste, nem procura mais
  await VideoGarimpo.create({ videoId: 'fora0000001', titulo: 'Rebobinagem motor 2 cv espiras passo fio', canalId: 'UCforaDaLista0000000000', situacao: 'achado', nota: 9, duracaoSeg: 300 });
  pedidosYoutube = [];
  lidosPelaIA = [];
  const feito = await passoDoGarimpo();
  assert.match(feito, /^nada a fazer agora: os canais da lista não têm vídeo novo/);
  assert.equal(
    pedidosYoutube.some((p) => p.caminho === 'search'),
    false,
  );
  assert.equal(await lerProximoVideo(), null);
  assert.deepEqual(lidosPelaIA, []);
  assert.equal((await VideoGarimpo.findOne({ videoId: 'fora0000001' }).lean()).situacao, 'achado');
  const estado = (await api('GET', '/api/v2/admin/garimpo', { token: fb('adm') })).json.data;
  assert.equal(estado.filaParaIA, 0, 'a fila da IA conta só os vídeos dos canais');
  // Vídeos por dia 0: nem o vídeo do canal é assistido
  await VideoGarimpo.create({ videoId: 'ze000000099', titulo: 'Motor 1 cv', canalId: ZE, situacao: 'achado', nota: 1, duracaoSeg: 300, preferido: true, prioridade: 1000 });
  await api('PUT', '/api/v2/admin/garimpo/ajustes', { token: fb('adm'), corpo: { videosPorDia: 0 } });
  assert.match(await passoDoGarimpo(), /^nada a fazer agora \(limite do dia\)/);
  assert.deepEqual(lidosPelaIA, []);
  // Volta como os outros testes esperam
  await VideoGarimpo.deleteMany({ videoId: { $in: ['fora0000001', 'ze000000099'] } });
  await AjusteGarimpo.updateOne({ _id: 'garimpo' }, { $set: { soCanais: false }, $unset: { videosPorDia: 1 } });
  await carregarAjustes();
});

test('canal todo visto é conferido de novo depois de um dia (vídeo novo entra na frente)', async () => {
  VIDEOS.ze000000005 = v('Rebobinagem motor 3 cv dados espiras passo fio', ZE);
  LEITURAS.ze000000005 = COM_DADOS;
  ENVIOS[`UU${ZE.slice(2)}`][''] = { ids: ['ze000000005', 'ze000000001'], proxima: 'pag2' };
  const amanha = Date.now() + 25 * 3600_000;
  const feito = await passoDoGarimpo(amanha);
  assert.match(feito, /^conferiu os vídeos novos do canal preferido "Oficina do Zé": 1 novo\(s\), 1 servem/);
  // Canal todo visto: só a 1ª página, sem continuar
  assert.equal(pedidosYoutube.find((p) => p.caminho === 'playlistItems').pageToken, undefined);
  const ze = await CanalGarimpo.findOne({ canalId: ZE }).lean();
  assert.equal(ze.vistoTudo, true);
  assert.equal(ze.vistos, 4);
  const novo = await VideoGarimpo.findOne({ videoId: 'ze000000005' }).lean();
  assert.equal(novo.situacao, 'achado');
  assert.equal(novo.preferido, true);
  assert.equal(novo.novo, true, 'vídeo novo: a IA assiste antes dos outros');
  const zeDepois = await CanalGarimpo.findOne({ canalId: ZE }).lean();
  assert.equal(zeDepois.novosAchados, 1);
  assert.equal(new Date(zeDepois.novosEm).getTime(), amanha);
});

test('mudar a ordem: o canal que sobe tem os vídeos lidos antes', async () => {
  // O vídeo novo do teste anterior vem na frente de todos; aqui vale só a ordem dos canais
  await VideoGarimpo.updateMany({}, { $unset: { novo: 1 } });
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
  assert.equal((await VideoGarimpo.findOne({ videoId: 'ze000000001' }).lean()).situacao, 'aprovado');
  // A Ana sobe para o 1º lugar
  assert.equal((await VideoGarimpo.findOne({ videoId: 'ana00000003' }).lean()).prioridade, 1000);
  assert.equal((await api('DELETE', `/api/v2/admin/garimpo/canais/${ze._id}`, { token: fb('adm') })).status, 404);
  // As páginas de canal não contam no limite das buscas pelas palavras
  const e = await estadoDoGarimpo();
  assert.equal(e.hoje.buscas, await BuscaGarimpo.countDocuments({ tipo: { $ne: 'preferido' } }));
});

/* ---------- todos os vídeos do canal (pedido do dono, 16/12) ---------- */

test('o que tinha ficado de fora só pelo título volta para a fila quando o canal é preferido', async () => {
  await VideoGarimpo.create([
    { videoId: 'ana00000010', titulo: 'WEG 2CV MONOFASICO 220V 2 POLOS 90×70', canalId: ANA, situacao: 'fora', motivo: 'não parece de rebobinagem', nota: 1, duracaoSeg: 268 },
    { videoId: 'ana00000011', titulo: '2cv trifásico 2 polos 60×75', canalId: ANA, situacao: 'fora', motivo: 'curto demais', nota: 1, duracaoSeg: 16 },
    { videoId: 'ana00000012', titulo: 'Rebobinagem gerador, ao vivo', canalId: ANA, situacao: 'fora', motivo: 'mais de 25 minutos', nota: 2, duracaoSeg: 3660 },
    { videoId: 'ana00000013', titulo: 'Vídeo privado', canalId: ANA, situacao: 'fora', motivo: 'não é público', nota: 0, duracaoSeg: 60 },
    { videoId: 'outro000010', titulo: 'WEG 1CV TRIFÁSICO', canalId: OUTRO, situacao: 'fora', motivo: 'não parece de rebobinagem', nota: 1, duracaoSeg: 200 },
  ]);
  await recalcularPrioridades();
  const de = async (id) => VideoGarimpo.findOne({ videoId: id }).lean();
  for (const id of ['ana00000010', 'ana00000011', 'ana00000012']) {
    const x = await de(id);
    assert.equal(x.situacao, 'achado', id);
    assert.equal(x.preferido, true);
    assert.equal(x.prioridade, 1000);
    assert.equal(x.motivo, undefined);
  }
  assert.equal((await de('ana00000010')).nota, 5); // a nota de agora
  assert.equal((await de('ana00000013')).situacao, 'fora'); // privado continua de fora
  assert.equal((await de('outro000010')).situacao, 'fora'); // canal que não é preferido: a regra do título continua
  await VideoGarimpo.deleteMany({ videoId: { $in: ['ana00000010', 'ana00000011', 'ana00000012', 'ana00000013', 'outro000010'] } });
});

test('vídeo que já virou motor do app (conta de admin) não gasta a IA: fica repetido', async () => {
  const doApp = await Motor.create({ uid: 'adm', marca: 'WEG', potencia: '3 cv', videoUrl: 'https://youtu.be/ana00000020' });
  await VideoGarimpo.create({ videoId: 'ana00000020', titulo: 'WEG 3CV', canalId: ANA, situacao: 'achado', preferido: true, novo: true, prioridade: 2000, duracaoSeg: 300 });
  LEITURAS.ana00000020 = COM_DADOS;
  await lerProximoVideo();
  const v = await VideoGarimpo.findOne({ videoId: 'ana00000020' }).lean();
  assert.equal(v.situacao, 'repetido');
  assert.equal(v.motivo, 'este vídeo já foi usado para cadastrar um motor no app');
  assert.equal(v.parecidoMotor, String(doApp._id));
  assert.equal(lidosPelaIA.includes('ana00000020'), false);
});

test('motor lido igual a um motor do app (mesma potência, polos, ranhuras e espiras) fica repetido', async () => {
  const voges = await Motor.create({ uid: 'adm', marca: 'Voges', potencia: '5 cv', rotacao: '1730', canal: '48', fase: 'Trifásico', espiras: '22' });
  LEITURAS.ana00000021 = { motor: { marca: 'Voges', potencia: '5 cv', fase: 'trifasico', rotacao: '1740', canal: 48, passe: '1:10 1:12', espiras: '22', bitolaFio: '2x18' } };
  await VideoGarimpo.create({ videoId: 'ana00000021', titulo: 'VOGES 5CV', canalId: ANA, situacao: 'achado', preferido: true, novo: true, prioridade: 2000, duracaoSeg: 300 });
  await lerProximoVideo();
  const v = await VideoGarimpo.findOne({ videoId: 'ana00000021' }).lean();
  assert.equal(v.situacao, 'repetido');
  assert.match(v.motivo, /já temos este motor cadastrado no app/);
  assert.equal(v.parecidoMotor, String(voges._id));
  assert.equal(await AcervoMotor.countDocuments({ chave: chaveDoVideo('ana00000021') }), 0);
});

test('vídeo com dois motores: cada um vira a sua ficha; a fala transcrita fica guardada', async () => {
  LEITURAS.ze000000010 = {
    transcricao: [
      { inicio: 2, fim: 6, texto: 'esse aqui é um WEG de dois cavalos, trinta e cinco espiras' },
      { inicio: 40, fim: 44, texto: 'e esse outro é um Arno de meio cavalo' },
    ],
    motores: [
      {
        marca: 'WEG',
        potencia: '2 cv',
        fase: 'trifasico',
        canal: 36,
        rotacao: '1720',
        passe: '1:8 1:10',
        espiras: '35',
        bitolaFio: '2x20',
        duvidas: ['bitolaFio'],
        // A capa mostra o WEG e o 2º quadro (imagem 3) o selo dele
        imagens: [
          { numero: 1, mostra: 'motor' },
          { numero: 3, mostra: 'selo' },
          { numero: 9, mostra: 'motor' },
        ],
      },
      { marca: 'Arno', potencia: '1/2 cv', fase: 'monofasico', canal: 24, passe: '1:3 1:5 1:7', espiras: '31 41 51', bitolaFio: '23', imagens: [{ numero: 2, mostra: 'motor' }] },
    ],
  };
  await VideoGarimpo.create({ videoId: 'ze000000010', titulo: 'DOIS MOTORES', canal: 'Oficina do Zé', canalId: ZE, situacao: 'achado', preferido: true, prioridade: 2000, duracaoSeg: 300 });
  const v = await lerProximoVideo();
  assert.equal(v.situacao, 'aprovado');
  assert.equal(v.numeroDoMotor, 1);
  assert.equal(v.motoresNoVideo, 2);
  assert.deepEqual(v.duvidas, ['bitolaFio']);
  assert.equal(v.transcricao.length, 2);
  assert.match(v.transcricao[0].texto, /trinta e cinco espiras/);
  const segundo = await VideoGarimpo.findOne({ videoId: 'ze000000010~2' }).lean();
  assert.equal(segundo.youtubeId, 'ze000000010');
  assert.equal(segundo.situacao, 'aprovado');
  assert.equal(segundo.numeroDoMotor, 2);
  assert.equal(segundo.ficha.m, 'Arno');
  assert.equal((await AcervoMotor.findOne({ chave: chaveDoVideo('ze000000010~2') }).lean()).video, 'https://www.youtube.com/watch?v=ze000000010');
  // A IA recebeu a instrução do garimpo (transcrever a fala e devolver todos os motores) e a capa do vídeo
  const p = pedidosIA.find((x) => x.partes?.[0]?.fileData?.fileUri?.endsWith('ze000000010'));
  assert.match(p.sistema, /Primeiro transcreva a fala/);
  assert.match(p.sistema, /"motores"/);
  assert.equal(p.partes[1].text, 'Imagem 1 do YouTube:');
  assert.equal(p.partes[2].inlineData.data, CAPA_FALSA.toString('base64'));
  assert.deepEqual(
    p.partes.filter((x) => x.text?.startsWith('Imagem')).map((x) => x.text),
    ['Imagem 1 do YouTube:', 'Imagem 2 do YouTube:', 'Imagem 3 do YouTube:'],
  );
  assert.match(p.sistema, /"imagens"/);

  // As fotos de cada ficha, como no cadastro por vídeo: o motor primeiro, o selo depois; a da lista nunca é o selo
  const id = (b) => createHash('sha1').update(b).digest('hex').slice(0, 16);
  const weg = await AcervoMotor.findOne({ chave: chaveDoVideo('ze000000010') }).lean();
  assert.deepEqual(weg.fotos, [
    { id: id(CAPA_FALSA), tipo: 'motor' },
    { id: id(imagemFalsa('ze000000010/maxres2')), tipo: 'selo' },
  ]);
  assert.equal(weg.foto, id(CAPA_FALSA));
  assert.ok(weg.fotosEm);
  const capa = await AcervoFoto.findById(id(CAPA_FALSA)).lean();
  assert.equal(Buffer.from(capa.mini.buffer).toString('latin1').slice(4, 24), 'ze000000010/mqdefaul', 'a da lista é a de 320 px do YouTube');
  const arnoFicha = await AcervoMotor.findOne({ chave: chaveDoVideo('ze000000010~2') }).lean();
  assert.deepEqual(arnoFicha.fotos, [{ id: id(imagemFalsa('ze000000010/maxres1')), tipo: 'motor' }]);
  assert.deepEqual(segundo.imagens, [{ numero: 2, mostra: 'motor' }]);
  // A ficha mostra as fotos e a miniatura por /midia/acervo
  const ficha = await api('GET', `/api/v2/admin/painel/motores?origem=acervo&q=weg`, { token: fb('adm') });
  assert.equal(ficha.status, 200, JSON.stringify(ficha.json));
  const daFicha = ficha.json.data.itens.find((x) => x.id === chaveDoVideo('ze000000010'));
  assert.equal(daFicha.foto, id(CAPA_FALSA));
  assert.equal(daFicha.fotos.length, 2);
  const mini = await fetch(`${base}/api/v2/midia/acervo/${id(CAPA_FALSA)}-mini.jpg`);
  assert.equal(mini.status, 200);
  assert.match(p.partes.at(-1).text, /Título do vídeo: DOIS MOTORES/);

  // O painel mostra a transcrição no detalhe (a lista não carrega a fala)
  const lista = await api('GET', '/api/v2/admin/garimpo/videos?situacao=aprovado', { token: fb('adm') });
  const daLista = lista.json.data.find((x) => x.videoId === 'ze000000010');
  assert.equal(daLista.transcricao, undefined);
  const r = await api('GET', `/api/v2/admin/garimpo/videos/${v._id}`, { token: fb('adm') });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.data.transcricao.length, 2);
  // O 2º motor mostra a fala do vídeo (guardada no registro do 1º)
  const r2 = await api('GET', `/api/v2/admin/garimpo/videos/${segundo._id}`, { token: fb('adm') });
  assert.equal(r2.json.data.transcricao.length, 2);
  assert.equal((await api('GET', `/api/v2/admin/garimpo/videos/${v._id}`, { token: fb('ana') })).status, 403);
  assert.equal((await api('GET', '/api/v2/admin/garimpo/videos/000000000000000000000000', { token: fb('adm') })).status, 404);
});

test('vídeo de 1 hora: a IA assiste em 3 pedaços, um por passo, e junta o motor', async () => {
  // A placa no começo, os dados da bobinagem no meio e nada no fim
  LEITURAS.ze000000011 = (p) => {
    const ini = p.partes[0].videoMetadata?.startOffset;
    if (!ini)
      return { transcricao: [{ inicio: 10, fim: 14, texto: 'motor WEG de sete e meio cavalos' }], motores: [{ marca: 'WEG', potencia: '7,5 cv', fase: 'trifasico', rotacao: '1750', canal: 48 }] };
    if (ini === '1500s')
      return {
        transcricao: [{ inicio: 1600, fim: 1605, texto: 'vinte e duas espiras, dois fios dezoito' }],
        motores: [{ marca: 'WEG', potencia: '7,5 cv', canal: 48, passe: '1:10 1:12', espiras: '22', bitolaFio: '2x18' }],
      };
    return { transcricao: [], motores: [] };
  };
  await VideoGarimpo.create({ videoId: 'ze000000011', titulo: 'REBOBINAGEM AO VIVO', canal: 'Oficina do Zé', canalId: ZE, situacao: 'achado', preferido: true, prioridade: 2000, duracaoSeg: 3660 });
  const antes = (await estadoDoGarimpo()).hoje.videos;
  process.env.GARIMPO_VIDEOS_POR_DIA = String(antes + 3); // as leituras dos testes de cima já passaram das 6 do dia

  let feito = await passoDoGarimpo();
  assert.match(feito, /^assistiu o pedaço 1 de 3 de "REBOBINAGEM AO VIVO"/);
  let v = await VideoGarimpo.findOne({ videoId: 'ze000000011' }).lean();
  assert.equal(v.situacao, 'achado');
  assert.equal(v.pedacosLidos, 1);
  assert.equal(v.parcial.length, 1);
  assert.deepEqual(pedidosIA[0].partes[0].videoMetadata, { endOffset: '1500s' });

  feito = await passoDoGarimpo();
  assert.match(feito, /pedaço 2 de 3/);
  assert.deepEqual(pedidosIA[1].partes[0].videoMetadata, { startOffset: '1500s', endOffset: '3000s' });
  assert.equal(pedidosIA[1].partes.length, 2); // a capa e os quadros só vão no 1º pedaço

  feito = await passoDoGarimpo();
  assert.match(feito, /^leu "REBOBINAGEM AO VIVO": cadastrou a ficha no acervo/);
  assert.deepEqual(pedidosIA[2].partes[0].videoMetadata, { startOffset: '3000s', endOffset: '3660s' });
  v = await VideoGarimpo.findOne({ videoId: 'ze000000011' }).lean();
  assert.equal(v.situacao, 'aprovado');
  assert.equal(v.parcial, undefined);
  assert.equal(v.transcricao.length, 2);
  assert.equal(v.ficha.cv, 7.5);
  assert.deepEqual(v.ficha.e[0].es, [22]);
  // Cada pedaço conta uma leitura no limite do dia: acabou o limite, o passo não lê mais hoje
  assert.equal((await estadoDoGarimpo()).hoje.videos, antes + 3);
  await VideoGarimpo.create({ videoId: 'ze000000012', titulo: 'OUTRO', canalId: ZE, situacao: 'achado', preferido: true, prioridade: 2000, duracaoSeg: 300 });
  lidosPelaIA = [];
  await passoDoGarimpo();
  assert.deepEqual(lidosPelaIA, []);
  delete process.env.GARIMPO_VIDEOS_POR_DIA;
  await VideoGarimpo.deleteOne({ videoId: 'ze000000012' });
});

test('"Já temos" errado pela regra antiga (só a 1ª espira) é revisto sozinho e entra no acervo, sem a IA', async () => {
  // O caso de 16/12: o Eberle 2 cv 15/30/35, pacote 65×100, caiu como o Voges 2 cv 15, pacote 130×100
  await AcervoMotor.create({
    chave: 'a_vogesteste00001',
    seedVersao: 's1',
    marca: 'Voges',
    tipo: 'm',
    fase: 1,
    polos: 4,
    ranhuras: 32,
    potenciaCv: 2,
    comprimento: 130,
    diametroInterno: 100,
    enrolamentos: [
      { n: 'prin', es: [15] },
      { n: 'auxi', es: [8] },
    ],
  });
  const eberle = {
    marca: 'Eberle',
    potencia: '2 cv',
    fase: 'monofasico',
    rotacao: '1690',
    pacote: '65 mm',
    diametro: '100 mm',
    canal: 32,
    passe: '1:4 1:6 1:8',
    espiras: '15 30 35',
    bitolaFio: '2x19',
  };
  const { ficha } = fichaDoVideo({ motor: eberle, video: { titulo: 'EBERLE 2CV', canal: 'Ana Bobinadora' } });
  const comum = { canal: 'Ana Bobinadora', canalId: ANA, preferido: true, situacao: 'repetido', motivo: 'esta ficha já está no acervo', motor: eberle, ficha, falta: [] };
  await VideoGarimpo.create({ ...comum, videoId: 'ana00000040', titulo: 'EBERLE 2CV 4 POLOS 65×100', parecidoCom: ['a_vogesteste00001'] });
  lidosPelaIA = [];
  assert.equal(await reverRepetidos(), 1);
  assert.deepEqual(lidosPelaIA, []);
  const v = await VideoGarimpo.findOne({ videoId: 'ana00000040' }).lean();
  assert.equal(v.situacao, 'aprovado');
  assert.equal(v.decididoPor, 'garimpo');
  assert.equal(v.motivo, undefined);
  const doAcervo = await AcervoMotor.findOne({ chave: chaveDoVideo('ana00000040') }).lean();
  assert.equal(doAcervo.marca, 'Eberle');
  assert.equal(doAcervo.video, 'https://www.youtube.com/watch?v=ana00000040');
  // O mesmo Eberle de outro vídeo agora bate com a ficha que acabou de entrar: fica "Já temos", apontando para ela
  await VideoGarimpo.create({ ...comum, videoId: 'ana00000041', titulo: 'EBERLE 2CV DE NOVO', parecidoCom: [] });
  assert.equal(await reverRepetidos(), 0);
  const outro = await VideoGarimpo.findOne({ videoId: 'ana00000041' }).lean();
  assert.equal(outro.situacao, 'repetido');
  assert.deepEqual(outro.parecidoCom, [chaveDoVideo('ana00000040')]);
});

test('fichas do garimpo que entraram sem fotos: a IA olha as imagens do vídeo e elas ganham a foto do motor e do selo', async () => {
  await AcervoMotor.create({
    chave: 'a_semfoto00000001',
    marca: 'WEG',
    tipo: 't',
    fase: 3,
    polos: 2,
    ranhuras: 24,
    origem: 'youtube',
    video: 'https://www.youtube.com/watch?v=ana00000050',
    aprovadoEm: new Date(),
  });
  await VideoGarimpo.create({ videoId: 'ana00000050', titulo: 'WEG 7,5CV', canalId: ANA, situacao: 'aprovado', acervoChave: 'a_semfoto00000001', resumo: 'WEG · 7,5 cv · 2 polos' });
  const antes = (await versaoAtual()).versao;
  pedidosIA = [];
  // A imagem 4 (o 3º quadro) mostra o motor; a 2 não existe no YouTube (é ignorada)
  fotosPelaIA = {
    imagens: [
      { numero: 4, mostra: 'motor' },
      { numero: 2, mostra: 'selo' },
    ],
  };
  assert.equal(await fotosQueFaltam(), 1);
  const p = pedidosIA.find((x) => x.tipo === 'miniatura');
  assert.match(p.sistema, /o que ela mostra do motor/);
  assert.match(p.partes.at(-1).text, /WEG · 7,5 cv · 2 polos/);
  assert.deepEqual(
    p.partes.filter((x) => x.text?.startsWith('Imagem')).map((x) => x.text),
    ['Imagem 4:'],
  );
  const f = await AcervoMotor.findOne({ chave: 'a_semfoto00000001' }).lean();
  const id = createHash('sha1').update(imagemFalsa('ana00000050/maxres3')).digest('hex').slice(0, 16);
  assert.deepEqual(f.fotos, [{ id, tipo: 'motor' }]);
  assert.equal(f.foto, id);
  assert.notEqual((await versaoAtual()).versao, antes, 'o app baixa o pacote de novo e recebe a foto');
  assert.deepEqual((await VideoGarimpo.findOne({ videoId: 'ana00000050' }).lean()).imagens, fotosPelaIA.imagens);
  // Rodar de novo não chama a IA nem muda nada
  pedidosIA = [];
  assert.equal(await fotosQueFaltam(), 0);
  assert.equal(pedidosIA.length, 0);
});

/* ---------- vídeos novos e vídeos assistidos (pedido do dono, 17/12) ---------- */

test('vídeo novo de canal ainda sendo visto: conferido toda noite antes da fila, assistido primeiro e contado no painel', async () => {
  const BIA = 'UCbiabiabiabiabiabiabiab';
  CANAIS[BIA] = { titulo: 'Bia Motores', handle: '@biamotores', videos: 300 };
  ENVIOS[`UU${BIA.slice(2)}`] = { '': { ids: ['bia00000002', 'bia00000001'], proxima: 'p2' }, p2: { ids: ['bia00000003'] } };
  VIDEOS.bia00000002 = v('Rebobinagem motor 3 cv trifásico espiras passo fio', BIA);
  LEITURAS.bia00000002 = { motor: { marca: 'Kohlbach', potencia: '3 cv', fase: 'trifasico', canal: 36, passe: '1:7 1:9', espiras: '28', bitolaFio: '2x19' } };
  const agora = Date.now() + 3 * 24 * 3600_000;
  // Os outros canais acabaram de ser conferidos; só o vídeo deste teste é novo
  await CanalGarimpo.updateMany({}, { $set: { novosEm: new Date(agora) } });
  await VideoGarimpo.updateMany({}, { $unset: { novo: 1 } });
  await CanalGarimpo.create({
    canalId: BIA,
    titulo: 'Bia Motores',
    listaDeEnvios: `UU${BIA.slice(2)}`,
    ordem: 99,
    vistos: 50,
    proximaPagina: 'p2',
    ultimaVez: new Date(agora - 7 * 3600_000),
    novosEm: new Date(agora - 7 * 3600_000),
  });
  // Um vídeo antigo do canal na fila, com prioridade maior: sem o "novo", a IA assistiria ele antes
  await VideoGarimpo.create({ videoId: 'bia00000001', titulo: 'Motor 1 cv espiras', canalId: BIA, situacao: 'achado', preferido: true, prioridade: 2000, nota: 9, duracaoSeg: 300 });
  pedidosYoutube = [];
  const feito = await passoDoGarimpo(agora);
  assert.match(feito, /^conferiu os vídeos novos do canal preferido "Bia Motores": 1 novo\(s\), 1 servem/);
  assert.equal(pedidosYoutube.find((p) => p.caminho === 'playlistItems').pageToken, undefined, 'a 1ª página, onde entram os vídeos novos');
  assert.deepEqual(lidosPelaIA, [], 'conferir os vídeos novos vem antes de assistir a fila');
  let bia = await CanalGarimpo.findOne({ canalId: BIA }).lean();
  assert.equal(bia.proximaPagina, 'p2', 'a lista dos antigos continua de onde parou');
  assert.equal(bia.vistos, 50);
  assert.equal(bia.vistoTudo, false);
  assert.equal(bia.novosAchados, 1);
  assert.equal(new Date(bia.novosEm).getTime(), agora);
  assert.equal(new Date(bia.ultimoNovoEm).getTime(), agora);
  assert.equal((await VideoGarimpo.findOne({ videoId: 'bia00000002' }).lean()).novo, true);
  // O próximo passo assiste o vídeo novo, antes do antigo de prioridade maior; não confere de novo antes de 6 h
  pedidosYoutube = [];
  await passoDoGarimpo(agora + 60_000);
  assert.deepEqual(lidosPelaIA, ['bia00000002']);
  assert.equal(
    pedidosYoutube.some((p) => p.caminho === 'playlistItems'),
    false,
  );
  // O painel mostra quantos vídeos de cada canal a IA já assistiu
  const r = await api('GET', '/api/v2/admin/garimpo/canais', { token: fb('adm') });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  bia = r.json.data.find((c) => c.canalId === BIA);
  assert.equal(bia.assistidos, 1);
  assert.equal(bia.videos.achado, 1, 'o antigo continua na fila');
  const ana = r.json.data.find((c) => c.canalId === ANA);
  assert.equal(ana.assistidos, await VideoGarimpo.countDocuments({ canalId: ANA, lidoDia: { $exists: true }, youtubeId: { $exists: false }, situacao: { $nin: ['achado', 'lendo', 'erro'] } }));
  assert.ok(ana.assistidos >= 1);
  // Depois de 6 h confere de novo (a noite seguinte)
  pedidosYoutube = [];
  assert.match(await passoDoGarimpo(agora + 7 * 3600_000), /^conferiu os vídeos novos do canal preferido "Ana Bobinadora"/);
});

test('botão "Adicionar motores": a IA assiste agora até pôr no acervo o número de "Vídeos por dia" e para', async () => {
  const motorDoLote = (n) => ({ motor: { marca: 'Lote', potencia: `${n} cv`, fase: 'trifasico', canal: 60, passe: `1:${10 + n} 1:${12 + n}`, espiras: String(90 + n), bitolaFio: '2x21' } });
  for (const n of [1, 2, 3]) {
    VIDEOS[`lote000000${n}`] = v(`Rebobinagem motor ${n} cv espiras passo fio`, ANA);
    LEITURAS[`lote000000${n}`] = motorDoLote(n);
  }
  await VideoGarimpo.create(
    [1, 2, 3].map((n) => ({
      videoId: `lote000000${n}`,
      titulo: VIDEOS[`lote000000${n}`].titulo,
      canalId: ANA,
      situacao: 'achado',
      preferido: true,
      novo: true,
      prioridade: 5000 - n,
      nota: 9,
      duracaoSeg: 300,
    })),
  );
  // Só admin; "Vídeos por dia" 0 não deixa começar
  assert.equal((await api('POST', '/api/v2/admin/garimpo/adicionar-motores', { token: fb('ana') })).status, 403);
  await api('PUT', '/api/v2/admin/garimpo/ajustes', { token: fb('adm'), corpo: { videosPorDia: 0 } });
  const zero = await api('POST', '/api/v2/admin/garimpo/adicionar-motores', { token: fb('adm') });
  assert.equal(zero.status, 400);
  assert.equal(zero.json.codigo, 'QUANTOS_INVALIDO');
  await api('PUT', '/api/v2/admin/garimpo/ajustes', { token: fb('adm'), corpo: { videosPorDia: 2 } });
  const antes = await AcervoMotor.countDocuments({ origem: 'youtube' });
  lidosPelaIA = [];
  const r = await api('POST', '/api/v2/admin/garimpo/adicionar-motores', { token: fb('adm') });
  assert.equal(r.status, 202, JSON.stringify(r.json));
  assert.match(r.json.message, /pôr 2 motor\(es\) no acervo/);
  assert.equal(r.json.data.lote.pedidos, 2);
  // Enquanto roda: não começa outro, e o passo da madrugada espera
  await assert.rejects(adicionarMotoresAgora('adm'), (e) => e.codigo === 'JA_RODANDO');
  if ((await api('GET', '/api/v2/admin/garimpo', { token: fb('adm') })).json.data.lote.rodando) assert.match(await passoDoGarimpo(), /Adicionar motores/);
  await esperarLote();
  const e = (await api('GET', '/api/v2/admin/garimpo', { token: fb('adm') })).json.data;
  assert.equal(e.lote.rodando, false);
  assert.equal(e.lote.adicionados, 2);
  assert.equal(e.lote.assistidos, 2);
  assert.equal(e.lote.motivo, null, 'parou porque pôs os 2');
  assert.deepEqual(lidosPelaIA, ['lote0000001', 'lote0000002']);
  assert.equal(await AcervoMotor.countDocuments({ origem: 'youtube' }), antes + 2);
  assert.equal((await VideoGarimpo.findOne({ videoId: 'lote0000003' }).lean()).situacao, 'achado', 'o 3º fica para depois');
  assert.match(e.ultimoResultado, /^Adicionar motores: 2 de 2 no acervo, 2 vídeo\(s\) assistido\(s\)$/);
  // Fila sem mais vídeos que dão motor: para sozinho e diz por quê
  await VideoGarimpo.updateMany({ situacao: 'achado' }, { $set: { situacao: 'fora', motivo: 'teste' } });
  await api('PUT', '/api/v2/admin/garimpo/ajustes', { token: fb('adm'), corpo: { videosPorDia: 5 } });
  await adicionarMotoresAgora('adm');
  await esperarLote();
  const fim = (await api('GET', '/api/v2/admin/garimpo', { token: fb('adm') })).json.data.lote;
  assert.equal(fim.adicionados, 0);
  assert.match(fim.motivo, /os canais da lista não têm mais vídeo para assistir|páginas dos canais/);
  await AjusteGarimpo.updateOne({ _id: 'garimpo' }, { $set: { soCanais: false }, $unset: { videosPorDia: 1 } });
  await carregarAjustes();
});

/* ---------- nada do que foi dito fica de fora (pedido do dono, 17/12) ---------- */

test('o que foi dito e não tem campo vai para "Outros dados"; o que tem campo vai para o campo', () => {
  const motor = {
    marca: 'Arno',
    potencia: '1/2 cv',
    fase: 'Monofásico',
    rotacao: '1730/3500 rpm',
    ip: 'IP21',
    observacoes: 'motor de bomba de piscina',
    canal: '24',
    espiras: '60',
    bitolaFio: '22',
    passe: '1:3 1:5',
    bobinagem: { fases: 1, ranhuras: 24, polos: 4, tipoEnrolamento: 'conc', ligacao: 'partida=cp;rede=fn;saida=4' },
    outros: [
      { nome: 'Corrente a vazio', valor: '2,4', unidade: 'A' },
      { nome: 'Resistência da bobina', valor: '3,1', unidade: 'ohm' },
      { nome: 'Peso do fio', valor: '1,2', unidade: 'kg' },
    ],
  };
  const { ficha } = fichaDoVideo({ motor, video: { canal: 'Oficina do Zé', titulo: 'Arno 1/2 cv' } });
  assert.equal(ficha.io, 2.4, 'a corrente a vazio tem campo na ficha');
  assert.deepEqual(ficha.av, ['Dados tirados do vídeo deste motor. Confira no motor antes de rebobinar.'], 'o aviso não cita o canal');
  const ex = Object.fromEntries(ficha.ex.map((x) => [x.n, x.u ? `${x.v} ${x.u}` : x.v]));
  assert.deepEqual(ex, {
    'Grau de proteção': 'IP21',
    'Rotação (como foi dito)': '1730/3500 rpm',
    'Tipo de enrolamento': 'concêntrico',
    Partida: 'capacitor de partida',
    Rede: 'fase e neutro',
    'Cabos de saída': '4',
    Observações: 'motor de bomba de piscina',
    'Resistência da bobina': '3,1 ohm',
    'Peso do fio': '1,2 kg',
  });
  // A ficha guardada e a do app levam os "Outros dados"
  const doc = registroParaDoc(ficha, 'a_teste', undefined);
  assert.deepEqual(doc.extras.at(-1), { nome: 'Peso do fio', valor: '1,2', unidade: 'kg' });
  assert.equal(doc.correnteVazio, 2.4);
  assert.equal(docParaItemAcervo({ ...doc, origem: 'youtube' }).extras.length, 9);
  assert.equal('extras' in docParaItemAcervo({ chave: 'a_sem', enrolamentos: [] }), false, 'ficha sem outros dados não leva a lista no pacote');
  // Os outros dados dos dois pedaços de um vídeo longo somam
  const juntos = juntarMotores([
    { motor: { ...motor, outros: [{ nome: 'Peso do fio', valor: '1,2', unidade: 'kg' }] } },
    {
      motor: {
        ...motor,
        outros: [
          { nome: 'peso do fio', valor: '1,2', unidade: 'kg' },
          { nome: 'Verniz', valor: 'classe F' },
        ],
      },
    },
  ]);
  assert.equal(juntos.length, 1);
  assert.deepEqual(juntos[0].motor.outros, [
    { nome: 'Peso do fio', valor: '1,2', unidade: 'kg' },
    { nome: 'Verniz', valor: 'classe F' },
  ]);
  assert.equal(juntos[0].duvidas.includes('outros'), false);
});

test('a IA assiste e a ficha guarda os outros dados; a tela "Dados sem campo" junta pelo nome e diz como criar o campo', async () => {
  VIDEOS.extra000001 = v('Rebobinagem motor Eberle 3 cv espiras passo fio', ANA);
  LEITURAS.extra000001 = {
    motores: [
      {
        marca: 'Eberle',
        potencia: '3 cv',
        fase: 'trifasico',
        canal: 36,
        passe: '1:7 1:9 1:11',
        espiras: '33',
        bitolaFio: '2x20',
        outros: [
          { nome: 'Resistência da bobina', valor: 2.4, unidade: 'ohm' },
          { nome: 'Altura da cabeça de bobina', valor: 'uns 3 dedos' },
        ],
      },
    ],
  };
  await VideoGarimpo.create({ videoId: 'extra000001', titulo: VIDEOS.extra000001.titulo, canalId: ANA, situacao: 'achado', preferido: true, novo: true, prioridade: 9000, duracaoSeg: 300 });
  const lido = await lerProximoVideo();
  assert.equal(lido.videoId, 'extra000001');
  assert.equal(lido.situacao, 'aprovado');
  const ficha = await AcervoMotor.findOne({ chave: lido.acervoChave }).lean();
  assert.deepEqual(ficha.extras, [
    { nome: 'Resistência da bobina', valor: '2,4', unidade: 'ohm' },
    { nome: 'Altura da cabeça de bobina', valor: 'uns 3 dedos' },
  ]);
  // Outra ficha com o mesmo dado escrito de outro jeito e uma rotação de duas velocidades
  await AcervoMotor.create({
    chave: 'a_extra00000002',
    marca: 'WEG',
    tipo: 't',
    fase: 3,
    polos: 4,
    potenciaCv: 2,
    origem: 'youtube',
    extras: [
      { nome: 'resistencia da bobina', valor: '1,8', unidade: 'ohm' },
      { nome: 'Rotação (como foi dito)', valor: '1730/3500 rpm' },
    ],
  });
  assert.equal((await api('GET', '/api/v2/admin/painel/dados-sem-campo', { token: fb('ana') })).status, 403);
  const r = await api('GET', '/api/v2/admin/painel/dados-sem-campo', { token: fb('adm') });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const itens = r.json.data.itens;
  const resistencia = itens.find((x) => x.chave === 'resistencia da bobina');
  assert.equal(itens[0], resistencia, 'o mais frequente primeiro');
  assert.equal(resistencia.vezes, 2);
  assert.equal(resistencia.totalFichas, 2);
  assert.deepEqual(resistencia.exemplos, ['2,4', '1,8']);
  assert.deepEqual(resistencia.sugestao, { campo: 'resistenciaBobina', tipo: 'Number', unidade: 'ohm' });
  assert.equal(resistencia.jaTemCampo, false);
  assert.equal(resistencia.passos.length, 7);
  assert.match(resistencia.passos[0].oQue, /resistenciaBobina: Number, \/\/ Resistência da bobina \(ohm\)/);
  const altura = itens.find((x) => x.chave === 'altura da cabeca de bobina');
  assert.deepEqual(altura.sugestao, { campo: 'alturaCabecaBobina', tipo: 'String', unidade: null });
  const rotacao = itens.find((x) => x.chave === 'rotacao como foi dito');
  assert.equal(rotacao.jaTemCampo, true);
  assert.equal(rotacao.sugestao.campo, 'rpm');
  assert.match(rotacao.motivo, /guarda uma rotação só/);
  assert.equal(rotacao.passos.length, 2);
  // A ficha do app e do painel mostram os outros dados
  const doPainel = await api('GET', `/api/v2/admin/painel/acervo/${lido.acervoChave}`, { token: fb('adm') });
  assert.equal(doPainel.json.data.ficha?.extras?.length ?? doPainel.json.data.extras?.length, 2);
});
