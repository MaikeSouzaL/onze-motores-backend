import PaymentReceipt from '../models/PaymentReceipt.js';

/**
 * @desc    Listar recibos do usuário
 * @route   GET /api/payment-receipts
 */
export const getReceipts = async (req, res) => {
  try {
    const uid = req.query.uid || req.user?.uid;

    if (!uid) {
      return res.status(400).json({ success: false, message: 'UID obrigatório' });
    }

    const receipts = await PaymentReceipt.find({ uid }).sort({ paymentDate: -1 });

    res.status(200).json({
      success: true,
      data: receipts,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc    Criar recibo (geralmente chamado via Webhook, mas exposto para casos manuais)
 * @route   POST /api/payment-receipts
 */
export const createReceipt = async (req, res) => {
  try {
    // Lista branca de campos; o uid vem do token quando houver (F-15)
    const b = req.body || {};
    const receiptData = {
      uid: req.user?.uid || b.uid,
      planType: b.planType,
      planName: b.planName,
      amount: b.amount,
      amountFormatted: b.amountFormatted,
      stripeCustomerId: b.stripeCustomerId,
      stripeSubscriptionId: b.stripeSubscriptionId,
      stripeSessionId: b.stripeSessionId,
      paymentDate: b.paymentDate,
      receiptNumber: b.receiptNumber,
    };

    const receipt = await PaymentReceipt.create(receiptData);

    res.status(201).json({
      success: true,
      data: receipt,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
