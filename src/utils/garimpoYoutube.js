/**
 * Garimpo de motores no YouTube (16/12/2026). Pedido do dono: "no YouTube existem vários tipos de motores que pessoas
 * catalogam; o servidor procura, extrai e cadastra também".
 *
 * Do jeito que as regras do YouTube permitem: os vídeos são achados pela API oficial (YouTube Data API v3) e a IA do
 * Google assiste pelo link, vendo as imagens, ouvindo a fala e lendo a tela. O servidor não baixa vídeo de ninguém.
 * Cada motor lido vai para a fila "conferir" do painel; só depois do OK do admin vira ficha do acervo, com o nome do
 * canal e o link do vídeo (o crédito fica com quem gravou). Nos canais preferidos do admin (pedido do dono, 16/12) a IA
 * assiste todos os vídeos, ouve e transcreve a fala, e o motor com os dados completos vira ficha sozinho.
 *
 * Aqui ficam as partes sem rede: as buscas, a nota do vídeo, a duração e a conversão do motor lido para a ficha do
 * acervo (formato curto, o mesmo do arquivo do acervo).
 */
import crypto from 'node:crypto';
import * as calc from '../ia/rebobinagem.gerado.js';
import { AVISO_FICHA_DO_VIDEO } from './acervoNormalizacao.js';
import { chaveDoOutro, compararMotores, idDoYoutube, mesmoValorNoCampo, outrosDe } from './leituraVideo.js';
import { normalizarTexto } from './seguranca.js';

/* ---------- o que procurar ---------- */

const POTENCIAS = ['1/4', '1/3', '1/2', '3/4', '1', '1,5', '2', '3', '4', '5', '7,5', '10', '15', '20'];
const MARCAS = ['WEG', 'Eberle', 'Kohlbach', 'Voges', 'Arno', 'Nova', 'Dancor', 'Schneider', 'Thebe', 'Jacuzzi', 'Siemens', 'Búfalo', 'Branco', 'Toyama', 'Tramontina', 'BGM', 'Somar', 'Motomil'];
const NUCLEOS = [
  [2, 24],
  [4, 24],
  [2, 36],
  [4, 36],
  [4, 48],
  [6, 36],
  [6, 54],
  [8, 48],
  [2, 18],
  [4, 32],
];
const APLICACOES = ['bomba', 'ventilador', 'compressor', 'esmeril', 'betoneira', 'serra circular', 'lavadora', 'motobomba submersa'];

/** As buscas que o garimpo faz, uma por vez e em rodízio (cada uma gasta 100 das 10 mil unidades grátis do dia). */
export function listaDeConsultas() {
  const lista = [];
  const maior = Math.max(POTENCIAS.length, MARCAS.length, NUCLEOS.length, APLICACOES.length);
  // Intercaladas: potência, marca, núcleo e aplicação, para o rodízio não passar dias num tipo só
  for (let i = 0; i < maior; i++) {
    if (POTENCIAS[i]) lista.push(`rebobinagem motor ${POTENCIAS[i]} cv monofásico espiras fio`, `rebobinagem motor ${POTENCIAS[i]} cv trifásico espiras passo`);
    if (MARCAS[i]) lista.push(`dados de bobinagem motor ${MARCAS[i]}`);
    if (NUCLEOS[i]) lista.push(`motor ${NUCLEOS[i][0]} polos ${NUCLEOS[i][1]} ranhuras espiras passo fio`);
    if (APLICACOES[i]) lista.push(`rebobinagem motor ${APLICACOES[i]} dados espiras`);
  }
  return lista;
}

/* ---------- o vídeo serve? ---------- */

// Cada sinal vale 1. Os títulos dos rebobinadores costumam ser só os dados: "WEG 2CV MONOFASICO 220V 2 POLOS 90×70".
const BONS = [
  /rebobin/,
  /bobinag/,
  /enrolament/,
  /espira/,
  /\bpass[oe]s?\b/,
  /\bfio\b|\bawg\b/,
  /ranhur|\bcanais\b|\d\s*canal\b/,
  /\bbobina/,
  /\bdados\b/,
  /\d\s*(?:cv|hp|kva|kw)\b|\bcv\b|\bhp\b/, // "2CV", "1/2cv", "3,5kva"
  /\bpolos\b/,
  /monofasic|trifasic|bifasic/,
  /\b\d{2,3}\s*[x×*]\s*\d{2,3}\b/, // pacote × diâmetro: "90×70"
  /esquema|ligac|estrela|triangulo|dahlander/,
  new RegExp(`\\b(?:${MARCAS.map((m) => normalizarTexto(m)).join('|')})\\b`),
];
const RUINS = [/\bcurso\b|\baula \d|\bmodulo\b/, /energia livre|moto perpetuo|gerador infinito/, /\bdrone\b|carro eletrico|bicicleta eletrica/, /\bunboxing\b|\breview\b/];

/** Nota do vídeo pelo título e pela descrição: quanto mais termos de rebobinagem, maior. Curso, energia livre etc. perdem. */
export function notaDoVideo({ titulo = '', descricao = '' } = {}) {
  const tudo = normalizarTexto(`${titulo} ${descricao}`);
  let nota = BONS.reduce((s, r) => s + (r.test(tudo) ? 1 : 0), 0);
  if (/rebobin|bobinag/.test(normalizarTexto(titulo))) nota += 1;
  if (RUINS.some((r) => r.test(tudo))) nota -= 3;
  return nota;
}

export const DURACAO_MINIMA = 20;
export const DURACAO_MAXIMA = 25 * 60;
export const NOTA_MINIMA = 3;
/** Motivos de fora que são só o filtro do título e da duração: nos canais preferidos esses vídeos voltam para a fila. */
export const FORA_PELO_FILTRO = ['não parece de rebobinagem', 'curto demais', 'mais de 25 minutos'];

/* ---------- vídeo longo: a IA assiste em pedaços ---------- */

/** A IA assiste até 25 min de cada vez; vídeo mais longo de canal preferido é lido em pedaços, um por passo. */
export const PEDACO_SEG = 25 * 60;
/** No máximo 6 pedaços (2 h 30 min): o resto de uma transmissão mais longa fica sem ler. */
export const MAX_PEDACOS = 6;
export const pedacosDoVideo = (duracaoSeg) => (duracaoSeg > PEDACO_SEG ? Math.min(MAX_PEDACOS, Math.ceil(duracaoSeg / PEDACO_SEG)) : 1);

/** O trecho do pedaço `n` (0 = o primeiro) em segundos: { inicio, fim }. */
export function trechoDoPedaco(n, duracaoSeg) {
  const inicio = n * PEDACO_SEG;
  return { inicio, fim: duracaoSeg > 0 ? Math.min(duracaoSeg, inicio + PEDACO_SEG) : inicio + PEDACO_SEG };
}

/** "PT12M3S" (duração da API do YouTube) em segundos. */
export function segundosDaDuracao(iso) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(String(iso ?? ''));
  if (!m) return 0;
  return Number(m[1] || 0) * 86400 + Number(m[2] || 0) * 3600 + Number(m[3] || 0) * 60 + Number(m[4] || 0);
}

/**
 * Por que o vídeo fica de fora (null = serve): privado, ao vivo, curto ou longo demais, sem cara de rebobinagem.
 * Vídeo de canal preferido (pedido do dono, 16/12: "ele deve ver todos os vídeos do canal") só fica de fora se não é
 * público ou se está passando ao vivo agora: o título não importa, a IA assiste e vê se tem os dados.
 */
export function motivoDeFora(v, { preferido = false } = {}) {
  if (!v.publico) return 'não é público';
  if (v.aoVivo) return 'transmissão ao vivo';
  if (preferido) return null;
  if (!(v.duracaoSeg >= DURACAO_MINIMA)) return 'curto demais';
  if (v.duracaoSeg > DURACAO_MAXIMA) return 'mais de 25 minutos';
  if (notaDoVideo(v) < NOTA_MINIMA) return 'não parece de rebobinagem';
  return null;
}

/** O vídeo da API (item de videos.list) no formato do garimpo. */
export function videoDaApi(item) {
  const s = item?.snippet ?? {};
  return {
    videoId: String(item?.id ?? ''),
    titulo: String(s.title ?? '').slice(0, 300),
    descricao: String(s.description ?? '').slice(0, 3000),
    canal: String(s.channelTitle ?? '').slice(0, 200),
    canalId: String(s.channelId ?? ''),
    publicadoEm: s.publishedAt ? new Date(s.publishedAt) : undefined,
    duracaoSeg: segundosDaDuracao(item?.contentDetails?.duration),
    publico: item?.status?.privacyStatus === 'public' && item?.status?.uploadStatus !== 'rejected',
    aoVivo: s.liveBroadcastContent === 'live' || s.liveBroadcastContent === 'upcoming',
  };
}

/** Chave da ficha do acervo que nasce deste vídeo: o mesmo formato das outras ("a_" + 16 letras), sempre a mesma. */
export const chaveDoVideo = (videoId) => `a_${crypto.createHash('sha1').update(`youtube:${videoId}`).digest('hex').slice(0, 16)}`;

/** Lista de envios (uploads) do canal: "UC..." vira "UU...". */
export const listaDeEnviosDoCanal = (canalId) => (/^UC[\w-]{22}$/.test(canalId ?? '') ? `UU${canalId.slice(2)}` : null);

/* ---------- canais preferidos (o admin cola o link no painel) ---------- */

const ID_CANAL = /^UC[\w-]{22}$/;
const HANDLE = /^@[^\s/?#@]{2,100}$/u;
const NAO_E_CANAL = new Set(['watch', 'results', 'feed', 'shorts', 'playlist', 'embed', 'live', 'hashtag', 'about', 'channel', 'user', 'c', 'redirect', 'premium', 'account']);
const parte = (t) => {
  try {
    return decodeURIComponent(t);
  } catch {
    return t;
  }
};

/**
 * O que o admin colou, para achar o canal na API do YouTube: { id } ("UC..."), { handle } ("@canal"), { usuario }
 * (youtube.com/user/...), { nome } (youtube.com/c/... ou youtube.com/Nome) ou { video } (link de um vídeo do canal).
 * Qualquer outra coisa: null.
 */
export function canalDoLink(texto) {
  const bruto = String(texto ?? '').trim();
  if (!bruto || bruto.length > 500) return null;
  if (ID_CANAL.test(bruto)) return { id: bruto };
  if (HANDLE.test(bruto)) return { handle: bruto };
  let t = bruto;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(t)) t = `https://${t.replace(/^\/+/, '')}`;
  let u;
  try {
    u = new URL(t);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) return null;
  const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  if (host !== 'youtube.com' && host !== 'youtu.be') return null;
  const partes = u.pathname.split('/').filter(Boolean).map(parte);
  if (host === 'youtube.com') {
    if (partes[0] && HANDLE.test(partes[0])) return { handle: partes[0] };
    if (partes[0] === 'channel' && ID_CANAL.test(partes[1] ?? '')) return { id: partes[1] };
    if (partes[0] === 'user' && /^[\w.-]{1,100}$/.test(partes[1] ?? '')) return { usuario: partes[1] };
    if (partes[0] === 'c' && partes[1]) return { nome: partes[1].slice(0, 100) };
  }
  const video = idDoYoutube(bruto);
  if (video) return { video };
  if (host === 'youtube.com' && partes.length === 1 && /^[\w.-]{2,100}$/.test(partes[0]) && !NAO_E_CANAL.has(partes[0].toLowerCase())) return { nome: partes[0] };
  return null;
}

/** O canal da API (item de channels.list) no formato da lista de canais do garimpo. */
export function canalDaApi(item) {
  const s = item?.snippet ?? {};
  const fotos = s.thumbnails ?? {};
  const canalId = String(item?.id ?? '');
  return {
    canalId,
    titulo: String(s.title ?? '').slice(0, 200) || 'Canal sem nome',
    handle: String(s.customUrl ?? '').slice(0, 120) || undefined,
    foto: String(fotos.default?.url ?? fotos.medium?.url ?? '') || undefined,
    videosNoCanal: Number(item?.statistics?.videoCount) || 0,
    listaDeEnvios: String(item?.contentDetails?.relatedPlaylists?.uploads ?? '') || listaDeEnviosDoCanal(canalId),
  };
}

/* ---------- motor lido -> ficha do acervo ---------- */

const numero = (t) => {
  if (typeof t === 'number') return Number.isFinite(t) ? t : NaN;
  const m = String(t ?? '')
    .replace(',', '.')
    .match(/\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : NaN;
};
const inteiros = (t) => (String(t ?? '').match(/\d+/g) || []).map(Number);
const entre = (x, a, b) => (Number.isFinite(x) && x >= a && x <= b ? x : undefined);
const listaBoa = (l, a, b) => (Array.isArray(l) ? l.map(Number).filter((x) => Number.isInteger(x) && x >= a && x <= b) : []);

/** Diâmetro do fio (mm) pelo AWG e o contrário. */
export const diametroDoAwg = (awg) => Math.round(0.127 * 92 ** ((36 - awg) / 39) * 1000) / 1000;
export const awgDoDiametro = (mm) => Math.round(36 - (39 * Math.log(mm / 0.127)) / Math.log(92));

/** Medida em mm de um texto ("90 mm", "9 cm", "90"). Fora da faixa: undefined. */
function milimetros(t, min, max) {
  const n = numero(t);
  if (!Number.isFinite(n)) return undefined;
  return entre(/\bcm\b/i.test(String(t)) ? Math.round(n * 10) : n, min, max);
}

/** Um fio no formato do acervo: [fios, awg] ou [fios, awg, mm, alumínio]. */
function fioAcervo(quantidade, awg, mm, aluminio) {
  const q = entre(Math.round(quantidade || 1), 1, 48) ?? 1;
  if (mm !== undefined) {
    const a = awg ?? awgDoDiametro(mm);
    return aluminio ? [q, a, mm, 1] : [q, a, mm];
  }
  return aluminio ? [q, awg, diametroDoAwg(awg), 1] : [q, awg];
}

/** Fios do bloco estruturado da IA ([{ quantidade, awg } | { quantidade, mm }]). */
function fiosDaLista(lista, aluminio) {
  const saida = [];
  for (const f of Array.isArray(lista) ? lista : []) {
    const awg = entre(Number(f?.awg), 5, 40);
    const mm = entre(Number(f?.mm), 0.05, 6);
    if (awg === undefined && mm === undefined) continue;
    saida.push(fioAcervo(Number(f?.quantidade) || 1, awg !== undefined ? Math.round(awg) : undefined, mm, aluminio));
  }
  return saida;
}

/** Fios de um texto: "2x19 AWG", "3 fios 20", "1x0,80 mm", "19+20", "21 alumínio". */
export function fiosDoTexto(texto) {
  const s = String(texto ?? '')
    .toLowerCase()
    .replace(/(\d),(\d)/g, '$1.$2');
  const aluminio = /alum|\bal\b/.test(s);
  const saida = [];
  for (const parte of s.split(/\s*\+\s*|\s+e\s+/)) {
    let m = parte.match(/(\d+)\s*(?:x|×|fios?\s*(?:de\s*)?)\s*(\d+(?:\.\d+)?)\s*(mm)?/);
    let quantidade = 1;
    let valor;
    let emMm;
    if (m) {
      quantidade = Number(m[1]);
      valor = Number(m[2]);
      emMm = Boolean(m[3]) || m[2].includes('.');
    } else {
      m = parte.match(/(\d+(?:\.\d+)?)\s*(mm)?/);
      if (!m) continue;
      valor = Number(m[1]);
      emMm = Boolean(m[2]) || m[1].includes('.');
    }
    if (emMm) {
      if (valor > 0.05 && valor <= 6) saida.push(fioAcervo(quantidade, undefined, valor, aluminio));
    } else if (Number.isInteger(valor) && valor >= 5 && valor <= 40) {
      saida.push(fioAcervo(quantidade, valor, undefined, aluminio));
    }
  }
  return saida;
}

/** Passos de um texto: "1:8 1:10 1:12", "1-8-10-12", "1:8:10:12" ou "8, 10, 12" viram [8, 10, 12]. */
export function passosDoTexto(texto) {
  const s = String(texto ?? '');
  const pares = [...s.matchAll(/(?:^|[^\d])1\s*[:\-–]\s*(\d+)/g)].map((m) => Number(m[1]));
  if (pares.length > 1) return pares;
  const n = inteiros(s);
  return n[0] === 1 && n.length > 1 ? n.slice(1) : n;
}

/** A ligação em texto, como as fichas do acervo guardam ("estrela, 2 ramos, 12 pontas"). */
function ligacaoEmTexto(bobinagem, motor, tri) {
  const codigo = typeof bobinagem?.ligacao === 'string' && bobinagem.ligacao.includes('=') ? Object.fromEntries(bobinagem.ligacao.split(';').map((p) => p.split('='))) : {};
  const partes = [];
  if (tri) {
    if (codigo.lig === 'Y') partes.push('estrela');
    else if (codigo.lig === 'D') partes.push('triângulo');
    if (Number(codigo.ramos) > 1) partes.push(`${codigo.ramos} ramos`);
    if (codigo.pontas) partes.push(`${codigo.pontas} pontas`);
  }
  if (partes.length) return partes.join(', ');
  const livre = String(motor?.ligacao ?? (typeof bobinagem?.ligacao === 'string' && !bobinagem.ligacao.includes('=') ? bobinagem.ligacao : ''))
    .trim()
    .toLowerCase();
  return livre ? livre.slice(0, 80) : undefined;
}

/* ---------- outros dados: nada do que foi dito fica de fora (pedido do dono, 17/12) ---------- */

const TIPOS_DE_ENROLAMENTO = { conc: 'concêntrico', polos: 'concêntrico por polos', imb: 'imbricado por polos', imbc: 'imbricado', dupla: 'camada dupla' };
const PARTIDAS_MONO = { cp: 'capacitor de partida', fd: 'fase dividida (sem capacitor)', psc: 'capacitor permanente', c2: 'dois capacitores', rev: 'reversível de 3 fios' };
const PARTIDAS_TRI = { yd: 'estrela-triângulo', sp: 'série-paralelo', pw: 'enrolamento parcial (part winding)', soft: 'soft-starter', inv: 'inversor de frequência' };
const TIPOS_DE_MOTOR = {
  dc: 'Dahlander triângulo/dupla estrela (conjugado constante)',
  dv: 'Dahlander estrela/dupla estrela (ventilador e bomba)',
  '2e': 'dois enrolamentos, duas velocidades',
  st: 'trifásico ligado em rede monofásica com capacitor',
  ps: 'polo sombreado',
};

/**
 * Dado que a IA disse e que tem campo na ficha, mas não na leitura do cadastro (ex.: corrente a vazio): vai para o
 * campo, não para "Outros dados". { chave curta da ficha, valor } ou null.
 */
function campoDoOutro(o) {
  const nome = chaveDoOutro(o.nome);
  const comUnidade = `${o.valor} ${o.unidade ?? ''}`;
  if (/^corrente (a |em )?vazio$|^corrente sem carga$/.test(nome)) return { campo: 'io', valor: entre(numero(o.valor), 0.01, 5000) };
  if (/^diametro externo( do estator| do pacote)?$/.test(nome)) return { campo: 'de', valor: milimetros(comUnidade, 15, 2000) };
  if (/^diametro (do |externo do )?rotor$/.test(nome)) return { campo: 'dr', valor: milimetros(comUnidade, 10, 1500) };
  if (/^aplicacao$/.test(nome)) return { campo: 'a', valor: String(o.valor).slice(0, 120) };
  if (/^carcaca$/.test(nome)) return { campo: 'c', valor: String(o.valor).slice(0, 40) };
  if (/^potencia (em )?kw$/.test(nome) || (/^potencia$/.test(nome) && /^kw$/i.test(o.unidade ?? ''))) return { campo: 'kw', valor: entre(numero(o.valor), 0.01, 5000) };
  return null;
}

/**
 * Os "Outros dados" da ficha: tudo o que a leitura trouxe e a ficha não guarda num campo (o texto como foi dito, os
 * códigos da ligação em palavras, o que a IA pôs em "outros"). Os dados com campo na ficha vão para o campo.
 */
function outrosDaLeitura(motor, b, ficha, mono) {
  const saida = [];
  const por = (nome, valor, unidade) => {
    const v = String(valor ?? '').trim();
    if (v && !saida.some((x) => chaveDoOutro(x.nome) === chaveDoOutro(nome))) saida.push({ nome, valor: v.slice(0, 200), ...(unidade ? { unidade } : {}) });
  };
  // Campos do cadastro sem lugar na ficha
  por('Grau de proteção', motor.ip);
  por('Área da ranhura', motor.area);
  por('Condutores por ranhura', motor.condutorPorRanhura);
  // O que foi dito e não coube no número da ficha (duas rotações, duas correntes, medida sem número)
  if (motor.rotacao && (/\//.test(String(motor.rotacao)) || ficha.rpm === undefined)) por('Rotação (como foi dito)', motor.rotacao);
  if (motor.amperagem && (/\//.test(String(motor.amperagem)) || ficha.in === undefined)) por('Corrente (como foi dita)', motor.amperagem);
  if (motor.diametro && ficha.di === undefined) por('Diâmetro interno (como foi dito)', motor.diametro);
  if (motor.pacote && ficha.l === undefined) por('Pacote (como foi dito)', motor.pacote);
  if (motor.frequencia && ficha.hz === undefined) por('Frequência', motor.frequencia);
  // Os códigos da bobinagem em palavras
  if (TIPOS_DE_ENROLAMENTO[b.tipoEnrolamento]) por('Tipo de enrolamento', TIPOS_DE_ENROLAMENTO[b.tipoEnrolamento]);
  const codigo = typeof b.ligacao === 'string' && b.ligacao.includes('=') ? Object.fromEntries(b.ligacao.split(';').map((p) => p.split('='))) : {};
  if (PARTIDAS_MONO[codigo.partida]) por('Partida', PARTIDAS_MONO[codigo.partida]);
  if (PARTIDAS_TRI[codigo.pt]) por('Partida', PARTIDAS_TRI[codigo.pt]);
  if (codigo.rede) por('Rede', codigo.rede === 'ff' ? 'duas fases' : 'fase e neutro');
  if (codigo.saida) por('Cabos de saída', codigo.saida);
  if (codigo.bivolt) por('Bivolt', 'sim (principal em duas metades)');
  if (codigo.g === 'o') por('Grupos', 'opostos (os grupos de cada ramo de frente um para o outro)');
  if (TIPOS_DE_MOTOR[codigo.t]) por('Tipo de motor', TIPOS_DE_MOTOR[codigo.t]);
  if (codigo.p2) por('Polos da outra velocidade', codigo.p2);
  if (mono && motor.possuiAuxiliar === false) por('Bobina auxiliar', 'não tem');
  por('Observações', motor.observacoes);
  // O que a IA pôs em "outros": com campo na ficha vai para o campo; o resto fica aqui
  for (const o of outrosDe(motor.outros)) {
    const c = campoDoOutro(o);
    if (c && c.valor !== undefined && c.valor !== '' && ficha[c.campo] === undefined) {
      ficha[c.campo] = c.valor;
      continue;
    }
    if (!saida.some((x) => chaveDoOutro(x.nome) === chaveDoOutro(o.nome) && x.valor === o.valor)) saida.push(o);
  }
  return saida.slice(0, 40);
}

const semVazios = (o) => {
  for (const k of Object.keys(o)) if (o[k] === undefined || o[k] === null || o[k] === '' || (Array.isArray(o[k]) && !o[k].length)) delete o[k];
  return o;
};

/**
 * O motor que a IA leu do vídeo (campos do cadastro, com o bloco "bobinagem" quando veio) vira a ficha do acervo no
 * formato curto. Devolve { ficha, falta }: `falta` diz o que não veio dos dados de rebobinagem. O garimpo só quer
 * dados de rebobinagem (pedido do dono, 16/12): a ficha precisa de espiras, fio, passo ou ranhuras e ranhuras ou
 * polos; só a placa do motor não basta. Com falta, a ficha não vai para a fila.
 */
export function fichaDoVideo({ motor = {}, video = {} } = {}) {
  const b = motor.bobinagem && typeof motor.bobinagem === 'object' ? motor.bobinagem : {};
  let resumo = {};
  try {
    resumo = calc.lerMotorSalvo(motor)?.resumo ?? {};
  } catch {
    resumo = {};
  }
  const mono = b.fases === 1 || (b.fases !== 3 && resumo.tipo === 'mono');
  const tri = !mono;
  const aluminio = typeof b.ligacao === 'string' && /\bal=1\b/.test(b.ligacao);
  const ranhuras = entre(b.ranhuras ?? numero(motor.canal), 6, 400);
  const polos = entre(b.polos, 2, 48) ?? (resumo.polos >= 2 ? resumo.polos : undefined);

  const espiras = b.espiras?.length ? listaBoa(b.espiras, 1, 3000) : listaBoa(inteiros(motor.espiras), 1, 3000);
  const limitePasso = ranhuras ?? 400;
  const passos = b.passos?.length ? listaBoa(b.passos, 2, limitePasso) : listaBoa(passosDoTexto(motor.passe), 2, limitePasso);
  const fios = b.fios?.length ? fiosDaLista(b.fios, aluminio) : fiosDoTexto(motor.bitolaFio);

  const principal = semVazios({
    n: mono ? 'prin' : 'trif',
    es: espiras,
    ps: passos,
    f: fios,
    cm: ['unica', 'dupla', 'mista'].includes(b.camadas) ? b.camadas : undefined,
    lg: ligacaoEmTexto(b, motor, tri),
    bg: entre(b.bobinasPorGrupo ?? numero(motor.bobinasPorGrupo), 1, 100),
    gf: entre(b.gruposPorFase ?? numero(motor.gruposPorFase), 1, 100),
  });
  const enrolamentos = [principal];
  if (mono) {
    const ba = b.auxiliar ?? {};
    const ma = motor.auxiliar ?? {};
    const auxiliar = semVazios({
      n: 'auxi',
      es: ba.espiras?.length ? listaBoa(ba.espiras, 1, 3000) : listaBoa(inteiros(ma.espiras), 1, 3000),
      ps: ba.passos?.length ? listaBoa(ba.passos, 2, limitePasso) : listaBoa(passosDoTexto(ma.passe), 2, limitePasso),
      f: ba.fios?.length ? fiosDaLista(ba.fios, aluminio) : fiosDoTexto(ma.fio),
    });
    if (Object.keys(auxiliar).length > 1) enrolamentos.push(auxiliar);
  }

  const hz = numero(motor.frequencia);
  const potenciaCv = entre(resumo.potenciaCv, 0.01, 5000);
  const canal = String(video.canal ?? '').trim() || 'canal sem nome';
  const titulo = String(video.titulo ?? '').trim();
  const ficha = semVazios({
    m: String(motor.marca ?? '').trim() || undefined,
    t: mono ? 'm' : 't',
    cv: potenciaCv !== undefined ? Math.round(potenciaCv * 1000) / 1000 : undefined,
    cvt: String(motor.potencia ?? '').trim() || undefined,
    p: polos,
    v:
      String(motor.voltagem ?? '')
        .replace(/\s*v(olts?)?\s*$/i, '')
        .trim() || undefined,
    hz: hz === 50 || hz === 60 ? hz : undefined,
    z: ranhuras,
    di: milimetros(motor.diametro, 15, 1500),
    l: milimetros(motor.pacote, 10, 1500),
    cap: String(b.auxiliar?.capacitor ?? motor.auxiliar?.capacitor ?? '').trim() || undefined,
    cod: String(motor.modelo ?? '').trim() || undefined,
    in: entre(numero(motor.amperagem), 0.05, 5000),
    rpm: entre(numero(motor.rotacao), 300, 4000),
    cf: 't',
    // Sem citar o canal nem o garimpo: a ficha é do acervo de fábrica como as outras (pedido do dono, 17/12)
    av: [AVISO_FICHA_DO_VIDEO],
    arq: `YouTube · ${canal}`.slice(0, 200),
    e: enrolamentos,
  });

  // Nada do que foi dito fica de fora: o que não tem campo na ficha vai para "Outros dados" ({ n, v, u })
  const outros = outrosDaLeitura(motor, b, ficha, mono);
  if (outros.length) ficha.ex = outros.map((o) => semVazios({ n: o.nome, v: o.valor, u: o.unidade }));

  const falta = [];
  if (!principal.es?.length) falta.push('espiras');
  if (!principal.f?.length) falta.push('fio');
  if (!principal.ps?.length && !ficha.z) falta.push('passo ou ranhuras');
  if (!ficha.z && !ficha.p) falta.push('ranhuras ou polos');
  return { ficha, falta };
}

/** Resumo curto da ficha para as listas do painel: "WEG · 1,5 cv · 4 polos · 36 ranhuras · 42 espiras · AWG 19 · 1:8, 1:10". */
export function resumoDaFicha(f) {
  const e = f?.e?.[0] ?? {};
  const fio = (e.f ?? []).map((x) => `${x[0] > 1 ? `${x[0]} × ` : ''}${x.length > 2 ? `${String(x[2]).replace('.', ',')} mm` : `AWG ${x[1]}`}`).join(' + ');
  return [
    f?.m,
    f?.t === 'm' ? 'monofásico' : 'trifásico',
    f?.cvt || (f?.cv ? `${String(f.cv).replace('.', ',')} cv` : null),
    f?.p ? `${f.p} polos` : null,
    f?.z ? `${f.z} ranhuras` : null,
    e.es?.length ? `${e.es.join(' / ')} espiras` : null,
    fio || null,
    e.ps?.length ? e.ps.map((x) => `1:${x}`).join(', ') : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** A mesma ficha já está no acervo? Mesmo tipo, ranhuras, polos e espiras da primeira bobina (e a potência, quando as duas têm). */
export function mesmaFicha(a, doc) {
  if (!a || !doc) return false;
  // Polos que ninguém disse (sem rotação nem passo) valem como iguais: o motor é o mesmo pelas ranhuras e espiras
  if ((a.t === 'm' ? 1 : 3) !== doc.fase || a.z !== doc.ranhuras || (a.p ?? null) !== (doc.polos ?? null)) return false;
  // Todas as espiras e os passos do 1º enrolamento (só a 1ª espira juntava motores diferentes: o Eberle 2 cv
  // 15/30/35 com pacote 65 caiu como o Voges 2 cv 15 com pacote 130, 16/12/2026)
  const igual = (x = [], y = []) => x.length === y.length && x.every((n, i) => n === y[i]);
  const esA = a.e?.[0]?.es ?? [];
  if (!esA.length || !igual(esA, doc.enrolamentos?.[0]?.es)) return false;
  const psA = a.e?.[0]?.ps ?? [];
  const psD = doc.enrolamentos?.[0]?.ps ?? [];
  if (psA.length && psD.length && !igual(psA, psD)) return false;
  // Pacote e diâmetro, quando os dois têm (até 3 mm de diferença na medida)
  const perto = (x, y) => !(x && y) || Math.abs(x - y) <= 3;
  if (!perto(a.l, doc.comprimento) || !perto(a.di, doc.diametroInterno)) return false;
  // Marcas diferentes são motores diferentes ("WEG" e "Weg Motores" são a mesma)
  const ma = normalizarTexto(a.m ?? '').trim();
  const md = normalizarTexto(doc.marca ?? '').trim();
  if (ma && md && !ma.includes(md) && !md.includes(ma)) return false;
  return !(a.cv && doc.potenciaCv) || Math.abs(a.cv - doc.potenciaCv) < 0.01;
}

/* ---------- mais de um motor, vídeo em pedaços e motor repetido ---------- */

const vazio = (v) => v === undefined || v === null || v === '' || (typeof v === 'object' && !Object.keys(v).length);

/**
 * Junta os motores lidos (dos pedaços de um vídeo longo, ou repetidos no mesmo vídeo): o mesmo motor aparece uma vez,
 * com o que faltava completado pelos outros pedaços. Valor diferente no mesmo campo fica com o primeiro e vai para as
 * dúvidas. [{ motor, duvidas }] → [{ motor, duvidas }].
 */
export function juntarMotores(lista) {
  const saida = [];
  for (const item of lista ?? []) {
    const motor = item?.motor;
    if (!motor || !Object.keys(motor).length) continue;
    const igual = saida.find((x) => compararMotores(motor, x.motor).parecido);
    // As imagens do vídeo que mostram o motor (null = a IA não disse; só o 1º pedaço recebe as imagens)
    const imagens = Array.isArray(item.imagens) ? item.imagens : null;
    if (!igual) {
      saida.push({ motor: { ...motor }, duvidas: [...(item.duvidas ?? [])], imagens });
      continue;
    }
    if (imagens) igual.imagens = [...(igual.imagens ?? []), ...imagens.filter((i) => !(igual.imagens ?? []).some((x) => x.numero === i.numero))];
    for (const [campo, valor] of Object.entries(motor)) {
      if (vazio(valor)) continue;
      // Os outros dados dos dois pedaços somam (o mesmo dado com o mesmo valor uma vez só)
      if (campo === 'outros') {
        igual.motor.outros = outrosDe([...(igual.motor.outros ?? []), ...valor]);
        continue;
      }
      if (vazio(igual.motor[campo])) igual.motor[campo] = valor;
      else if (!mesmoValorNoCampo(campo, igual.motor[campo], valor) && !igual.duvidas.includes(campo)) igual.duvidas.push(campo);
    }
    for (const d of item.duvidas ?? []) if (!igual.duvidas.includes(d)) igual.duvidas.push(d);
  }
  return saida;
}

/** O motor da conta é o mesmo que a IA leu? Parecido (potência e mais dois de polos, ranhuras e marca) e com as mesmas espiras. */
export function mesmoMotorCadastrado(lido, motor) {
  if (!lido || !motor) return false;
  if (!compararMotores(lido, motor).parecido) return false;
  return !!lido.espiras && !!motor.espiras && mesmoValorNoCampo('espiras', lido.espiras, motor.espiras);
}
