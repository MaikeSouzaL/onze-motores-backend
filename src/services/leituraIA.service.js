/**
 * Leitura de anotações por IA (pedido do dono em 06/12/2026): o usuário tira a foto do caderno onde anotou o motor
 * e a IA do DeepSeek (modelo com visão, API no formato da OpenAI) devolve os dados do motor.
 *
 * A chave fica SÓ no .env do servidor (DEEPSEEK_API_KEY), gravada pelo scripts/ligar-deepseek.sh; nunca vai para o
 * banco, o log ou a resposta. Sem chave, a função fica desligada e o app avisa.
 */

const BASE_PADRAO = "https://api.deepseek.com";
const MODELO_PADRAO = "deepseek-flash";
const TEMPO_MAXIMO_MS = 90_000;

export class ErroLeituraIA extends Error {
  /** @param {"ia-desligada"|"ia-falhou"|"nao-entendi"} codigo */
  constructor(codigo, mensagem, status) {
    super(mensagem);
    this.codigo = codigo;
    this.status = status;
  }
}

export function iaLigada() {
  return Boolean((process.env.DEEPSEEK_API_KEY || "").trim());
}

/** Chamada de verdade ao DeepSeek: devolve o texto da resposta da IA. */
async function chamarDeepSeek({ sistema, texto, imagemDataUrl }) {
  const chave = (process.env.DEEPSEEK_API_KEY || "").trim();
  if (!chave) throw new ErroLeituraIA("ia-desligada", "A leitura por foto ainda não foi ligada no servidor.", 503);
  const base = (process.env.DEEPSEEK_BASE_URL || BASE_PADRAO).trim().replace(/\/+$/, "");
  const modelo = (process.env.DEEPSEEK_MODEL || MODELO_PADRAO).trim();
  let r;
  try {
    r = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${chave}` },
      body: JSON.stringify({
        model: modelo,
        temperature: 0,
        max_tokens: 3000,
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
    console.warn(`[leituraIA] DeepSeek respondeu HTTP ${r.status}`);
    const msg =
      r.status === 401 || r.status === 403
        ? "A chave da IA no servidor não foi aceita."
        : r.status === 402
          ? "A conta da IA está sem saldo."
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

let chamada = chamarDeepSeek;

/** Testes: troca a chamada à IA (sem argumento, volta para o DeepSeek de verdade). */
export function definirChamadaIA(fn) {
  chamada = typeof fn === "function" ? fn : chamarDeepSeek;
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
