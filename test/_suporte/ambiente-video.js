/**
 * Ambiente do teste do cadastro por vídeo: o mesmo de ambiente.js, num banco só dele e com uma pasta de trabalho
 * própria. A IA é sempre falsa (definirChamadaGemini) e o endereço do Gemini aponta para um lugar que não existe,
 * então nenhuma chamada sai para o Google mesmo se a troca falhar. O YouTube nunca é chamado: o programa que baixa
 * aponta para um arquivo que não existe (o servidor cai na leitura pelo link, que também é falsa).
 */
import './ambiente.js';
import os from 'node:os';
import path from 'node:path';

process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/onze-motores-test-video';
process.env.GEMINI_API_KEY = 'chave-de-teste';
process.env.GEMINI_BASE_URL = 'http://127.0.0.1:9/v1beta/openai';
process.env.YTDLP_PATH = path.join(os.tmpdir(), 'nao-existe-yt-dlp');
// Miniaturas do YouTube: um endereço que não existe (o teste do link liga um servidor falso).
process.env.YOUTUBE_MINIATURA_URL = 'http://127.0.0.1:9/vi';
process.env.VIDEO_IA_PASTA = path.join(os.tmpdir(), `onze-video-ia-teste-${process.pid}`);
delete process.env.ARMAZENAMENTO;
delete process.env.ARMAZENAMENTO_URL_BASE;
delete process.env.VIDEO_IA_MAX_MB;
delete process.env.VIDEO_IA_MAX_MINUTOS;
