/**
 * Regras de plano calculadas NO SERVIDOR (espelham o app, com as correções de D-069/F-16):
 *
 *  - premium  : status "active" com endDate futura (ou sem endDate), ou "canceled" com endDate futura.
 *               Trial local (sem assinatura Stripe nem Google Play) NÃO conta como premium.
 *  - trial    : trial.isTrial com trialEndDate futura e sem assinatura Stripe nem Google Play.
 *               (o trial antigo também grava status "active"; aqui ele é tratado como trial,
 *               e expira sozinho na data, sem depender de cron)
 *  - free     : o restante (inclui past_due, expired, trial vencido).
 */

export function calcularEstadoPlano(sub, agora = new Date()) {
  if (!sub) return { isPremium: false, isTrial: false, plano: "free" };

  const fim = sub.endDate ? new Date(sub.endDate) : null;
  const fimValido = !fim || fim > agora;
  // Trial local = sem assinatura paga em nenhum provedor (Stripe ou Google Play).
  const temAssinaturaPaga = !!sub.stripeSubscriptionId || (!!sub.googlePlay?.purchaseToken && !String(sub.googlePlay.state || "").endsWith("PENDING")); // compra pendente ainda não é assinatura
  const trialLocal = !!(sub.trial && sub.trial.isTrial) && !temAssinaturaPaga;
  const trialAteDate = sub.trial?.trialEndDate ? new Date(sub.trial.trialEndDate) : null;

  const isTrial = trialLocal && !!trialAteDate && trialAteDate > agora;

  let isPremium = false;
  if (!trialLocal) {
    if (sub.status === "active" && fimValido) isPremium = true;
    if (sub.status === "canceled" && fim && fim > agora) isPremium = true;
  }

  return { isPremium, isTrial, plano: isPremium ? "premium" : isTrial ? "trial" : "free" };
}

/** Quais chaves de permissão o app conhece. */
export const CHAVES_PERMISSAO = [
  "canRegisterMotors",
  "canEditMotors",
  "canViewMotors",
  "canGeneratePDF",
  "canGenerateOrcamento",
  "canGenerateLaudo",
  "canGenerateRecibo",
  "canGenerateGarantia",
  "canAccessEsquemas",
  "canOnlySeeOwnMotors",
];

/** Padrões usados se o AppConfig ainda não existir (iguais aos defaults do schema). */
export const PADRAO_FREE = {
  maxMotors: 3,
  canRegisterMotors: true,
  canEditMotors: true,
  canViewMotors: true,
  canGeneratePDF: false,
  canGenerateOrcamento: false,
  canGenerateLaudo: false,
  canGenerateRecibo: false,
  canGenerateGarantia: false,
  canAccessEsquemas: true,
  canOnlySeeOwnMotors: true,
};
export const PADRAO_PAGO = {
  maxMotors: "unlimited",
  canRegisterMotors: true,
  canEditMotors: true,
  canViewMotors: true,
  canGeneratePDF: true,
  canGenerateOrcamento: true,
  canGenerateLaudo: true,
  canGenerateRecibo: true,
  canGenerateGarantia: true,
  canAccessEsquemas: true,
  canOnlySeeOwnMotors: false,
};

/** Converte o subdocumento do tier em objeto simples com padrões. */
export function normalizarTier(tier, padrao) {
  const base = tier && typeof tier.toObject === "function" ? tier.toObject() : tier || {};
  const out = { ...padrao };
  for (const k of Object.keys(padrao)) if (base[k] !== undefined && base[k] !== null) out[k] = base[k];
  return out;
}
