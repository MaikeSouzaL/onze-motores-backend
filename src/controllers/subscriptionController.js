import Subscription from '../models/Subscription.js';
import User from '../models/User.js';
import AppConfig from '../models/AppConfig.js';

/** Resposta compatível com o app antigo + campos de conveniência (aditivos). */
export function paraResposta(sub) {
  const obj = typeof sub.toObject === 'function' ? sub.toObject() : { ...sub };
  obj.premiumWelcomeShown = obj.flags?.premiumWelcomeShown ?? false;
  obj.trialWelcomeShown = obj.trial?.trialWelcomeShown ?? false;
  return obj;
}

export function assinaturaGratisPadrao(uid) {
  return { uid, status: 'free', plan: null, trial: { isTrial: false, trialUsed: false }, flags: {} };
}

/**
 * @desc    Obter assinatura do usuário
 * @route   GET /api/subscriptions/:uid
 */
export const getSubscription = async (req, res) => {
  try {
    const { uid } = req.params;

    let subscription = await Subscription.findOne({ uid });

    if (!subscription) {
      // Só cria o registro "free" para usuários que existem (D-004: não semear lixo
      // para uids arbitrários). Para os demais devolve o padrão sem gravar.
      const existe = await User.exists({ uid });
      if (!existe) {
        return res.status(200).json({ success: true, data: paraResposta(assinaturaGratisPadrao(uid)) });
      }
      subscription = await Subscription.create({
        uid,
        status: 'free',
        trial: { isTrial: false, trialUsed: false },
      });
    }

    res.status(200).json({ success: true, data: paraResposta(subscription) });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc    Iniciar período de teste. A duração vem SEMPRE da configuração do servidor.
 * @route   POST /api/subscriptions/trial
 */
export const startTrial = async (req, res) => {
  try {
    const uid = req.user?.uid || req.body?.uid;
    if (typeof uid !== 'string' || !uid) {
      return res.status(400).json({ success: false, message: 'uid obrigatório' });
    }
    if (!(await User.exists({ uid }))) {
      return res.status(404).json({ success: false, message: 'Usuário não encontrado' });
    }

    const cfg = await AppConfig.findOne({ key: 'settings' });
    if (cfg?.freeTrial?.enabled === false) {
      return res.status(403).json({ success: false, message: 'O período de teste não está disponível.' });
    }
    const dias = Math.min(Math.max(Number(cfg?.freeTrial?.days) || 7, 1), 90);

    let subscription = await Subscription.findOne({ uid });
    if (!subscription) {
      subscription = new Subscription({ uid, status: 'free', trial: { isTrial: false, trialUsed: false } });
    }

    if (subscription.trial?.trialUsed) {
      return res.status(400).json({ success: false, message: 'Trial já foi utilizado' });
    }
    if (subscription.stripeSubscriptionId) {
      return res.status(400).json({ success: false, message: 'Usuário já possui assinatura' });
    }

    const startDate = new Date();
    const endDate = new Date(startDate.getTime() + dias * 24 * 60 * 60 * 1000);

    // Mantém status "active" + endDate (o app antigo depende disso); o servidor
    // reconhece como trial e expira na data (ver utils/planoUtils.js).
    subscription.status = 'active';
    subscription.trial = {
      isTrial: true,
      trialStartDate: startDate,
      trialEndDate: endDate,
      trialUsed: true,
    };
    subscription.startDate = startDate;
    subscription.endDate = endDate;

    await subscription.save();

    res.status(200).json({
      success: true,
      data: paraResposta(subscription),
      message: 'Período de teste iniciado'
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc    Marcar que o usuário visualizou o modal de boas-vindas
 * @route   POST /api/subscriptions/welcome-shown
 */
export const markWelcomeShown = async (req, res) => {
  try {
    const uid = req.user?.uid || req.body?.uid;
    const type = req.body?.type; // 'trial' | 'premium'
    if (typeof uid !== 'string' || !uid) {
      return res.status(400).json({ success: false, message: 'uid obrigatório' });
    }

    const subscription = await Subscription.findOne({ uid });
    if (!subscription) {
      return res.status(404).json({ success: false, message: 'Assinatura não encontrada' });
    }

    if (type === 'trial') {
      subscription.set('trial.trialWelcomeShown', true);
    } else if (type === 'premium') {
      // F-26: o campo correto é flags.premiumWelcomeShown (a raiz era descartada)
      subscription.set('flags.premiumWelcomeShown', true);
    }

    await subscription.save();

    res.status(200).json({ success: true, data: paraResposta(subscription) });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc    Definir status manualmente — SOMENTE ADMIN (exigirAdmin na rota).
 *          Concessão manual de cortesia; o pagamento real só chega pelo webhook do Stripe.
 * @route   POST /api/subscriptions/status
 */
export const updateSubscriptionStatus = async (req, res) => {
  try {
    const { uid, status, plan, endDate } = req.body || {};
    if (typeof uid !== 'string' || !uid) {
      return res.status(400).json({ success: false, message: 'uid obrigatório' });
    }
    const statusOk = ['free', 'active', 'canceled', 'expired', 'past_due'];
    if (!statusOk.includes(status)) {
      return res.status(400).json({ success: false, message: 'status inválido' });
    }
    if (plan !== undefined && plan !== null && !['monthly', 'annual'].includes(plan)) {
      return res.status(400).json({ success: false, message: 'plan inválido' });
    }
    const fim = endDate ? new Date(endDate) : undefined;
    if (fim && Number.isNaN(fim.getTime())) {
      return res.status(400).json({ success: false, message: 'endDate inválido' });
    }
    console.log(`[ADMIN] ${req.user.uid} definiu assinatura de ${uid}: ${status}`);

    const subscription = await Subscription.findOneAndUpdate(
      { uid },
      { status, plan: plan ?? null, endDate: fim },
      { new: true, upsert: true, runValidators: true }
    );

    res.status(200).json({ success: true, data: paraResposta(subscription) });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
