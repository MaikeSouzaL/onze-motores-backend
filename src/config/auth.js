/**
 * Configuração de autenticação lida em tempo de requisição
 * (permite trocar o modo sem reiniciar em testes; em produção vem do ambiente).
 *
 * Variáveis (ver DEPLOY.md):
 *  - AUTH_MODO=transicao|estrito        (padrão: transicao)
 *  - FIREBASE_PROJECT_ID=<id do projeto> (sem ele a verificação Firebase fica desligada)
 *  - AUTH_ACEITAR_LEGADO=0|1            (padrão: 1 em transicao, 0 em estrito)
 *  - AUTH_ADMIN_LEGADO=0|1              (padrão: 0) admin via JWT legado sem prova de identidade
 */

export function getAuthModo() {
  return process.env.AUTH_MODO === "estrito" ? "estrito" : "transicao";
}

export function getFirebaseProjectId() {
  return (process.env.FIREBASE_PROJECT_ID || "").trim();
}

function flag(nome, padrao) {
  const v = process.env[nome];
  if (v === undefined || v === "") return padrao;
  return ["1", "true", "sim", "yes"].includes(String(v).toLowerCase());
}

export function aceitaJwtLegado() {
  return flag("AUTH_ACEITAR_LEGADO", getAuthModo() === "transicao");
}

export function adminViaLegado() {
  return flag("AUTH_ADMIN_LEGADO", false);
}

let avisouSemProjeto = false;
/** Loga UMA vez o aviso de que a verificação Firebase está desligada. */
export function avisarSeSemProjetoFirebase() {
  if (getFirebaseProjectId() || avisouSemProjeto) return;
  avisouSemProjeto = true;
  console.warn(
    "[AUTH] AVISO: FIREBASE_PROJECT_ID não definido. A verificação de ID tokens do Firebase está DESLIGADA " +
      "(tokens Firebase serão recusados; só o JWT legado é aceito). Defina FIREBASE_PROJECT_ID para ativar."
  );
}
