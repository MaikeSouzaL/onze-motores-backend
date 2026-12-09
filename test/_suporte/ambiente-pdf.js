/**
 * Ambiente do teste do cadastro por PDF: o mesmo de ambiente.js, num banco só dele e com uma pasta de trabalho própria.
 * A IA é sempre falsa (definirChamadaGemini) e o endereço do Gemini aponta para um lugar que não existe, então nenhuma
 * chamada sai para o Google mesmo se a troca falhar.
 */
import './ambiente.js';
import os from 'node:os';
import path from 'node:path';

process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/onze-motores-test-pdf';
process.env.GEMINI_API_KEY = 'chave-de-teste';
process.env.GEMINI_BASE_URL = 'http://127.0.0.1:9/v1beta/openai';
process.env.VIDEO_IA_PASTA = path.join(os.tmpdir(), `onze-pdf-ia-teste-${process.pid}`);
delete process.env.ARMAZENAMENTO;
delete process.env.ARMAZENAMENTO_URL_BASE;
