/**
 * Configurações centralizadas do backend
 */

import dotenv from "dotenv";

// Carregar variáveis de ambiente
dotenv.config();

export const config = {
  // Servidor
  port: process.env.PORT || 4882,
  nodeEnv: process.env.NODE_ENV || "development",

  // Stripe
  stripe: {
    secretKey: process.env.STRIPE_SECRET_KEY,
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET,
  },

  // CORS
  cors: {
    allowedOrigins: process.env.ALLOWED_ORIGINS?.split(",") || [
      "http://localhost:19006",
    ],
  },

  // MongoDB
  // Padronizado: usar apenas MONGODB_URI (carregado do arquivo .env)
  mongoUri: process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/onze-motores",

  // JWT
  jwtSecret: process.env.JWT_SECRET || "dev_secret_key_123",

  // Autenticação (ver DEPLOY.md)
  // AUTH_MODO: "transicao" (padrão) | "estrito"
  authModo: process.env.AUTH_MODO === "estrito" ? "estrito" : "transicao",
  // ID do projeto Firebase (aud do ID token). Sem ele a verificação Firebase fica desligada.
  firebaseProjectId: (process.env.FIREBASE_PROJECT_ID || "").trim(),
};

// Validação de configurações obrigatórias. O Stripe é opcional: sem STRIPE_SECRET_KEY o app cobra pela Google Play e o
// painel não deixa escolher o Stripe.
const requiredEnvVars = ["MONGODB_URI", "JWT_SECRET"];

const missingVars = requiredEnvVars.filter((varName) => !process.env[varName]);

if (missingVars.length > 0 && config.nodeEnv === "production") {
  throw new Error(
    `Missing required environment variables: ${missingVars.join(", ")}`
  );
}
