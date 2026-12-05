/**
 * Middleware de tratamento de erros.
 * Em produção não devolve err.message/stack (detalhe só no log).
 */

export function errorHandler(err, req, res, next) {
  const producao = process.env.NODE_ENV === "production" && process.env.ERROS_DETALHADOS !== "1";

  // JSON malformado e corpo grande demais são erro de quem chamou (4xx): vão como WARN, com método e
  // caminho, igual ao logger.js, e não para o error.log com a pilha do body-parser.
  if (!res.headersSent && (err.type === "entity.parse.failed" || err.type === "entity.too.large")) {
    const status = err.type === "entity.parse.failed" ? 400 : 413;
    console.log("WARN", {
      method: req.method,
      path: (req.originalUrl || req.url || "").split("?")[0],
      status,
      tipo: err.type,
      timestamp: new Date().toISOString(),
    });
    return status === 400
      ? res.status(400).json({ success: false, message: "JSON inválido", type: "validation_error" })
      : res.status(413).json({ success: false, message: "Corpo da requisição grande demais", type: "validation_error" });
  }

  console.error("❌ Erro capturado:", {
    message: err.message,
    type: err.type || err.name,
    stack: err.stack,
    statusCode: err.statusCode,
  });

  if (res.headersSent) return next(err);

  // Erro do Stripe
  if (err.type === "StripeError" || err.type?.includes("Stripe")) {
    return res.status(err.statusCode || 400).json({
      success: false,
      error: producao ? "Erro ao processar o pagamento" : err.message,
      type: "stripe_error",
    });
  }

  // Erro de validação
  if (err.name === "ValidationError") {
    return res.status(400).json({
      success: false,
      error: producao ? "Dados inválidos" : err.message,
      type: "validation_error",
    });
  }

  const statusCode = err.statusCode && err.statusCode < 600 ? err.statusCode : 500;
  res.status(statusCode).json({
    success: false,
    error: producao ? "Erro interno do servidor" : err.message || "Erro interno do servidor",
    type: "server_error",
    details: producao ? undefined : err.stack,
  });
}
