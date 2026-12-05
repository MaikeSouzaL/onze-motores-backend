import mongoose from "mongoose";

/**
 * Integrações que o admin liga pelo painel (hoje, só o AdMob: chave "admob").
 * `segredo` guarda o refresh token cifrado (AES-256-GCM, chave derivada do JWT_SECRET): nunca sai pela API,
 * e o backup do banco leva só o texto cifrado.
 */
const schema = new mongoose.Schema(
  {
    chave: { type: String, required: true, unique: true },
    segredo: { type: String, select: false },
    conta: { type: String, default: "" }, // accounts/pub-XXXXXXXX
    publisherId: { type: String, default: "" },
    moeda: { type: String, default: "" },
    fusoHorario: { type: String, default: "" },
    conectadoEm: { type: Date },
    conectadoPor: { type: String, default: "" },
  },
  { collection: "integracoes", timestamps: true, versionKey: false },
);

export default mongoose.model("Integracao", schema);
