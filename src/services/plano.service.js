/**
 * Contexto de plano/permissões/limites calculado NO SERVIDOR (D-069).
 * Espelha permissionService.ts / useUserPermissions.ts do app, com as correções de F-16
 * (assinatura vencida e trial vencido deixam de valer sozinhos).
 */

import User from "../models/User.js";
import Subscription from "../models/Subscription.js";
import AppConfig from "../models/AppConfig.js";
import Motor from "../models/Motor.js";
import Funcionario from "../models/Funcionario.js";
import { calcularEstadoPlano, normalizarTier, PADRAO_FREE, PADRAO_PAGO } from "../utils/planoUtils.js";

const DIA_MS = 24 * 60 * 60 * 1000;

/** Bloco "app" (público): manutenção / atualização forçada. */
export async function obterBlocoApp() {
  const cfg = await AppConfig.findOne({ key: "settings" }).lean();
  const g = cfg?.general || {};
  return {
    manutencao: g.maintenanceMode === true,
    // Frase que o admin escreveu para a tela de manutenção; null = o app usa a padrão.
    mensagemManutencao: typeof g.maintenanceMessage === "string" && g.maintenanceMessage.trim() ? g.maintenanceMessage.trim() : null,
    versaoMinima: g.minVersion || "1.0.0",
    forcarAtualizacao: g.forceUpdate === true,
    bloquearMotoresGratis: g.blockMotorsForFree === true,
  };
}

function mapearPermissoes(tier, admin) {
  const t = tier;
  return {
    verMotores: t.canViewMotors !== false,
    cadastrarMotores: t.canRegisterMotors !== false,
    editarMotores: t.canEditMotors !== false,
    // "excluir" acompanha "editar" (não existe flag própria)
    excluirMotores: t.canEditMotors !== false,
    gerarPdf: t.canGeneratePDF === true,
    orcamento: t.canGenerateOrcamento === true,
    laudo: t.canGenerateLaudo === true,
    recibo: t.canGenerateRecibo === true,
    garantia: t.canGenerateGarantia === true,
    esquemas: t.canAccessEsquemas !== false,
    soMeusMotores: t.canOnlySeeOwnMotors !== false,
    admin,
  };
}

const TODAS_LIBERADAS = {
  verMotores: true,
  cadastrarMotores: true,
  editarMotores: true,
  excluirMotores: true,
  gerarPdf: true,
  orcamento: true,
  laudo: true,
  recibo: true,
  garantia: true,
  esquemas: true,
  soMeusMotores: false,
  admin: true,
};

function descreverPlano({ admin, sub, estado, agora }) {
  const fimSub = sub?.endDate ? new Date(sub.endDate) : null;
  const fimTeste = sub?.trial?.trialEndDate ? new Date(sub.trial.trialEndDate) : null;
  const planoPago = sub?.plan === "annual" ? "anual" : sub?.plan === "monthly" ? "mensal" : null;

  if (admin) {
    return { tipo: planoPago || "anual", situacao: "ativo", pago: true, diasRestantesTeste: 0, venceEm: fimSub ? fimSub.toISOString() : null };
  }
  if (estado.isPremium) {
    return {
      tipo: planoPago || "mensal",
      situacao: sub.status === "canceled" ? "cancelado" : "ativo",
      pago: true,
      diasRestantesTeste: 0,
      venceEm: fimSub ? fimSub.toISOString() : null,
    };
  }
  if (estado.isTrial) {
    return {
      tipo: "teste",
      situacao: "teste",
      pago: false,
      diasRestantesTeste: Math.max(0, Math.ceil((fimTeste - agora) / DIA_MS)),
      venceEm: fimTeste.toISOString(),
    };
  }
  let situacao = "gratis";
  if (sub) {
    if (sub.status === "past_due") situacao = "pagamento-pendente";
    else if (sub.status === "canceled") situacao = "cancelado";
    else if (sub.status === "expired" || sub.status === "active" || sub.trial?.trialUsed) situacao = "vencido";
  }
  return { tipo: "gratis", situacao, pago: false, diasRestantesTeste: 0, venceEm: fimSub ? fimSub.toISOString() : null };
}

/**
 * Contexto completo do usuário autenticado. `usuarioDoc` é o documento User (se existir).
 */
export async function obterContexto(uid, usuarioDoc = null, agora = new Date()) {
  const user = usuarioDoc || (await User.findOne({ uid }).lean());
  const admin = user?.role === "admin";
  const sub = await Subscription.findOne({ uid }).lean();
  const cfg = await AppConfig.findOne({ key: "settings" }).lean();
  const estado = calcularEstadoPlano(sub, agora);

  const tierFree = normalizarTier(cfg?.freeTier, PADRAO_FREE);
  const tierPago = normalizarTier(cfg?.paidTier, PADRAO_PAGO);
  const usaPago = admin || estado.isPremium || estado.isTrial;
  const tier = usaPago ? tierPago : tierFree;

  const permissoes = admin ? { ...TODAS_LIBERADAS } : mapearPermissoes(tier, false);
  const usados = await Motor.countDocuments({ uid });
  const maxBruto = admin ? "unlimited" : tier.maxMotors;
  const maximo = maxBruto === "unlimited" || maxBruto === null || maxBruto === undefined ? null : Number(maxBruto);
  const podeAdicionar = permissoes.cadastrarMotores && (maximo === null || usados < maximo);

  // papel: admin | funcionario | dono
  let papel = "dono";
  if (admin) papel = "admin";
  else if (user?.email) {
    const func = await Funcionario.exists({ email: user.email, ativo: true, uid: { $ne: uid } });
    if (func) papel = "funcionario";
  }

  return {
    admin,
    papel,
    user,
    usuario: {
      uid,
      email: user?.email ?? null,
      nome: user?.name ?? null,
      foto: user?.photoUrl ?? null,
      papel,
    },
    plano: descreverPlano({ admin, sub, estado, agora }),
    permissoes,
    limites: { motores: { maximo, usados, podeAdicionar } },
    app: await obterBlocoApp(),
  };
}

/** Resposta pública de GET /v2/me (sem campos internos). */
export function paraRespostaMe(ctx) {
  const { usuario, plano, permissoes, limites, app } = ctx;
  return { usuario, plano, permissoes, limites, app };
}

/**
 * Resposta 403 padronizada. Retorna true se respondeu.
 *   permissao: chave de `permissoes` (ex.: "gerarPdf")
 */
export function negarSemPermissao(res, ctx, chave) {
  if (ctx.admin || ctx.permissoes[chave] === true) return false;
  res.status(403).json({
    success: false,
    codigo: "PLANO_SEM_PERMISSAO",
    permissao: chave,
    message: "Seu plano não inclui este recurso.",
  });
  return true;
}

/** 403 LIMITE_MOTORES quando não pode adicionar. Retorna true se respondeu. */
export function negarLimiteMotores(res, ctx) {
  if (ctx.admin || ctx.limites.motores.podeAdicionar) return false;
  res.status(403).json({
    success: false,
    codigo: "LIMITE_MOTORES",
    maximo: ctx.limites.motores.maximo,
    message: "Limite de motores do plano atingido.",
  });
  return true;
}
