/**
 * Assinatura pelo Stripe no app 2.0 (cartão e Pix). Regras em services/stripeCobranca.service.js.
 *   POST /api/v2/assinatura/stripe/cartao      (login) { plano } -> { id, assinaturaId, etapa, clientSecret, chavePublica, valor, primeiraCobrancaEm }
 *   POST /api/v2/assinatura/stripe/pix         (login) { plano, cpf? } -> { id, copiaECola, qrCodeUrl, expiraEm, valor }
 *   POST /api/v2/assinatura/stripe/conferir    (login) { id } ou { sessionId } -> { ativo, pendente, forma, expirado?, ateQuando? }
 *   POST /api/v2/assinatura/stripe/pagamento   (login, apps antigos) { plano, forma } -> { sessionId, url } (página do Stripe)
 *   GET  /api/v2/admin/stripe                  (admin) situação do Stripe no servidor e da conta (nunca mostra a chave)
 *   POST /api/v2/admin/stripe/chave            (admin) { chave?, chavePublica? } guarda as chaves coladas no painel
 *   POST /api/v2/admin/stripe/aviso            (admin) refaz o aviso de pagamentos com a chave que já está no servidor
 */
import AppConfig from "../../models/AppConfig.js";
import {
  EVENTOS_AVISO,
  VERSAO_API_STRIPE,
  chavePublicaStripe,
  criarClienteStripe,
  dadosDoCofreStripe,
  definirStripeDoCofre,
  esquecerAvisoStripe,
  getStripeInstance,
  lerAvisoStripe,
  lerContaStripe,
  modoStripe,
  origemDaChaveStripe,
  segredosDosAvisos,
  stripeConfigurado,
} from "../../config/stripe.js";
import { guardarSegredo } from "../../services/cofre.service.js";
import { cobrancaDoConfig, conferirPagamentoStripe, criarCartaoStripe, criarPagamentoStripe, criarPixStripe, ErroCobranca } from "../../services/stripeCobranca.service.js";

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

/** GET /api/v2/admin/stripe */
export async function verStripeAdmin(req, res) {
  const cfg = await AppConfig.findOne({ key: "settings" }).select("billing").lean();
  const endereco = `${urlPublica(req)}/api/stripe/webhook`;
  const publica = chavePublicaStripe();
  return res.status(200).json({
    success: true,
    data: {
      ...cobrancaDoConfig(cfg),
      configurado: stripeConfigurado(),
      modo: modoStripe(),
      origem: origemDaChaveStripe(),
      avisos: segredosDosAvisos().length > 0,
      // O aviso foi criado por este servidor (painel): o segredo dele está guardado e os eventos são os certos.
      avisoDoPainel: !!dadosDoCofreStripe()?.avisoId,
      // O aviso na conta do Stripe: existe, ligado, eventos que faltam.
      aviso: await lerAvisoStripe(endereco),
      enderecoAvisos: endereco,
      // Chave publicável (pública por natureza): o app precisa dela para pagar no cartão dentro dele.
      chavePublica: publica ? { colocada: true, modo: /^pk_live_/.test(publica) ? "real" : "teste", final: publica.slice(-4) } : { colocada: false },
      conta: await lerContaStripe(),
    },
  });
}

const FORMATO_CHAVE = /^(sk|rk)_(live|test)_[A-Za-z0-9]{10,250}$/;
const FORMATO_PUBLICA = /^pk_(live|test)_[A-Za-z0-9]{10,250}$/;
const modoDaChave = (k) => (/_live_/.test(k) ? "real" : "teste");

/** Cria o aviso de pagamentos (webhook) para este servidor e apaga os antigos no mesmo endereço. */
async function criarAviso(cliente, endereco) {
  const antigos = [];
  for await (const w of cliente.webhookEndpoints.list({ limit: 100 })) if (w.url === endereco) antigos.push(w.id);
  const aviso = await cliente.webhookEndpoints.create({
    url: endereco,
    enabled_events: EVENTOS_AVISO,
    api_version: VERSAO_API_STRIPE,
    description: "Onze Motores: assinaturas do app (cartão e Pix)",
  });
  for (const id of antigos) await cliente.webhookEndpoints.del(id).catch(() => {});
  esquecerAvisoStripe();
  return aviso;
}

/**
 * A chave publicável é da mesma conta da chave secreta? O servidor cria um "guardar cartão" vazio com a chave secreta e
 * lê com a publicável (só a mesma conta consegue); depois cancela. Nada é cobrado.
 */
async function mesmaConta(clienteSecreto, publica) {
  let si;
  try {
    si = await clienteSecreto.setupIntents.create({ payment_method_types: ["card"], usage: "off_session", metadata: { conferencia: "chave-publicavel" } });
    await criarClienteStripe(publica).setupIntents.retrieve(si.id, { client_secret: si.client_secret });
    return true;
  } catch {
    return false;
  } finally {
    if (si?.id) await clienteSecreto.setupIntents.cancel(si.id).catch(() => {});
  }
}

/**
 * POST /api/v2/admin/stripe/chave: o admin cola a chave secreta pelo painel (pedido do dono em 06/12/2026, pelo celular).
 * Confere a chave no Stripe, cria o aviso de pagamentos (webhook) para este servidor, apaga avisos antigos do mesmo
 * endereço e guarda chave e segredo do aviso no cofre cifrado. Responde como o GET (nunca devolve a chave).
 */
export async function salvarChaveStripe(req, res) {
  const limpar = (v) => (typeof v === "string" ? v.replace(/\s+/g, "") : "");
  let chave = limpar(req.body?.chave);
  let publica = limpar(req.body?.chavePublica);
  // Colou a publicável no campo da secreta: trata como publicável.
  if (/^pk_/.test(chave) && !publica) [chave, publica] = ["", chave];
  if (!chave && !publica) return erro(res, 400, "CHAVE_VAZIA", "Cole a chave secreta (sk_live_) ou a publicável (pk_live_) do Stripe.");
  if (/^pk_/.test(chave)) {
    return erro(res, 400, "CHAVE_PUBLICAVEL", "Essa é a chave publicável (pk_). No campo da chave secreta, cole a que começa com sk_live_.");
  }
  if (chave && !FORMATO_CHAVE.test(chave)) {
    return erro(res, 400, "CHAVE_INVALIDA", "Isso não parece a chave secreta do Stripe. Ela começa com sk_live_.");
  }
  if (publica && /^(sk|rk)_/.test(publica)) {
    return erro(res, 400, "CHAVE_SECRETA_NO_LUGAR_ERRADO", "Essa é a chave secreta. No campo da chave publicável, cole a que começa com pk_live_.");
  }
  if (publica && !FORMATO_PUBLICA.test(publica)) {
    return erro(res, 400, "CHAVE_PUBLICA_INVALIDA", "Isso não parece a chave publicável do Stripe. Ela começa com pk_live_.");
  }
  if (!chave && !stripeConfigurado()) {
    return erro(res, 400, "FALTA_CHAVE_SECRETA", "Cole primeiro a chave secreta (sk_live_). A publicável vem junto ou depois.");
  }

  const atual = dadosDoCofreStripe();
  const cliente = chave ? criarClienteStripe(chave) : getStripeInstance();
  if (chave) {
    try {
      await cliente.accounts.retrieve();
    } catch (e) {
      console.warn("[STRIPE] Chave colada no painel recusada:", e?.code || e?.type || "erro");
      return erro(res, 400, "CHAVE_RECUSADA", "O Stripe não aceitou essa chave. Copie de novo a chave secreta inteira e cole aqui.");
    }
  }

  const modoSecreta = chave ? modoDaChave(chave) : modoStripe();
  let publicavel = atual?.publicavel || null;
  if (publica) {
    if (modoDaChave(publica) !== modoSecreta) {
      return erro(res, 400, "CHAVES_DE_MODOS_DIFERENTES", "Uma chave é de teste e a outra é real. Use as duas do mesmo modo (sk_live_ com pk_live_).");
    }
    if (!(await mesmaConta(cliente, publica))) {
      return erro(res, 400, "CHAVE_DE_OUTRA_CONTA", "A chave publicável não é da mesma conta do Stripe da chave secreta. Copie as duas da mesma conta.");
    }
    publicavel = publica;
  } else if (chave && publicavel && (modoDaChave(publicavel) !== modoSecreta || !(await mesmaConta(cliente, publicavel)))) {
    publicavel = null; // a publicável guardada era de outra conta: o painel pede a nova
  }

  let aviso = null;
  if (chave) {
    try {
      aviso = await criarAviso(cliente, `${urlPublica(req)}/api/stripe/webhook`);
    } catch (e) {
      console.warn("[STRIPE] Não consegui criar o aviso no Stripe:", e?.code || e?.type || "erro");
      return erro(res, 502, "AVISO_FALHOU", "A chave está certa, mas o Stripe não deixou criar o aviso de pagamentos. Use a chave secreta (sk_live_), não uma restrita, e tente de novo.");
    }
  }

  const dados = {
    chave: chave || atual?.chave || null,
    avisoSecret: aviso ? aviso.secret : atual?.avisoSecret || null,
    avisoId: aviso ? aviso.id : atual?.avisoId || null,
    publicavel,
  };
  await guardarSegredo("stripe", dados, req.user?.uid);
  definirStripeDoCofre(dados);
  console.log(`[STRIPE] Chaves trocadas pelo painel (${modoStripe()}): secreta ${chave ? "nova" : "mantida"}, publicável ${publica ? "nova" : publicavel ? "mantida" : "falta"}${aviso ? `; aviso ${aviso.id} criado` : ""}.`);
  return verStripeAdmin(req, res);
}

/**
 * POST /api/v2/admin/stripe/aviso: refaz o aviso de pagamentos com a chave que já está no servidor (a do .env ou a do
 * painel), com os eventos que esta versão trata, e guarda o segredo dele no cofre. Para quem não quer colar a chave.
 */
export async function refazerAvisoStripe(req, res) {
  if (!stripeConfigurado()) return erro(res, 400, "FALTA_CHAVE_SECRETA", "O servidor ainda não tem a chave secreta do Stripe. Cole a chave primeiro.");
  let aviso;
  try {
    aviso = await criarAviso(getStripeInstance(), `${urlPublica(req)}/api/stripe/webhook`);
  } catch (e) {
    console.warn("[STRIPE] Não consegui refazer o aviso no Stripe:", e?.code || e?.type || "erro");
    return erro(res, 502, "AVISO_FALHOU", "O Stripe não deixou criar o aviso de pagamentos com a chave do servidor. Cole a chave secreta (sk_live_) no painel.");
  }
  const atual = dadosDoCofreStripe();
  const dados = { chave: atual?.chave || null, avisoSecret: aviso.secret, avisoId: aviso.id, publicavel: atual?.publicavel || null };
  await guardarSegredo("stripe", dados, req.user?.uid);
  definirStripeDoCofre(dados);
  console.log(`[STRIPE] Aviso refeito pelo painel: ${aviso.id}.`);
  return verStripeAdmin(req, res);
}
