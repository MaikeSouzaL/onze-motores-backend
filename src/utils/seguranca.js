/**
 * Utilitários de segurança de entrada.
 */

/** Escapa caracteres especiais para uso seguro dentro de um RegExp (D-128). */
export function escapeRegExp(valor) {
  return String(valor ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Cria um RegExp "contém" insensível a maiúsculas a partir de texto do usuário,
 * já escapado e com tamanho limitado (evita ReDoS e injeção de regex).
 */
export function regexContem(valor, max = 80) {
  const texto = String(valor ?? "").slice(0, max);
  return new RegExp(escapeRegExp(texto), "i");
}

/** Remove acentos e baixa caixa (para buscas normalizadas). */
export function normalizarTexto(valor) {
  return String(valor ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

/** Chaves que carregam identidade/ids e devem ser sempre string simples. */
export const CHAVES_DE_ID = [
  "uid",
  "userId",
  "requestUid",
  "actorId",
  "motorId",
  "id",
  "schemaId",
  "notificationId",
];

/**
 * Procura chaves iniciadas por "$" (operadores do MongoDB) em objetos aninhados.
 * Retorna o caminho do primeiro achado ou null.
 */
export function acharOperadorMongo(valor, caminho = "", profundidade = 0) {
  if (valor === null || typeof valor !== "object" || profundidade > 12) return null;
  if (Array.isArray(valor)) {
    for (let i = 0; i < valor.length; i++) {
      const r = acharOperadorMongo(valor[i], `${caminho}[${i}]`, profundidade + 1);
      if (r) return r;
    }
    return null;
  }
  for (const chave of Object.keys(valor)) {
    if (chave.startsWith("$")) return `${caminho}.${chave}`.replace(/^\./, "");
    const r = acharOperadorMongo(valor[chave], `${caminho}.${chave}`, profundidade + 1);
    if (r) return r;
  }
  return null;
}

/** Retorna string "limpa" ou undefined se não for string. */
export function comoString(valor) {
  return typeof valor === "string" ? valor : undefined;
}

/** Inteiro positivo dentro de limites. */
export function inteiroLimitado(valor, padrao, min, max) {
  const n = Number.parseInt(valor, 10);
  if (!Number.isFinite(n)) return padrao;
  return Math.min(Math.max(n, min), max);
}
