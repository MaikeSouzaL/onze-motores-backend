import crypto from "node:crypto";
import jwt from "jsonwebtoken";

/** Par de chaves RSA de teste + fábrica de ID tokens no formato do Firebase. */
export function criarEmissor(kid = "kid-teste-1") {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const publicaPem = publicKey.export({ type: "spki", format: "pem" });
  return {
    kid,
    publicaPem,
    privateKey,
    fonte: async () => ({ certs: { [kid]: publicaPem }, maxAgeS: 3600 }),
    emitir(extra = {}, opcoes = {}) {
      const agora = Math.floor(Date.now() / 1000);
      const payload = {
        iss: "https://securetoken.google.com/projeto-teste",
        aud: "projeto-teste",
        auth_time: agora,
        user_id: extra.sub,
        sub: "uid-padrao",
        iat: agora,
        exp: agora + 3600,
        email: "teste@exemplo.com",
        email_verified: true,
        firebase: { sign_in_provider: "google.com" },
        ...extra,
      };
      return jwt.sign(payload, privateKey, { algorithm: "RS256", keyid: opcoes.kid || kid });
    },
  };
}
