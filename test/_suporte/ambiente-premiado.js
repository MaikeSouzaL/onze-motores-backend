/**
 * Ambiente do teste do anúncio premiado: o mesmo de ambiente.js, num banco só dele.
 * Os arquivos de teste rodam ao mesmo tempo; cada um usa o seu banco.
 */
import "./ambiente.js";

process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/onze-motores-test-premiado";
delete process.env.RECOMPENSA_SEM_VERIFICACAO;
