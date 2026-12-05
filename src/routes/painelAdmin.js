/**
 * Painel admin na web, em /painel-admin (pedido do dono em 05/12/2026). Arquivos estáticos da pasta painel-admin/;
 * os dados vêm da API, que confere o papel de admin em cada chamada. Entrada com a conta Google (Firebase).
 *
 * O CSP global da API é `default-src 'none'`: aqui libera o próprio painel, o SDK do Firebase (gstatic) e a janela
 * de login da Google. A chave web do Firebase vem do ambiente (FIREBASE_WEB_API_KEY), fora do repositório.
 */
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { aceitaJwtLegado, getFirebaseProjectId } from "../config/auth.js";

const PASTA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../painel-admin");

function dominioDeLogin() {
  return (process.env.FIREBASE_AUTH_DOMAIN || "").trim() || (getFirebaseProjectId() ? `${getFirebaseProjectId()}.firebaseapp.com` : "");
}

function csp() {
  const login = dominioDeLogin();
  return [
    "default-src 'self'",
    "script-src 'self' https://www.gstatic.com https://apis.google.com",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self'",
    "connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.googleapis.com",
    `frame-src ${login ? `https://${login} ` : ""}https://accounts.google.com https://apis.google.com`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

const router = express.Router();

router.use((req, res, next) => {
  res.set("Content-Security-Policy", csp());
  // A janela de login da Google conversa com o painel (window.opener).
  res.set("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  res.set("Referrer-Policy", "strict-origin-when-cross-origin");
  res.set("X-Robots-Tag", "noindex, nofollow");
  res.set("Cache-Control", "no-cache");
  next();
});

/** Configuração pública do painel: login do Firebase e, só fora de produção, a entrada com token de teste. */
router.get("/config.json", (_req, res) => {
  const apiKey = (process.env.FIREBASE_WEB_API_KEY || "").trim();
  const projectId = getFirebaseProjectId();
  res.set("Cache-Control", "no-store");
  res.json({
    firebase: apiKey && projectId ? { apiKey, authDomain: dominioDeLogin(), projectId, appId: (process.env.FIREBASE_WEB_APP_ID || "").trim() || undefined } : null,
    // Teste local sem a conta Google: só fora de produção e com o JWT antigo aceito (AUTH_MODO=transicao).
    tokenDeTeste: process.env.NODE_ENV !== "production" && aceitaJwtLegado(),
  });
});

router.use(express.static(PASTA, { index: "index.html", dotfiles: "ignore", redirect: true, fallthrough: true }));

router.use((_req, res) => {
  res.status(404).type("text/plain; charset=utf-8").send("Página não encontrada.");
});

export default router;
