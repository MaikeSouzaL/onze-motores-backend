/**
 * Autenticação e autorização.
 *
 * Fluxo (montado em app.use("/api", ...)):
 *   guardaEntrada  -> rejeita operadores Mongo / ids não-string (D-009)
 *   authContext    -> resolve req.user a partir do Bearer token
 *                     (ID token Firebase OU JWT legado) e aplica a política do AUTH_MODO
 *
 * req.user = { uid, email, emailVerificado, role, via: 'firebase' | 'legado', prova: boolean, nome?, foto? }
 *   - role vem SEMPRE do servidor (nunca do token): da coleção User ou, com o controle do painel ligado,
 *     da lista de acesso do painel (services/acessoPainel.service.js).
 *   - prova=true quando a identidade foi comprovada (Firebase, ou JWT legado emitido
 *     a partir de um ID token verificado).
 */

import jwt from "jsonwebtoken";
import { config } from "../config/index.js";
import {
  getAuthModo,
  getFirebaseProjectId,
  aceitaJwtLegado,
  adminViaLegado,
  avisarSeSemProjetoFirebase,
} from "../config/auth.js";
import User from "../models/User.js";
import { papelEfetivo } from "../services/acessoPainel.service.js";
import { verificarIdTokenFirebase } from "../services/firebaseAuth.service.js";
import { acharOperadorMongo, CHAVES_DE_ID } from "../utils/seguranca.js";

/** Chaves de identidade comparadas com o uid do token. */
const CHAVES_UID = ["uid", "userId", "requestUid"];

/** Rotas que funcionam sem token mesmo no modo estrito. */
const ROTAS_PUBLICAS = [
  ["GET", /^\/?$/],
  ["GET", /^\/health$/],
  ["GET", /^\/config$/],
  ["GET", /^\/satellites\/version$/],
  ["GET", /^\/v2\/app$/],
  ["GET", /^\/v2\/midia\/tipos-motor(\/[a-z0-9-]+\.jpg)?$/],
  ["GET", /^\/v2\/midia\/acervo\/[0-9a-f]{16}(-mini)?\.jpg$/],
  ["GET", /^\/v2\/midia\/arquivo$/],
  // Google Play (Pub/Sub, protegido por ?token=) e pedido público de exclusão de conta.
  ["POST", /^\/google-play\/rtdn$/],
  ["POST", /^\/public\/pedido-exclusao$/],
  // O próprio controller verifica o ID token (header ou idToken no corpo).
  ["POST", /^\/auth\/google$/],
];

function caminhoRelativo(req) {
  // Montado em /api: req.path já é relativo; em testes unitários pode vir completo.
  return (req.path || "/").replace(/^\/api(?=\/|$)/, "").replace(/\/+$/, "") || "/";
}

function rotaPublica(req) {
  const p = caminhoRelativo(req);
  return ROTAS_PUBLICAS.some(([m, re]) => m === req.method && re.test(p));
}

export function extrairBearer(req) {
  const h = req.headers?.authorization;
  if (typeof h !== "string") return null;
  const m = h.match(/^Bearer\s+(\S+)$/i);
  return m ? m[1] : null;
}

function negar(res, status, codigo, message) {
  return res.status(status).json({ success: false, codigo, message });
}

/** Papel real: o do banco, ou o da lista de acesso do painel quando o controle está ligado. */
async function lerPapel(uid, ident) {
  const u = await User.findOne({ uid: String(uid) }).select("role").lean();
  return papelEfetivo(u?.role === "admin" ? "admin" : "user", ident);
}

/**
 * Resolve um token (Firebase ou legado) em req.user. Retorna null se inválido.
 * Nunca lança.
 */
export async function resolverToken(token) {
  if (!token) return null;
  const decodificado = jwt.decode(token, { complete: true });
  if (!decodificado) return null;
  const alg = decodificado.header?.alg;

  try {
    if (alg === "RS256") {
      if (!getFirebaseProjectId()) {
        avisarSeSemProjetoFirebase();
        return null;
      }
      const payload = await verificarIdTokenFirebase(token);
      const email = typeof payload.email === "string" ? payload.email.toLowerCase() : undefined;
      const emailVerificado = !!email && payload.email_verified === true;
      return {
        uid: payload.sub,
        email,
        emailVerificado,
        role: await lerPapel(payload.sub, { email, emailVerificado }),
        via: "firebase",
        prova: true,
        nome: typeof payload.name === "string" ? payload.name : undefined,
        foto: typeof payload.picture === "string" ? payload.picture : undefined,
      };
    }

    if (alg === "HS256" && aceitaJwtLegado()) {
      const payload = jwt.verify(token, config.jwtSecret, { algorithms: ["HS256"] });
      if (typeof payload.uid !== "string" || !payload.uid) return null;
      const email = typeof payload.email === "string" ? payload.email.toLowerCase() : undefined;
      // E-mail confirmado só quando o JWT veio de um ID token verificado (prova).
      const emailVerificado = !!email && payload.prova === true;
      return {
        uid: payload.uid,
        email,
        emailVerificado,
        role: await lerPapel(payload.uid, { email, emailVerificado }), // ignora o claim "role"
        via: "legado",
        prova: payload.prova === true,
      };
    }
  } catch {
    return null;
  }
  return null;
}

/** D-009: bloqueia operadores do Mongo e ids que não sejam string simples. */
export function guardaEntrada(req, res, next) {
  for (const [onde, obj] of [
    ["query", req.query],
    ["body", req.body],
  ]) {
    if (!obj || typeof obj !== "object") continue;
    const achado = acharOperadorMongo(obj);
    if (achado) {
      return negar(res, 400, "ENTRADA_INVALIDA", `Parâmetro inválido em ${onde}: ${achado}`);
    }
    for (const chave of CHAVES_DE_ID) {
      const v = obj[chave];
      if (v !== undefined && typeof v !== "string") {
        return negar(res, 400, "ENTRADA_INVALIDA", `${chave} deve ser texto`);
      }
    }
  }
  next();
}

// Registro de requisições sem token no modo de transição (log com limite de frequência).
const semToken = new Map();
function registrarSemToken(req) {
  const chave = `${req.method} ${caminhoRelativo(req).replace(/[0-9a-f]{24}/gi, ":id")}`;
  const e = semToken.get(chave) || { total: 0, ultimoLog: 0 };
  e.total += 1;
  const agora = Date.now();
  if (agora - e.ultimoLog > 60_000) {
    e.ultimoLog = agora;
    console.log(`[AUTH:transicao] sem token válido: ${chave} (total ${e.total})`);
  }
  semToken.set(chave, e);
}
export function estatisticasSemToken() {
  return Object.fromEntries([...semToken].map(([k, v]) => [k, v.total]));
}

/** Compara/injeta uid conforme o modo. Retorna true se respondeu 403. */
function aplicarPropriedade(req, res) {
  const { user } = req;
  const ehAdmin = user.role === "admin";
  const estrito = getAuthModo() === "estrito" && !caminhoRelativo(req).startsWith("/v2");

  for (const onde of ["query", "body"]) {
    const obj = req[onde];
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) continue;
    for (const chave of CHAVES_UID) {
      const v = obj[chave];
      if (v === undefined || v === "") continue;
      if (v !== user.uid && !ehAdmin) {
        negar(res, 403, "UID_DIFERENTE_DO_TOKEN", "O usuário informado não corresponde ao token.");
        return true;
      }
    }
    // Estrito: o uid vem do token, nunca da requisição.
    // Admin fica como na transição: sem uid, as rotas antigas devolvem a lista de todos (pedidos de
    // ficha, por exemplo). Pôr o uid do admin ali deixaria essas telas vazias.
    if (estrito && !ehAdmin) {
      for (const chave of CHAVES_UID) {
        if (onde === "query" || chave === "uid" || obj[chave] !== undefined) obj[chave] = user.uid;
      }
    }
  }
  return false;
}

/** Middleware global de autenticação (política por AUTH_MODO). */
export async function authContext(req, res, next) {
  try {
    const token = extrairBearer(req);
    const user = await resolverToken(token);
    req.user = user || null;
    req.tokenInformado = !!token;

    if (!user) {
      if (rotaPublica(req)) return next();
      if (getAuthModo() === "estrito") {
        return negar(res, 401, "NAO_AUTENTICADO", "Autenticação necessária.");
      }
      registrarSemToken(req); // transição: atende como antes, apenas registra
      return next();
    }

    // /auth/google confere a identidade no próprio controller.
    if (caminhoRelativo(req) === "/auth/google") return next();
    if (aplicarPropriedade(req, res)) return;
    return next();
  } catch (e) {
    console.error("[AUTH] erro inesperado:", e.message);
    return negar(res, 500, "ERRO_INTERNO", "Erro interno do servidor");
  }
}

/** router.param("uid" | "userId"): confere dono quando há token. */
export function guardaParamUid(req, res, next, valor, nome) {
  if (typeof valor !== "string" || !valor) return negar(res, 400, "ENTRADA_INVALIDA", `${nome} inválido`);
  const { user } = req;
  if (user && user.role !== "admin" && valor !== user.uid) {
    return negar(res, 403, "UID_DIFERENTE_DO_TOKEN", "O usuário informado não corresponde ao token.");
  }
  return next();
}

/** Exige token válido (nos DOIS modos). */
export function exigirLogin(req, res, next) {
  if (!req.user) return negar(res, 401, "NAO_AUTENTICADO", "Autenticação necessária.");
  return next();
}

/** Por que a chamada não é de admin: [status, codigo, mensagem], ou null quando é. */
export function motivoSemAdmin(req) {
  if (!req.user) return [401, "NAO_AUTENTICADO", "Autenticação necessária."];
  if (req.user.role !== "admin") return [403, "SEM_PERMISSAO", "Acesso restrito a administradores."];
  if (req.user.via === "legado" && !req.user.prova && !adminViaLegado()) {
    return [403, "ADMIN_REQUER_LOGIN_VERIFICADO", "Ações de administrador exigem login verificado (atualize o aplicativo)."];
  }
  return null;
}

/** Exige token válido e papel admin (nos DOIS modos). */
export function exigirAdmin(req, res, next) {
  const motivo = motivoSemAdmin(req);
  if (motivo) return negar(res, ...motivo);
  return next();
}

/** True se o chamador for admin autenticado. */
export function ehAdmin(req) {
  return req.user?.role === "admin";
}
