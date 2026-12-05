/**
 * Ambiente do teste dos preços na Google Play: o mesmo de ambiente.js, num banco só dele.
 * Os arquivos de teste rodam ao mesmo tempo; cada um usa o seu banco.
 */
import "./ambiente.js";

process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/onze-motores-test-play-precos";
for (const k of ["GOOGLE_PLAY_SERVICE_ACCOUNT_FILE", "GOOGLE_PLAY_RTDN_TOKEN", "GOOGLE_PLAY_RTDN_EMAIL", "GOOGLE_PLAY_RTDN_AUDIENCE"]) delete process.env[k];
