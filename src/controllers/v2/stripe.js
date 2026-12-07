/**
 * Assinatura pelo Stripe no app 2.0 (cartão e Pix). Regras em services/stripeCobranca.service.js.
 *   POST /api/v2/assinatura/stripe/cartao      (login) { plano } -> { id, assinaturaId, etapa, clientSecret, chavePublica, valor, primeiraCobrancaEm }
 *   POST /api/v2/assinatura/stripe/pix         (login) { plano, cpf? } -> { id, copiaECola, qrCodeUrl, expiraEm, valor }
 *   POST /api/v2/assinatura/stripe/conferir    (login) { id } ou { sessionId } -> { ativo, pendente, forma, expirado?, ateQuando? }
 *   POST /api/v2/assinatura/stripe/pagamento   (login, apps antigos) { plano, forma } -> { sessionId, url } (página do Stripe)
 *   GET  /api/v2/admin/stripe                  (admin) situação do Stripe no servidor e da conta (nunca mostra a chave)
 *   POST /api/v2/admin/stripe/aviso            (admin) põe os eventos desta versão no aviso de pagamentos que já existe
 *   POST /api/v2/assinatura/cancelar           (login) { motivo?, detalhe? } -> { ate, jaCancelada } (vale até o fim do que pagou)
 *   POST /api/v2/admin/painel/usuarios/:uid/devolver (admin) { reciboId } -> { valor, status, cartaoAindaAtivo } (volta ao gratuito agora)
 * As chaves ficam só no .env do servidor (scripts/ligar-stripe.sh): nenhuma rota recebe nem devolve chave.
 */
import AppConfig from "../../models/AppConfig.js";
import {
  ENDERECO_PUBLICO_PADRAO,
  EVENTOS_AVISO,
  atualizarEventosDoAviso,
  chavePublicaStripe,
  lerAvisoStripe,
  lerContaStripe,
  modoStripe,
  origemDaChaveStripe,
  segredosDosAvisos,
  stripeConfigurado,
} from "../../config/stripe.js";
import {
  cancelarAssinaturaDoUsuario,
  cobrancaDoConfig,
  conferirPagamentoStripe,
  criarCartaoStripe,
  criarPagamentoStripe,
  criarPixStripe,
  devolverPagamento,
  ErroCobranca,
} from "../../services/stripeCobranca.service.js";

export { EVENTOS_AVISO };

const erro = (res, status, codigo, message) => res.status(status).json({ success: false, codigo, message });

/**
 * Endereço público do servidor, para o Stripe devolver a pessoa e mandar os avisos. PUBLIC_URL manda; sem ela, o
 * endereço do pedido, sempre https fora da máquina local (atrás do nginx o pedido chega em http).
 */
export function urlPublica(req) {
  const fixa = String(process.env.PUBLIC_URL || "").trim().replace(/\/+$/, "");
  if (fixa) return fixa;
  const host = req.get("host") || "";
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
  return `${local ? req.protocol : "https"}://${host}`;
}

/**
 * Endereços em que o aviso de pagamentos deste servidor pode estar no Stripe. O mesmo servidor atende pelo api. e pelo
 * www. (painel), e o scripts/ligar-stripe.sh cria o aviso no ENDERECO_PUBLICO_PADRAO: o painel aberto pelo www não pode
 * dizer que o aviso falta só porque ele está no api. O primeiro é onde o script cria o aviso.
 */
function enderecosDoAviso(req) {
  const doPedido = urlPublica(req);
  const doScript = String(process.env.PUBLIC_URL || "").trim() ? doPedido : ENDERECO_PUBLICO_PADRAO;
  return [...new Set([doScript, doPedido])].map((u) => `${u}/api/stripe/webhook`);
}

function responderErro(res, e) {
  if (e instanceof ErroCobranca) return erro(res, e.status, e.codigo, e.message);
  throw e;
}

/** POST /api/v2/assinatura/stripe/pagamento */
export async function criarPagamento(req, res) {
  const { plano, forma } = req.body || {};
  try {
    const r = await criarPagamentoStripe({ uid: req.user.uid, email: req.user.email, plano, forma, base: urlPublica(req) });
    return res.status(200).json({ success: true, data: r });
  } catch (e) {
    return responderErro(res, e);
  }
}

/** POST /api/v2/assinatura/stripe/cartao: assinatura no cartão dentro do app. */
export async function criarCartao(req, res) {
  try {
    const r = await criarCartaoStripe({ uid: req.user.uid, email: req.user.email, nome: req.user.nome, plano: req.body?.plano });
    return res.status(200).json({ success: true, data: r });
  } catch (e) {
    return responderErro(res, e);
  }
}

/** POST /api/v2/assinatura/stripe/pix: Pix dentro do app (QR Code e copia e cola). */
export async function criarPix(req, res) {
  try {
    const r = await criarPixStripe({ uid: req.user.uid, email: req.user.email, nome: req.user.nome, plano: req.body?.plano, cpf: req.body?.cpf });
    return res.status(200).json({ success: true, data: r });
  } catch (e) {
    return responderErro(res, e);
  }
}

/** POST /api/v2/assinatura/stripe/conferir */
export async function conferirPagamento(req, res) {
  try {
    const r = await conferirPagamentoStripe({ uid: req.user.uid, sessionId: req.body?.sessionId, id: req.body?.id, admin: req.user.role === "admin" });
    return res.status(200).json({ success: true, data: r });
  } catch (e) {
    return responderErro(res, e);
  }
}

/** POST /api/v2/assinatura/cancelar: a pessoa cancela no app (cartão ou Pix); o plano vale até o fim do que pagou. */
export async function cancelarAssinatura(req, res) {
  try {
    const r = await cancelarAssinaturaDoUsuario({ uid: req.user.uid, motivo: req.body?.motivo, detalhe: req.body?.detalhe });
    return res.status(200).json({ success: true, data: r });
  } catch (e) {
    return responderErro(res, e);
  }
}

/** POST /api/v2/admin/painel/usuarios/:uid/devolver: o admin devolve um pagamento; a conta volta ao gratuito agora. */
export async function devolverPagamentoAdmin(req, res) {
  try {
    const r = await devolverPagamento({ uid: String(req.params.uid || ""), reciboId: req.body?.reciboId, adminUid: req.user?.uid });
    return res.status(200).json({ success: true, data: r });
  } catch (e) {
    return responderErro(res, e);
  }
}

/** GET /api/v2/admin/stripe */
export async function verStripeAdmin(req, res) {
  const cfg = await AppConfig.findOne({ key: "settings" }).select("billing").lean();
  const enderecos = enderecosDoAviso(req);
  const publica = chavePublicaStripe();
  return res.status(200).json({
    success: true,
    data: {
      ...cobrancaDoConfig(cfg),
      configurado: stripeConfigurado(),
      modo: modoStripe(),
      origem: origemDaChaveStripe(),
      avisos: segredosDosAvisos().length > 0,
      // O aviso na conta do Stripe: existe, ligado, eventos que faltam.
      aviso: await lerAvisoStripe(enderecos),
      enderecoAvisos: enderecos[0],
      // Chave publicável (pública por natureza): o app precisa dela para pagar no cartão dentro dele.
      chavePublica: publica ? { colocada: true, modo: /^pk_live_/.test(publica) ? "real" : "teste", final: publica.slice(-4) } : { colocada: false },
      conta: await lerContaStripe(),
    },
  });
}

/**
 * POST /api/v2/admin/stripe/aviso: põe no aviso de pagamentos (webhook) deste servidor os eventos que esta versão trata
 * (Pix e cartão pagos dentro do app). Só atualiza o aviso que já existe na conta: o segredo dele não muda e nada vai
 * para o banco. Sem aviso na conta, quem cria é o scripts/ligar-stripe.sh (que grava o segredo no .env).
 */
export async function atualizarAvisoStripe(req, res) {
  if (!stripeConfigurado()) return erro(res, 400, "FALTA_CHAVE_SECRETA", "O servidor ainda não tem a chave do Stripe no .env. Rode o scripts/ligar-stripe.sh no servidor.");
  let atualizados;
  try {
    atualizados = await atualizarEventosDoAviso(enderecosDoAviso(req));
  } catch (e) {
    console.warn("[STRIPE] Não consegui atualizar o aviso no Stripe:", e?.code || e?.type || "erro");
    return erro(res, 502, "AVISO_FALHOU", "O Stripe não deixou atualizar o aviso de pagamentos agora. Tente de novo em instantes.");
  }
  if (!atualizados) {
    return erro(res, 409, "AVISO_NAO_EXISTE", "A conta do Stripe ainda não tem o aviso deste servidor. Rode o scripts/ligar-stripe.sh no servidor: ele cria o aviso e guarda o segredo no .env.");
  }
  console.log(`[STRIPE] Eventos do aviso atualizados pelo painel (${atualizados}).`);
  return verStripeAdmin(req, res);
}
