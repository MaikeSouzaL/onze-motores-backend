/**
 * Painel admin na web, em /painel-admin (pedido do dono em 05/12/2026). Feito em React na pasta painel-web/; o
 * resultado do build fica em painel-web/pronto/, no repositório (o servidor não monta nada). Os dados vêm da API, que
 * confere o papel de admin em cada chamada. Entrada com a conta Google (Firebase).
 *
 * Em 06/12/2026 o dono aprovou o painel novo e mandou tirar o antigo (JS puro, pasta painel-admin/). O endereço de
 * teste /painel-admin-novo agora só redireciona para /painel-admin.
 *
 * O CSP global da API é `default-src 'none'`: aqui libera o próprio painel, o SDK do Firebase (gstatic) e a janela
 * de login da Google. A chave web do Firebase vem do ambiente (FIREBASE_WEB_API_KEY), fora do repositório.
 */
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { aceitaJwtLegado, getFirebaseProjectId } from "../config/auth.js";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const PASTA = path.join(RAIZ, "painel-web", "pronto");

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

/**
 * Rota do painel: CSP própria, config.json e os arquivos da pasta. `assets/` (nomes com hash, do build) pode ficar
 * guardado no navegador; o resto é conferido a cada visita.
 */
export function criarRotaDoPainel(pasta, { assetsComHash = false } = {}) {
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

  router.use(
    express.static(pasta, {
      index: "index.html",
      dotfiles: "ignore",
      redirect: true,
      fallthrough: true,
      setHeaders: (res, arquivo) => {
        if (assetsComHash && path.relative(pasta, arquivo).split(path.sep)[0] === "assets") res.set("Cache-Control", "public, max-age=31536000, immutable");
      },
    }),
  );

  router.use((_req, res) => {
    res.status(404).type("text/plain; charset=utf-8").send("Página não encontrada.");
  });

  return router;
}

const router = criarRotaDoPainel(PASTA, { assetsComHash: true });

/** O endereço de teste do painel novo (06/12/2026) leva ao painel de verdade, com o mesmo caminho e a mesma busca. */
export const painelAdminNovo = express.Router();
painelAdminNovo.use((req, res) => {
  const resto = req.url === "/" ? "/" : req.url;
  res.redirect(301, `/painel-admin${resto}`);
});

export default router;
