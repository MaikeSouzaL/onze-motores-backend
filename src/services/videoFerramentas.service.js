/**
 * Programas de vídeo do cadastro por vídeo (09/12/2026): o yt-dlp baixa o vídeo do YouTube e o ffmpeg/ffprobe medem,
 * tiram o áudio e cortam em quadros. Precisam estar instalados no servidor (YTDLP_PATH, FFMPEG_PATH e FFPROBE_PATH
 * trocam o caminho). Sem eles, o cadastro por link usa a IA do Google pelo link (sem foto) e o envio de arquivo avisa.
 *
 * Os programas rodam sem shell (os argumentos não passam por interpretação) e com prazo: travou, é encerrado.
 */
import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { temposDoShowinfo } from '../utils/leituraVideo.js';

const YTDLP = () => process.env.YTDLP_PATH || 'yt-dlp';
const FFMPEG = () => process.env.FFMPEG_PATH || 'ffmpeg';
const FFPROBE = () => process.env.FFPROBE_PATH || 'ffprobe';

export class ErroVideo extends Error {
  /**
   * @param {string} codigo youtube-bloqueou | video-privado | video-indisponivel | video-longo | video-grande |
   *   download-falhou | ferramenta-faltando | nao-e-video | corte-falhou | sem-motor | limite-motores
   */
  constructor(codigo, mensagem) {
    super(mensagem);
    this.codigo = codigo;
  }
}

/**
 * Roda um programa e junta a saída (cortada em `maxSaida` caracteres). Prazo estourado: encerra e dá erro.
 * aoSaida / aoErro recebem cada pedaço da saída assim que chega (para acompanhar o andamento).
 */
export function rodar(cmd, args, { tempoMs = 10 * 60_000, maxSaida = 4_000_000, aoSaida, aoErro } = {}) {
  return new Promise((ok, falha) => {
    let saida = '';
    let erro = '';
    let fim = false;
    const p = spawn(cmd, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const prazo = setTimeout(() => {
      if (fim) return;
      fim = true;
      p.kill('SIGKILL');
      falha(Object.assign(new Error(`${path.basename(cmd)} passou do prazo`), { prazo: true }));
    }, tempoMs);
    p.stdout.on('data', (d) => {
      if (saida.length < maxSaida) saida += d;
      if (aoSaida) aoSaida(String(d));
    });
    p.stderr.on('data', (d) => {
      if (erro.length < maxSaida) erro += d;
      if (aoErro) aoErro(String(d));
    });
    p.on('error', (e) => {
      if (fim) return;
      fim = true;
      clearTimeout(prazo);
      falha(e);
    });
    p.on('close', (codigo) => {
      if (fim) return;
      fim = true;
      clearTimeout(prazo);
      ok({ codigo, saida, erro });
    });
  });
}

const faltando = (e) => e?.code === 'ENOENT';

/** Os programas estão instalados? { ytdlp, ffmpeg, ffprobe } (true/false). */
export async function ferramentasDeVideo() {
  const tem = async (cmd, args) => {
    try {
      const r = await rodar(cmd, args, { tempoMs: 20_000, maxSaida: 2000 });
      return r.codigo === 0;
    } catch {
      return false;
    }
  };
  const [ytdlp, ffmpeg, ffprobe] = await Promise.all([tem(YTDLP(), ['--version']), tem(FFMPEG(), ['-version']), tem(FFPROBE(), ['-version'])]);
  return { ytdlp, ffmpeg, ffprobe };
}

/** Por que o yt-dlp não baixou, pelo que ele escreveu. */
export function motivoDoYtdlp(texto) {
  const t = String(texto ?? '');
  // Vídeo para maiores ("Sign in to confirm your age"): a IA também não assiste; não adianta cair no link.
  if (/confirm your age|age.restricted/i.test(t)) return 'video-indisponivel';
  if (/sign in to confirm|not a bot|confirm you.re not|HTTP Error 429|too many requests/i.test(t)) return 'youtube-bloqueou';
  if (/private video|video is private|members-only|join this channel/i.test(t)) return 'video-privado';
  if (/does not pass filter|longer than|duration/i.test(t)) return 'video-longo';
  if (/larger than max-filesize|file is larger than/i.test(t)) return 'video-grande';
  // Formato que faltou (o YouTube escondeu os formatos) não é vídeo indisponível: cai na leitura pelo link.
  if (/requested format is not available/i.test(t)) return 'download-falhou';
  if (/video unavailable|not available|has been removed|account associated|copyright|inappropriate/i.test(t)) return 'video-indisponivel';
  return 'download-falhou';
}

const MENSAGENS_DOWNLOAD = {
  'youtube-bloqueou': 'O YouTube não deixou o servidor baixar este vídeo agora.',
  'video-privado': 'Este vídeo é privado. Deixe ele público ou não listado no YouTube, ou mande o arquivo do vídeo.',
  'video-longo': 'O vídeo é longo demais.',
  'video-grande': 'O vídeo é grande demais.',
  'video-indisponivel': 'O YouTube diz que este vídeo não está disponível. Confira o link.',
  'download-falhou': 'Não deu para baixar o vídeo do YouTube agora.',
};

const FORMATO = (h) => `bv*[height<=${h}][ext=mp4]+ba[ext=m4a]/b[height<=${h}][ext=mp4]/bv*[height<=${h}]+ba/b[height<=${h}]/b`;

/**
 * Baixa o vídeo do YouTube na `pasta` (até 1080p, para as fotos do motor saírem na melhor resolução; se passar do
 * tamanho máximo, tenta de novo em 720p). Devolve { arquivo, titulo, descricao, duracao }.
 * Vídeo mais longo que `maxSegundos` ou maior que `maxBytes` não é baixado. aoAndar recebe de 0 a 1.
 */
export async function baixarDoYoutube(url, pasta, opcoes) {
  try {
    return await baixarNaAltura(url, pasta, opcoes, 1080);
  } catch (e) {
    if (!(e instanceof ErroVideo) || e.codigo !== 'video-grande') throw e;
    for (const n of await fs.readdir(pasta).catch(() => [])) if (n.startsWith('video.')) await fs.rm(path.join(pasta, n), { force: true });
    return baixarNaAltura(url, pasta, opcoes, 720);
  }
}

async function baixarNaAltura(url, pasta, { maxSegundos, maxBytes, aoAndar, tempoMs = 12 * 60_000 }, altura) {
  const args = [
    '--no-playlist',
    '--newline',
    '--no-warnings',
    '--no-cache-dir',
    '-f',
    FORMATO(altura),
    '--merge-output-format',
    'mp4',
    '--max-filesize',
    String(maxBytes),
    '--match-filter',
    `duration <=? ${maxSegundos}`,
    '--write-info-json',
    '-o',
    path.join(pasta, 'video.%(ext)s'),
  ];
  if (process.env.FFMPEG_PATH) args.push('--ffmpeg-location', process.env.FFMPEG_PATH);
  args.push('--', url);
  let r;
  try {
    // Imagem e som vêm em duas partes: a barra segue a maior porcentagem já vista (a parte da imagem é a grande).
    let maior = 0;
    const aoSaida = aoAndar
      ? (texto) => {
          for (const m of texto.matchAll(/\[download\]\s+([\d.]+)%/g)) maior = Math.max(maior, Number(m[1]) / 100);
          aoAndar(maior);
        }
      : undefined;
    r = await rodar(YTDLP(), args, { tempoMs, aoSaida });
  } catch (e) {
    if (faltando(e)) throw new ErroVideo('ferramenta-faltando', 'O programa que baixa vídeos não está instalado no servidor.');
    throw new ErroVideo('download-falhou', e?.prazo ? 'O download do vídeo demorou demais.' : MENSAGENS_DOWNLOAD['download-falhou']);
  }
  const arquivos = await fs.readdir(pasta).catch(() => []);
  const video = arquivos.find((n) => /^video\.(mp4|mkv|webm|mov)$/i.test(n));
  if (r.codigo !== 0 || !video) {
    const codigo = r.codigo === 0 ? 'video-longo' : motivoDoYtdlp(r.erro);
    // Só o motivo vai para o log (a saída inteira pode ser grande).
    console.warn(`[cadastroPorVideo] yt-dlp não baixou (${codigo}, código ${r.codigo})`);
    throw new ErroVideo(codigo, MENSAGENS_DOWNLOAD[codigo]);
  }
  let info = {};
  try {
    info = JSON.parse(await fs.readFile(path.join(pasta, 'video.info.json'), 'utf8'));
  } catch {
    /* sem o info.json, segue sem título e descrição */
  }
  return {
    arquivo: path.join(pasta, video),
    titulo: typeof info.title === 'string' ? info.title.slice(0, 200) : '',
    descricao: typeof info.description === 'string' ? info.description.slice(0, 5000) : '',
    duracao: Number.isFinite(info.duration) ? info.duration : undefined,
  };
}

/**
 * Uma imagem pública do vídeo no site de imagens do YouTube (a primeira dos nomes que existir), ou null. São imagens
 * comuns, sem login nem nada especial. YOUTUBE_MINIATURA_URL troca o endereço (testes).
 */
async function imagemDoYoutube(videoId, nomes) {
  const base = (process.env.YOUTUBE_MINIATURA_URL || 'https://i.ytimg.com/vi').replace(/\/+$/, '');
  for (const nome of nomes) {
    try {
      const r = await fetch(`${base}/${encodeURIComponent(videoId)}/${nome}.jpg`, { signal: AbortSignal.timeout(15_000) });
      if (!r.ok) continue;
      const b = Buffer.from(await r.arrayBuffer());
      // JPEG de verdade e não a imagem cinza de "sem miniatura" (bem pequena).
      if (b.length > 5000 && b[0] === 0xff && b[1] === 0xd8) return b;
    } catch {
      /* tenta a próxima */
    }
  }
  return null;
}

/** A miniatura (capa) do vídeo no YouTube, a maior que houver (1280, 640 ou 480 px), ou null. */
export const baixarMiniatura = (videoId) => imagemDoYoutube(videoId, ['maxresdefault', 'sddefault', 'hqdefault']);

/**
 * As 3 imagens que o próprio YouTube tira do vídeo (perto de 1/4, 1/2 e 3/4 dele), a maior de cada (até 1280 px):
 * [{ numero, buffer }]. Servem de foto quando o servidor não consegue baixar o vídeo.
 */
export async function baixarImagensDoYoutube(videoId) {
  const saida = [];
  for (const numero of [1, 2, 3]) {
    const buffer = await imagemDoYoutube(videoId, [`maxres${numero}`, `sd${numero}`, `hq${numero}`]);
    if (buffer) saida.push({ numero, buffer });
  }
  return saida;
}

/**
 * Uma imagem pública do vídeo no YouTube pelo número do garimpo: 1 é a capa; 2, 3 e 4 são as 3 imagens que o YouTube
 * tira do vídeo. `pequena`: a de 320 px (a miniatura da lista); sem ela, null. Nunca baixa o vídeo.
 */
export function baixarImagemDoYoutube(videoId, numero, { pequena = false } = {}) {
  const n = numero - 1;
  if (numero === 1) return imagemDoYoutube(videoId, pequena ? ['mqdefault'] : ['maxresdefault', 'sddefault', 'hqdefault']);
  if (!(n >= 1 && n <= 3)) return Promise.resolve(null);
  return imagemDoYoutube(videoId, pequena ? [`mq${n}`] : [`maxres${n}`, `sd${n}`, `hq${n}`]);
}

/** Duração (segundos) e se o arquivo tem imagem e som. Arquivo que não é vídeo: ErroVideo("nao-e-video"). */
export async function medirVideo(arquivo) {
  let r;
  try {
    r = await rodar(FFPROBE(), ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type', '-of', 'json', arquivo], { tempoMs: 60_000 });
  } catch (e) {
    if (faltando(e)) throw new ErroVideo('ferramenta-faltando', 'O programa que lê vídeos não está instalado no servidor.');
    throw new ErroVideo('nao-e-video', 'Não deu para abrir o vídeo.');
  }
  let j = null;
  try {
    j = JSON.parse(r.saida);
  } catch {
    /* não é vídeo */
  }
  const tipos = (j?.streams ?? []).map((s) => s.codec_type);
  const duracao = Number(j?.format?.duration);
  if (r.codigo !== 0 || !tipos.includes('video') || !Number.isFinite(duracao) || duracao <= 0) {
    throw new ErroVideo('nao-e-video', 'Este arquivo não é um vídeo que dê para abrir.');
  }
  return { duracao: Math.round(duracao * 10) / 10, temAudio: tipos.includes('audio') };
}

/** Tira o áudio em MP3 mono de 32 kbps (pequeno, bom para fala). Devolve o caminho. */
export async function extrairAudio(arquivo, destino) {
  const r = await rodar(FFMPEG(), ['-hide_banner', '-loglevel', 'error', '-y', '-i', arquivo, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'libmp3lame', '-b:a', '32k', destino], {
    tempoMs: 10 * 60_000,
  }).catch((e) => {
    throw new ErroVideo(faltando(e) ? 'ferramenta-faltando' : 'corte-falhou', 'Não deu para separar o áudio do vídeo.');
  });
  if (r.codigo !== 0) throw new ErroVideo('corte-falhou', 'Não deu para separar o áudio do vídeo.');
  return destino;
}

/**
 * Corta o vídeo em quadros JPEG na `pasta`: o primeiro, um a cada `cadaSeg` segundos e cada troca de cena (com meio
 * segundo de distância), até `max` quadros, com no máximo `largura` px. Devolve [{ arquivo, tempo }] em ordem.
 */
export async function cortarEmQuadros(arquivo, pasta, { cadaSeg = 2, cena = 0.3, largura = 960, max = 1800, aoAndar } = {}) {
  await fs.mkdir(pasta, { recursive: true });
  // Dentro das aspas simples do filtro, a vírgula não precisa de escape.
  const selecao = `isnan(prev_selected_t)+gte(t-prev_selected_t,${cadaSeg})+gt(scene,${cena})*gte(t-prev_selected_t,0.5)`;
  // Diminui antes de escolher: a troca de cena é medida na imagem menor (bem mais rápido, mesmo resultado).
  const filtro = `scale='min(${largura},iw)':-2,select='${selecao}',showinfo`;
  const r = await rodar(FFMPEG(), ['-hide_banner', '-y', '-i', arquivo, '-an', '-vf', filtro, '-vsync', 'vfr', '-q:v', '4', '-frames:v', String(max), path.join(pasta, 'q_%05d.jpg')], {
    tempoMs: 15 * 60_000,
    maxSaida: 20_000_000,
    // O showinfo escreve o tempo de cada quadro gravado: o último diz até onde o corte chegou.
    aoErro: aoAndar
      ? (texto) => {
          const t = temposDoShowinfo(texto);
          if (t.length) aoAndar(t[t.length - 1]);
        }
      : undefined,
  }).catch((e) => {
    throw new ErroVideo(faltando(e) ? 'ferramenta-faltando' : 'corte-falhou', 'Não deu para cortar o vídeo em quadros.');
  });
  const nomes = (await fs.readdir(pasta).catch(() => [])).filter((n) => /^q_\d+\.jpg$/.test(n)).sort();
  if (r.codigo !== 0 || !nomes.length) throw new ErroVideo('corte-falhou', 'Não deu para cortar o vídeo em quadros.');
  const tempos = temposDoShowinfo(r.erro);
  return nomes.map((n, i) => ({ arquivo: path.join(pasta, n), tempo: Math.round((tempos[i] ?? i * cadaSeg) * 10) / 10 }));
}

/**
 * A foto do motor ou da etiqueta: perto do tempo que a IA escolheu (meio segundo antes e depois), pega o quadro mais
 * nítido, na resolução do próprio vídeo (até 4K). O JPEG maior, na mesma qualidade, é o de mais detalhe (o tremido
 * e o desfocado comprimem mais). Devolve o Buffer do JPEG, ou null.
 */
export async function melhorQuadroPerto(arquivo, tempo, pasta, { janela = 0.5, porSegundo = 6 } = {}) {
  await fs.mkdir(pasta, { recursive: true });
  const inicio = Math.max(0, tempo - janela);
  const r = await rodar(
    FFMPEG(),
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-ss',
      String(inicio),
      '-i',
      arquivo,
      '-t',
      String(janela * 2),
      '-vf',
      `fps=${porSegundo},scale='min(3840,iw)':-2`,
      '-q:v',
      '2',
      path.join(pasta, 'c_%03d.jpg'),
    ],
    { tempoMs: 2 * 60_000 },
  ).catch(() => null);
  if (!r || r.codigo !== 0) return null;
  let melhor = null;
  for (const n of await fs.readdir(pasta).catch(() => [])) {
    if (!/^c_\d+\.jpg$/.test(n)) continue;
    const st = await fs.stat(path.join(pasta, n)).catch(() => null);
    if (st && (!melhor || st.size > melhor.tamanho)) melhor = { n, tamanho: st.size };
  }
  return melhor ? fs.readFile(path.join(pasta, melhor.n)).catch(() => null) : null;
}
