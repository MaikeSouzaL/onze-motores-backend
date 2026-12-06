/**
 * Parte do scripts/ligar-stripe.sh que fala com o Stripe e grava o .env. As chaves chegam pelas variáveis
 * STRIPE_CHAVE_NOVA (secreta) e STRIPE_PUBLICAVEL_NOVA (publicável) e nunca são mostradas; do aviso (webhook) criado
 * só sai o id. Tudo fica só no .env (0600): nada vai para o banco.
 */
import fs from "node:fs";
import Stripe from "stripe";
import { EVENTOS_AVISO, VERSAO_API_STRIPE } from "../src/config/stripe.js";

const chave = (process.env.STRIPE_CHAVE_NOVA || "").trim();
const publica = (process.env.STRIPE_PUBLICAVEL_NOVA || "").trim();
const base = (process.env.URL_PUBLICA || "").trim().replace(/\/+$/, "");
if (!chave || !publica || !/^https:\/\//.test(base)) {
  console.error("Faltou uma das chaves ou o endereço https do servidor. Nada foi mudado.");
  process.exit(1);
}
const modo = (k) => (/_live_/.test(k) ? "real" : "teste");
if (modo(chave) !== modo(publica)) {
  console.error("Uma chave é de teste e a outra é real. Use as duas do mesmo modo (sk_live_ com pk_live_). Nada foi mudado.");
  process.exit(1);
}

const stripe = new Stripe(chave, { apiVersion: VERSAO_API_STRIPE });

let conta;
try {
  conta = await stripe.accounts.retrieve();
} catch (e) {
  if (e?.type === "StripeAuthenticationError") {
    console.error(`O Stripe não conhece essa chave secreta (termina em ${chave.slice(-4)}): ela foi apagada, trocada ou não é a que está copiada agora.`);
    console.error("No Stripe (Desenvolvedores > Chaves da API), a chave que vale termina com outros 4 caracteres: copie a chave nova logo que ela aparecer.");
  } else {
    console.error(`O Stripe recusou a chave secreta (${e?.code || e?.type || "erro"}).`);
  }
  console.error("Nada foi mudado.");
  process.exit(1);
}
const nome = conta?.settings?.dashboard?.display_name || conta?.business_profile?.name || conta?.id;
console.log(`Conta do Stripe: ${nome} (${conta?.country || "?"})`);

// A publicável é da mesma conta? Cria um "guardar cartão" vazio com a secreta e lê com a publicável (só a mesma conta
// consegue); depois cancela. Nada é cobrado.
let si;
let mesma = false;
try {
  si = await stripe.setupIntents.create({ payment_method_types: ["card"], usage: "off_session", metadata: { conferencia: "chave-publicavel" } });
  await new Stripe(publica, { apiVersion: VERSAO_API_STRIPE }).setupIntents.retrieve(si.id, { client_secret: si.client_secret });
  mesma = true;
} catch {
  mesma = false;
} finally {
  if (si?.id) await stripe.setupIntents.cancel(si.id).catch(() => {});
}
if (!mesma) {
  console.error("A chave publicável não é da mesma conta do Stripe da chave secreta. Copie as duas da mesma conta. Nada foi mudado.");
  process.exit(1);
}
console.log("As duas chaves são da mesma conta.");

const endereco = `${base}/api/stripe/webhook`;
const antigos = [];
for await (const w of stripe.webhookEndpoints.list({ limit: 100 })) if (w.url === endereco) antigos.push(w.id);
let novo;
try {
  novo = await stripe.webhookEndpoints.create({
    url: endereco,
    enabled_events: EVENTOS_AVISO,
    api_version: VERSAO_API_STRIPE,
    description: "Onze Motores: assinaturas do app (cartão e Pix)",
  });
} catch (e) {
  console.error(`O Stripe não deixou criar o aviso de pagamentos (${e?.code || e?.type || "erro"}). Use a chave secreta (sk_live_). Nada foi mudado.`);
  process.exit(1);
}
for (const id of antigos) await stripe.webhookEndpoints.del(id).catch(() => {});
console.log(`Aviso do Stripe criado (${novo.id}) para ${endereco}${antigos.length ? `; ${antigos.length} antigo(s) apagado(s)` : ""}.`);

let env = fs.readFileSync(".env", "utf8");
function definir(nomeVar, valor) {
  const linha = `${nomeVar}=${valor}`;
  const re = new RegExp(`^${nomeVar}=.*$`, "m");
  env = re.test(env) ? env.replace(re, () => linha) : `${env.replace(/\s*$/, "")}\n${linha}\n`;
}
definir("STRIPE_SECRET_KEY", chave);
definir("STRIPE_PUBLISHABLE_KEY", publica);
definir("STRIPE_WEBHOOK_SECRET", novo.secret);
fs.writeFileSync(".env", env, { mode: 0o600 });
fs.chmodSync(".env", 0o600);
console.log("Chaves gravadas só no .env (não aparecem aqui).");

const cap = conta?.capabilities || {};
console.log(`Cartão: ${cap.card_payments === "active" ? "liberado" : "ainda não liberado"}. Pix: ${cap.pix_payments === "active" ? "liberado" : "ainda não ligado na conta"}.`);
if (!conta?.charges_enabled) console.log("Atenção: o Stripe ainda não liberou cobranças nesta conta. Complete o cadastro no painel do Stripe.");
if (!conta?.payouts_enabled) console.log("Atenção: o repasse ao banco está parado. Complete o que o Stripe pede no cadastro da conta.");
