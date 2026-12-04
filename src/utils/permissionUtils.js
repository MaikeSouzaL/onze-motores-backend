import User from "../models/User.js";
import Subscription from "../models/Subscription.js";
import AppConfig from "../models/AppConfig.js";
import { calcularEstadoPlano } from "./planoUtils.js";

/**
 * Verifica as permissões do usuário baseado no plano e configurações
 * @param {string} uid - UID do usuário (já autenticado/validado pelo chamador)
 * @returns {Promise<{
 *   isAdmin: boolean,
 *   isPremium: boolean,
 *   isTrial: boolean,
 *   plan: 'admin' | 'premium' | 'trial' | 'free',
 *   config: Object
 * }>}
 */
export const getUserPermissions = async (uid) => {
  const uidStr = typeof uid === "string" ? uid : "";
  const user = uidStr ? await User.findOne({ uid: uidStr }) : null;
  const isAdmin = !!user && user.role === "admin";

  if (isAdmin) {
    return {
      isAdmin: true,
      isPremium: true,
      isTrial: false,
      plan: "admin",
      config: null, // Admin tem acesso total
    };
  }

  const subscription = uidStr ? await Subscription.findOne({ uid: uidStr }) : null;
  // F-16: "active" vencido e trial vencido deixam de valer (sem depender de cron)
  const { isPremium, isTrial, plano } = calcularEstadoPlano(subscription);

  const appConfig = await AppConfig.findOne({ key: "settings" });
  const tierConfig =
    isPremium || isTrial ? appConfig?.paidTier : appConfig?.freeTier;

  return {
    isAdmin: false,
    isPremium,
    isTrial,
    plan: plano,
    config: tierConfig,
  };
};
