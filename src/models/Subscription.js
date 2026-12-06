import mongoose from 'mongoose';

const subscriptionSchema = new mongoose.Schema({
  uid: { type: String, required: true, unique: true, index: true },
  
  status: {
    type: String,
    enum: ['free', 'active', 'canceled', 'expired', 'past_due'],
    default: 'free',
    required: true,
  },
  
  plan: {
    type: String,
    enum: ['monthly', 'annual', null],
    default: null,
  },
  
  // Datas de Vigência
  startDate: { type: Date },
  endDate: { type: Date },
  
  // Integração Stripe
  stripeCustomerId: { type: String },
  stripeSubscriptionId: { type: String },
  stripePriceId: { type: String },
  
  // Quem cobra a assinatura. null = registros antigos (Stripe ou sem pagamento). Aditivo.
  provider: { type: String, enum: ['stripe', 'google_play', null], default: null },

  // Integração Google Play Billing (preenchido por sincronizarCompraPlay; nunca pelo app).
  googlePlay: {
    purchaseToken: { type: String, unique: true, sparse: true },
    linkedPurchaseToken: { type: String }, // token da compra anterior (upgrade/troca de plano)
    productId: { type: String },
    latestOrderId: { type: String },
    autoRenewing: { type: Boolean },
    state: { type: String }, // subscriptionState devolvido pelo Google (ex.: SUBSCRIPTION_STATE_ACTIVE)
    acknowledged: { type: Boolean },
    ultimaConferencia: { type: Date },
  },

  // Pix pelo Stripe (não renova sozinho): cada pagamento soma um mês ou um ano. As sessões já somadas ficam aqui
  // para o mesmo pagamento nunca somar duas vezes (aviso do Stripe e conferência do app chegam juntos). Aditivo.
  stripePix: {
    sessoes: { type: [String], default: undefined },
    ultimoPagamento: { type: Date },
  },

  // Cancelamento (aditivo): pela pessoa no app (vale até o fim do período pago) ou pelo admin ao devolver o dinheiro.
  cancelamento: {
    em: { type: Date },
    por: { type: String, enum: ['usuario', 'admin'] },
    motivo: { type: String },
    detalhe: { type: String },
    devolucao: { type: Boolean },
  },

  // Controle de Trial
  trial: {
    isTrial: { type: Boolean, default: false },
    trialStartDate: { type: Date },
    trialEndDate: { type: Date },
    trialUsed: { type: Boolean, default: false }, // Se já usou o trial alguma vez
    trialWelcomeShown: { type: Boolean, default: false }, // Se já viu o modal de boas-vindas
  },
  
  // Controle de UI
  flags: {
    welcomeShown: { type: Boolean, default: false },
    premiumWelcomeShown: { type: Boolean, default: false },
  },

}, {
  timestamps: true,
});

const Subscription = mongoose.model('Subscription', subscriptionSchema);

export default Subscription;
