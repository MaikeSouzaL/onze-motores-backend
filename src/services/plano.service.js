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
import UsoDiario from "../models/UsoDiario.js";
import RecompensaAnuncio from "../models/RecompensaAnuncio.js";
import { calcularEstadoPlano, normalizarTier, PADRAO_FREE, PADRAO_PAGO } from "../utils/planoUtils.js";
import { CHAVES_RECURSO, RECURSOS, diaDeHoje, modosDoPlanoGratis } from "../constants/recursos.js";
import { calcularLiberacoes, configPremiado, semVerificacaoPermitida } from "./anuncioPremiado.service.js";
import { produtosDoConfig } from "./googlePlay.service.js";
import { cobrancaParaOApp, formaDoPagamento } from "./stripeCobranca.service.js";

const DIA_MS = 24 * 60 * 60 * 1000;

/**
 * Anúncios (AdMob) como o app lê: intervalo da tela cheia 0 (desligada) ou 3 a 120 minutos, e a tela cheia a cada
 * N usos de função (padrão 5, pedido do dono em 06/12/2026; 0 = o app novo vai pelo tempo). O app antigo só lê os minutos.
 */
function blocoAnuncios(cfg) {
  const a = cfg?.ads || {};
  const min = Number(a.interstitialEveryMinutes);
  const usos = a.interstitialEveryUses === undefined || a.interstitialEveryUses === null ? 5 : Number(a.interstitialEveryUses);
  return {
    ativo: a.enabled === true,
    banner: a.banner !== false,
    intersticialMinutos: Number.isFinite(min) && min >= 3 ? Math.min(Math.floor(min), 120) : 0,
    intersticialUsos: Number.isFinite(usos) && usos >= 2 ? Math.min(Math.floor(usos), 50) : 0,
    bannerId: typeof a.bannerUnitId === "string" && a.bannerUnitId.trim() ? a.bannerUnitId.trim() : null,
    intersticialId: typeof a.interstitialUnitId === "string" && a.interstitialUnitId.trim() ? a.interstitialUnitId.trim() : null,
    // Bloco do anúncio premiado (assistir para liberar 1 uso). Quem pode assistir vem em /me (recompensa).
    premiadoId: configPremiado(cfg).unitId,
  };
}

/** Bloco "app" (público): manutenção / atualização forçada, produtos da Google Play e anúncios. */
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
    assinaturaPlay: (({ mensal, anual }) => ({ mensal, anual }))(produtosDoConfig(cfg)),
    // Por onde o app cobra (escolha do admin): "google_play" ou "stripe"; pix só vale no Stripe; cartão dentro do app
    // quando há a chave publicável (vai junto, é pública por natureza).
    cobranca: cobrancaParaOApp(cfg),
    anuncios: blocoAnuncios(cfg),
  };
}

/**
 * Esta conta pode ver anúncio? Só quem não paga: nem assinatura, nem teste, nem admin, nem funcionário de uma
 * conta paga. Vale para a faixa e a tela cheia (com os anúncios ligados) e para o anúncio premiado.
 */
async function contaPodeVerAnuncio({ admin, usaPago, user, uid, agora }) {
  if (admin || usaPago) return false;
  if (user?.email) {
    const vinculos = await Funcionario.find({ email: user.email, ativo: true, uid: { $ne: uid } }).select("uid").lean();
    if (vinculos.length) {
      const donos = await Subscription.find({ uid: { $in: vinculos.map((f) => f.uid) } }).lean();
      if (donos.some((s) => { const e = calcularEstadoPlano(s, agora); return e.isPremium || e.isTrial; })) return false;
    }
  }
  return true;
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

/** Campo antigo do freeTier -> permissão do /me que ele liga (para a função paga liberada por anúncio). */
const PERMISSAO_DO_LEGADO = {
  canRegisterMotors: "cadastrarMotores",
  canEditMotors: "editarMotores",
  canAccessEsquemas: "esquemas",
  canGeneratePDF: "gerarPdf",
  canGenerateOrcamento: "orcamento",
  canGenerateLaudo: "laudo",
  canGenerateRecibo: "recibo",
  canGenerateGarantia: "garantia",
};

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
      // Como foi pago (servidor novo): "google_play", "cartao", "pix" (não renova sozinho) ou "outro".
      pagoCom: formaDoPagamento(sub),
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

  // Funções do plano gratuito (livre, pago ou por dia). Quem paga, testa ou é admin usa tudo.
  const modosGratis = modosDoPlanoGratis(tierFree, cfg?.freeFeatures);
  // Excluir tem escolha própria desde a lista completa (sem escolha, segue "editar", como antes).
  if (!admin && !usaPago) permissoes.excluirMotores = modosGratis.excluirMotores.modo !== "pago";
  let recursos;
  if (usaPago) {
    recursos = Object.fromEntries(CHAVES_RECURSO.map((k) => [k, { modo: "livre" }]));
  } else {
    const comLimite = CHAVES_RECURSO.filter((k) => modosGratis[k].modo === "limite");
    const usos = comLimite.length
      ? await UsoDiario.find({ uid, dia: diaDeHoje(agora), recurso: { $in: comLimite } }).select("recurso total").lean()
      : [];
    const usado = Object.fromEntries(usos.map((u) => [u.recurso, u.total]));
    recursos = Object.fromEntries(
      CHAVES_RECURSO.map((k) => [k, modosGratis[k].modo === "limite" ? { ...modosGratis[k], usadosHoje: usado[k] ?? 0 } : { ...modosGratis[k] }])
    );
  }
  // Anúncio premiado: usos ganhos hoje assistindo anúncios viram acessos a mais da função (a paga vira
  // "por dia" com esses acessos), até a pessoa gastar. O que foi ganho vale o dia todo.
  const podeVerAnuncio = await contaPodeVerAnuncio({ admin, usaPago, user, uid, agora });
  const premiado = configPremiado(cfg);
  const recompensa = { disponivel: false, porLiberacao: premiado.porLiberacao, maxPorDia: premiado.maxPorDia, liberadasHoje: 0, progresso: {} };
  if (!usaPago) {
    const eventos = await RecompensaAnuncio.find({ uid, dia: diaDeHoje(agora) }).select("recurso em").lean();
    if (eventos.length) {
      const permitido = (k) => !!modosGratis[k] && modosGratis[k].modo !== "livre" && (modosGratis[k].modo !== "pago" || premiado.funcoesPagas);
      const { creditos, progresso, liberadas } = calcularLiberacoes(eventos, premiado, permitido);
      recompensa.liberadasHoje = liberadas;
      recompensa.progresso = progresso;
      const pagasLiberadas = Object.keys(creditos).filter((k) => recursos[k].modo === "pago");
      const usosPagas = pagasLiberadas.length
        ? await UsoDiario.find({ uid, dia: diaDeHoje(agora), recurso: { $in: pagasLiberadas } }).select("recurso total").lean()
        : [];
      const usadoPaga = Object.fromEntries(usosPagas.map((u) => [u.recurso, u.total]));
      for (const [k, c] of Object.entries(creditos)) {
        const r = recursos[k];
        if (r.modo === "limite") recursos[k] = { ...r, porDia: r.porDia + c, porAnuncio: c };
        else if (r.modo === "pago") {
          recursos[k] = { modo: "limite", porDia: c, usadosHoje: usadoPaga[k] ?? 0, porAnuncio: c };
          // A permissão antiga que acompanha a função também abre (PDF, orçamento...), como no "por dia".
          const p = PERMISSAO_DO_LEGADO[RECURSOS[k].legado];
          if (p) permissoes[p] = true;
          if (k === "excluirMotores") permissoes.excluirMotores = true;
        }
      }
    }
    recompensa.disponivel =
      premiado.ativo && podeVerAnuncio && recompensa.liberadasHoje < premiado.maxPorDia && (!!premiado.unitId || semVerificacaoPermitida());
    recompensa.funcoesPagas = premiado.funcoesPagas;
  }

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

  const mostrarAnuncios = cfg?.ads?.enabled === true && podeVerAnuncio;

  return {
    admin,
    papel,
    user,
    usaPago,
    mostrarAnuncios,
    recompensa,
    recursos,
    // Só para o admin: como está o plano gratuito, para a tela de funções pagas.
    recursosPlanoGratis: admin ? modosGratis : undefined,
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
  const { usuario, plano, permissoes, limites, app, recursos, recursosPlanoGratis, mostrarAnuncios, recompensa } = ctx;
  // mostrarAnuncios fica dentro de "plano" para não mudar as chaves de topo que o app já conhece.
  return {
    usuario,
    plano: { ...plano, mostrarAnuncios: mostrarAnuncios === true },
    permissoes,
    limites,
    recursos,
    recompensa,
    app,
    ...(recursosPlanoGratis ? { recursosPlanoGratis } : {}),
  };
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

/**
 * 403 RECURSO_PAGO quando a função é paga (sem acessos por dia) para quem não paga. Retorna true se respondeu.
 * As funções com acessos por dia são contadas em POST /v2/uso, antes de usar.
 */
export function negarRecursoPago(res, ctx, chave) {
  if (ctx.admin || ctx.usaPago || ctx.recursos?.[chave]?.modo !== "pago") return false;
  res.status(403).json({ success: false, codigo: "RECURSO_PAGO", recurso: chave, message: "Esta função faz parte do plano pago." });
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
