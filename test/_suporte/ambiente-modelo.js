/**
 * Ambiente do teste do modelo de motores: o mesmo de ambiente.js, num banco só dele.
 * Os arquivos de teste rodam ao mesmo tempo; cada um apaga só o próprio banco.
 */
import "./ambiente.js";

process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/onze-motores-test-modelo";
process.env.IA_MOTORES_DESLIGADO = "1";
