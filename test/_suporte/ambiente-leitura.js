/**
 * Ambiente do teste do cadastro de motor pela foto (IA): o mesmo de ambiente.js, num banco só dele.
 * A IA é sempre falsa (definirChamadaIA); nenhuma chamada sai para o opencode.ai, o Gemini ou o DeepSeek.
 */
import "./ambiente.js";

process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/onze-motores-test-leitura";
