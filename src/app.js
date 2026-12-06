/**
 * Fábrica do app Express (sem ligar em porta e sem conectar ao banco),
 * para poder ser importada pelos testes e pelo server.js.
 */

import express from "express";
import cors from "cors";
import routes from "./routes/index.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { logger } from "./middleware/logger.js";
import { rawBodyMiddleware, handleWebhook } from "./controllers/webhook.controller.js";
import { securityHeaders, respostasDeErroSeguras } from "./middleware/hardening.js";
import { guardaEntrada, authContext } from "./middleware/auth.js";
import { avisarSeSemProjetoFirebase, getAuthModo } from "./config/auth.js";
import paginasPublicas from "./routes/paginasPublicas.js";
import { receberAvisoAdmob } from "./controllers/anuncioPremiado.controller.js";
import { retornoOauthAdmob } from "./controllers/v2/painel.js";
import painelAdmin, { painelAdminNovo } from "./routes/painelAdmin.js";
import { armazenamentoLocal, lerArquivoLocal } from "./services/armazenamento.service.js";

/** Limite do corpo JSON por rota. Termos/fotos legados usam base64 (padrão 25 MB). */
function limiteJson(req) {
  const url = req.originalUrl || "";
  if (url.startsWith("/api/v2/arquivos")) return "22mb"; // 15 MB de PDF em base64 + folga
  if (url.startsWith("/api/v2/")) return "1mb";
  return process.env.JSON_LIMITE_LEGADO || "25mb";
}

function corsOptions() {
  const lista = (process.env.CORS_ORIGENS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!lista.length) return { origin: true, credentials: true }; // comportamento histórico
  return {
    origin: (origin, cb) => cb(null, !origin || lista.includes(origin)),
    credentials: true,
  };
}

export function buildApp() {
  const app = express();

  avisarSeSemProjetoFirebase();
  console.log(`[AUTH] Modo de autenticação: ${getAuthModo()}`);

  app.disable("x-powered-by");
  // Atrás do nginx: o IP real vem de X-Forwarded-For (usado no limite de taxa).
  const tp = process.env.TRUST_PROXY ?? "1";
  app.set("trust proxy", /^\d+$/.test(tp) ? Number(tp) : tp === "true" ? true : tp === "false" ? false : tp);

  app.use(securityHeaders);
  app.use(respostasDeErroSeguras);
  app.use(cors(corsOptions()));

  // O webhook do Stripe precisa do corpo cru: fica fora do express.json.
  app.use((req, res, next) => {
    if ((req.originalUrl || "").split("?")[0] === "/api/stripe/webhook") return next();
    return express.json({ limit: limiteJson(req) })(req, res, next);
  });
  app.use(logger);

  app.post("/api/stripe/webhook", rawBodyMiddleware, handleWebhook);

  // Só em desenvolvimento/QA (ARMAZENAMENTO=local): serve as fotos e PDFs gravados em disco.
  if (armazenamentoLocal()) {
    console.warn("[ARQUIVOS] Armazenamento LOCAL ligado (só para desenvolvimento). Nada vai para o Drive.");
    app.get("/api/arquivos-locais", async (req, res) => {
      const arq = await lerArquivoLocal(req.query.id);
      if (!arq) return res.status(404).json({ success: false, codigo: "NAO_ENCONTRADO", message: "Arquivo não encontrado." });
      res.set("Content-Type", arq.mime);
      res.set("Cache-Control", "private, max-age=3600");
      return res.send(arq.buffer);
    });
  }

  // Páginas públicas (privacidade, termos, exclusão de conta) e app-ads.txt: fora de /api, sem login.
  app.use(paginasPublicas);

  // Aviso do AdMob de anúncio premiado assistido: sem login, a URL vem assinada pela Google (conferida no controller).
  app.get("/api/admob/recompensa", (req, res, next) => receberAvisoAdmob(req, res).catch(next));

  // Volta da autorização do AdMob (painel admin): sem login, o admin vem no `state` assinado pelo servidor.
  app.get("/api/admob/oauth", (req, res, next) => retornoOauthAdmob(req, res).catch(next));

  // Painel admin na web (arquivos estáticos; os dados vêm da API, que confere o admin em cada chamada).
  app.use("/painel-admin", painelAdmin);
  // Endereço de teste do painel novo (06/12/2026): agora só redireciona para /painel-admin.
  app.use("/painel-admin-novo", painelAdminNovo);

  app.use("/api", guardaEntrada, authContext, routes);

  app.get("/", (req, res) => {
    res.json({
      success: true,
      message: "API Onze Motores - Backend",
      version: "1.0.0",
      endpoints: {
        health: "/api/health",
        createCheckout: "/api/stripe/create-checkout-session",
        cancelSubscription: "/api/stripe/cancel-subscription",
        webhook: "/api/stripe/webhook",
      },
    });
  });

  app.use(errorHandler);
  return app;
}
