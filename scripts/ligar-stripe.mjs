/**
 * Parte do scripts/ligar-stripe.sh que fala com o Stripe e grava o .env. A chave chega pela variável
 * STRIPE_CHAVE_NOVA e nunca é mostrada; do aviso (webhook) criado só sai o id.
 */
import fs from "node:fs";
import Stripe from "stripe";

const chave = (process.env.STRIPE_CHAVE_NOVA || "").trim();
const base = (process.env.URL_PUBLICA || "").trim().replace(/\/+$/, "");
if (!chave || !/^https:\/\//.test(base)) {
  console.error("Faltou a chave ou o endereço https do servidor. Nada foi mudado.");
  process.exit(1);
}

// Mesma versão da API que o servidor usa (config/stripe.js): os avisos chegam no formato que o código lê.
const VERSAO = "2024-11-20.acacia";
const EVENTOS = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.payment_succeeded",
  "invoice.payment_failed",
];

const stripe = new Stripe(chave, { apiVersion: VERSAO });

let conta;
try {
  conta = await stripe.accounts.retrieve();
} catch (e) {
  console.error(`O Stripe recusou a chave (${e?.code || e?.type || "erro"}). Nada foi mudado.`);
  process.exit(1);
}
const nome = conta?.settings?.dashboard?.display_name || conta?.business_profile?.name || conta?.id;
console.log(`Conta do Stripe: ${nome} (${conta?.country || "?"})`);
if (!conta?.charges_enabled) console.log("Atenção: o Stripe ainda não liberou cobranças nesta conta. Complete o cadastro no painel do Stripe.");
if (!conta?.payouts_enabled) console.log("Atenção: o repasse ao banco está parado. Complete o que o Stripe pede no cadastro da conta.");

const endereco = `${base}/api/stripe/webhook`;
const antigos = [];
for await (const w of stripe.webhookEndpoints.list({ limit: 100 })) if (w.url === endereco) antigos.push(w.id);

const novo = await stripe.webhookEndpoints.create({
  url: endereco,
  enabled_events: EVENTOS,
  api_version: VERSAO,
  description: "Onze Motores: assinaturas do app (cartão e Pix)",
});
for (const id of antigos) await stripe.webhookEndpoints.del(id);
console.log(`Aviso do Stripe criado (${novo.id}) para ${endereco}${antigos.length ? `; ${antigos.length} antigo(s) apagado(s)` : ""}.`);

let env = fs.readFileSync(".env", "utf8");
function definir(nomeVar, valor) {
  const linha = `${nomeVar}=${valor}`;
  const re = new RegExp(`^${nomeVar}=.*$`, "m");
  env = re.test(env) ? env.replace(re, () => linha) : `${env.replace(/\s*$/, "")}\n${linha}\n`;
}
definir("STRIPE_SECRET_KEY", chave);
definir("STRIPE_WEBHOOK_SECRET", novo.secret);
fs.writeFileSync(".env", env, { mode: 0o600 });
console.log("Chaves gravadas no .env (não aparecem aqui).");
