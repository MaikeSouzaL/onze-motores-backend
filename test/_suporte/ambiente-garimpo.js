/**
 * Ambiente do teste do garimpo do YouTube: o mesmo de ambiente.js, num banco só dele. O YouTube e a IA são sempre
 * falsos (definirApiYoutube e definirChamadaGemini); os endereços de verdade nunca são chamados.
 */
import './ambiente.js';

process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/onze-motores-test-garimpo';
process.env.GEMINI_API_KEY = 'chave-de-teste';
process.env.GEMINI_BASE_URL = 'http://127.0.0.1:9/v1beta/openai';
process.env.YOUTUBE_API_KEY = 'chave-de-teste';
// As imagens do YouTube (capa e quadros) nunca vêm da rede no teste: o endereço não responde e a leitura segue sem elas.
process.env.YOUTUBE_MINIATURA_URL = 'http://127.0.0.1:9/vi';
process.env.IA_MOTORES_DESLIGADO = '1';
delete process.env.GARIMPO_DESLIGADO;
delete process.env.GARIMPO_BUSCAS_POR_DIA;
delete process.env.GARIMPO_VIDEOS_POR_DIA;
delete process.env.GARIMPO_HORAS;
