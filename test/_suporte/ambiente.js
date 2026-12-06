/**
 * Ambiente de teste. DEVE ser o primeiro import dos testes que tocam config/banco:
 * define o banco separado (onze-motores-test) ANTES de src/config ser carregado
 * (o dotenv não sobrescreve variáveis já definidas).
 */
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/onze-motores-test";
process.env.JWT_SECRET = "segredo-de-teste";
process.env.FIREBASE_PROJECT_ID = "projeto-teste";
process.env.NODE_ENV = "test";
process.env.RATE_LIMIT_DESLIGADO = "1";
process.env.STRIPE_SECRET_KEY = "sk_test_nao_usado";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_nao_usado";
process.env.AUTH_MODO = "transicao";
delete process.env.AUTH_ACEITAR_LEGADO;
delete process.env.AUTH_ADMIN_LEGADO;
// Controle de acesso do painel desligado (vale o User.role); o teste dele liga com um dono inventado.
process.env.PAINEL_DONO_EMAIL = "";
// Nunca chamar a IA de verdade nos testes (o teste da leitura por foto troca a chamada por uma falsa).
process.env.DEEPSEEK_API_KEY = "";
process.env.OPENCODE_API_KEY = "";
process.env.GEMINI_API_KEY = "";
process.env.IA_PROVEDOR = "";
// Nunca usar credenciais reais de Drive nos testes
for (const k of [
  "GOOGLE_CLIENT_EMAIL", "GOOGLE_PRIVATE_KEY", "GOOGLE_DRIVE_CLIENT_EMAIL", "GOOGLE_DRIVE_PRIVATE_KEY",
  "DRIVE_CLIENT_ID", "DRIVE_CLIENT_SECRET", "DRIVE_REFRESH_TOKEN", "GOOGLE_DRIVE_FOLDER_ID", "DRIVE_BACKUP_FOLDER_ID",
]) process.env[k] = "";
