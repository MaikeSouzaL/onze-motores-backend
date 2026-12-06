/**
 * Ambiente do teste da cobrança pelo Stripe (cartão e Pix): o mesmo de ambiente.js, num banco só dele.
 * O Stripe é sempre simulado (definirStripeParaTeste); nenhuma chamada sai para o Stripe.
 */
import "./ambiente.js";

process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/onze-motores-test-stripe";

// Cofre da chave colada no painel: chave de cifra só deste teste (nada é gravado em arquivo).
process.env.COFRE_CHAVE = (await import("node:crypto")).randomBytes(32).toString("base64");
