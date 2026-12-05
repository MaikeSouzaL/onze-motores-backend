/**
 * Assinatura pela Google Play Billing.
 *
 * O app compra pela Play (expo-iap) e manda só o purchaseToken. O servidor NUNCA confia no app: consulta o
 * Google (Android Publisher, subscriptionsv2), confere de quem é a compra, grava a assinatura e reconhece
 * (acknowledge) a compra, senão o Google estorna em 3 dias.
 *
 * Variáveis de ambiente:
 *   GOOGLE_PLAY_SERVICE_ACCOUNT_FILE  caminho do JSON da conta de serviço (acesso à Play Console)
 *   GOOGLE_PLAY_PACKAGE               pacote do app (padrão com.onzemotores.orcamento)
 *   GOOGLE_PLAY_RTDN_TOKEN            segredo da URL do aviso em tempo real (rota /api/google-play/rtdn)
 *
 * Nos testes o cliente do Google é trocado por um falso via definirClientePlay().
 */

import crypto from "node:crypto";
import { google } from "googleapis";
import Subscription from "../models/Subscription.js";
import AppConfig from "../models/AppConfig.js";
import PaymentReceipt from "../models/PaymentReceipt.js";

export const PRODUTO_MENSAL_PADRAO = "onze_motores_mensal";
export const PRODUTO_ANUAL_PADRAO = "onze_motores_anual";

const ESCOPO = "https://www.googleapis.com/auth/androidpublisher";
const HORA_MS = 60 * 60 * 1000;

/** Erro com status HTTP e código estável, para as rotas responderem direto. */
export class ErroLoja extends Error {
  constructor(status, codigo, message) {
    super(message);
    this.name = "ErroLoja";
    this.status = status;
    this.codigo = codigo;
  }
}

export function pacotePlay() {
  return (process.env.GOOGLE_PLAY_PACKAGE || "com.onzemotores.orcamento").trim();
}

/** Identificador que o app manda ao Google na compra (obfuscatedAccountIdAndroid): sha256 do uid, em hex. */
export function hashDoUid(uid) {
  return crypto.createHash("sha256").update(String(uid)).digest("hex");
}

// ---------------------------------------------------------------- cliente do Google

function criarClienteReal() {
  const arquivo = (process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_FILE || "").trim();
  const auth = new google.auth.GoogleAuth({ keyFile: arquivo, scopes: [ESCOPO] });
  const api = google.androidpublisher({ version: "v3", auth });
  return {
    async consultarAssinatura(token) {
      const r = await api.purchases.subscriptionsv2.get({ packageName: pacotePlay(), token });
      return r.data;
    },
    async reconhecer(productId, token) {
      await api.purchases.subscriptions.acknowledge({
        packageName: pacotePlay(),
        subscriptionId: productId,
        token,
        requestBody: {},
      });
    },
  };
}

let clienteInjetado = null;
let clienteReal = null;

/** Injeta um cliente falso ({ consultarAssinatura(token), reconhecer(productId, token) }). Sem argumento restaura o real. */
export function definirClientePlay(c) {
  clienteInjetado = c || null;
  clienteReal = null;
}

/** Há credencial do Google Play configurada (ou cliente injetado)? */
export function playConfigurado() {
  return !!clienteInjetado || !!(process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_FILE || "").trim();
}

function obterCliente() {
  if (clienteInjetado) return clienteInjetado;
  if (!playConfigurado()) {
    throw new ErroLoja(503, "GOOGLE_PLAY_NAO_CONFIGURADO", "A assinatura pela Google Play ainda não está configurada no servidor.");
  }
  if (!clienteReal) {
    try {
      clienteReal = criarClienteReal();
    } catch (e) {
      console.error("[GOOGLE_PLAY] credencial inválida:", e.message);
      throw new ErroLoja(503, "GOOGLE_PLAY_NAO_CONFIGURADO", "A credencial da Google Play no servidor é inválida.");
    }
  }
  return clienteReal;
}

/** Converte falha do Google em ErroLoja (compra inexistente = 400; o resto = 502). */
function traduzirFalhaGoogle(e) {
  if (e instanceof ErroLoja) return e;
  const status = Number(e?.response?.status || e?.status || e?.code) || 0;
  if ([400, 404, 410].includes(status)) {
    return new ErroLoja(400, "COMPRA_INVALIDA", "O Google Play não reconheceu esta compra.");
  }
  console.error("[GOOGLE_PLAY] falha ao falar com o Google:", e?.message || e);
  return new ErroLoja(502, "GOOGLE_PLAY_FALHA", "Não foi possível confirmar a compra com o Google Play agora. Tente de novo.");
}

// ---------------------------------------------------------------- mapeamentos

/** Produtos configurados pelo admin (com os padrões quando o documento antigo não tem o bloco). */
export function produtosDoConfig(cfg) {
  return {
    mensal: cfg?.googlePlay?.monthlyProductId || PRODUTO_MENSAL_PADRAO,
    anual: cfg?.googlePlay?.annualProductId || PRODUTO_ANUAL_PADRAO,
  };
}

function planoDoProduto(productId, cfg) {
  const p = produtosDoConfig(cfg);
  if (productId === p.mensal) return "monthly";
  if (productId === p.anual) return "annual";
  return null;
}

const nomeEstado = (s) => String(s || "").replace(/^SUBSCRIPTION_STATE_/, "");

/**
 * Estado do Google -> status do nosso Subscription.
 * Retorna null para PENDING (compra ainda não paga: não ativa nada).
 */
export function mapearEstado(subscriptionState, expiry, agora = new Date()) {
  const futuro = !!expiry && expiry > agora;
  switch (nomeEstado(subscriptionState)) {
    case "ACTIVE":
    case "IN_GRACE_PERIOD":
      return futuro ? "active" : "expired";
    case "CANCELED":
      return futuro ? "canceled" : "expired";
    case "ON_HOLD":
    case "PAUSED":
      return "past_due";
    case "EXPIRED":
    case "PENDING_PURCHASE_CANCELED":
      return "expired";
    case "PENDING":
      return null;
    default:
      return undefined; // estado desconhecido
  }
}

function formatarReais(valor) {
  return `R$ ${Number(valor).toFixed(2).replace(".", ",")}`;
}

// ---------------------------------------------------------------- sincronização

async function gravarRecibo({ sub, orderId, plano, cfg, dados, agora }) {
  if (!orderId) return false;
  const preco = Number(plano === "annual" ? cfg?.pricing?.annual : cfg?.pricing?.monthly) || 0;
  const renovacao = /\.\.\d+$/.test(orderId); // GPA.xxxx = 1ª cobrança; GPA.xxxx..N = renovações
  const inicio = dados.startTime ? new Date(dados.startTime) : null;
  const r = await PaymentReceipt.updateOne(
    { googlePlayOrderId: orderId },
    {
      $setOnInsert: {
        uid: sub.uid,
        planType: plano,
        planName: plano === "annual" ? "Plano Anual" : "Plano Mensal",
        amount: Math.round(preco * 100),
        amountFormatted: formatarReais(preco),
        provider: "google_play",
        googlePlayOrderId: orderId,
        paymentDate: !renovacao && inicio && !isNaN(inicio) ? inicio : agora,
        receiptNumber: `GP-${orderId}`,
      },
    },
    { upsert: true }
  );
  return r.upsertedCount > 0;
}

/**
 * Consulta o Google e grava a assinatura. Veja as regras no cabeçalho do arquivo.
 *   uid          só quando vem do app (token de login); no aviso do Google (RTDN) fica vazio
 *   productId    dica do app; vale o que o Google devolver
 *   purchaseToken
 * Retorna { subscription, estado, pendente, desconhecido }.
 * Erros: ErroLoja 400 (compra/produto inválido), 403 (compra de outra conta), 409 (token de outra conta),
 * 502 (falha do Google), 503 (Google não configurado).
 */
export async function sincronizarCompraPlay({ uid, productId, purchaseToken, agora = new Date() }) {
  if (typeof purchaseToken !== "string" || !purchaseToken) {
    throw new ErroLoja(400, "ENTRADA_INVALIDA", "purchaseToken obrigatório.");
  }
  const cliente = obterCliente();

  let dados;
  try {
    dados = await cliente.consultarAssinatura(purchaseToken);
  } catch (e) {
    throw traduzirFalhaGoogle(e);
  }
  if (!dados || typeof dados !== "object") throw new ErroLoja(502, "GOOGLE_PLAY_FALHA", "Resposta inesperada do Google Play.");

  const cfg = await AppConfig.findOne({ key: "settings" }).lean();

  // Dono da compra: pelo token salvo ou, se for troca/upgrade, pelo token antigo (linkedPurchaseToken).
  let sub = await Subscription.findOne({ "googlePlay.purchaseToken": purchaseToken });
  const tokenAntigo = typeof dados.linkedPurchaseToken === "string" && dados.linkedPurchaseToken ? dados.linkedPurchaseToken : null;
  if (!sub && tokenAntigo) sub = await Subscription.findOne({ "googlePlay.purchaseToken": tokenAntigo });

  if (uid && sub && sub.uid !== uid) {
    throw new ErroLoja(409, "COMPRA_DE_OUTRA_CONTA", "Esta compra já está ligada a outra conta.");
  }
  if (uid) {
    const obf = dados.externalAccountIdentifiers?.obfuscatedExternalAccountId;
    if (!obf || obf !== hashDoUid(uid)) {
      throw new ErroLoja(403, "COMPRA_NAO_PERTENCE_A_CONTA", "Esta compra foi feita em outra conta do aplicativo.");
    }
  }
  const dono = uid || sub?.uid;
  if (!dono) {
    console.log("WARN", { servico: "googlePlay", motivo: "token desconhecido (sem conta ligada)", timestamp: agora.toISOString() });
    return { subscription: null, desconhecido: true };
  }

  const itens = Array.isArray(dados.lineItems) ? dados.lineItems : [];
  const item = itens.find((i) => planoDoProduto(i?.productId, cfg)) || itens[0];
  const productGoogle = item?.productId || productId;
  const plano = planoDoProduto(productGoogle, cfg);
  if (!plano && nomeEstado(dados.subscriptionState) !== "PENDING") throw new ErroLoja(400, "PRODUTO_DESCONHECIDO", "Produto de assinatura desconhecido.");

  // Compra ainda sem pagamento confirmado (Pix/boleto): NÃO ativa, mas guarda token -> uid. Quando o aviso
  // (RTDN) chegar com a compra paga, o servidor acha a conta pelo token e ativa.
  if (nomeEstado(dados.subscriptionState) === "PENDING") {
    const atual = sub || (await Subscription.findOne({ uid: dono })) || new Subscription({ uid: dono, status: "free" });
    atual.googlePlay = {
      ...(atual.googlePlay?.toObject?.() ?? atual.googlePlay ?? {}),
      purchaseToken,
      productId: productGoogle,
      state: String(dados.subscriptionState),
      ultimaConferencia: agora,
    };
    try {
      await atual.save();
    } catch (e) {
      if (e?.code === 11000) throw new ErroLoja(409, "COMPRA_DE_OUTRA_CONTA", "Esta compra já está ligada a outra conta.");
      throw e;
    }
    return { subscription: atual, estado: "PENDING", pendente: true };
  }

  const expiry = item?.expiryTime ? new Date(item.expiryTime) : null;
  if (!expiry || isNaN(expiry)) throw new ErroLoja(502, "GOOGLE_PLAY_FALHA", "O Google Play não informou a validade da assinatura.");

  const status = mapearEstado(dados.subscriptionState, expiry, agora);
  if (status === undefined) {
    console.error("[GOOGLE_PLAY] estado desconhecido:", dados.subscriptionState);
    throw new ErroLoja(502, "GOOGLE_PLAY_FALHA", "Estado de assinatura desconhecido no Google Play.");
  }

  if (!sub) sub = (await Subscription.findOne({ uid: dono })) || new Subscription({ uid: dono, status: "free" });

  const reconhecida = nomeAck(dados.acknowledgementState) === "ACKNOWLEDGED";
  sub.status = status;
  sub.plan = plano;
  sub.provider = "google_play";
  sub.endDate = expiry;
  if (dados.startTime && !isNaN(new Date(dados.startTime))) sub.startDate = new Date(dados.startTime);
  else if (!sub.startDate) sub.startDate = agora;
  if (status !== "expired") {
    // Quem paga deixa de ser "trial": o teste não pode somar com a assinatura.
    sub.trial = { ...(sub.trial?.toObject?.() ?? sub.trial ?? {}), isTrial: false, trialUsed: true };
  }
  sub.googlePlay = {
    purchaseToken,
    linkedPurchaseToken: tokenAntigo || sub.googlePlay?.linkedPurchaseToken || undefined,
    productId: productGoogle,
    latestOrderId: dados.latestOrderId || sub.googlePlay?.latestOrderId,
    autoRenewing: item?.autoRenewingPlan ? item.autoRenewingPlan.autoRenewEnabled !== false : false,
    state: String(dados.subscriptionState || ""),
    acknowledged: reconhecida,
    ultimaConferencia: agora,
  };

  try {
    await sub.save();
  } catch (e) {
    if (e?.code === 11000) {
      // Corrida: o aviso do Google e o app gravaram ao mesmo tempo. Quem chegou depois relê e refaz.
      const outro = await Subscription.findOne({ "googlePlay.purchaseToken": purchaseToken }).lean();
      if (outro && outro.uid !== dono) throw new ErroLoja(409, "COMPRA_DE_OUTRA_CONTA", "Esta compra já está ligada a outra conta.");
      return sincronizarCompraPlay({ uid, productId, purchaseToken, agora });
    }
    throw e;
  }

  // Recibo (um por pedido), só quando há pagamento efetivo.
  if (["ACTIVE", "CANCELED"].includes(nomeEstado(dados.subscriptionState)) && status !== "expired") {
    await gravarRecibo({ sub, orderId: dados.latestOrderId, plano, cfg, dados, agora });
  }

  // Sem reconhecer em 3 dias o Google estorna. Só reconhece compra viva.
  if (!reconhecida && status !== "expired") {
    try {
      await cliente.reconhecer(productGoogle, purchaseToken);
      sub.googlePlay.acknowledged = true;
      await sub.save();
    } catch (e) {
      console.error("[GOOGLE_PLAY] falha ao reconhecer a compra:", e?.message || e);
      throw new ErroLoja(502, "GOOGLE_PLAY_FALHA", "A compra foi confirmada, mas não foi possível reconhecê-la no Google Play. Tente de novo.");
    }
  }

  return { subscription: sub, estado: nomeEstado(dados.subscriptionState), pendente: false };
}

function nomeAck(s) {
  return String(s || "").replace(/^ACKNOWLEDGEMENT_STATE_/, "");
}

// ---------------------------------------------------------------- reconferência periódica

/**
 * Reconsulta as assinaturas da Play que vencem em até 24 h (cobre aviso perdido e renovação).
 * Retorna { conferidas, falhas }.
 */
export async function reconferirAssinaturasPlay(agora = new Date()) {
  const limite = new Date(agora.getTime() + 24 * HORA_MS);
  const lista = await Subscription.find({
    provider: "google_play",
    "googlePlay.purchaseToken": { $exists: true },
    status: { $in: ["active", "canceled", "past_due"] },
    endDate: { $lt: limite },
  })
    .select("uid googlePlay.purchaseToken")
    .lean();
  let conferidas = 0;
  let falhas = 0;
  for (const s of lista) {
    try {
      await sincronizarCompraPlay({ purchaseToken: s.googlePlay.purchaseToken, agora });
      conferidas += 1;
    } catch (e) {
      falhas += 1;
      console.error(`[GOOGLE_PLAY] reconferência falhou (${s.uid}):`, e?.message || e);
    }
  }
  return { conferidas, falhas };
}

let tarefa = null;

/** Agenda a reconferência a cada 6 h. Só chamar do server.js (nunca nos testes). */
export async function iniciarReconferenciaPlay() {
  if (tarefa) return;
  if (!playConfigurado()) {
    console.log("⏸️ Reconferência da Google Play desligada (GOOGLE_PLAY_SERVICE_ACCOUNT_FILE não definido)");
    return;
  }
  const { default: cron } = await import("node-cron");
  tarefa = cron.schedule("0 */6 * * *", async () => {
    try {
      const r = await reconferirAssinaturasPlay();
      console.log(`[GOOGLE_PLAY] reconferência: ${r.conferidas} conferida(s), ${r.falhas} falha(s)`);
    } catch (e) {
      console.error("[GOOGLE_PLAY] erro na reconferência:", e?.message || e);
    }
  });
  console.log("✅ Reconferência da Google Play agendada (a cada 6 h)");
}
