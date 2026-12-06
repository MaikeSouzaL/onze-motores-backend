/**
 * Controller para processar webhooks do Stripe
 */

import express from 'express';
import { getStripeInstance, segredosDosAvisos } from '../config/stripe.js';
import { processStripeWebhook } from '../services/webhook.service.js';

// Middleware para capturar o raw body (necessário para validar webhook)
// Usamos type "*/*" para evitar problemas com charset (ex: application/json; charset=utf-8)
export const rawBodyMiddleware = express.raw({ type: '*/*' });

/**
 * Processar webhook do Stripe
 * 
 * POST /api/stripe/webhook
 */
export async function handleWebhook(req, res) {
  console.log('📥 Webhook recebido do Stripe');
  console.log('📋 Headers:', {
    'stripe-signature': req.headers['stripe-signature'] ? 'presente' : 'ausente',
    'content-type': req.headers['content-type'],
  });

  const stripe = getStripeInstance();
  const signature = req.headers['stripe-signature'];
  // Segredo do aviso criado pelo painel (cofre) e os do STRIPE_WEBHOOK_SECRET (separados por vírgula).
  const webhookSecrets = segredosDosAvisos();

  if (!webhookSecrets.length) {
    console.error('❌ STRIPE_WEBHOOK_SECRET não configurado!');
    return res.status(500).json({ error: 'Webhook não configurado' });
  }

  let event;

  try {
    // Verificar assinatura do webhook tentando múltiplos secrets
    let lastErr = null;
    for (let i = 0; i < webhookSecrets.length; i++) {
      const secret = webhookSecrets[i];
      try {
        event = stripe.webhooks.constructEvent(req.body, signature, secret);
        console.log(`✅ Webhook verificado com secret idx=${i}: ${event.type} (ID: ${event.id})`);
        lastErr = null;
        break;
      } catch (e) {
        lastErr = e;
      }
    }
    if (lastErr && !event) throw lastErr;
  } catch (err) {
    console.error('❌ Erro ao verificar webhook:', err.message);
    return res.status(400).send('Webhook Error: assinatura inválida');
  }

  try {
    // Processar evento
    console.log(`🔄 Processando evento: ${event.type}`);
    await processStripeWebhook(event);
    
    // Responder ao Stripe
    console.log(`✅ Evento ${event.type} processado com sucesso`);
    res.json({ received: true });
  } catch (error) {
    console.error('❌ Erro ao processar webhook:', error);
    console.error('📋 Stack trace:', error.stack);
    res.status(500).json({
      success: false,
      error: 'Erro ao processar webhook',
    });
  }
}

