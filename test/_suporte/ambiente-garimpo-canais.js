/**
 * Ambiente do teste dos canais preferidos do garimpo: o mesmo do garimpo, num banco só dele.
 */
import './ambiente-garimpo.js';

process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/onze-motores-test-garimpo-canais';
