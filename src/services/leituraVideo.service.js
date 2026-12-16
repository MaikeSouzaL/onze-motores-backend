/**
 * IA do cadastro por vídeo (09/12/2026): só o Gemini do Google, que ouve áudio, vê muitas imagens de uma vez e assiste
 * vídeo do YouTube pelo link. Usa a mesma chave (GEMINI_API_KEY) e os mesmos modelos (GEMINI_MODEL e os reserva) da
 * leitura por foto, mas pela API própria do Gemini (generateContent), não pela compatível com a OpenAI.
 *
 * Três pedidos:
 *  - transcreverAudio: o áudio do vídeo vira a transcrição com os tempos;
 *  - entenderMotor: título, descrição, transcrição e quadros viram os dados do motor;
 *  - assistirPeloLink: quando o YouTube não deixa o servidor baixar, a IA assiste pelo link (faz os dois de uma vez).
 * A chave nunca vai para o log nem para a resposta.
 */
import { ErroLeituraIA, configDaIA, extrairJson, modelosDaIA } from './leituraIA.service.js';
import {
  INSTRUCAO_DADOS_NAS_IMAGENS,
  INSTRUCAO_FOTOS_DO_VIDEO,
  INSTRUCAO_TRANSCRICAO,
  INSTRUCAO_VIDEO,
  INSTRUCAO_VIDEO_PELO_LINK,
  TEXTO_DADOS_NAS_IMAGENS,
  TEXTO_TRANSCRICAO,
  TEXTO_VIDEO,
  fotosDaResposta,
  textoDasFotosDoVideo,
  transcricaoEmTexto,
} from '../utils/leituraVideo.js';
import { INSTRUCAO_MINIATURA, TEXTO_MINIATURA } from '../utils/miniaturaMotor.js';
import { INSTRUCAO_PDF, TEXTO_PDF } from '../utils/leituraPdf.js';

// Vídeo leva tempo: cada chamada espera até 6 min e o pedido todo (com os modelos reserva) até 12 min.
const TEMPO_POR_CHAMADA_MS = 6 * 60_000;
const TEMPO_TOTAL_MS = 12 * 60_000;
const TEMPO_MINIMO_MS = 30_000;
// A transcrição de um vídeo de 30 min passa de 10 mil palavras; o raciocínio também conta na saída.
const MAXIMO_DE_SAIDA = 65_536;

/** A leitura de vídeo precisa da chave do Gemini (os outros provedores não ouvem áudio nem assistem vídeo). */
export function videoIaLigada() {
  return Boolean(configDaIA('gemini')?.chave);
}

function configDoGemini() {
  const cfg = configDaIA('gemini');
  // GEMINI_BASE_URL aponta para a API compatível com a OpenAI (".../v1beta/openai"); a própria fica um nível acima.
  return { ...cfg, base: cfg.base.replace(/\/openai\/?$/, '') };
}

const MSG_OCUPADA = 'Estamos analisando muitos vídeos agora. Tente de novo em instantes.';

/** Uma chamada ao Gemini: devolve o texto da resposta. */
async function chamarUmaVez({ base, chave, modelo }, { sistema, partes, tempoMs }) {
  let r;
  try {
    r = await fetch(`${base}/models/${encodeURIComponent(modelo)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': chave },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: sistema }] },
        contents: [{ role: 'user', parts: partes }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json', maxOutputTokens: MAXIMO_DE_SAIDA },
      }),
      signal: AbortSignal.timeout(tempoMs),
    });
  } catch (e) {
    const tempo = e?.name === 'TimeoutError' || e?.name === 'AbortError';
    console.warn(`[leituraVideo] Gemini (${modelo}) ${tempo ? 'demorou demais' : 'não respondeu'}`);
    throw new ErroLeituraIA('ia-falhou', tempo ? 'A análise do vídeo demorou demais. Tente de novo.' : 'Não deu para analisar o vídeo agora. Tente de novo.', 502, {
      trocar: true,
      outroModelo: true,
      ocupado: true,
    });
  }
  if (!r.ok) {
    const corpo = r.status === 400 || r.status === 403 ? await r.text().catch(() => '') : '';
    const chaveRecusada = r.status === 401 || ((r.status === 400 || r.status === 403) && /api[ _-]?key/i.test(corpo));
    const ocupado = r.status >= 500 || r.status === 429;
    console.warn(`[leituraVideo] Gemini (${modelo}) respondeu HTTP ${r.status}${chaveRecusada ? ' (chave recusada)' : ''}`);
    if (chaveRecusada) throw new ErroLeituraIA('ia-desligada', 'O servidor não conseguiu analisar o vídeo: a chave do Gemini não foi aceita.', 502, { trocar: false });
    if (r.status === 400 || r.status === 403) {
      // O pedido em si foi recusado (vídeo privado, longo demais, arquivo que a IA não abre): outro modelo não resolve.
      throw new ErroLeituraIA('pedido-recusado', 'Não conseguimos abrir este vídeo.', 422, { trocar: false });
    }
    const msg =
      r.status === 429 ? 'Chegamos ao limite de vídeos analisados por agora. Tente de novo mais tarde.' : r.status >= 500 ? MSG_OCUPADA : 'Não deu para analisar o vídeo agora. Tente de novo.';
    const outroModelo = ocupado || r.status === 404;
    throw new ErroLeituraIA('ia-falhou', msg, 502, { trocar: outroModelo, outroModelo, ocupado });
  }
  const j = await r.json().catch(() => null);
  if (j?.promptFeedback?.blockReason) throw new ErroLeituraIA('nao-entendi', 'Não foi possível analisar este vídeo.', 422);
  const candidato = j?.candidates?.[0];
  const texto = (candidato?.content?.parts ?? [])
    .filter((p) => !p?.thought && typeof p?.text === 'string')
    .map((p) => p.text)
    .join('');
  if (!texto.trim()) {
    if (/SAFETY|RECITATION|PROHIBITED|BLOCKLIST|SPII/i.test(String(candidato?.finishReason ?? ''))) {
      throw new ErroLeituraIA('nao-entendi', 'Não foi possível analisar este vídeo.', 422);
    }
    throw new ErroLeituraIA('ia-falhou', 'A análise do vídeo não trouxe resposta. Tente de novo.', 502, { trocar: true, outroModelo: true });
  }
  return texto;
}

/** Tenta o modelo principal e os reserva do Gemini até um responder, dentro de TEMPO_TOTAL_MS. */
async function chamarGemini(pedido) {
  if (!videoIaLigada()) throw new ErroLeituraIA('ia-desligada', 'O cadastro por vídeo ainda não está ligado no servidor.', 503);
  const cfg = configDoGemini();
  const fim = Date.now() + TEMPO_TOTAL_MS;
  let ultimo = null;
  for (const modelo of modelosDaIA('gemini')) {
    const resta = fim - Date.now();
    if (resta < TEMPO_MINIMO_MS) break;
    try {
      const texto = await chamarUmaVez({ ...cfg, modelo }, { ...pedido, tempoMs: Math.min(TEMPO_POR_CHAMADA_MS, resta) });
      return { texto, modelo };
    } catch (e) {
      if (!(e instanceof ErroLeituraIA) || !e.outroModelo) throw e;
      ultimo = e;
    }
  }
  throw ultimo ?? new ErroLeituraIA('ia-falhou', 'A análise do vídeo demorou demais. Tente de novo.', 502);
}

let chamada = chamarGemini;

/** Testes: troca a chamada ao Gemini (sem argumento, volta para a de verdade). Recebe { tipo, sistema, partes }. */
export function definirChamadaGemini(fn) {
  chamada = typeof fn === 'function' ? fn : chamarGemini;
}

function jsonDa(resposta, mensagem) {
  const obj = extrairJson(resposta.texto);
  if (!obj) throw new ErroLeituraIA('nao-entendi', mensagem, 422);
  return { obj, modelo: resposta.modelo };
}

/** O áudio (base64) vira { obj: { transcricao: [...] }, modelo }. */
export async function transcreverAudio({ base64, mime = 'audio/mp3' }) {
  const r = await chamada({ tipo: 'transcricao', sistema: INSTRUCAO_TRANSCRICAO, partes: [{ inlineData: { mimeType: mime, data: base64 } }, { text: TEXTO_TRANSCRICAO }] });
  return jsonDa(r, 'Não conseguimos ouvir o áudio do vídeo.');
}

/**
 * Título, descrição, transcrição e quadros ([{ tempo, base64 }]) viram { obj, modelo } com os dados do motor.
 * Cada quadro vai com o tempo dele escrito antes, para a IA dizer de onde tirou cada dado.
 */
export async function entenderMotor({ titulo = '', descricao = '', transcricao = [], quadros = [] }) {
  const contexto = [
    titulo ? `Título do vídeo: ${titulo}` : '',
    descricao ? `Descrição do vídeo:\n${descricao}` : '',
    `Transcrição completa (tempos em segundos):\n${transcricaoEmTexto(transcricao)}`,
    `A seguir, ${quadros.length} quadros do vídeo, cada um com o tempo em que aparece.`,
  ]
    .filter(Boolean)
    .join('\n\n');
  const partes = [{ text: contexto }];
  for (const q of quadros) {
    partes.push({ text: `Quadro em ${q.tempo} s:` });
    partes.push({ inlineData: { mimeType: 'image/jpeg', data: q.base64 } });
  }
  partes.push({ text: TEXTO_VIDEO });
  const r = await chamada({ tipo: 'motor', sistema: INSTRUCAO_VIDEO, partes });
  return jsonDa(r, 'Não conseguimos entender o vídeo.');
}

/**
 * Segunda olhada (pedido do dono em 09/12/2026): as imagens do vídeo em que há dados escritos (selo, ficha, caderno,
 * quadro, tela), de perto e na resolução do vídeo. `imagens`: [{ tempo, base64 }].
 */
export async function lerDadosDasImagens({ imagens = [] }) {
  const partes = imagens.flatMap((i) => [{ text: `Foto do vídeo em ${i.tempo} s:` }, { inlineData: { mimeType: 'image/jpeg', data: i.base64 } }]);
  partes.push({ text: TEXTO_DADOS_NAS_IMAGENS });
  const r = await chamada({ tipo: 'dados', sistema: INSTRUCAO_DADOS_NAS_IMAGENS, partes });
  return jsonDa(r, 'Não conseguimos ler os dados nas imagens do vídeo.');
}

/**
 * Miniatura da lista (pedido do dono em 09/12/2026): com as fotos do motor ([{ numero, mime, base64 }]), a IA diz qual
 * mostra melhor o motor em si e quais não mostram o motor (o selo, papel, pessoa). Devolve { obj: { capa, semMotor }, modelo }.
 */
export async function escolherFotoDoMotor({ imagens = [] }) {
  const partes = imagens.flatMap((i) => [{ text: `Foto ${i.numero}:` }, { inlineData: { mimeType: i.mime || 'image/jpeg', data: i.base64 } }]);
  partes.push({ text: TEXTO_MINIATURA });
  const r = await chamada({ tipo: 'miniatura', sistema: INSTRUCAO_MINIATURA, partes });
  return jsonDa(r, 'Não conseguimos escolher a foto do motor.');
}

/**
 * Fotos da ficha do garimpo (pedido do dono em 16/12/2026): com as imagens do vídeo ([{ numero, base64 }]) e o resumo
 * do motor, a IA diz quais mostram o motor e o selo. Devolve [{ numero, mostra }].
 */
export async function fotosDoMotorNoVideo({ imagens = [], resumo }) {
  const partes = imagens.flatMap((i) => [{ text: `Imagem ${i.numero}:` }, { inlineData: { mimeType: 'image/jpeg', data: i.base64 } }]);
  partes.push({ text: textoDasFotosDoVideo(resumo) });
  const r = await chamada({ tipo: 'miniatura', sistema: INSTRUCAO_FOTOS_DO_VIDEO, partes });
  return fotosDaResposta(jsonDa(r, 'Não conseguimos escolher as fotos do vídeo.').obj);
}

/** Cadastro por PDF: a IA lê o PDF inteiro (base64) e devolve { obj: { motores: [...] }, modelo }. */
export async function lerMotoresDoPdf({ base64 }) {
  const partes = [{ inlineData: { mimeType: 'application/pdf', data: base64 } }, { text: TEXTO_PDF }];
  const r = await chamada({ tipo: 'pdf', sistema: INSTRUCAO_PDF, partes });
  return jsonDa(r, 'Não conseguimos ler este PDF.');
}

/**
 * O YouTube não deixou baixar: a IA do Google assiste pelo link (até `maxSegundos`) e devolve transcrição e motor de
 * uma vez. Se o corte no tempo máximo for recusado (vídeo mais curto que o corte), tenta o vídeo inteiro.
 * Com as imagens que o YouTube tira do vídeo ([{ numero, base64 }]), a IA diz quais mostram o motor e o selo.
 */
export async function assistirPeloLink({ url, maxSegundos, inicio = 0, imagens = [], sistema = INSTRUCAO_VIDEO_PELO_LINK, texto = TEXTO_VIDEO }) {
  const dasImagens = imagens.flatMap((i) => [{ text: `Imagem ${i.numero} do YouTube:` }, { inlineData: { mimeType: 'image/jpeg', data: i.base64 } }]);
  // O garimpo lê vídeo longo em pedaços: `inicio` e `maxSegundos` marcam o trecho (segundos do vídeo inteiro).
  const trecho = (corte) => {
    const m = {};
    if (inicio > 0) m.startOffset = `${Math.floor(inicio)}s`;
    if (corte && maxSegundos) m.endOffset = `${Math.ceil(maxSegundos)}s`;
    return Object.keys(m).length ? { videoMetadata: m } : {};
  };
  const pedido = (corte) => ({
    tipo: 'link',
    sistema,
    partes: [{ fileData: { fileUri: url }, ...trecho(corte) }, ...dasImagens, { text: texto }],
  });
  let r;
  try {
    r = await chamada(pedido(true));
  } catch (e) {
    if (!(e instanceof ErroLeituraIA) || e.codigo !== 'pedido-recusado') throw e;
    r = await chamada(pedido(false));
  }
  return jsonDa(r, 'Não conseguimos entender o vídeo.');
}
