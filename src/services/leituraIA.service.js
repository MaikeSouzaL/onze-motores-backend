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
    modeloPadrao: "gemini-3.8-flash",
  },
  deepseek: { nome: "DeepSeek", chave: "DEEPSEEK_API_KEY", base: "DEEPSEEK_BASE_URL", modelo: "DEEPSEEK_MODEL", basePadrao: "https://api.deepseek.com", modeloPadrao: "deepseek-flash" },
};
const ORDEM = ["opencode", "gemini", "deepseek"];
const TEMPO_MAXIMO_MS = 90_000;
// Folga para os modelos que pensam antes de responder (o raciocínio também conta na saída).
const MAXIMO_DE_SAIDA = 6000;

export class ErroLeituraIA extends Error {
  /** @param {"ia-desligada"|"ia-falhou"|"nao-entendi"} codigo */
  constructor(codigo, mensagem, status, { trocar = false } = {}) {
    super(mensagem);
    this.codigo = codigo;
    this.status = status;
    // true: o provedor recusou por chave, saldo ou limite; vale tentar o próximo.
    this.trocar = trocar;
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

/** Uma chamada a um provedor: devolve o texto da resposta. */
async function chamarProvedor({ provedor, base, modelo, chave, nome }, { sistema, texto, imagemDataUrl }) {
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
      signal: AbortSignal.timeout(TEMPO_MAXIMO_MS),
    });
  } catch (e) {
    const tempo = e?.name === "TimeoutError" || e?.name === "AbortError";
    throw new ErroLeituraIA("ia-falhou", tempo ? "A IA demorou demais para responder. Tente de novo." : "Não deu para falar com a IA agora. Tente de novo.", 502);
  }
  if (!r.ok) {
    // Só o código HTTP vai para o log: o corpo pode repetir dados da conta. O corpo só serve para achar
    // a chave recusada do Gemini (ele responde 400 "Please pass a valid API key").
    const corpo = r.status === 400 ? await r.text().catch(() => "") : "";
    const chaveRecusada = r.status === 401 || r.status === 403 || (r.status === 400 && /api[ _-]?key/i.test(corpo));
    console.warn(`[leituraIA] ${nome} respondeu HTTP ${r.status}${chaveRecusada ? " (chave recusada)" : ""}`);
    const msg = chaveRecusada
      ? "A chave da IA no servidor não foi aceita."
      : r.status === 402
        ? "A conta da IA está sem saldo (sem créditos)."
        : r.status === 429
          ? "A IA atingiu o limite de uso agora. Tente de novo mais tarde."
          : "A IA não conseguiu ler a foto agora. Tente de novo.";
    throw new ErroLeituraIA(chaveRecusada || r.status === 402 ? "ia-desligada" : "ia-falhou", msg, 502, { trocar: chaveRecusada || r.status === 402 || r.status === 429 });
  }
  const j = await r.json().catch(() => null);
  const conteudo = j?.choices?.[0]?.message?.content;
  if (typeof conteudo !== "string" || !conteudo.trim()) throw new ErroLeituraIA("ia-falhou", "A IA respondeu vazio. Tente de novo.", 502);
  return conteudo;
}

/** Chamada de verdade à IA: tenta os provedores com chave, um depois do outro, até um responder. */
async function chamarIA(pedido) {
  const fila = provedoresDaIA();
  if (!fila.length) throw new ErroLeituraIA("ia-desligada", "A leitura por foto ainda não foi ligada no servidor.", 503);
  let ultimo;
  for (const p of fila) {
    try {
      return await chamarProvedor(configDaIA(p), pedido);
    } catch (e) {
      if (!(e instanceof ErroLeituraIA) || !e.trocar) throw e;
      ultimo = e;
    }
  }
  throw ultimo;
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
