/**
 * Exclusão de conta e pedidos de exclusão.
 *   POST /api/v2/conta/excluir                          (login) pede a exclusão (assinatura + prova de vida); apaga em 30 dias
 *   POST /api/v2/conta/excluir/cancelar                 (login) volta atrás dentro dos 30 dias
 *   GET  /api/v2/admin/pedidos-exclusao                 (admin) lista
 *   POST /api/v2/admin/pedidos-exclusao/:id/concluir    (admin) { apagarDados }
 */
import mongoose from "mongoose";
import Joi from "joi";
import User from "../../models/User.js";
import PedidoExclusao from "../../models/PedidoExclusao.js";
import { validar } from "../../validators/v2.validator.js";
import { apagarDadosDaConta, assinaturasAtivasDoUsuario } from "../../services/exclusaoConta.service.js";
import { agendarExclusao, cancelarExclusao, lerImagem, DIAS_PARA_APAGAR } from "../../services/exclusaoAgendada.service.js";

const erro = (res, status, codigo, message) => res.status(status).json({ success: false, codigo, message });

const KB = 1024;
const excluirSchema = Joi.object({
  confirmacao: Joi.string().valid("EXCLUIR").required(),
  assinatura: Joi.string().max(900 * KB).required(),
  nomeAssinatura: Joi.string().trim().max(120).allow("").default(""),
  selfie: Joi.string().max(900 * KB).required(),
  provaDeVida: Joi.object({
    gestos: Joi.array().items(Joi.string().trim().max(30)).min(2).max(10).required(),
    concluidaEm: Joi.date().iso().required(),
  }).required(),
  app: Joi.object({ versao: Joi.string().max(30).allow(""), plataforma: Joi.string().max(20).allow("") }).default({}),
});

/**
 * POST /api/v2/conta/excluir
 *   { confirmacao: "EXCLUIR", assinatura: "data:image/png;base64,…", nomeAssinatura, selfie: "data:image/jpeg;base64,…",
 *     provaDeVida: { gestos: ["center", "blink", …], concluidaEm }, app: { versao, plataforma } }
 * A conta some na hora e é apagada de vez em 30 dias; até lá, entrar de novo permite voltar atrás.
 */
export async function excluirMinhaConta(req, res) {
  if (req.body?.confirmacao !== "EXCLUIR") {
    return erro(res, 400, "CONFIRMACAO_OBRIGATORIA", 'Para excluir a conta, envie confirmacao: "EXCLUIR".');
  }
  if (req.ctx?.admin || req.user.role === "admin") {
    return erro(res, 400, "ADMIN_NAO_PODE_EXCLUIR", "A conta de administrador não pode ser excluída por aqui.");
  }
  const b = req.body;
  if (!b.assinatura || !b.selfie || !b.provaDeVida) {
    // App de antes desta mudança: pedia só a palavra EXCLUIR.
    return erro(res, 400, "PROVA_OBRIGATORIA", "Para excluir a conta, atualize o app: o pedido agora é confirmado com a sua assinatura e a verificação do rosto.");
  }
  const { valor, erro: e } = validar(excluirSchema, b);
  if (e) return res.status(400).json({ success: false, codigo: "DADOS_INVALIDOS", message: "Dados inválidos", campos: e });
  const assinatura = lerImagem(valor.assinatura, ["image/png", "image/jpeg"], 600 * KB);
  if (!assinatura) return erro(res, 400, "ASSINATURA_INVALIDA", "Não deu para ler a assinatura. Assine de novo.");
  const selfie = lerImagem(valor.selfie, ["image/jpeg"], 600 * KB);
  if (!selfie) return erro(res, 400, "FOTO_INVALIDA", "Não deu para ler a foto do rosto. Faça a verificação de novo.");

  const uid = req.user.uid;
  const user = (await User.findOne({ uid }).select("uid email name").lean()) || { uid, email: req.user.email || "" };
  const ativas = await assinaturasAtivasDoUsuario(uid);
  const r = await agendarExclusao({
    user,
    assinatura,
    nomeAssinatura: valor.nomeAssinatura,
    selfie,
    gestos: valor.provaDeVida.gestos,
    concluidaEm: valor.provaDeVida.concluidaEm,
    app: valor.app,
    ip: req.ip,
  });
  if (r.novo) console.log("WARN", { servico: "exclusaoConta", motivo: "exclusão pedida pelo próprio usuário (30 dias)", timestamp: new Date().toISOString() });
  return res.status(200).json({
    success: true,
    agendada: true,
    pedidaEm: r.pedidaEm,
    apagarEm: r.apagarEm,
    diasParaApagar: DIAS_PARA_APAGAR,
    assinaturaPlayAtiva: ativas.play,
    assinaturaStripeAtiva: ativas.stripe,
  });
}

/** POST /api/v2/conta/excluir/cancelar: a conta volta como estava. */
export async function cancelarMinhaExclusao(req, res) {
  const cancelada = await cancelarExclusao(req.user.uid);
  return res.status(200).json({ success: true, cancelada });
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
