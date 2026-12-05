/**
 * Endurecimento básico que não quebra clientes existentes:
 * cabeçalhos de segurança, limite de taxa em memória, erros genéricos em produção.
 */

/** Cabeçalhos de segurança (equivalente enxuto ao helmet para uma API JSON). */
export function securityHeaders(req, res, next) {
  res.removeHeader("X-Powered-By");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cross-Origin-Resource-Policy", "same-site");
  res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
  res.setHeader("Permissions-Policy", "geolocation=(), microphone=(), camera=()");
  if (process.env.NODE_ENV === "production") {
    res.setHeader("Strict-Transport-Security", "max-age=15552000");
  }
  next();
}

/**
 * Limite de taxa (janela fixa) por IP (+ uid quando autenticado).
 * RATE_LIMIT_DESLIGADO=1 desliga (útil em testes).
 */
const baldes = new Map();
setInterval(() => {
  const agora = Date.now();
  for (const [k, v] of baldes) if (v.reinicia <= agora) baldes.delete(k);
}, 60_000).unref();

/**
 * aoExceder(req, res, segundos): resposta própria quando passa do limite (ex.: página HTML).
 * Sem ele, a resposta é o JSON da API.
 */
export function limitarTaxa({ nome, max, janelaMs = 60_000, aoExceder }) {
  return (req, res, next) => {
    if (process.env.RATE_LIMIT_DESLIGADO === "1") return next();
    const maxEfetivo = Number(process.env[`RATE_LIMIT_${nome.toUpperCase()}`]) || max;
    const quem = `${req.ip}|${req.user?.uid || ""}`;
    const chave = `${nome}|${quem}`;
    const agora = Date.now();
    let b = baldes.get(chave);
    if (!b || b.reinicia <= agora) {
      b = { n: 0, reinicia: agora + janelaMs };
      baldes.set(chave, b);
    }
    b.n += 1;
    res.setHeader("RateLimit-Limit", String(maxEfetivo));
    res.setHeader("RateLimit-Remaining", String(Math.max(0, maxEfetivo - b.n)));
    if (b.n > maxEfetivo) {
      const segundos = Math.ceil((b.reinicia - agora) / 1000);
      res.setHeader("Retry-After", String(segundos));
      if (aoExceder) return aoExceder(req, res, segundos);
      return res.status(429).json({
        success: false,
        codigo: "MUITAS_REQUISICOES",
        message: "Muitas requisições. Tente novamente em instantes.",
      });
    }
    return next();
  };
}

export const limiteAuth = limitarTaxa({ nome: "auth", max: 30 });
export const limitePdf = limitarTaxa({ nome: "pdf", max: 20 });
export const limiteExport = limitarTaxa({ nome: "export", max: 15 });
export const limiteBackup = limitarTaxa({ nome: "backup", max: 5 });
export const limiteUpload = limitarTaxa({ nome: "upload", max: 40 });

/**
 * Em produção, respostas 5xx não vazam error.message/stack/mensagens do banco:
 * o detalhe vai para o log e o cliente recebe mensagem genérica.
 * ERROS_DETALHADOS=1 desativa (diagnóstico pontual).
 */
export function respostasDeErroSeguras(req, res, next) {
  const original = res.json.bind(res);
  res.json = (corpo) => {
    if (
      process.env.NODE_ENV === "production" &&
      process.env.ERROS_DETALHADOS !== "1" &&
      res.statusCode >= 500 &&
      corpo &&
      typeof corpo === "object"
    ) {
      console.error(`[ERRO ${res.statusCode}] ${req.method} ${req.originalUrl.split("?")[0]}:`, {
        message: corpo.message,
        error: corpo.error,
        details: corpo.details,
      });
      const limpo = { success: false, message: "Erro interno do servidor", type: "server_error" };
      if (corpo.codigo) limpo.codigo = corpo.codigo;
      return original(limpo);
    }
    return original(corpo);
  };
  next();
}
