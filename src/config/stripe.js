/**
 * Configuração do Stripe.
 * A chave vem do cofre (colada pelo admin no painel, services/cofre.service.js) ou, sem ela, do STRIPE_SECRET_KEY do .env.
 * Os avisos (webhook) aceitam o segredo do cofre e os do STRIPE_WEBHOOK_SECRET (lista separada por vírgula).
 */

import Stripe from 'stripe';
import { config } from './index.js';
import { lerSegredo } from '../services/cofre.service.js';

/** Versão da API: os avisos chegam no formato que o código lê (invoice.subscription etc.). */
export const VERSAO_API_STRIPE = '2024-11-20.acacia';

let stripeInstance = null;
let stripeInjetado = null;
let fabricaDeTeste = null;
let doCofre = null; // { chave, avisoSecret }
let contaEmCache = null;

/** Testes: troca o cliente do Stripe por um simulado (null volta ao real). */
export function definirStripeParaTeste(cliente) {
  stripeInjetado = cliente || null;
}

/** Testes: troca como se cria um cliente a partir de uma chave colada (null volta ao real). */
export function definirFabricaStripeParaTeste(fabrica) {
  fabricaDeTeste = fabrica || null;
}

/** Cliente do Stripe para uma chave qualquer (a colada no painel, antes de guardar). */
export function criarClienteStripe(chave) {
  if (fabricaDeTeste) return fabricaDeTeste(chave);
  return new Stripe(chave, { apiVersion: VERSAO_API_STRIPE });
}

/** Passa a usar a chave e o segredo do aviso guardados no cofre (null: volta ao .env). */
export function definirStripeDoCofre(dados) {
  doCofre = dados?.chave ? { chave: String(dados.chave), avisoSecret: dados.avisoSecret ? String(dados.avisoSecret) : null } : null;
  stripeInstance = null;
  contaEmCache = null;
}

/** Lê o cofre na subida do servidor. */
export async function carregarStripeDoCofre() {
  definirStripeDoCofre(await lerSegredo('stripe'));
  return !!doCofre;
}

function chaveAtual() {
  return doCofre?.chave || (config.stripe.secretKey || '').trim();
}

/** De onde vem a chave: "painel" (cofre), "servidor" (.env) ou null. */
export function origemDaChaveStripe() {
  if (doCofre?.chave) return 'painel';
  return (config.stripe.secretKey || '').trim() ? 'servidor' : null;
}

/** Segredos aceitos para conferir a assinatura dos avisos do Stripe. */
export function segredosDosAvisos() {
  const lista = String(config.stripe.webhookSecret || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (doCofre?.avisoSecret) lista.unshift(doCofre.avisoSecret);
  return lista;
}

/** Há chave do Stripe no servidor (ou um cliente simulado nos testes)? */
export function stripeConfigurado() {
  return !!stripeInjetado || !!chaveAtual();
}

/** "teste" (chave sk_test_ ou rk_test_), "real" (sk_live_ ou rk_live_) ou null sem chave. Nunca devolve a chave. */
export function modoStripe() {
  if (stripeInjetado && !doCofre) return 'teste';
  const k = chaveAtual();
  if (!k) return null;
  return /^(sk|rk)_live_/.test(k) ? 'real' : 'teste';
}

export function getStripeInstance() {
  if (stripeInjetado) return stripeInjetado;
  if (!stripeInstance) {
    const chave = chaveAtual();
    if (!chave) {
      throw new Error('STRIPE_SECRET_KEY não configurada');
    }

    stripeInstance = new Stripe(chave, {
      apiVersion: VERSAO_API_STRIPE,
    });

    console.log('✅ Stripe inicializado com sucesso');
  }

  return stripeInstance;
}

/**
 * Situação da conta Stripe ligada à chave, para o painel: cobra, repassa ao banco, tem Pix, tem pendência no cadastro.
 * null sem chave ou se o Stripe não responder. Guarda por 1 minuto para o painel não chamar o Stripe a cada tela.
 */
export async function lerContaStripe() {
  if (!stripeConfigurado()) return null;
  if (contaEmCache && Date.now() - contaEmCache.em < 60_000) return contaEmCache.dados;
  try {
    const a = await getStripeInstance().accounts.retrieve();
    const pendencias = a?.requirements?.currently_due || [];
    const dados = {
      nome: a?.settings?.dashboard?.display_name || a?.business_profile?.name || null,
      pais: a?.country || null,
      cobra: a?.charges_enabled === true,
      repassa: a?.payouts_enabled === true,
      cartao: a?.capabilities?.card_payments === 'active',
      pix: a?.capabilities?.pix_payments === 'active',
      pendencias: pendencias.length,
    };
    contaEmCache = { em: Date.now(), dados };
    return dados;
  } catch (e) {
    console.warn('[STRIPE] Não consegui ler a conta:', e?.message || e);
    return null;
  }
}

/** Testes: esquece a conta guardada. */
export function esquecerContaStripe() {
  contaEmCache = null;
}
