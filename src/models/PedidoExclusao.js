import mongoose from "mongoose";

/**
 * Pedido de exclusão de conta/dados (exigência da Google Play e da LGPD).
 * Nasce na página pública /excluir-conta (origem "web") e é concluído pelo admin.
 */
const pedidoExclusaoSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 200, index: true },
    motivo: { type: String, default: "", trim: true, maxlength: 1000 },
    origem: { type: String, enum: ["web", "app"], default: "web" },
    status: { type: String, enum: ["pendente", "concluido", "nao-encontrado"], default: "pendente", index: true },
    uid: { type: String },
    concluidoEm: { type: Date },
    resumo: { type: mongoose.Schema.Types.Mixed },
  },
  { timestamps: true, collection: "pedidosexclusao" }
);

export default mongoose.model("PedidoExclusao", pedidoExclusaoSchema);
