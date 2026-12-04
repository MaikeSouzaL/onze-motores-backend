import UsoDiario from "../../models/UsoDiario.js";
import { RECURSOS, diaDeHoje } from "../../constants/recursos.js";

/**
 * POST /api/v2/uso/:recurso  { item?: string }
 * O app pede licença antes de usar uma função que, no plano gratuito, tem limite por dia.
 *  - livre (ou quem paga / testa / admin): 200 { ok, modo: "livre" }, sem contar.
 *  - pago: 403 RECURSO_PAGO.
 *  - por dia: conta e devolve 200 { ok, modo: "limite", limite, usados }; acabou: 403 LIMITE_DIARIO.
 *    `item` (ex.: a ficha aberta) já contado no dia não conta de novo.
 */
export async function usarRecurso(req, res) {
  const chave = String(req.params.recurso || "");
  if (!Object.prototype.hasOwnProperty.call(RECURSOS, chave)) {
    return res.status(400).json({ success: false, codigo: "RECURSO_DESCONHECIDO", message: "Função desconhecida." });
  }
  const item = typeof req.body?.item === "string" ? req.body.item.trim().slice(0, 100) : "";
  const estado = req.ctx.recursos?.[chave] ?? { modo: "livre" };

  if (req.ctx.usaPago || estado.modo === "livre") return res.status(200).json({ success: true, ok: true, modo: "livre" });
  if (estado.modo === "pago") {
    return res.status(403).json({ success: false, codigo: "RECURSO_PAGO", recurso: chave, message: "Esta função faz parte do plano pago." });
  }

  const limite = estado.porDia;
  const filtro = { uid: req.user.uid, dia: diaDeHoje(), recurso: chave };
  const respostaOk = (doc, jaContado = false) =>
    res.status(200).json({ success: true, ok: true, modo: "limite", limite, usados: doc?.total ?? 0, ...(jaContado ? { jaContado: true } : {}) });

  if (item) {
    const ja = await UsoDiario.findOne({ ...filtro, itens: item }).select("total").lean();
    if (ja) return respostaOk(ja, true);
  }

  const condicao = { ...filtro, total: { $lt: limite } };
  const mudanca = { $inc: { total: 1 }, ...(item ? { $addToSet: { itens: item } } : {}) };
  let doc = null;
  try {
    doc = await UsoDiario.findOneAndUpdate(condicao, mudanca, { upsert: true, new: true, setDefaultsOnInsert: true }).lean();
  } catch (e) {
    // Chave repetida: o registro do dia existe e já chegou ao limite (ou dois pedidos criaram ao mesmo tempo).
    if (e?.code !== 11000) throw e;
    doc = await UsoDiario.findOneAndUpdate(condicao, mudanca, { new: true }).lean();
  }
  if (doc) return respostaOk(doc);

  const atual = await UsoDiario.findOne(filtro).select("total").lean();
  return res.status(403).json({
    success: false,
    codigo: "LIMITE_DIARIO",
    recurso: chave,
    limite,
    usados: atual?.total ?? limite,
    message: "O limite de hoje do plano gratuito acabou.",
  });
}
