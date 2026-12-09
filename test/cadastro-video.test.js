/**
 * Cadastro por vídeo (09/12/2026): link do YouTube ou arquivo da galeria, lido em segundo plano, com a IA falsa.
 * O vídeo de teste é gerado pelo ffmpeg (sem ele, os testes do arquivo ficam de fora). Banco próprio
 * (onze-motores-test-video).
 */
import './_suporte/ambiente-video.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import http from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import { buildApp } from '../src/app.js';
import { definirFonteCertificados } from '../src/services/firebaseAuth.service.js';
import { ErroLeituraIA } from '../src/services/leituraIA.service.js';
import { definirChamadaGemini } from '../src/services/leituraVideo.service.js';
import { esperarLeiturasDeVideo, retomarLeiturasDeVideo } from '../src/services/cadastroPorVideo.service.js';
import { esperarMiniaturas } from '../src/services/miniaturaMotor.service.js';
import { obterProvedorArmazenamento, urlDoArquivo } from '../src/services/armazenamento.service.js';
import { ferramentasDeVideo, motivoDoYtdlp } from '../src/services/videoFerramentas.service.js';
import {
  amostrarQuadros,
  escolherFotos,
  etapasDaLeitura,
  idDoYoutube,
  juntarDadosDasImagens,
  leituraDoVideo,
  linkNoTempo,
  motorParecido,
  mudancasDoMotor,
  observacaoDoVideo,
  progressoDaLeitura,
  segundos,
  tempoNaTela,
  temposDoShowinfo,
  INSTRUCAO_VIDEO,
  INSTRUCAO_VIDEO_PELO_LINK,
} from '../src/utils/leituraVideo.js';
import User from '../src/models/User.js';
import Motor from '../src/models/Motor.js';
import Arquivo from '../src/models/Arquivo.js';
import LeituraVideo from '../src/models/LeituraVideo.js';
import Subscription from '../src/models/Subscription.js';
import AppConfig from '../src/models/AppConfig.js';
import UsoDiario from '../src/models/UsoDiario.js';
import { diaDeHoje } from '../src/constants/recursos.js';
import { criarEmissor } from './_suporte/firebase.js';

const BANCO = 'onze-motores-test-video';
const PASTA = process.env.VIDEO_IA_PASTA;
let servidor;
// Faz as vezes do site de imagens do YouTube: só os vídeos bbbbbbbbbbb e kkkkkkkkkkk têm imagens (a miniatura, a 1 em 1280 px e a 2
// só em 480 px; a 3 não existe).
let miniaturas;
const jpegFalso = (byte) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(6000, byte)]);
const MINIATURA = jpegFalso(7);
const IMAGENS_DO_YOUTUBE = { 'maxresdefault.jpg': MINIATURA, 'maxres1.jpg': jpegFalso(1), 'hq2.jpg': jpegFalso(2) };
let base;
let video = null; // Buffer do vídeo de teste (null sem ffmpeg)
const emissor = criarEmissor();
const fb = (uid) => emissor.emitir({ sub: uid, email: `${uid}@t.com` });

async function api(metodo, caminho, { token, corpo, cru, tipo, cabecalhos = {} } = {}) {
  const resp = await fetch(base + caminho, {
    method: metodo,
    headers: {
      ...(corpo !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(cru !== undefined ? { 'Content-Type': tipo } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...cabecalhos,
    },
    body: corpo !== undefined ? JSON.stringify(corpo) : cru,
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
const pedirLink = (uid, url) => api('POST', '/api/v2/motores/ler-video', { token: fb(uid), corpo: { url } });
const enviar = (uid, cru, tipo = 'video/mp4', nome = 'Motor WEG.mp4') =>
  api('POST', '/api/v2/motores/ler-video/arquivo', { token: fb(uid), cru, tipo, cabecalhos: { 'X-Nome-Arquivo': encodeURIComponent(nome) } });
const verLeitura = (uid, id) => api('GET', `/api/v2/motores/ler-video/${id}`, { token: fb(uid) });
const escolher = (uid, id, acao) => api('POST', `/api/v2/motores/ler-video/${id}/escolha`, { token: fb(uid), corpo: { acao } });

/** [largura, altura] de um JPEG (marcador SOF). */
function tamanhoDoJpeg(b) {
  let i = 2;
  while (i < b.length) {
    const marcador = b[i + 1];
    const tamanho = b.readUInt16BE(i + 2);
    if (marcador >= 0xc0 && marcador <= 0xc3) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + tamanho;
  }
  return null;
}

const TRANSCRICAO = {
  transcricao: [
    { inicio: 3.5, fim: 7, texto: 'Trinta e seis ranhuras, passo 1-8-10, quarenta espiras.' },
    { inicio: 0, fim: 3, texto: 'Motor WEG de 1 cv, quatro polos.' },
  ],
};
const MOTOR = {
  titulo: 'Rebobinagem do WEG 1 cv',
  textosNaTela: [{ tempo: 2, texto: 'WEG 1CV' }],
  cenas: [{ tempo: 4, descricao: 'placa do motor' }],
  motor: { marca: 'WEG', potencia: '1 cv', canal: 36, passe: '1-8-10', espiras: '40', fase: 'trifasico', campoEstranho: 'x' },
  evidencias: [
    { campo: 'espiras', tempo: 5, fonte: 'fala', trecho: 'quarenta espiras' },
    { campo: 'marca', tempo: '0:02', fonte: 'tela', trecho: 'WEG 1CV' },
    { campo: 'naoExiste', tempo: 1, fonte: 'fala', trecho: 'x' },
  ],
  // A melhor primeiro; o 6.5 é quase o 6 (fica de fora) e o 99 passa do fim do vídeo.
  fotosMotor: [6, 6.5, 8, 99],
  fotosPlaca: [4, '0:09'],
  duvidas: ['espiras'],
  maisDeUmMotor: false,
};

let pedidos = [];
// Os pedidos da miniatura da lista rodam em segundo plano: ficam à parte para não se misturar com os da leitura.
let pedidosMiniatura = [];
let respostas = {};
const padrao = () => ({
  transcricao: async () => JSON.stringify(TRANSCRICAO),
  motor: async () => '```json\n' + JSON.stringify(MOTOR) + '\n```',
  link: async () => JSON.stringify({ ...MOTOR, ...TRANSCRICAO, fotosMotor: [], fotosPlaca: [] }),
  dados: async () => JSON.stringify({ motor: {} }),
  // Sem capa e sem foto marcada: a IA não decide e fica a miniatura que já estava.
  miniatura: async () => JSON.stringify({ capa: null, semMotor: [] }),
});

before(async () => {
  assert.ok(process.env.MONGODB_URI.endsWith(`/${BANCO}`));
  await mongoose.connect(process.env.MONGODB_URI);
  await mongoose.connection.dropDatabase();
  await mongoose.syncIndexes();
  definirFonteCertificados(emissor.fonte);
  respostas = padrao();
  definirChamadaGemini(async (p) => {
    (p.tipo === 'miniatura' ? pedidosMiniatura : pedidos).push(p);
    return { texto: await respostas[p.tipo](p), modelo: 'gemini-falso' };
  });
  await User.create(['ana', 'beto', 'caio', 'dani', 'adm'].map((uid) => ({ uid, email: `${uid}@t.com`, name: uid, ...(uid === 'adm' ? { role: 'admin' } : {}) })));
  await Subscription.create(['ana', 'dani'].map((uid) => ({ uid, status: 'active', plan: 'monthly', endDate: new Date('2099-01-01') })));
  await AppConfig.create({ key: 'settings', pricing: { monthly: 29.9, annual: 288 }, freeTier: { maxMotors: 3 }, general: { minVersion: '2.0.0' } });
  const app = buildApp();
  servidor = await new Promise((ok) => {
    const s = app.listen(0, '127.0.0.1', () => ok(s));
  });
  base = `http://127.0.0.1:${servidor.address().port}`;
  miniaturas = await new Promise((ok) => {
    const s = http.createServer((req, res) => {
      const nome = (req.url.match(/^\/vi\/(?:bbbbbbbbbbb|kkkkkkkkkkk)\/(.+)$/) ?? [])[1] ?? '';
      if (IMAGENS_DO_YOUTUBE[nome]) {
        res.writeHead(200, { 'Content-Type': 'image/jpeg' });
        return res.end(IMAGENS_DO_YOUTUBE[nome]);
      }
      res.writeHead(404, { 'Content-Type': 'image/jpeg' }).end(Buffer.alloc(1097));
    });
    s.listen(0, '127.0.0.1', () => ok(s));
  });
  process.env.YOUTUBE_MINIATURA_URL = `http://127.0.0.1:${miniaturas.address().port}/vi`;

  // Vídeo de teste: 10 s, imagem que muda e um tom (o ffmpeg do computador; sem ele, os testes do arquivo pulam).
  const f = await ferramentasDeVideo();
  if (f.ffmpeg && f.ffprobe) {
    await fs.mkdir(PASTA, { recursive: true });
    const destino = path.join(PASTA, 'teste.mp4');
    const r = spawnSync(
      'ffmpeg',
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-f',
        'lavfi',
        '-i',
        'testsrc=duration=10:size=1280x720:rate=25',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=10',
        '-shortest',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        destino,
      ],
      { windowsHide: true },
    );
    if (r.status === 0) video = await fs.readFile(destino);
  }
});

after(async () => {
  await esperarLeiturasDeVideo();
  await esperarMiniaturas();
  servidor.closeAllConnections();
  miniaturas.closeAllConnections();
  await new Promise((ok) => miniaturas.close(ok));
  await new Promise((ok) => servidor.close(ok));
  definirFonteCertificados();
  definirChamadaGemini();
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  await fs.rm(PASTA, { recursive: true, force: true });
});

test('link do YouTube: id de todos os formatos; o que não é YouTube fica de fora', () => {
  const id = 'dQw4w9WgXcQ';
  for (const url of [
    `https://www.youtube.com/watch?v=${id}`,
    `https://youtube.com/watch?v=${id}&t=42s`,
    `https://m.youtube.com/watch?v=${id}`,
    `https://youtu.be/${id}?si=abc`,
    `youtu.be/${id}`,
    `https://www.youtube.com/shorts/${id}`,
    `https://www.youtube.com/live/${id}`,
    `https://www.youtube.com/embed/${id}`,
  ]) {
    assert.equal(idDoYoutube(url), id, url);
  }
  for (const url of [
    '',
    'https://vimeo.com/123',
    `https://youtube.com.evil.com/watch?v=${id}`,
    'https://www.youtube.com/watch?v=curto',
    'javascript:alert(1)',
    `https://user:x@youtu.be/${id}`,
    null,
  ]) {
    assert.equal(idDoYoutube(url), null, String(url));
  }
  assert.equal(linkNoTempo(id, 75.8), `https://www.youtube.com/watch?v=${id}&t=75s`);
});

test('tempos: segundos de vários jeitos, texto m:ss, tempos do ffmpeg e quadros espalhados', () => {
  assert.equal(segundos(12.345), 12.3);
  assert.equal(segundos('75'), 75);
  assert.equal(segundos('75s'), 75);
  assert.equal(segundos('1:15'), 75);
  assert.equal(segundos('01:01:15'), 3675);
  assert.equal(segundos('1:15,5'), 75.5);
  assert.equal(segundos(-1), undefined);
  assert.equal(segundos('depois'), undefined);
  assert.equal(tempoNaTela(75), '1:15');
  assert.equal(tempoNaTela(3675), '1:01:15');

  const log = '[Parsed_showinfo_1 @ 0x1] n:   0 pts:      0 pts_time:0       duration:512\n[Parsed_showinfo_1 @ 0x1] n:   1 pts: 25600 pts_time:2.04    duration:512';
  assert.deepEqual(temposDoShowinfo(log), [0, 2.04]);

  const quadros = Array.from({ length: 10 }, (_, i) => ({ tempo: i }));
  const quatro = amostrarQuadros(quadros, 4).map((q) => q.tempo);
  assert.equal(quatro.length, 4);
  assert.equal(quatro[0], 0);
  assert.equal(quatro.at(-1), 9);
  assert.equal(amostrarQuadros(quadros, 20).length, 10);

  // O texto do pedido leva os campos do motor nos dois jeitos (quadros e link).
  assert.ok(INSTRUCAO_VIDEO.includes('bitolaFio') && INSTRUCAO_VIDEO_PELO_LINK.includes('bitolaFio'));
  assert.ok(INSTRUCAO_VIDEO_PELO_LINK.includes('"transcricao"') && !INSTRUCAO_VIDEO.includes('"transcricao"'));
  assert.equal(motivoDoYtdlp('ERROR: [youtube] x: Sign in to confirm you’re not a bot'), 'youtube-bloqueou');
  assert.equal(motivoDoYtdlp('ERROR: [youtube] x: Private video'), 'video-privado');
  assert.equal(motivoDoYtdlp('ERROR: [youtube] x: Video unavailable'), 'video-indisponivel');
  // Erro de rede ("webpage" tem "age" dentro) e formato escondido caem na leitura pelo link; vídeo para maiores não.
  assert.equal(motivoDoYtdlp('ERROR: [youtube] x: Unable to download webpage: timed out'), 'download-falhou');
  assert.equal(motivoDoYtdlp('ERROR: [youtube] x: Requested format is not available'), 'download-falhou');
  assert.equal(motivoDoYtdlp('ERROR: [youtube] x: Sign in to confirm your age. This video may be inappropriate for some users.'), 'video-indisponivel');
});

test('resposta da IA vira a leitura: transcrição em ordem, campos do motor validados, evidências só do que entrou', () => {
  const l = leituraDoVideo({ ...MOTOR, ...TRANSCRICAO }, { duracao: 10 });
  assert.deepEqual(
    l.transcricao.map((t) => t.inicio),
    [0, 3.5],
  );
  assert.equal(l.motor.marca, 'WEG');
  assert.equal(l.motor.fase, 'Trifásico');
  assert.equal(l.motor.canal, '36');
  assert.equal(l.motor.campoEstranho, undefined);
  assert.deepEqual(
    l.evidencias.map((e) => [e.campo, e.tempo, e.fonte]),
    [
      ['marca', 2, 'tela'],
      ['espiras', 5, 'fala'],
    ],
  );
  assert.deepEqual(l.duvidas, ['espiras']);
  assert.deepEqual(l.fotosMotor, [6, 8]);
  assert.deepEqual(l.fotosPlaca, [4, 9]);
  // O jeito antigo (uma foto só) ainda vale.
  assert.deepEqual(leituraDoVideo({ motor: { marca: 'WEG' }, fotoMotor: 3, fotoPlaca: null }).fotosMotor, [3]);
  // Pelo link: só as imagens do YouTube que mostram o motor ou o selo, uma vez cada.
  assert.deepEqual(
    leituraDoVideo({
      motor: { marca: 'WEG' },
      imagensDoYoutube: [
        { numero: '2', mostra: 'etiqueta' },
        { numero: 1, mostra: 'outro' },
        { numero: 2, mostra: 'motor' },
        { numero: 3, mostra: 'Motor' },
        { numero: 40, mostra: 'motor' },
      ],
    }).imagensDoYoutube,
    [
      { numero: 2, mostra: 'selo' },
      { numero: 3, mostra: 'motor' },
    ],
  );
  // As 3 fotos: a capa (miniatura), o motor e o selo; o selo nítido escolhe primeiro (o quadro do motor colado nele sai).
  const fotos = (c) => escolherFotos(c).map((f) => `${f.tipo}:${f.tempo ?? f.numero ?? ''}`);
  assert.deepEqual(fotos({ fotosMotor: [6, 8], fotosPlaca: [4, 9] }), ['motor:6', 'motor:8', 'placa:4']);
  assert.deepEqual(fotos({ comMiniatura: true, fotosMotor: [6, 8], fotosPlaca: [6.5, 9] }), ['miniatura:', 'motor:8', 'placa:6.5']);
  assert.deepEqual(
    fotos({
      comMiniatura: true,
      imagens: [
        { numero: 2, mostra: 'selo' },
        { numero: 1, mostra: 'motor' },
      ],
    }),
    ['miniatura:', 'motor:1', 'placa:2'],
  );
  assert.deepEqual(fotos({ fotosMotor: [6, 8, 10], fotosPlaca: [] }), ['motor:6', 'motor:8', 'motor:10']);
  assert.deepEqual(fotos({ comMiniatura: true }), ['miniatura:']);
  assert.equal(leituraDoVideo({ naoEMotor: true, titulo: 'Receita de bolo' }).naoEMotor, true);

  const nota = observacaoDoVideo({ titulo: 'Rebobinagem', duvidas: ['espiras', 'bitolaFio'], quando: new Date('2026-12-09T15:00:00Z') });
  assert.equal(nota, 'Cadastrado automaticamente a partir do vídeo "Rebobinagem" em 09/12/2026. Confira os dados. Ficamos em dúvida em: espiras, fio.');

  const pelaLink = etapasDaLeitura({ origem: 'youtube', estado: 'pronto', puladas: ['baixando', 'cortando', 'transcrevendo'] });
  assert.deepEqual(
    pelaLink.map((e) => e.estado),
    ['pulado', 'pulado', 'pulado', 'feito', 'feito'],
  );
  const comErro = etapasDaLeitura({ origem: 'arquivo', estado: 'erro', etapaDoErro: 'transcrevendo' });
  assert.deepEqual(
    comErro.map((e) => e.estado),
    ['feito', 'feito', 'erro', 'falta', 'falta'],
  );
  assert.equal(comErro[0].titulo, 'Receber o vídeo');
});

test('motor parecido: potência e mais duas (rotação, ranhuras ou marca), nada diferente; o que muda; o que se lê de perto', () => {
  const novo = { marca: 'WEG', potencia: '1 cv', canal: '36', passe: '1-8-10', espiras: '42', fase: 'Trifásico', bitolaFio: '2x20 AWG' };
  const motores = [
    { _id: 'a', marca: 'Weg Motores', potencia: '1,0 CV', canal: '36', espiras: '40', fase: 'Trifásico', passe: '1 - 8 - 10' },
    { _id: 'b', marca: 'WEG', potencia: '2 cv', canal: '36' },
    { _id: 'c', marca: 'Eberle', potencia: '1 cv', canal: '36', rotacao: '1750' },
    { _id: 'd', potencia: '1cv', canal: '36', rotacao: '1730 rpm', videoUrl: 'https://www.youtube.com/watch?v=zzzzzzzzzzz' },
    { _id: 'e', marca: 'WEG', potencia: '1 cv' },
  ];
  assert.deepEqual(motorParecido(novo, motores), { motor: motores[0], mesmoVideo: false, iguais: ['potencia', 'canal', 'marca', 'fase'] });
  // O motor que já tem o mesmo vídeo ganha sempre.
  assert.equal(motorParecido(novo, motores, { videoId: 'zzzzzzzzzzz' }).motor._id, 'd');
  // Só a potência e a marca não bastam; potência diferente nunca é o mesmo.
  assert.equal(motorParecido({ marca: 'WEG', potencia: '1 cv' }, [motores[4]]), null);
  assert.equal(motorParecido(novo, [motores[1], motores[2]]), null);
  assert.equal(motorParecido(novo, []), null);
  // Com a rotação: 1730 e 1740 rpm são 4 polos.
  assert.equal(motorParecido({ potencia: '1 cv', rotacao: '1740', canal: 36 }, [motores[3]]).motor._id, 'd');

  // O que muda: só o que veio e está diferente ("Weg Motores" e "WEG" são a mesma marca; "1,0 CV" e "1 cv" também).
  const mudou = mudancasDoMotor(motores[0], { ...novo, possuiAuxiliar: true, auxiliar: { capacitor: '20 uF' } });
  assert.deepEqual(
    mudou.map((m) => [m.campo, m.antes, m.depois]),
    [
      ['espiras', '40', '42'],
      ['bitolaFio', '', '2x20 AWG'],
      ['possuiAuxiliar', '', 'sim'],
      ['auxiliar', '', 'capacitor 20 uF'],
    ],
  );
  assert.deepEqual(
    mudancasDoMotor({ bobinagem: { ranhuras: 36, polos: 4 } }, { bobinagem: { ranhuras: 36, polos: 4, passos: [8, 10], fios: [{ quantidade: 2, awg: 20 }] } })[0].depois,
    '36 ranhuras, 4 polos, passo 8/10, fio 2x 20 AWG',
  );

  // Lido de perto: preenche o que faltava, troca o que estava diferente (com dúvida) e a evidência vira a imagem.
  const lido = leituraDoVideo(
    { motor: { marca: 'WEG', potencia: '1 cv', espiras: '40' }, evidencias: [{ campo: 'espiras', tempo: 5, fonte: 'fala', trecho: 'quarenta' }], quadrosComDados: [5, 5.5, 9, '0:12', 20] },
    { duracao: 30 },
  );
  assert.deepEqual(lido.quadrosComDados, [5, 9, 12, 20]);
  const junto = juntarDadosDasImagens(
    lido,
    { motor: { espiras: '41', bitolaFio: '2x20 AWG', potencia: '1cv', observacoes: 'Cliente João' }, evidencias: [{ campo: 'bitolaFio', tempo: 9, trecho: '2x20' }] },
    { duracao: 30, tempos: [5, 9] },
  );
  assert.deepEqual(junto.motor, { marca: 'WEG', potencia: '1 cv', espiras: '41', bitolaFio: '2x20 AWG', observacoes: 'Cliente João' });
  assert.deepEqual(junto.duvidas, ['espiras']);
  assert.deepEqual(
    junto.evidencias.map((e) => [e.campo, e.tempo, e.fonte, e.trecho]),
    [
      ['espiras', 5, 'imagem', 'Lido de perto na imagem do vídeo'],
      ['bitolaFio', 9, 'imagem', '2x20'],
    ],
  );
  assert.deepEqual(juntarDadosDasImagens(lido, null).motor, lido.motor);
  assert.deepEqual(juntarDadosDasImagens(lido, { motor: { espiras: '40' } }).motor, lido.motor);

  // A leitura que espera a escolha: a última etapa ainda falta; a que ficou como estava: a última foi pulada.
  assert.deepEqual(
    etapasDaLeitura({ estado: 'escolher', origem: 'arquivo' }).map((e) => e.estado),
    ['feito', 'feito', 'feito', 'feito', 'falta'],
  );
  assert.deepEqual(
    etapasDaLeitura({ estado: 'cancelado', origem: 'arquivo' }).map((e) => e.estado),
    ['feito', 'feito', 'feito', 'feito', 'pulado'],
  );
  assert.deepEqual(progressoDaLeitura({ estado: 'escolher' }), { progresso: 99 });
  assert.match(INSTRUCAO_VIDEO, /caderno/);
  assert.match(INSTRUCAO_VIDEO, /"quadrosComDados"/);
  assert.match(INSTRUCAO_VIDEO_PELO_LINK, /leia os dados escritos nelas também/);
  assert.doesNotMatch(INSTRUCAO_VIDEO_PELO_LINK, /quadrosComDados/);
  assert.equal(observacaoDoVideo({ titulo: 'X', atualizado: true, quando: new Date('2026-12-09T15:00:00Z') }), 'Atualizado automaticamente a partir do vídeo "X" em 09/12/2026. Confira os dados.');
});

test('porcentagem e quanto falta: anda pelas etapas, usa o andamento de verdade e não passa de 99 antes do fim', () => {
  const agora = Date.parse('2026-12-09T15:00:00Z');
  const desde = (seg) => new Date(agora - seg * 1000);
  // Vídeo da galeria de 100 s: cortar 25 s, transcrever 21 s, entender 33 s, cadastrar 15 s (94 s ao todo).
  const base = { origem: 'arquivo', duracao: 100 };
  assert.deepEqual(progressoDaLeitura({ ...base, estado: 'na-fila' }, agora), { progresso: 0, faltaSegundos: 94 });
  // Corte com o andamento de verdade (metade em 10 s): falta o resto do corte no mesmo ritmo e as outras etapas.
  assert.deepEqual(progressoDaLeitura({ ...base, estado: 'cortando', etapaDesde: desde(10), fracao: 0.5 }, agora), { progresso: 13, faltaSegundos: 79 });
  // Etapa da IA: pelo tempo que já passou contra o previsto.
  assert.deepEqual(progressoDaLeitura({ ...base, estado: 'entendendo', etapaDesde: desde(10) }, agora), { progresso: 59, faltaSegundos: 38 });
  // Passou muito do previsto: a etapa para em 95% e ainda falta um pouco.
  assert.deepEqual(progressoDaLeitura({ ...base, estado: 'entendendo', etapaDesde: desde(500) }, agora), { progresso: 82, faltaSegundos: 17 });
  assert.deepEqual(progressoDaLeitura({ ...base, estado: 'pronto' }, agora), { progresso: 100, faltaSegundos: 0 });
  assert.deepEqual(progressoDaLeitura({ ...base, estado: 'erro', etapaDoErro: 'transcrevendo' }, agora), { progresso: 26 });
  // Pelo link (sem baixar nem cortar): só a IA assistindo e o cadastro.
  const link = { origem: 'youtube', via: 'link', duracao: 100, puladas: ['baixando', 'cortando', 'transcrevendo'], estado: 'entendendo', etapaDesde: desde(20) };
  assert.deepEqual(progressoDaLeitura(link, agora), { progresso: 46, faltaSegundos: 23 });
});

test('pedido: link inválido, IA desligada, função paga, limite de motores, arquivo que não é vídeo, grande demais', async () => {
  let r = await pedirLink('ana', 'https://vimeo.com/123');
  assert.deepEqual([r.status, r.json.codigo], [400, 'LINK_INVALIDO']);

  process.env.GEMINI_API_KEY = '';
  try {
    r = await pedirLink('ana', 'https://youtu.be/aaaaaaaaaaa');
    assert.deepEqual([r.status, r.json.codigo], [503, 'IA_DESLIGADA']);
  } finally {
    process.env.GEMINI_API_KEY = 'chave-de-teste';
  }

  // Quem não paga: a função começa paga.
  r = await pedirLink('beto', 'https://youtu.be/aaaaaaaaaaa');
  assert.deepEqual([r.status, r.json.codigo, r.json.recurso], [403, 'RECURSO_PAGO', 'motorPorVideo']);

  // Plano gratuito cheio (3 motores): nem lê, porque não daria para cadastrar.
  await Motor.create([1, 2, 3].map((i) => ({ uid: 'caio', marca: `M${i}` })));
  r = await pedirLink('caio', 'https://youtu.be/aaaaaaaaaaa');
  assert.deepEqual([r.status, r.json.codigo], [403, 'LIMITE_MOTORES']);
  await Motor.deleteMany({ uid: 'caio' });

  r = await enviar('ana', Buffer.from('não sou vídeo'), 'text/plain');
  assert.deepEqual([r.status, r.json.codigo], [415, 'NAO_E_VIDEO']);
  r = await enviar('ana', Buffer.from('isto diz que é vídeo, mas não é nada'), 'video/mp4');
  assert.deepEqual([r.status, r.json.codigo], [415, 'NAO_E_VIDEO']);

  process.env.VIDEO_IA_MAX_MB = '1';
  try {
    r = await enviar('ana', Buffer.alloc(2 * 1024 * 1024), 'video/mp4');
    assert.deepEqual([r.status, r.json.codigo, r.json.limiteBytes], [413, 'ARQUIVO_GRANDE', 1024 * 1024]);
  } finally {
    delete process.env.VIDEO_IA_MAX_MB;
  }
  assert.equal(await LeituraVideo.countDocuments({}), 0);
  // Nada ficou na pasta dos recebidos.
  const recebidos = await fs.readdir(path.join(PASTA, 'recebidos')).catch(() => []);
  assert.deepEqual(recebidos, []);
  // Sem login: 401.
  assert.equal((await api('POST', '/api/v2/motores/ler-video', { corpo: { url: 'https://youtu.be/aaaaaaaaaaa' } })).status, 401);
});

test('vídeo da galeria: corta em quadros, transcreve, a IA entende e o motor é cadastrado com a foto do vídeo', async (t) => {
  if (!video) return t.skip('ffmpeg não está instalado neste computador');
  pedidos = [];
  const r = await enviar('ana', video, 'video/mp4', 'Motor WEG 1cv.mp4');
  assert.equal(r.status, 202);
  assert.equal(r.json.leitura.origem, 'arquivo');
  assert.equal(r.json.leitura.nomeArquivo, 'Motor WEG 1cv.mp4');
  assert.equal(r.json.leitura.estado, 'na-fila');
  assert.equal(r.json.leitura.arquivoTemp, undefined);
  await esperarLeiturasDeVideo();

  const { json } = await verLeitura('ana', r.json.leitura.id);
  const l = json.leitura;
  assert.equal(l.estado, 'pronto', JSON.stringify(l.erro));
  assert.equal(l.via, 'download');
  assert.equal(l.duracao, 10);
  assert.ok(l.quadros >= 5, `quadros: ${l.quadros}`);
  assert.deepEqual(
    l.etapas.map((e) => e.estado),
    ['feito', 'feito', 'feito', 'feito', 'feito'],
  );
  assert.deepEqual(
    l.transcricao.map((x) => x.texto),
    [TRANSCRICAO.transcricao[1].texto, TRANSCRICAO.transcricao[0].texto],
  );
  assert.deepEqual(l.textosNaTela, [{ tempo: 2, texto: 'WEG 1CV' }]);
  assert.equal(l.evidencias.length, 2);
  assert.deepEqual(
    l.fotos.map((f) => [f.tipo, f.tempo]),
    [
      ['motor', 6],
      ['motor', 8],
      ['placa', 4],
    ],
  );
  assert.equal(l.progresso, 100);

  // O que foi para a IA: o áudio inteiro e depois os quadros, cada um com o tempo, junto da transcrição.
  const [transcrever, entender] = pedidos;
  assert.equal(transcrever.tipo, 'transcricao');
  assert.equal(transcrever.partes[0].inlineData.mimeType, 'audio/mp3');
  assert.ok(transcrever.partes[0].inlineData.data.length > 1000);
  assert.equal(entender.tipo, 'motor');
  assert.ok(entender.partes[0].text.includes('[0–3] Motor WEG de 1 cv'));
  const marcas = entender.partes.filter((p) => /^Quadro em [\d.]+ s:$/.test(p.text ?? ''));
  assert.equal(marcas.length, l.quadros);
  assert.equal(entender.partes.filter((p) => p.inlineData?.mimeType === 'image/jpeg').length, l.quadros);

  // O motor, na conta de quem mandou.
  const m = await Motor.findById(l.motorId).lean();
  assert.equal(m.uid, 'ana');
  assert.equal(m.marca, 'WEG');
  assert.equal(m.fase, 'Trifásico');
  assert.equal(String(m.leituraVideoId), l.id);
  assert.equal(m.videoUrl, undefined);
  // O selo mais legível é a foto da placa; as do motor vêm primeiro (a primeira é a capa). No máximo 3 fotos.
  assert.equal(m.fotoPlacaUrl, l.fotos[2].url);
  assert.deepEqual(m.fotosMotorUrls, [l.fotos[0].url, l.fotos[1].url]);
  assert.equal(m.totalFotos, 3);
  assert.match(m.observacoes, /^Cadastrado automaticamente a partir do vídeo \(Motor WEG 1cv\.mp4\) em \d{2}\/\d{2}\/\d{4}\. Confira os dados\. Ficamos em dúvida em: espiras\.$/);
  // As fotos estão guardadas e abrem.
  assert.equal(await Arquivo.countDocuments({ uid: 'ana', finalidade: { $in: ['motor-placa', 'motor-foto'] } }), 3);
  const foto = await fetch(l.fotos[0].url.replace(/^https?:\/\/[^/]+/, base));
  assert.equal(foto.status, 200);
  assert.equal(foto.headers.get('content-type'), 'image/jpeg');
  // Na resolução do vídeo (1280 de largura), não na dos quadros que foram para a IA (960).
  assert.deepEqual(tamanhoDoJpeg(Buffer.from(await foto.arrayBuffer())), [1280, 720]);

  // O vídeo recebido e a pasta de trabalho foram apagados.
  assert.equal((await LeituraVideo.findById(l.id).lean()).arquivoTemp, undefined);
  assert.deepEqual(await fs.readdir(path.join(PASTA, 'recebidos')), []);
  assert.equal((await fs.readdir(PASTA)).filter((n) => /^[a-f0-9]{24}$/.test(n)).length, 0);

  // Outra conta não vê a leitura enquanto não puder ver motores... aqui o motor já foi cadastrado: vê.
  assert.equal((await verLeitura('beto', l.id)).status, 200);
  assert.equal((await verLeitura('beto', '000000000000000000000000')).status, 404);
  assert.equal((await verLeitura('beto', 'nao-e-id')).status, 404);
});

test('vídeo da galeria de novo: lê de perto as imagens com dados escritos; a conta já tem o motor, então pergunta; deixar como está apaga as fotos', async (t) => {
  if (!video) return t.skip('ffmpeg não está instalado neste computador');
  const antes = await Motor.find({ uid: 'ana' }).lean();
  assert.equal(antes.length, 1);
  pedidos = [];
  respostas.motor = async () => JSON.stringify({ ...MOTOR, quadrosComDados: [5, '0:09'] });
  respostas.dados = async () => JSON.stringify({ motor: { bitolaFio: '2x20 AWG', espiras: '42' }, evidencias: [{ campo: 'bitolaFio', tempo: 9, trecho: '2x20 AWG' }] });
  try {
    const r = await enviar('ana', video, 'video/mp4', 'Motor WEG de novo.mp4');
    assert.equal(r.status, 202);
    await esperarLeiturasDeVideo();
    const l = (await verLeitura('ana', r.json.leitura.id)).json.leitura;
    assert.equal(l.estado, 'escolher', JSON.stringify(l.erro));
    // A segunda olhada: as 2 imagens com dados, de perto e na resolução do vídeo.
    const dados = pedidos.find((p) => p.tipo === 'dados');
    assert.deepEqual(
      dados.partes.filter((x) => x.text?.startsWith('Foto')).map((x) => x.text),
      ['Foto do vídeo em 5 s:', 'Foto do vídeo em 9 s:'],
    );
    assert.deepEqual(tamanhoDoJpeg(Buffer.from(dados.partes.find((x) => x.inlineData).inlineData.data, 'base64')), [1280, 720]);
    // O que leu de perto entrou: o fio (que faltava) e as espiras (diferentes: ficou a da imagem, com dúvida).
    assert.equal(l.parecido.motorId, String(antes[0]._id));
    assert.equal(l.parecido.mesmoVideo, false);
    assert.deepEqual(l.parecido.iguais, ['potência', 'ranhuras', 'marca', 'fase']);
    assert.deepEqual(
      l.parecido.mudancas.map((m) => [m.rotulo, m.antes, m.depois]),
      [
        ['espiras', '40', '42'],
        ['fio', '', '2x20 AWG'],
      ],
    );
    assert.ok(l.duvidas.includes('espiras'));
    assert.ok(l.evidencias.some((e) => e.campo === 'bitolaFio' && e.fonte === 'imagem' && e.tempo === 9));
    assert.equal(l.motorId, undefined);
    assert.deepEqual(
      l.etapas.map((e) => e.estado),
      ['feito', 'feito', 'feito', 'feito', 'falta'],
    );
    assert.equal(l.fotos.length, 3);
    assert.equal(await Motor.countDocuments({ uid: 'ana' }), 1);

    // Deixar como está: nada muda no motor e as fotos tiradas deste vídeo são apagadas.
    const urls = l.fotos.map((f) => f.url);
    const c = await escolher('ana', l.id, 'cancelar');
    assert.equal(c.status, 200, JSON.stringify(c.json));
    assert.deepEqual([c.json.leitura.estado, c.json.leitura.escolha, c.json.leitura.fotos.length, c.json.leitura.parecido], ['cancelado', 'cancelar', 0, undefined]);
    assert.equal(await Arquivo.countDocuments({ url: { $in: urls } }), 0);
    const depois = await Motor.findById(antes[0]._id).lean();
    assert.deepEqual([depois.espiras, depois.bitolaFio, depois.versao], [antes[0].espiras, antes[0].bitolaFio, antes[0].versao]);
    assert.equal(await Motor.countDocuments({ uid: 'ana' }), 1);
  } finally {
    respostas = padrao();
  }
});

test('link do YouTube: sem poder baixar, a IA assiste pelo link e cadastra com a miniatura e as imagens do YouTube; o mesmo vídeo de novo dá 409', async () => {
  await esperarMiniaturas();
  pedidos = [];
  pedidosMiniatura = [];
  let recusouCorte = false;
  respostas.link = async (p) => {
    // Primeiro pedido com o corte nos 30 min: a IA recusa (vídeo mais curto); o segundo vai sem corte.
    if (p.partes[0].videoMetadata && !recusouCorte) {
      recusouCorte = true;
      throw new ErroLeituraIA('pedido-recusado', 'A IA não conseguiu abrir este vídeo.', 422, { trocar: false });
    }
    return JSON.stringify({
      ...MOTOR,
      ...TRANSCRICAO,
      fotosMotor: [],
      fotosPlaca: [],
      imagensDoYoutube: [
        { numero: 2, mostra: 'selo' },
        { numero: 1, mostra: 'motor' },
        { numero: 3, mostra: 'motor' },
      ],
    });
  };
  try {
    const r = await pedirLink('dani', 'https://youtu.be/bbbbbbbbbbb?si=x');
    assert.equal(r.status, 202);
    assert.equal(r.json.leitura.videoId, 'bbbbbbbbbbb');
    await esperarLeiturasDeVideo();
    const l = (await verLeitura('dani', r.json.leitura.id)).json.leitura;
    assert.equal(l.estado, 'pronto', JSON.stringify(l.erro));
    assert.equal(l.via, 'link');
    assert.equal(l.titulo, 'Rebobinagem do WEG 1 cv');
    assert.deepEqual(
      l.etapas.map((e) => e.estado),
      ['pulado', 'pulado', 'pulado', 'feito', 'feito'],
    );
    assert.equal(l.transcricao.length, 2);
    // A miniatura vira a capa; das imagens do YouTube entram a do motor (1) e a do selo (2). A 3 não existe no YouTube.
    assert.deepEqual(
      l.fotos.map((f) => [f.tipo, f.tempo ?? null]),
      [
        ['miniatura', null],
        ['motor', null],
        ['placa', null],
      ],
    );
    // A IA recebeu as imagens 1 e 2 do YouTube, numeradas (a 2 na de 480 px, a maior que havia).
    assert.deepEqual(
      pedidos[0].partes.filter((x) => x.text?.startsWith('Imagem')).map((x) => x.text),
      ['Imagem 1 do YouTube:', 'Imagem 2 do YouTube:'],
    );
    assert.deepEqual(
      pedidos[0].partes.filter((x) => x.inlineData).map((x) => x.inlineData.data),
      [IMAGENS_DO_YOUTUBE['maxres1.jpg'].toString('base64'), IMAGENS_DO_YOUTUBE['hq2.jpg'].toString('base64')],
    );
    const capa = await fetch(l.fotos[0].url.replace(/^https?:\/\/[^/]+/, base));
    assert.deepEqual(Buffer.from(await capa.arrayBuffer()), MINIATURA);
    assert.deepEqual(
      pedidos.map((p) => [p.tipo, p.partes[0].fileData.fileUri, p.partes[0].videoMetadata?.endOffset]),
      [
        ['link', 'https://www.youtube.com/watch?v=bbbbbbbbbbb', '1800s'],
        ['link', 'https://www.youtube.com/watch?v=bbbbbbbbbbb', undefined],
      ],
    );
    const m = await Motor.findById(l.motorId).lean();
    assert.equal(m.uid, 'dani');
    assert.equal(m.videoUrl, 'https://www.youtube.com/watch?v=bbbbbbbbbbb');
    assert.equal(m.fotoPlacaUrl, l.fotos[2].url);
    assert.deepEqual(m.fotosMotorUrls, [l.fotos[0].url, l.fotos[1].url]);
    assert.equal(m.totalFotos, 3);
    assert.match(m.observacoes, /a partir do vídeo "Rebobinagem do WEG 1 cv"/);
    // Miniatura da lista: a imagem que a IA viu mostrando o motor, nem a capa do YouTube nem o selo. Depois a IA compara
    // as fotos do motor (a capa e a imagem 1; o selo não vai) e, sem decidir, fica a que estava.
    assert.equal(m.miniaturaUrl, l.fotos[1].url);
    await esperarMiniaturas();
    assert.deepEqual(
      pedidosMiniatura.map((p) => p.partes.filter((x) => x.inlineData).map((x) => x.inlineData.data)),
      [[MINIATURA.toString('base64'), IMAGENS_DO_YOUTUBE['maxres1.jpg'].toString('base64')]],
    );
    const visto = (await api('GET', `/api/v2/motores/${m._id}`, { token: fb('dani') })).json.motor;
    assert.equal(visto.miniatura, l.fotos[1].url);
    assert.deepEqual(visto.fotos, [l.fotos[1].url, l.fotos[0].url, l.fotos[2].url]);

    const deNovo = await pedirLink('dani', 'https://www.youtube.com/watch?v=bbbbbbbbbbb');
    assert.deepEqual([deNovo.status, deNovo.json.codigo, deNovo.json.motorId], [409, 'VIDEO_JA_CADASTRADO', String(m._id)]);

    // A lista das leituras: só o resumo (sem a transcrição).
    const lista = await api('GET', '/api/v2/motores/ler-video', { token: fb('dani') });
    assert.equal(lista.json.leituras.length, 1);
    assert.equal(lista.json.leituras[0].transcricao, undefined);
    assert.equal(lista.json.leituras[0].motorId, String(m._id));
  } finally {
    respostas = padrao();
  }
});

test('miniatura da lista: a IA escolhe a foto que mostra o motor, nunca o selo, sem mexer na data; foto nova faz olhar de novo', async () => {
  const provedor = obterProvedorArmazenamento();
  const guardar = async (byte) => urlDoArquivo((await provedor.enviar({ buffer: jpegFalso(byte), mime: 'image/jpeg', nome: `teste-${byte}.jpg` })).id);
  const [placa, selo, motor1, motor2] = [await guardar(31), await guardar(32), await guardar(33), await guardar(34)];
  await esperarMiniaturas();
  pedidosMiniatura = [];
  // Com 3 fotos, a 3 mostra o motor e a 1 é o selo; com 2, nenhuma mostra o motor.
  respostas.miniatura = async (p) => JSON.stringify(p.partes.filter((x) => x.inlineData).length === 3 ? { capa: 3, semMotor: [1] } : { capa: null, semMotor: [1, 2] });
  try {
    const criado = await api('POST', '/api/v2/motores', { token: fb('ana'), corpo: { marca: 'WEG', modelo: 'Miniatura', fotoPlacaUrl: placa, fotosMotorUrls: [selo, motor1, motor2] } });
    assert.equal(criado.status, 201, JSON.stringify(criado.json));
    const id = criado.json.motor.id;
    // Antes de a IA olhar: a primeira foto do motor; a da placa nunca, e fica por último.
    assert.equal(criado.json.motor.miniatura, selo);
    assert.deepEqual(criado.json.motor.fotos, [selo, motor1, motor2, placa]);
    const antes = (await Motor.findById(id).lean()).updatedAt;

    await esperarMiniaturas();
    assert.equal(pedidosMiniatura.length, 1);
    const [pedido] = pedidosMiniatura;
    assert.deepEqual(
      pedido.partes.filter((x) => x.text).map((x) => x.text),
      ['Foto 1:', 'Foto 2:', 'Foto 3:', 'Escolha a foto de capa deste motor e devolva o JSON.'],
    );
    assert.deepEqual(
      pedido.partes.filter((x) => x.inlineData).map((x) => x.inlineData.data),
      [32, 33, 34].map((b) => jpegFalso(b).toString('base64')),
    );
    assert.match(pedido.sistema, /NÃO serve de capa/);
    const doc = await Motor.findById(id).lean();
    assert.equal(doc.miniaturaUrl, motor2);
    assert.deepEqual(doc.fotosSemMotor, [selo]);
    assert.equal(doc.updatedAt.getTime(), antes.getTime(), 'a escolha não muda a ordem da lista');

    const visto = (await api('GET', `/api/v2/motores/${id}`, { token: fb('ana') })).json.motor;
    assert.equal(visto.miniatura, motor2);
    assert.deepEqual(visto.fotos, [motor2, motor1, selo, placa]);
    assert.equal(visto.miniaturaUrl, undefined);
    assert.equal(visto.fotosSemMotor, undefined);
    const lista = await api('GET', '/api/v2/motores?mostrar=meus&q=Miniatura', { token: fb('ana') });
    assert.equal(lista.json.meus.itens.find((m) => m.id === id)?.miniatura, motor2);
    const painel = await api('GET', '/api/v2/admin/painel/motores?q=Miniatura', { token: fb('adm') });
    assert.equal(painel.status, 200, JSON.stringify(painel.json));
    assert.equal(painel.json.data.itens.find((m) => m.id === id)?.foto, motor2);

    // As mesmas fotos de novo: ninguém olha outra vez.
    let r = await api('PUT', `/api/v2/motores/${id}`, { token: fb('ana'), corpo: { observacoes: 'só o texto', fotosMotorUrls: [selo, motor1, motor2] } });
    assert.equal(r.status, 200);
    await esperarMiniaturas();
    assert.equal(pedidosMiniatura.length, 1);

    // Saiu a foto escolhida: na hora vale a primeira que não é o selo; a IA olha de novo e diz que nenhuma mostra o motor.
    r = await api('PUT', `/api/v2/motores/${id}`, { token: fb('ana'), corpo: { fotosMotorUrls: [selo, motor1] } });
    assert.equal(r.json.motor.miniatura, motor1);
    await esperarMiniaturas();
    assert.equal(pedidosMiniatura.length, 2);
    const depois = (await api('GET', `/api/v2/motores/${id}`, { token: fb('ana') })).json.motor;
    assert.equal(depois.miniatura, null);
    assert.deepEqual(depois.fotos, [selo, motor1, placa]);

    // Só a foto da placa: sem miniatura.
    const soPlaca = await api('POST', '/api/v2/motores', { token: fb('ana'), corpo: { marca: 'WEG', modelo: 'Só placa', fotoPlacaUrl: placa } });
    assert.equal(soPlaca.json.motor.miniatura, null);
    await esperarMiniaturas();
    assert.equal(pedidosMiniatura.length, 2);
  } finally {
    respostas = padrao();
  }
});

test('a conta já tem um motor parecido: pergunta; atualizar junta os dados e as fotos; o mesmo vídeo lido de novo pode virar outro motor', async () => {
  const [m1] = await Motor.find({ uid: 'dani' }).lean();
  respostas.link = async () =>
    JSON.stringify({
      ...MOTOR,
      ...TRANSCRICAO,
      motor: { ...MOTOR.motor, espiras: '42', bitolaFio: '2x20 AWG', rotacao: '1740 rpm' },
      fotosMotor: [],
      fotosPlaca: [],
      imagensDoYoutube: [
        { numero: 1, mostra: 'motor' },
        { numero: 2, mostra: 'selo' },
      ],
    });
  try {
    let r = await pedirLink('dani', 'https://youtu.be/kkkkkkkkkkk');
    assert.equal(r.status, 202);
    await esperarLeiturasDeVideo();
    let l = (await verLeitura('dani', r.json.leitura.id)).json.leitura;
    assert.equal(l.estado, 'escolher', JSON.stringify(l.erro));
    assert.equal(l.etapa, 'Você já tem um motor parecido: escolha o que fazer');
    assert.equal(l.parecido.motorId, String(m1._id));
    assert.deepEqual(l.parecido.resumo, { marca: 'WEG', potencia: '1 cv', fase: 'Trifásico', canal: '36' });
    // O cartão mostra a miniatura da lista do motor: a foto do motor (a imagem 1 do YouTube), não a capa do vídeo.
    assert.equal(l.parecido.foto, m1.fotosMotorUrls[1]);
    assert.equal(l.parecido.foto, m1.miniaturaUrl);
    assert.deepEqual(
      l.parecido.mudancas.map((m) => [m.campo, m.rotulo, m.antes, m.depois]),
      [
        ['rotacao', 'rotação', '', '1740 rpm'],
        ['espiras', 'espiras', '40', '42'],
        ['bitolaFio', 'fio', '', '2x20 AWG'],
      ],
    );
    assert.deepEqual(
      l.fotos.map((f) => f.tipo),
      ['miniatura', 'motor', 'placa'],
    );
    const lista = await api('GET', '/api/v2/motores/ler-video', { token: fb('dani') });
    assert.equal(lista.json.leituras[0].estado, 'escolher');

    // Ação que não existe, conta de outra pessoa.
    assert.equal((await escolher('dani', l.id, 'apagar')).status, 400);
    assert.equal((await escolher('beto', l.id, 'atualizar')).status, 404);

    // Atualizar: só o que veio e está diferente; as fotos novas entram depois das que já tinha (o selo também, porque o
    // motor já tem a foto da placa); o link do vídeo continua o primeiro; nenhum motor novo.
    const a = await escolher('dani', l.id, 'atualizar');
    assert.equal(a.status, 200, JSON.stringify(a.json));
    assert.deepEqual([a.json.leitura.estado, a.json.leitura.escolha, a.json.leitura.motorId, a.json.leitura.parecido], ['pronto', 'atualizar', String(m1._id), undefined]);
    const m = await Motor.findById(m1._id).lean();
    assert.deepEqual([m.espiras, m.bitolaFio, m.rotacao, m.marca, m.passe], ['42', '2x20 AWG', '1740 rpm', 'WEG', '1-8-10']);
    assert.equal(m.versao, (m1.versao ?? 1) + 1);
    assert.equal(m.fotoPlacaUrl, m1.fotoPlacaUrl);
    assert.deepEqual(m.fotosMotorUrls, [...m1.fotosMotorUrls, ...l.fotos.map((f) => f.url)]);
    assert.equal(m.totalFotos, m1.fotosMotorUrls.length + 3 + 1);
    assert.equal(m.videoUrl, m1.videoUrl);
    assert.match(m.observacoes, /Atualizado automaticamente a partir do vídeo "Rebobinagem do WEG 1 cv"/);
    assert.equal(String(m.leituraVideoId), l.id);
    assert.equal(await Motor.countDocuments({ uid: 'dani' }), 1);
    const outraVez = await escolher('dani', l.id, 'novo');
    assert.deepEqual([outraVez.status, outraVez.json.codigo, outraVez.json.leitura.estado], [409, 'JA_ESCOLHIDO', 'pronto']);

    // O mesmo vídeo do primeiro motor: 409; pedindo para ler de novo, a leitura anda e no fim a pessoa cadastra outro.
    r = await pedirLink('dani', 'https://www.youtube.com/watch?v=bbbbbbbbbbb');
    assert.equal(r.json.codigo, 'VIDEO_JA_CADASTRADO');
    r = await api('POST', '/api/v2/motores/ler-video', { token: fb('dani'), corpo: { url: 'https://youtu.be/bbbbbbbbbbb', deNovo: true } });
    assert.equal(r.status, 202);
    await esperarLeiturasDeVideo();
    l = (await verLeitura('dani', r.json.leitura.id)).json.leitura;
    assert.deepEqual([l.estado, l.parecido.motorId, l.parecido.mesmoVideo, l.parecido.mudancas.length], ['escolher', String(m1._id), true, 0]);
    const n = await escolher('dani', l.id, 'novo');
    assert.equal(n.status, 200, JSON.stringify(n.json));
    assert.equal(n.json.leitura.estado, 'pronto');
    assert.notEqual(n.json.leitura.motorId, String(m1._id));
    assert.equal(await Motor.countDocuments({ uid: 'dani' }), 2);
    const m2 = await Motor.findById(n.json.leitura.motorId).lean();
    assert.equal(m2.espiras, '42');
    assert.deepEqual(m2.fotosMotorUrls, [l.fotos[0].url, l.fotos[1].url]);
    assert.equal(m2.fotoPlacaUrl, l.fotos[2].url);
    assert.match(m2.observacoes, /^Cadastrado automaticamente/);
  } finally {
    respostas = padrao();
  }
});

test('acessos por dia de quem não paga: a leitura que falha devolve o acesso; o vídeo que não é de motor dá erro', async () => {
  await AppConfig.updateOne({ key: 'settings' }, { $set: { 'freeFeatures.motorPorVideo': { mode: 'limite', perDay: 1 } } });
  await UsoDiario.createIndexes();
  try {
    respostas.link = async () => {
      throw new ErroLeituraIA('ia-falhou', 'A IA está com muita procura agora. Tente de novo em instantes.', 502);
    };
    let r = await pedirLink('beto', 'https://youtu.be/ccccccccccc');
    assert.equal(r.status, 202);
    await esperarLeiturasDeVideo();
    let l = (await verLeitura('beto', r.json.leitura.id)).json.leitura;
    assert.deepEqual([l.estado, l.erro.codigo], ['erro', 'IA_FALHOU']);
    assert.deepEqual(
      l.etapas.map((e) => e.estado),
      ['pulado', 'pulado', 'pulado', 'erro', 'falta'],
    );
    assert.equal((await UsoDiario.findOne({ uid: 'beto', recurso: 'motorPorVideo' }).lean())?.total ?? 0, 0);

    respostas.link = async () => JSON.stringify({ naoEMotor: true, titulo: 'Receita de bolo' });
    r = await pedirLink('beto', 'https://youtu.be/ddddddddddd');
    assert.equal(r.status, 202);
    await esperarLeiturasDeVideo();
    l = (await verLeitura('beto', r.json.leitura.id)).json.leitura;
    assert.deepEqual([l.estado, l.erro.codigo], ['erro', 'SEM_MOTOR']);
    assert.equal((await UsoDiario.findOne({ uid: 'beto', recurso: 'motorPorVideo' }).lean())?.total ?? 0, 0);

    respostas = padrao();
    r = await pedirLink('beto', 'https://youtu.be/eeeeeeeeeee');
    assert.equal(r.status, 202);
    await esperarLeiturasDeVideo();
    assert.equal((await verLeitura('beto', r.json.leitura.id)).json.leitura.estado, 'pronto');
    assert.equal((await UsoDiario.findOne({ uid: 'beto', recurso: 'motorPorVideo' }).lean()).total, 1);

    r = await pedirLink('beto', 'https://youtu.be/fffffffffff');
    assert.deepEqual([r.status, r.json.codigo, r.json.limite], [403, 'LIMITE_DIARIO', 1]);
  } finally {
    respostas = padrao();
    await AppConfig.updateOne({ key: 'settings' }, { $unset: { freeFeatures: 1 } });
    await UsoDiario.deleteMany({});
  }
});

test('leitura em andamento: o mesmo link devolve a que já anda; no máximo 3 ao mesmo tempo; outra conta não vê', async () => {
  const andando = await LeituraVideo.create({ uid: 'ana', origem: 'youtube', url: 'https://youtu.be/ggggggggggg', videoId: 'ggggggggggg', estado: 'baixando' });
  try {
    let r = await pedirLink('ana', 'https://www.youtube.com/watch?v=ggggggggggg');
    assert.deepEqual([r.status, r.json.jaEmAndamento, r.json.leitura.id], [200, true, String(andando._id)]);
    assert.equal((await verLeitura('beto', String(andando._id))).status, 404);
    assert.equal((await verLeitura('adm', String(andando._id))).status, 200);

    await LeituraVideo.create([1, 2].map((i) => ({ uid: 'ana', origem: 'arquivo', estado: 'entendendo', nomeArquivo: `v${i}.mp4` })));
    r = await pedirLink('ana', 'https://youtu.be/hhhhhhhhhhh');
    assert.deepEqual([r.status, r.json.codigo], [429, 'MUITAS_LEITURAS']);
  } finally {
    await LeituraVideo.deleteMany({ uid: 'ana', estado: { $in: ['baixando', 'entendendo'] } });
  }
});

test('servidor reiniciou: o que estava na fila volta; o que estava no meio vira erro e devolve o acesso do dia', async () => {
  const dia = diaDeHoje();
  await UsoDiario.create({ uid: 'beto', dia, recurso: 'motorPorVideo', total: 1 });
  const naFila = await LeituraVideo.create({ uid: 'dani', origem: 'youtube', url: 'https://youtu.be/iiiiiiiiiii', videoId: 'iiiiiiiiiii' });
  const noMeio = await LeituraVideo.create({ uid: 'beto', origem: 'youtube', url: 'https://youtu.be/jjjjjjjjjjj', videoId: 'jjjjjjjjjjj', estado: 'transcrevendo', diaDoUso: dia });
  const semArquivo = await LeituraVideo.create({ uid: 'beto', origem: 'arquivo', nomeArquivo: 'x.mp4', arquivoTemp: path.join(PASTA, 'sumiu.video') });

  await retomarLeiturasDeVideo();
  await esperarLeiturasDeVideo();

  // A conta já tem motores iguais a este: a leitura termina esperando a escolha.
  assert.equal((await LeituraVideo.findById(naFila._id).lean()).estado, 'escolher');
  const meio = await LeituraVideo.findById(noMeio._id).lean();
  assert.deepEqual([meio.estado, meio.erro.codigo, meio.etapaDoErro], ['erro', 'SERVIDOR_REINICIOU', 'transcrevendo']);
  assert.equal(meio.diaDoUso, undefined);
  assert.equal((await UsoDiario.findOne({ uid: 'beto', recurso: 'motorPorVideo' }).lean()).total, 0);
  assert.equal((await LeituraVideo.findById(semArquivo._id).lean()).erro.codigo, 'SERVIDOR_REINICIOU');
  await UsoDiario.deleteMany({});
});
