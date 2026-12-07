import mongoose from "mongoose";
import Motor from "../../models/Motor.js";
import Favorite from "../../models/Favorite.js";
import FavoritoAcervo from "../../models/FavoritoAcervo.js";
import AcervoMotor from "../../models/AcervoMotor.js";
import { validar, favoritoSchema } from "../../validators/v2.validator.js";

function erro(res, status, codigo, message) {
  return res.status(status).json({ success: false, codigo, message });
}

async function listas(uid) {
  const [motores, acervo] = await Promise.all([
    Favorite.find({ uid }).select("motorId").lean(),
    FavoritoAcervo.find({ uid }).select("acervoId").lean(),
  ]);
  return { motores: motores.map((f) => String(f.motorId)), acervo: acervo.map((f) => f.acervoId) };
}

/** GET /api/v2/favoritos -> { motores: [id], acervo: [id] } */
export async function listarFavoritos(req, res) {
  return res.status(200).json(await listas(req.user.uid));
}

/** POST /api/v2/favoritos  { tipo: 'motor'|'acervo', id } */
export async function adicionarFavorito(req, res) {
  const { valor, erro: e } = validar(favoritoSchema, req.body);
  if (e) return res.status(400).json({ success: false, codigo: "DADOS_INVALIDOS", message: "Dados inválidos", campos: e });
  const uid = req.user.uid;
  const { tipo, id } = valor;

  try {
    if (tipo === "motor") {
      if (!/^[0-9a-fA-F]{24}$/.test(id)) return erro(res, 400, "ID_INVALIDO", "ID inválido.");
      const motor = await Motor.findById(id).select("uid").lean();
      if (!motor) return erro(res, 404, "NAO_ENCONTRADO", "Motor não encontrado.");
      // Motor de outra conta: só quem vê o catálogo de todos (admin ou plano com "ver todos os motores").
      const veTodos = req.ctx?.permissoes?.soMeusMotores === false;
      if (motor.uid !== uid && req.user.role !== "admin" && !veTodos) return erro(res, 403, "SEM_PERMISSAO", "Sem acesso a este motor.");
      await Favorite.create({ uid, motorId: new mongoose.Types.ObjectId(id) });
    } else {
      if (!/^a_[0-9a-f]{16}(-\d+)?$/.test(id)) return erro(res, 400, "ID_INVALIDO", "ID inválido.");
      if (!(await AcervoMotor.exists({ chave: id }))) return erro(res, 404, "NAO_ENCONTRADO", "Item do acervo não encontrado.");
      await FavoritoAcervo.create({ uid, acervoId: id });
    }
  } catch (err) {
    // Só o mesmo motor (ou item do acervo) de novo é "já favoritado". Outro índice duplicado é erro de verdade: antes,
    // todo E11000 respondia 200 e o app mostrava o coração cheio sem ter gravado (QA D-004).
    const mesmoItem = !!err?.keyPattern && ("motorId" in err.keyPattern || "acervoId" in err.keyPattern);
    if (err.code !== 11000 || !mesmoItem) throw err;
  }
  return res.status(200).json(await listas(uid));
}

async function remover(req, res, tipo, id) {
  const uid = req.user.uid;
  if (tipo === "motor") {
    if (!/^[0-9a-fA-F]{24}$/.test(id || "")) return erro(res, 400, "ID_INVALIDO", "ID inválido.");
    await Favorite.deleteOne({ uid, motorId: id });
  } else if (tipo === "acervo") {
    if (typeof id !== "string" || !id) return erro(res, 400, "ID_INVALIDO", "ID inválido.");
    await FavoritoAcervo.deleteOne({ uid, acervoId: id });
  } else {
    return erro(res, 400, "DADOS_INVALIDOS", "tipo deve ser 'motor' ou 'acervo'.");
  }
  return res.status(200).json(await listas(uid));
}

/** DELETE /api/v2/favoritos/:tipo/:id   ou   DELETE /api/v2/favoritos?tipo=&id= */
export const removerFavoritoPorCaminho = (req, res) => remover(req, res, req.params.tipo, req.params.id);
export const removerFavoritoPorQuery = (req, res) => remover(req, res, req.query.tipo, req.query.id);
