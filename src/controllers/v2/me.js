import User from "../../models/User.js";
import { obterBlocoApp, paraRespostaMe } from "../../services/plano.service.js";

const VERSAO_TERMOS = /^\d{4}-\d{2}-\d{2}$/;

/**
 * POST /api/v2/me/aceite-termos  { versao: "AAAA-MM-DD" }
 * Guarda que o usuário aceitou os termos daquela versão, e quando. Repetir a mesma versão não muda a data
 * (vale o primeiro aceite); versão nova substitui.
 */
export async function registrarAceiteTermos(req, res) {
  const versao = typeof req.body?.versao === "string" ? req.body.versao.trim() : "";
  if (!VERSAO_TERMOS.test(versao)) {
    return res.status(400).json({ success: false, codigo: "VERSAO_INVALIDA", message: "Versão dos termos inválida." });
  }
  const atual = await User.findOne({ uid: req.user.uid }).select("aceiteTermos").lean();
  if (atual?.aceiteTermos?.versao === versao) {
    return res.status(200).json({ success: true, aceiteTermos: atual.aceiteTermos });
  }
  const aceiteTermos = { versao, em: new Date() };
  await User.updateOne({ uid: req.user.uid }, { $set: { aceiteTermos } });
  return res.status(200).json({ success: true, aceiteTermos });
}

/** GET /api/v2/me */
export async function me(req, res) {
  // exclusao: { pedidaEm, apagarEm } quando a pessoa pediu para apagar a conta e ainda pode voltar atrás.
  return res.status(200).json({ ...paraRespostaMe(req.ctx), exclusao: req.ctx.exclusao ?? null });
}

/** GET /api/v2/app  (público: manutenção / atualização forçada antes do login) */
export async function appPublico(req, res) {
  return res.status(200).json(await obterBlocoApp());
}
