/**
 * Configuração do Stripe.
 * A chave vem do cofre (colada pelo admin no painel, services/cofre.service.js) ou, sem ela, do STRIPE_SECRET_KEY do .env.
 * Os avisos (webhook) aceitam o segredo do cofre e os do STRIPE_WEBHOOK_SECRET (lista separada por vírgula).
 * A chave publicável (pk_, pública por natureza) vai para o app pagar no cartão dentro dele: cofre ou STRIPE_PUBLISHABLE_KEY.
 */

import Stripe from 'stripe';
import { config } from './index.js';
import { lerSegredo } from '../services/cofre.service.js';

/** Versão da API: os avisos chegam no formato que o código lê (invoice.subscription etc.). */
export const VERSAO_API_STRIPE = '2024-11-20.acacia';

let stripeInstance = null;
let stripeInjetado = null;
let fabricaDeTeste = null;
let doCofre = null; // { chave, avisoSecret, avisoId, publicavel } (cada um pode faltar)
let contaEmCache = null;
let avisoEmCache = null;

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

/** Avisos do Stripe que o servidor trata (services/webhook.service.js). O aviso criado pelo painel assina estes. */
export const EVENTOS_AVISO = [
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'invoice.payment_succeeded',
  'invoice.payment_failed',
  // Pagamento dentro do app (sem a página do Stripe): Pix pago e cartão guardado para cobrar depois.
  'payment_intent.succeeded',
  'setup_intent.succeeded',
];

const texto = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/**
 * Passa a usar o que está no cofre: chave secreta, aviso e chave publicável. Sem chave secreta no cofre, a do .env
 * continua valendo (o cofre pode guardar só o aviso refeito e a chave publicável). null: volta só ao .env.
 */
export function definirStripeDoCofre(dados) {
  const d = {
    chave: texto(dados?.chave),
    avisoSecret: texto(dados?.avisoSecret),
    avisoId: texto(dados?.avisoId),
    publicavel: texto(dados?.publicavel),
  };
  doCofre = d.chave || d.avisoSecret || d.publicavel ? d : null;
  stripeInstance = null;
  contaEmCache = null;
  avisoEmCache = null;
}

/** O que está no cofre agora (só para o servidor; nunca vai para resposta nem log). */
export function dadosDoCofreStripe() {
  return doCofre ? { ...doCofre } : null;
}

/** Lê o cofre na subida do servidor e põe no aviso do painel os eventos que esta versão trata. */
export async function carregarStripeDoCofre() {
  definirStripeDoCofre(await lerSegredo('stripe'));
  if (doCofre?.avisoId && stripeConfigurado()) {
    try {
      await getStripeInstance().webhookEndpoints.update(doCofre.avisoId, { enabled_events: EVENTOS_AVISO });
    } catch (e) {
      console.warn('[STRIPE] Não consegui pôr os eventos novos no aviso do Stripe:', e?.code || e?.type || 'erro');
    }
  }
  return !!doCofre;
}

/** Chave publicável (pk_) para o app pagar no cartão dentro dele, ou null. */
export function chavePublicaStripe() {
  return doCofre?.publicavel || texto(process.env.STRIPE_PUBLISHABLE_KEY) || null;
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
  if (stripeInjetado && !doCofre?.chave) return 'teste';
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

/**
 * O aviso (webhook) deste servidor na conta do Stripe: existe, está ligado e quais eventos faltam. null sem chave ou se
 * o Stripe não responder. Guarda por 1 minuto.
 */
export async function lerAvisoStripe(endereco) {
  if (!stripeConfigurado()) return null;
  if (avisoEmCache && avisoEmCache.endereco === endereco && Date.now() - avisoEmCache.em < 60_000) return avisoEmCache.dados;
  try {
    let achado = null;
    for await (const w of getStripeInstance().webhookEndpoints.list({ limit: 100 })) {
      if (w.url === endereco && (!achado || w.status === 'enabled')) achado = w;
    }
    const eventos = achado?.enabled_events || [];
    const dados = achado
      ? { existe: true, ligado: achado.status === 'enabled', faltam: eventos.includes('*') ? [] : EVENTOS_AVISO.filter((e) => !eventos.includes(e)) }
      : { existe: false, ligado: false, faltam: [...EVENTOS_AVISO] };
    avisoEmCache = { em: Date.now(), endereco, dados };
    return dados;
  } catch (e) {
    console.warn('[STRIPE] Não consegui ler os avisos da conta:', e?.code || e?.type || 'erro');
    return null;
  }
}

/** Testes e troca de aviso: esquece o aviso guardado. */
export function esquecerAvisoStripe() {
  avisoEmCache = null;
}
