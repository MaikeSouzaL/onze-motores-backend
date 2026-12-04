import User from '../models/User.js';
import Subscription from '../models/Subscription.js';

/**
 * @desc    Listar usuários (Admin) — a rota exige login + papel admin
 * @route   GET /api/admin/users?pagina=&limite=
 *
 * Sem "limite" devolve todos (compatível com o app antigo); com "limite" pagina.
 */
export const getUsers = async (req, res) => {
  try {
    const limite = Number.parseInt(req.query.limite, 10);
    const pagina = Math.max(Number.parseInt(req.query.pagina, 10) || 1, 1);

    let consulta = User.find().sort({ createdAt: -1 });
    if (Number.isFinite(limite) && limite > 0) {
      consulta = consulta.skip((pagina - 1) * Math.min(limite, 500)).limit(Math.min(limite, 500));
    }
    const users = await consulta;

    // Uma única consulta para as assinaturas (evita N+1)
    const subs = await Subscription.find({ uid: { $in: users.map((u) => u.uid) } });
    const porUid = new Map(subs.map((s) => [s.uid, s]));

    const usersWithSubs = users.map((user) => {
      const sub = porUid.get(user.uid);
      return {
        uid: user.uid,
        name: user.name,
        email: user.email,
        photoUrl: user.photoUrl,
        isAdmin: user.role === 'admin',
        createdAt: user.createdAt,
        status: sub?.status || 'free',
        plan: sub?.plan || null,
        endDate: sub?.endDate,
        stripeSubscriptionId: sub?.stripeSubscriptionId,
      };
    });

    res.status(200).json({
      success: true,
      count: usersWithSubs.length,
      data: usersWithSubs,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
