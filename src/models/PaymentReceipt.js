import mongoose from 'mongoose';

const paymentReceiptSchema = new mongoose.Schema({
  uid: { type: String, required: true, index: true },
  
  planType: { type: String, enum: ['monthly', 'annual'], required: true },
  planName: { type: String, required: true },
  amount: { type: Number, required: true }, // em centavos
  amountFormatted: { type: String, required: true },
  
  stripeCustomerId: { type: String },
  stripeSubscriptionId: { type: String },
  stripeSessionId: { type: String },
  // Renovação do cartão (aditivo): um recibo por fatura do Stripe.
  stripeInvoiceId: { type: String, unique: true, sparse: true },
  // Como pagou no Stripe (aditivo): "card" ou "pix".
  paymentMethod: { type: String },

  // Google Play (aditivo): um recibo por pedido (latestOrderId); índice único evita duplicar.
  provider: { type: String },
  googlePlayOrderId: { type: String, unique: true, sparse: true },
  // Conta excluída: o recibo fica (obrigação fiscal), sem ligação com a pessoa.
  anonimizado: { type: Boolean, default: false },

  // Devolução feita pelo painel (aditivo): o recibo fica, marcado como devolvido.
  devolucao: {
    em: { type: Date },
    stripeRefundId: { type: String },
    status: { type: String },
    porUid: { type: String },
  },

  paymentDate: { type: Date, required: true },
  receiptNumber: { type: String, required: true },

}, {
  timestamps: true,
});

const PaymentReceipt = mongoose.model('PaymentReceipt', paymentReceiptSchema);

export default PaymentReceipt;
