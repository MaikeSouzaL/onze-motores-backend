import mongoose from "mongoose";

/**
 * Quantas vezes um usuário do plano gratuito usou uma função num dia (horário de Brasília).
 * `itens` guarda o que já foi contado (ex.: a ficha aberta), para reabrir a mesma no dia não contar de novo.
 * Apaga sozinho depois de 45 dias.
 */
const schema = new mongoose.Schema(
  {
    uid: { type: String, required: true },
    dia: { type: String, required: true }, // AAAA-MM-DD
    recurso: { type: String, required: true },
    total: { type: Number, default: 0, min: 0 },
    itens: { type: [String], default: [] },
    criadoEm: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 45 },
  },
  { collection: "usosdiarios", versionKey: false }
);
schema.index({ uid: 1, dia: 1, recurso: 1 }, { unique: true });

export default mongoose.model("UsoDiario", schema);
