/**
 * Configuração do Stripe. Todas as chaves ficam só no .env do servidor (pedido do dono em 06/12/2026: "nada no banco,
 * o mais seguro possível"), postas pelo scripts/ligar-stripe.sh rodado no servidor:
 *   STRIPE_SECRET_KEY       chave secreta (sk_live_ ou restrita rk_live_)
 *   STRIPE_PUBLISHABLE_KEY  chave publicável (pk_live_, pública por natureza): vai para o app pagar no cartão dentro dele
 *   STRIPE_WEBHOOK_SECRET   segredo do aviso de pagamentos (webhook); aceita uma lista separada por vírgula
 * Nenhuma chave passa pelo painel, pelo banco, por resposta ou por log.
 */

import Stripe from 'stripe';
import { config } from './index.js';

/** Versão da API: os avisos chegam no formato que o código lê (invoice.subscription etc.). */
export const VERSAO_API_STRIPE = '2024-11-20.acacia';

let stripeInstance = null;
let stripeInjetado = null;
let contaEmCache = null;
let avisoEmCache = null;

/**
 * Endereço público onde o scripts/ligar-stripe.sh cria o aviso de pagamentos (o mesmo padrão do script). O servidor também
 * atende pelo www (painel), então o aviso pode estar em qualquer um dos dois.
 */
export const ENDERECO_PUBLICO_PADRAO = 'https://api.onzemotores.com.br';

/** Testes: troca o cliente do Stripe por um simulado (null volta ao real). */
export function definirStripeParaTeste(cliente) {
  stripeInjetado = cliente || null;
}

/** Avisos do Stripe que o servidor trata (services/webhook.service.js). O scripts/ligar-stripe.mjs assina estes. */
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

/** Chave publicável (pk_) para o app pagar no cartão dentro dele, ou null. */
export function chavePublicaStripe() {
  return texto(process.env.STRIPE_PUBLISHABLE_KEY);
}

function chaveAtual() {
  return (config.stripe.secretKey || '').trim();
}

/** De onde vem a chave: sempre "servidor" (.env), ou null sem chave. */
export function origemDaChaveStripe() {
  return chaveAtual() ? 'servidor' : null;
}

/** Segredos aceitos para conferir a assinatura dos avisos do Stripe. */
export function segredosDosAvisos() {
  return String(config.stripe.webhookSecret || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Há chave do Stripe no servidor (ou um cliente simulado nos testes)? */
export function stripeConfigurado() {
  return !!stripeInjetado || !!chaveAtual();
}

/** "teste" (chave sk_test_ ou rk_test_), "real" (sk_live_ ou rk_live_) ou null sem chave. Nunca devolve a chave. */
export function modoStripe() {
  if (stripeInjetado && !chaveAtual()) return 'teste';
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
 * O aviso (webhook) deste servidor na conta do Stripe: existe, está ligado e quais eventos faltam. Recebe os endereços em
 * que o aviso pode estar (o servidor atende por mais de um). null sem chave ou se o Stripe não responder. Guarda por 1 minuto.
 */
export async function lerAvisoStripe(enderecos) {
  if (!stripeConfigurado()) return null;
  const lista = [].concat(enderecos);
  const chave = lista.join(' ');
  if (avisoEmCache && avisoEmCache.endereco === chave && Date.now() - avisoEmCache.em < 60_000) return avisoEmCache.dados;
  try {
    let achado = null;
    for await (const w of getStripeInstance().webhookEndpoints.list({ limit: 100 })) {
      if (lista.includes(w.url) && (!achado || w.status === 'enabled')) achado = w;
    }
    const eventos = achado?.enabled_events || [];
    const dados = achado
      ? { existe: true, ligado: achado.status === 'enabled', faltam: eventos.includes('*') ? [] : EVENTOS_AVISO.filter((e) => !eventos.includes(e)) }
      : { existe: false, ligado: false, faltam: [...EVENTOS_AVISO] };
    avisoEmCache = { em: Date.now(), endereco: chave, dados };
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

/**
 * Põe no aviso deste servidor (o que já existe na conta, em um dos endereços dele) os eventos que esta versão trata.
 * Atualizar não troca o segredo do aviso, então nada muda no .env. Devolve quantos avisos foram atualizados (0: não existe).
 */
export async function atualizarEventosDoAviso(enderecos) {
  const lista = [].concat(enderecos);
  const cliente = getStripeInstance();
  const achados = [];
  for await (const w of cliente.webhookEndpoints.list({ limit: 100 })) if (lista.includes(w.url)) achados.push(w.id);
  for (const id of achados) await cliente.webhookEndpoints.update(id, { enabled_events: EVENTOS_AVISO, disabled: false });
  avisoEmCache = null;
  return achados.length;
}
