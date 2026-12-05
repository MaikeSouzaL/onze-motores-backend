/**
 * Pedido público de exclusão de conta (quem perdeu o acesso ao app).
 *   POST /api/public/pedido-exclusao  { email, motivo? }  -> 201
 * A página HTML (POST /excluir-conta) usa a mesma validação.
 */
import Joi from "joi";
import PedidoExclusao from "../models/PedidoExclusao.js";
import { validar } from "../validators/v2.validator.js";

const pedidoSchema = Joi.object({
  email: Joi.string().trim().lowercase().email({ tlds: { allow: false } }).max(200).required(),
  motivo: Joi.string().trim().max(1000).allow("").default(""),
});

/** Valida o corpo. Retorna { valor } ou { erro: "mensagem em português" }. */
export function validarPedidoExclusao(corpo) {
  const { valor, erro } = validar(pedidoSchema, corpo);
  if (erro) {
    const campos = erro.map((e) => e.campo);
    if (campos.includes("email")) return { erro: "Informe um e-mail válido (até 200 caracteres)." };
    return { erro: "O motivo pode ter até 1000 caracteres." };
  }
  return { valor };
}

/**
 * Grava o pedido. Se o e-mail já tem um pedido pendente, devolve esse: clique duplo ou envio repetido
 * não vira pedido em dobro na lista do admin.
 */
export async function registrarPedidoExclusao(valor) {
  const pendente = await PedidoExclusao.findOne({ email: valor.email, status: "pendente" });
  if (pendente) return pendente;
  return PedidoExclusao.create({ ...valor, origem: "web" });
}

export async function criarPedidoPublico(req, res) {
  const { valor, erro } = validarPedidoExclusao(req.body);
  if (erro) return res.status(400).json({ success: false, codigo: "DADOS_INVALIDOS", message: erro });
  const pedido = await registrarPedidoExclusao(valor);
  return res.status(201).json({
    success: true,
    message: "Pedido recebido. Vamos apagar a conta e os dados em até 30 dias.",
    data: { id: String(pedido._id) },
  });
}
