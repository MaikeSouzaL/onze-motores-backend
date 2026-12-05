/**
 * Ambiente do teste do painel admin: o mesmo de ambiente.js, num banco só dele.
 * Os arquivos de teste rodam ao mesmo tempo; cada um usa o seu banco.
 */
import "./ambiente.js";

process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/onze-motores-test-painel";
for (const k of ["ADMOB_OAUTH_CLIENT_ID", "ADMOB_OAUTH_CLIENT_SECRET", "ADMOB_OAUTH_RETORNO", "FIREBASE_WEB_API_KEY", "FIREBASE_WEB_APP_ID", "FIREBASE_AUTH_DOMAIN"]) delete process.env[k];
