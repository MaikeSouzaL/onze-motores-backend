/**
 * Ambiente do teste das fotos do acervo: o mesmo de ambiente.js, num banco só dele.
 * Os arquivos de teste rodam ao mesmo tempo; api.test.js apaga o onze-motores-test ao começar.
 */
import "./ambiente.js";

process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/onze-motores-test-fotos";
