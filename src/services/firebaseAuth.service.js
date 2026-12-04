/**
 * Verificação de ID tokens do Firebase SEM service account.
 *
 * Valida a assinatura RS256 contra os certificados x509 públicos do Google
 * (cache respeitando o max-age do Cache-Control) e confere:
 *   aud === projectId, iss === https://securetoken.google.com/<projectId>,
 *   exp, iat, sub não vazio.
 *
 * Nunca aceita token sem conferir o "aud": sem projectId a verificação falha.
 */

import jwt from "jsonwebtoken";
import axios from "axios";
import { getFirebaseProjectId } from "../config/auth.js";

export const URL_CERTIFICADOS_GOOGLE =
  "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";

const TOLERANCIA_RELOGIO_S = 60;

export class ErroToken extends Error {
  constructor(mensagem) {
    super(mensagem);
    this.name = "ErroToken";
  }
}

/** Busca real nos servidores do Google. Retorna { certs: {kid: pem}, maxAgeS }. */
async function buscarCertificadosGoogle() {
  const resp = await axios.get(URL_CERTIFICADOS_GOOGLE, { timeout: 5000 });
  const cc = String(resp.headers["cache-control"] || "");
  const m = cc.match(/max-age=(\d+)/i);
  return { certs: resp.data, maxAgeS: m ? Number(m[1]) : 3600 };
}

let fonte = buscarCertificadosGoogle;
let cache = { certs: null, expiraEm: 0, ultimaBusca: 0 };

/** Injeta uma fonte de certificados (usado nos testes). Sem argumento restaura a real. */
export function definirFonteCertificados(fn) {
  fonte = fn || buscarCertificadosGoogle;
  cache = { certs: null, expiraEm: 0, ultimaBusca: 0 };
}

async function obterCertificado(kid) {
  const agora = Date.now();
  if (cache.certs && agora < cache.expiraEm && cache.certs[kid]) return cache.certs[kid];

  // Recarrega se expirou ou se o kid é desconhecido (chave rotacionada), no máx. 1x a cada 30 s.
  if (!cache.certs || agora >= cache.expiraEm || agora - cache.ultimaBusca > 30_000) {
    const { certs, maxAgeS } = await fonte();
    cache = { certs, expiraEm: agora + maxAgeS * 1000, ultimaBusca: agora };
  }
  return cache.certs?.[kid] || null;
}

const projetosAvisados = new Set();

/**
 * Token assinado pelo Google, mas de outro projeto Firebase: quase sempre é FIREBASE_PROJECT_ID errado
 * no deploy (ex.: o id do projeto do Google Cloud no lugar do id do projeto Firebase do app).
 * Avisa uma vez por projeto, no máximo 10. Só roda depois de a assinatura conferir, então não é
 * possível encher o log com tokens forjados.
 */
function avisarProjetoDiferente(aud, esperado) {
  const recebido = String(aud ?? "").replace(/[^\w.-]/g, "").slice(0, 80) || "(vazio)";
  if (projetosAvisados.has(recebido) || projetosAvisados.size >= 10) return;
  projetosAvisados.add(recebido);
  console.warn(
    `[AUTH] AVISO: chegou ID token do projeto Firebase "${recebido}", mas FIREBASE_PROJECT_ID="${esperado}". ` +
      "Se for o app oficial, todo login vai dar 401: use o projectId de src/services/firebaseConnecton.ts do app."
  );
}

/** Só para testes: zera os avisos já dados. */
export function zerarAvisosDeProjeto() {
  projetosAvisados.clear();
}

/**
 * Verifica o ID token. Retorna o payload (com uid em `sub`) ou lança ErroToken.
 * @param {string} token
 * @param {{projectId?: string}} [opcoes]
 */
export async function verificarIdTokenFirebase(token, opcoes = {}) {
  const projectId = (opcoes.projectId ?? getFirebaseProjectId()).trim();
  if (!projectId) throw new ErroToken("FIREBASE_PROJECT_ID não configurado");

  const decodificado = jwt.decode(token, { complete: true });
  if (!decodificado || typeof decodificado.payload !== "object") throw new ErroToken("Token malformado");
  const { alg, kid } = decodificado.header;
  if (alg !== "RS256" || !kid) throw new ErroToken("Algoritmo/kid inválido");

  let cert;
  try {
    cert = await obterCertificado(kid);
  } catch {
    throw new ErroToken("Não foi possível obter os certificados do Google");
  }
  if (!cert) throw new ErroToken("Certificado (kid) desconhecido");

  let payload;
  try {
    // Primeiro a assinatura e a validade; o projeto é conferido logo abaixo, para poder avisar no log.
    payload = jwt.verify(token, cert, { algorithms: ["RS256"], clockTolerance: TOLERANCIA_RELOGIO_S });
  } catch (e) {
    throw new ErroToken(`Token inválido: ${e.message}`);
  }
  if (payload.aud !== projectId || payload.iss !== `https://securetoken.google.com/${projectId}`) {
    avisarProjetoDiferente(payload.aud, projectId);
    throw new ErroToken("Token de outro projeto Firebase");
  }

  const agoraS = Math.floor(Date.now() / 1000);
  if (typeof payload.sub !== "string" || !payload.sub || payload.sub.length > 128) {
    throw new ErroToken("sub ausente");
  }
  if (typeof payload.iat !== "number" || payload.iat > agoraS + TOLERANCIA_RELOGIO_S) {
    throw new ErroToken("iat inválido");
  }
  if (typeof payload.exp !== "number") throw new ErroToken("exp ausente");
  if (payload.auth_time && payload.auth_time > agoraS + TOLERANCIA_RELOGIO_S) {
    throw new ErroToken("auth_time inválido");
  }
  return payload;
}
