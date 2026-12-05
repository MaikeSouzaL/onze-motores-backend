/**
 * Ambiente do teste do armazenamento no banco (fotos e PDFs fora do Drive): o mesmo de ambiente.js, num banco
 * só dele, com o provedor padrão (banco).
 */
import "./ambiente.js";

process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/onze-motores-test-armazenamento";
delete process.env.ARMAZENAMENTO;
delete process.env.ARMAZENAMENTO_URL_BASE;
