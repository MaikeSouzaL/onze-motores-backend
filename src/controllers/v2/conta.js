/**
 * Exclusão de conta e pedidos de exclusão.
 *   POST /api/v2/conta/excluir                          (login) apaga a própria conta
 *   GET  /api/v2/admin/pedidos-exclusao                 (admin) lista
 *   POST /api/v2/admin/pedidos-exclusao/:id/concluir    (admin) { apagarDados }
 */
import mongoose from "mongoose";
import Joi from "joi";
import User from "../../models/User.js";
import PedidoExclusao from "../../models/PedidoExclusao.js";
import { validar } from "../../validators/v2.validator.js";
import { apagarDadosDaConta, assinaturasAtivasDoUsuario } from "../../services/exclusaoConta.service.js";

const erro = (res, status, codigo, message) => res.status(status).json({ success: false, codigo, message });

/** POST /api/v2/conta/excluir  { confirmacao: "EXCLUIR" } */
export async function excluirMinhaConta(req, res) {
  if (req.body?.confirmacao !== "EXCLUIR") {
    return erro(res, 400, "CONFIRMACAO_OBRIGATORIA", 'Para excluir a conta, envie confirmacao: "EXCLUIR".');
  }
  if (req.ctx?.admin || req.user.role === "admin") {
    return erro(res, 400, "ADMIN_NAO_PODE_EXCLUIR", "A conta de administrador não pode ser excluída por aqui.");
  }
  const uid = req.user.uid;
  // Antes de apagar: depois não há mais como saber se a cobrança continua.
  const ativas = await assinaturasAtivasDoUsuario(uid);
  const resumo = await apagarDadosDaConta(uid);
  console.log("WARN", { servico: "exclusaoConta", motivo: "conta excluída pelo próprio usuário", timestamp: new Date().toISOString() });
  return res.status(200).json({
    success: true,
    resumo,
    assinaturaPlayAtiva: ativas.play,
    assinaturaStripeAtiva: ativas.stripe,
  });
}

/** GET /api/v2/admin/pedidos-exclusao */
export async function listarPedidos(req, res) {
  const lista = await PedidoExclusao.find().sort({ createdAt: -1 }).limit(500).lean();
  return res.status(200).json({ success: true, data: lista });
}

const concluirSchema = Joi.object({ apagarDados: Joi.boolean().default(false) });

/** POST /api/v2/admin/pedidos-exclusao/:id/concluir  { apagarDados } */
export async function concluirPedido(req, res) {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id) || String(id).length !== 24) return erro(res, 400, "ENTRADA_INVALIDA", "Pedido inválido.");
  const { valor, erro: e } = validar(concluirSchema, req.body);
  if (e) return res.status(400).json({ success: false, codigo: "DADOS_INVALIDOS", message: "Dados inválidos", campos: e });

  const pedido = await PedidoExclusao.findById(id);
  if (!pedido) return erro(res, 404, "NAO_ENCONTRADO", "Pedido não encontrado.");

  const user = await User.findOne({ email: pedido.email }).lean();
  if (!user) {
    pedido.status = "nao-encontrado";
    pedido.concluidoEm = new Date();
    await pedido.save();
    return res.status(200).json({ success: true, data: pedido.toObject() });
  }
  if (valor.apagarDados) {
    if (user.role === "admin") return erro(res, 400, "ADMIN_NAO_PODE_EXCLUIR", "A conta de administrador não pode ser excluída por aqui.");
    pedido.resumo = await apagarDadosDaConta(user.uid);
  }
  pedido.uid = user.uid;
  pedido.status = "concluido";
  pedido.concluidoEm = new Date();
  await pedido.save();
  return res.status(200).json({ success: true, data: pedido.toObject() });
}
