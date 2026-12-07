/**
 * Leitura de anotações por IA (pedido do dono em 06/12/2026): o usuário tira a foto do caderno onde anotou o motor
 * e a IA (modelo com visão, API no formato da OpenAI) devolve os dados do motor.
 *
 * Três provedores, todos no formato da OpenAI: o opencode.ai (pago, revende o DeepSeek e outros), o Gemini do Google
 * (tem plano grátis; o dono liberou o grátis em 06/12 porque as fotos não têm dados de pessoas) e o DeepSeek direto.
 * Vale primeiro o de IA_PROVEDOR quando ele tem chave; depois os outros com chave, nesta ordem. Quando um recusa por
 * chave, saldo ou limite (HTTP 400 de chave, 401, 402, 403 ou 429), a leitura tenta o próximo.
 * As chaves ficam SÓ no .env do servidor, gravadas pelos scripts/ligar-opencode.sh, ligar-gemini.sh e ligar-deepseek.sh;
 * nunca vão para o banco, o log ou a resposta. Sem chave nenhuma, a função fica desligada e o app avisa.
 */

// Medidos em 07/12/2026 com uma anotação de exemplo: 3.6 (8 s), 3.5 (6 s) e 3.5-lite (2 s) leram tudo certo; o 3.8 dava
// "muita procura" (503) ou cota grátis esgotada (429), e quando respondia levava cerca de 60 s.
const RESERVAS_GEMINI_PADRAO = ["gemini-3.5-flash", "gemini-3.5-flash-lite", "gemini-3.8-flash"];

const PROVEDORES = {
  opencode: {
    nome: "opencode.ai",
    chave: "OPENCODE_API_KEY",
    base: "OPENCODE_BASE_URL",
    modelo: "OPENCODE_MODEL",
    basePadrao: "https://opencode.ai/inference/openai/v1",
    // DeepSeek V4.1 Flash, pago: lê imagem. Os modelos grátis do opencode.ai só funcionam dentro do programa OpenCode.
    modeloPadrao: "deepseek-v4.1-flash",
  },
  gemini: {
    nome: "Gemini (Google)",
    chave: "GEMINI_API_KEY",
    base: "GEMINI_BASE_URL",
    modelo: "GEMINI_MODEL",
    basePadrao: "https://generativelanguage.googleapis.com/v1beta/openai",
    // Grátis no plano free do AI Studio (o Google pode usar o que é enviado para melhorar os produtos).
    // O scripts/ligar-gemini.sh grava em GEMINI_MODEL o primeiro modelo que responder.
    modeloPadrao: "gemini-3.6-flash",
    // Modelos reserva, na mesma chave: no plano grátis o Google às vezes responde "muita procura" (503) ou limite (429)
    // num modelo e não nos outros. GEMINI_MODELOS_RESERVA (separados por vírgula) troca a lista.
    reservas: "GEMINI_MODELOS_RESERVA",
    reservasPadrao: RESERVAS_GEMINI_PADRAO,
  },
  deepseek: { nome: "DeepSeek", chave: "DEEPSEEK_API_KEY", base: "DEEPSEEK_BASE_URL", modelo: "DEEPSEEK_MODEL", basePadrao: "https://api.deepseek.com", modeloPadrao: "deepseek-flash" },
};
const ORDEM = ["opencode", "gemini", "deepseek"];
// Uma chamada espera no máximo TEMPO_MAXIMO_MS; a leitura toda (com as trocas de modelo e de IA) cabe em TEMPO_TOTAL_MS,
// abaixo dos 120 s que o app e o nginx esperam. Com menos de TEMPO_MINIMO_MS sobrando, não começa outra tentativa.
const TEMPO_MAXIMO_MS = 60_000;
const TEMPO_TOTAL_MS = 105_000;
const TEMPO_MINIMO_MS = 15_000;
// Folga para os modelos que pensam antes de responder (o raciocínio também conta na saída).
const MAXIMO_DE_SAIDA = 6000;

export class ErroLeituraIA extends Error {
  /** @param {"ia-desligada"|"ia-falhou"|"nao-entendi"} codigo */
  constructor(codigo, mensagem, status, { trocar = false, outroModelo = false, ocupado = false } = {}) {
    super(mensagem);
    this.codigo = codigo;
    this.status = status;
    // true: o provedor recusou (chave, saldo, limite), está ocupado ou demorou; vale tentar outro.
    this.trocar = trocar;
    // true: vale tentar outro modelo do mesmo provedor (limite ou procura de um modelo só); false: a chave ou o saldo
    // valem para todos os modelos, então passa ao próximo provedor.
    this.outroModelo = outroModelo;
    // true: a IA estava ocupada, no limite, fora do ar ou demorou; o pedido pode dar certo daqui a pouco.
    this.ocupado = ocupado;
  }
}

const temChave = (p) => Boolean((process.env[PROVEDORES[p].chave] || "").trim());

/** Os provedores com chave, na ordem em que a leitura tenta: o de IA_PROVEDOR primeiro, depois ORDEM. */
export function provedoresDaIA() {
  const escolhido = (process.env.IA_PROVEDOR || "").trim().toLowerCase();
  const fila = escolhido in PROVEDORES ? [escolhido, ...ORDEM.filter((p) => p !== escolhido)] : ORDEM;
  return fila.filter(temChave);
}

/** Qual provedor atende primeiro ("opencode", "gemini" ou "deepseek"), ou null quando nenhum tem chave. */
export function provedorIA() {
  return provedoresDaIA()[0] ?? null;
}

export function iaLigada() {
  return provedorIA() !== null;
}

/** Endereço, modelo e chave de um provedor (a chave não sai do servidor). */
export function configDaIA(p = provedorIA()) {
  if (!p) return null;
  const d = PROVEDORES[p];
  return {
    provedor: p,
    nome: d.nome,
    base: (process.env[d.base] || d.basePadrao).trim().replace(/\/+$/, ""),
    modelo: (process.env[d.modelo] || d.modeloPadrao).trim(),
    chave: (process.env[d.chave] || "").trim(),
  };
}

/** Os modelos que a leitura tenta num provedor: o principal e depois os reserva (sem repetir). */
export function modelosDaIA(p = provedorIA()) {
  const cfg = configDaIA(p);
  if (!cfg) return [];
  const d = PROVEDORES[p];
  const doEnv = d.reservas ? String(process.env[d.reservas] || "").trim() : "";
  const reservas = doEnv ? doEnv.split(",") : d.reservasPadrao || [];
  return [...new Set([cfg.modelo, ...reservas.map((m) => m.trim()).filter(Boolean)])];
}

const MSG_OCUPADA = "A IA está com muita procura agora. Tente de novo em instantes.";

/** Uma chamada a um provedor: devolve o texto da resposta. */
async function chamarProvedor({ provedor, base, modelo, chave, nome }, { sistema, texto, imagemDataUrl }, tempoMs = TEMPO_MAXIMO_MS) {
  let r;
  try {
    r = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${chave}` },
      body: JSON.stringify({
        model: modelo,
        temperature: 0,
        max_tokens: MAXIMO_DE_SAIDA,
        messages: [
          { role: "system", content: sistema },
          {
            role: "user",
            content: [
              { type: "text", text: texto },
              { type: "image_url", image_url: provedor === "gemini" ? { url: imagemDataUrl } : { url: imagemDataUrl, detail: "high" } },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(tempoMs),
    });
  } catch (e) {
    const tempo = e?.name === "TimeoutError" || e?.name === "AbortError";
    console.warn(`[leituraIA] ${nome} (${modelo}) ${tempo ? "demorou demais" : "não respondeu"}`);
    throw new ErroLeituraIA("ia-falhou", tempo ? "A IA demorou demais para responder. Tente de novo." : "Não deu para falar com a IA agora. Tente de novo.", 502, {
      trocar: true,
      outroModelo: true,
      ocupado: true,
    });
  }
  if (!r.ok) {
    // Só o código HTTP vai para o log: o corpo pode repetir dados da conta. O corpo só serve para achar
    // a chave recusada do Gemini (ele responde 400 "Please pass a valid API key").
    const corpo = r.status === 400 ? await r.text().catch(() => "") : "";
    const chaveRecusada = r.status === 401 || r.status === 403 || (r.status === 400 && /api[ _-]?key/i.test(corpo));
    // 5xx: o provedor está com muita procura ou fora do ar (o Gemini grátis responde 503 "high demand"); 429: limite.
    // Os dois podem dar certo daqui a pouco.
    const ocupado = r.status >= 500 || r.status === 429;
    console.warn(`[leituraIA] ${nome} (${modelo}) respondeu HTTP ${r.status}${chaveRecusada ? " (chave recusada)" : ""}`);
    const msg = chaveRecusada
      ? "A chave da IA no servidor não foi aceita."
      : r.status === 402
        ? "A conta da IA está sem saldo (sem créditos)."
        : r.status === 429
          ? "A IA atingiu o limite de uso agora. Tente de novo mais tarde."
          : r.status >= 500
            ? MSG_OCUPADA
            : "A IA não conseguiu ler a foto agora. Tente de novo.";
    // Limite (429), procura (5xx) e modelo que saiu do ar (404) valem para um modelo só: tenta o reserva. Chave e saldo
    // valem para o provedor todo: passa ao próximo provedor.
    const outroModelo = ocupado || r.status === 404;
    throw new ErroLeituraIA(chaveRecusada || r.status === 402 ? "ia-desligada" : "ia-falhou", msg, 502, {
      trocar: chaveRecusada || r.status === 402 || outroModelo,
      outroModelo,
      ocupado,
    });
  }
  const j = await r.json().catch(() => null);
  const conteudo = j?.choices?.[0]?.message?.content;
  if (typeof conteudo !== "string" || !conteudo.trim()) throw new ErroLeituraIA("ia-falhou", "A IA respondeu vazio. Tente de novo.", 502);
  return conteudo;
}

/**
 * Chamada de verdade à IA: tenta os provedores com chave, um depois do outro, e em cada um o modelo principal e os
 * reserva, até um responder, tudo dentro de TEMPO_TOTAL_MS. Se alguma tentativa caiu por procura, limite ou demora, o
 * erro final é esse (dá para tentar de novo), não o de um provedor sem saldo mais adiante.
 */
async function chamarIA(pedido) {
  const fila = provedoresDaIA();
  if (!fila.length) throw new ErroLeituraIA("ia-desligada", "A leitura por foto ainda não foi ligada no servidor.", 503);
  const fim = Date.now() + TEMPO_TOTAL_MS;
  let ultimo = null;
  let ocupado = null;
  for (const p of fila) {
    const cfg = configDaIA(p);
    for (const modelo of modelosDaIA(p)) {
      const resta = fim - Date.now();
      if (resta < TEMPO_MINIMO_MS) throw ocupado ?? ultimo ?? new ErroLeituraIA("ia-falhou", "A IA demorou demais para responder. Tente de novo.", 502);
      try {
        return await chamarProvedor({ ...cfg, modelo }, pedido, Math.min(TEMPO_MAXIMO_MS, resta));
      } catch (e) {
        if (!(e instanceof ErroLeituraIA) || !e.trocar) throw e;
        ultimo = e;
        if (e.ocupado) ocupado = e;
        if (!e.outroModelo) break;
      }
    }
  }
  throw ocupado ?? ultimo;
}

let chamada = chamarIA;

/** Testes: troca a chamada à IA (sem argumento, volta para a IA de verdade). */
export function definirChamadaIA(fn) {
  chamada = typeof fn === "function" ? fn : chamarIA;
}

/**
 * Tira o objeto JSON da resposta da IA (com ou sem ```json em volta, com texto antes ou depois).
 * Devolve null quando não há um objeto válido.
 */
export function extrairJson(texto) {
  if (typeof texto !== "string") return null;
  const semCerca = texto.replace(/```(?:json)?/gi, "");
  const ini = semCerca.indexOf("{");
  const fim = semCerca.lastIndexOf("}");
  if (ini < 0 || fim <= ini) return null;
  try {
    const v = JSON.parse(semCerca.slice(ini, fim + 1));
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

/** Manda a imagem e as instruções para a IA e devolve o objeto JSON que ela leu. */
export async function lerImagemComIA({ sistema, texto, imagemDataUrl }) {
  const resposta = await chamada({ sistema, texto, imagemDataUrl });
  const obj = extrairJson(resposta);
  if (!obj) throw new ErroLeituraIA("nao-entendi", "A IA não conseguiu entender a foto. Tente uma foto mais nítida, de perto e com boa luz.", 422);
  return obj;
}
