/**
 * Middleware de tratamento de erros.
 * Em produção não devolve err.message/stack (detalhe só no log).
 */

export function errorHandler(err, req, res, next) {
  const producao = process.env.NODE_ENV === "production" && process.env.ERROS_DETALHADOS !== "1";

  console.error("❌ Erro capturado:", {
    message: err.message,
    type: err.type || err.name,
    stack: err.stack,
    statusCode: err.statusCode,
  });

  if (res.headersSent) return next(err);

  // JSON malformado / corpo grande demais (erros do body-parser)
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ success: false, message: "JSON inválido", type: "validation_error" });
  }
  if (err.type === "entity.too.large") {
    return res.status(413).json({ success: false, message: "Corpo da requisição grande demais", type: "validation_error" });
  }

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
