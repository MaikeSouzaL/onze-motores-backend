import { obterBlocoApp, paraRespostaMe } from "../../services/plano.service.js";

/** GET /api/v2/me */
export async function me(req, res) {
  return res.status(200).json(paraRespostaMe(req.ctx));
}

/** GET /api/v2/app  (público: manutenção / atualização forçada antes do login) */
export async function appPublico(req, res) {
  return res.status(200).json(await obterBlocoApp());
}
