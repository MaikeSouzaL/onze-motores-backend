/**
 * Leitura de anotações por IA (pedido do dono em 06/12/2026): o usuário tira a foto do caderno onde anotou o motor
 * e a IA (modelo com visão, API no formato da OpenAI) devolve os dados do motor.
 *
 * Dois provedores, os dois no formato da OpenAI: o opencode.ai (que revende o DeepSeek e outros modelos) e o DeepSeek
 * direto. Vale o de IA_PROVEDOR ("opencode" ou "deepseek") quando ele tem chave; senão, o primeiro com chave, nesta
 * ordem. As chaves ficam SÓ no .env do servidor, gravadas pelos scripts/ligar-opencode.sh e scripts/ligar-deepseek.sh;
 * nunca vão para o banco, o log ou a resposta. Sem chave, a função fica desligada e o app avisa.
 */

const PROVEDORES = {
  opencode: {
    nome: "opencode.ai",
    chave: "OPENCODE_API_KEY",
    base: "OPENCODE_BASE_URL",
    modelo: "OPENCODE_MODEL",
    basePadrao: "https://opencode.ai/inference/openai/v1",
    // DeepSeek V4.1 Flash, pago: lê imagem. Os modelos grátis do opencode.ai só funcionam dentro do programa OpenCode (403).
    modeloPadrao: "deepseek-v4.1-flash",
  },
  deepseek: { nome: "DeepSeek", chave: "DEEPSEEK_API_KEY", base: "DEEPSEEK_BASE_URL", modelo: "DEEPSEEK_MODEL", basePadrao: "https://api.deepseek.com", modeloPadrao: "deepseek-flash" },
};
const ORDEM = ["opencode", "deepseek"];
const TEMPO_MAXIMO_MS = 90_000;
// Folga para os modelos que pensam antes de responder (o raciocínio também conta na saída).
const MAXIMO_DE_SAIDA = 6000;

export class ErroLeituraIA extends Error {
  /** @param {"ia-desligada"|"ia-falhou"|"nao-entendi"} codigo */
  constructor(codigo, mensagem, status) {
    super(mensagem);
    this.codigo = codigo;
    this.status = status;
  }
}

const temChave = (p) => Boolean((process.env[PROVEDORES[p].chave] || "").trim());

/** Qual provedor atende agora ("opencode" ou "deepseek"), ou null quando nenhum tem chave. */
export function provedorIA() {
  const escolhido = (process.env.IA_PROVEDOR || "").trim().toLowerCase();
  if (escolhido in PROVEDORES && temChave(escolhido)) return escolhido;
  return ORDEM.find(temChave) ?? null;
}

export function iaLigada() {
  return provedorIA() !== null;
}

/** Endereço, modelo e chave do provedor que atende agora (a chave não sai do servidor). */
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

/** Chamada de verdade à IA: devolve o texto da resposta. */
async function chamarIA({ sistema, texto, imagemDataUrl }) {
  const cfg = configDaIA();
  if (!cfg) throw new ErroLeituraIA("ia-desligada", "A leitura por foto ainda não foi ligada no servidor.", 503);
  const { base, modelo, chave, nome } = cfg;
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
              { type: "image_url", image_url: { url: imagemDataUrl, detail: "high" } },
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
    // Só o código HTTP vai para o log: o corpo pode repetir dados da conta.
    console.warn(`[leituraIA] ${nome} respondeu HTTP ${r.status}`);
    const msg =
      r.status === 401 || r.status === 403
        ? "A chave da IA no servidor não foi aceita."
        : r.status === 402
          ? "A conta da IA está sem saldo (sem créditos)."
          : r.status === 429
            ? "A IA está ocupada agora. Tente de novo em instantes."
            : "A IA não conseguiu ler a foto agora. Tente de novo.";
    throw new ErroLeituraIA(r.status === 401 || r.status === 403 || r.status === 402 ? "ia-desligada" : "ia-falhou", msg, 502);
  }
  const j = await r.json().catch(() => null);
  const conteudo = j?.choices?.[0]?.message?.content;
  if (typeof conteudo !== "string" || !conteudo.trim()) throw new ErroLeituraIA("ia-falhou", "A IA respondeu vazio. Tente de novo.", 502);
  return conteudo;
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
