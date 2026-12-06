/**
 * Configuração do Stripe
 */

import Stripe from 'stripe';
import { config } from './index.js';

let stripeInstance = null;
let stripeInjetado = null;

/** Testes: troca o cliente do Stripe por um simulado (null volta ao real). */
export function definirStripeParaTeste(cliente) {
  stripeInjetado = cliente || null;
}

/** Há chave do Stripe no servidor (ou um cliente simulado nos testes)? */
export function stripeConfigurado() {
  return !!stripeInjetado || !!(config.stripe.secretKey || '').trim();
}

/** "teste" (chave sk_test_ ou rk_test_), "real" (sk_live_ ou rk_live_) ou null sem chave. Nunca devolve a chave. */
export function modoStripe() {
  if (stripeInjetado) return 'teste';
  const k = (config.stripe.secretKey || '').trim();
  if (!k) return null;
  return /^(sk|rk)_live_/.test(k) ? 'real' : 'teste';
}

export function getStripeInstance() {
  if (stripeInjetado) return stripeInjetado;
  if (!stripeInstance) {
    if (!config.stripe.secretKey) {
      throw new Error('STRIPE_SECRET_KEY não configurada');
    }

    stripeInstance = new Stripe(config.stripe.secretKey, {
      apiVersion: '2024-11-20.acacia',
    });

    console.log('✅ Stripe inicializado com sucesso');
  }

  return stripeInstance;
}

/**
 * Situação da conta Stripe ligada à chave, para o painel: cobra, repassa ao banco, tem Pix, tem pendência no cadastro.
 * null sem chave ou se o Stripe não responder. Guarda por 1 minuto para o painel não chamar o Stripe a cada tela.
 */
let contaEmCache = null;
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
