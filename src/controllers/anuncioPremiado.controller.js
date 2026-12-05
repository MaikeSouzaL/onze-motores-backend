import crypto from "node:crypto";
import RecompensaAnuncio from "../models/RecompensaAnuncio.js";
import { RECURSOS, diaDeHoje } from "../constants/recursos.js";
import { semVerificacaoPermitida, verificarAvisoAdmob } from "../services/anuncioPremiado.service.js";

const recursoValido = (r) => typeof r === "string" && Object.prototype.hasOwnProperty.call(RECURSOS, r);

async function gravar({ transacao, uid, recurso, bloco }) {
  try {
    await RecompensaAnuncio.create({ transacao, uid, recurso, dia: diaDeHoje(), em: new Date(), bloco });
  } catch (e) {
    if (e?.code !== 11000) throw e; // o mesmo aviso repetido não conta de novo
  }
}

/**
 * GET /api/admob/recompensa  (sem login: quem chama é o AdMob, com a URL assinada pela Google)
 * user_id = uid de quem assistiu; custom_data = a função que ele quer liberar. O app manda os dois ao pedir o anúncio.
 */
export async function receberAvisoAdmob(req, res) {
  const url = req.originalUrl || "";
  const query = url.includes("?") ? url.slice(url.indexOf("?") + 1) : "";
  let dados;
  try {
    dados = await verificarAvisoAdmob(query);
  } catch (e) {
    console.error("[ADMOB] Não foi possível buscar as chaves da Google:", e?.message);
    return res.status(503).type("text/plain").send("indisponivel");
  }
  if (!dados) return res.status(400).type("text/plain").send("assinatura invalida");
  const uid = String(dados.user_id || "").slice(0, 128);
  const recurso = String(dados.custom_data || "");
  const transacao = String(dados.transaction_id || "").slice(0, 200);
  // Aviso de teste do AdMob ("Verificar URL"), ou anúncio pedido sem os dados: confere e não conta nada.
  if (uid && transacao && recursoValido(recurso)) {
    await gravar({ transacao, uid, recurso, bloco: String(dados.ad_unit || "").slice(0, 100) });
  }
  return res.status(200).type("text/plain").send("ok");
}

/**
 * POST /api/v2/anuncios/recompensa-teste  { recurso }
 * Só em desenvolvimento (RECOMPENSA_SEM_VERIFICACAO=1 fora de produção): o anúncio de teste da Google não manda o
 * aviso assinado, então o app de teste avisa direto. Em produção não existe (404).
 */
export async function recompensaDeTeste(req, res) {
  if (!semVerificacaoPermitida()) return res.status(404).json({ success: false, codigo: "NAO_ENCONTRADO", message: "Rota não encontrada." });
  const recurso = req.body?.recurso;
  if (!recursoValido(recurso)) return res.status(400).json({ success: false, codigo: "RECURSO_DESCONHECIDO", message: "Função desconhecida." });
  await gravar({ transacao: `teste-${crypto.randomUUID()}`, uid: req.user.uid, recurso, bloco: "teste" });
  return res.status(201).json({ success: true });
}
