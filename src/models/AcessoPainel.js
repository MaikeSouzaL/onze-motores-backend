import mongoose from "mongoose";

/**
 * Quem pode entrar no painel admin (/painel-admin), por e-mail. O dono vem do .env (PAINEL_DONO_EMAIL) e não fica
 * aqui. "pendente": a pessoa tentou entrar com a conta Google e espera o dono; "liberado": entra e é administrador;
 * "recusado": o dono negou (novas tentativas só contam, não voltam a pedir).
 */
const schema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
    estado: { type: String, enum: ["pendente", "liberado", "recusado"], required: true },
    origem: { type: String, enum: ["pedido", "manual"], default: "pedido" },
    nome: { type: String, default: null, maxlength: 120, trim: true },
    foto: { type: String, default: null, maxlength: 500, trim: true },
    uid: { type: String, default: null, maxlength: 128 },
    tentativas: { type: Number, default: 0 },
    ultimaTentativaEm: { type: Date, default: null },
    decididoEm: { type: Date, default: null },
    decididoPor: { type: String, default: null, maxlength: 254 },
    ultimoAcessoEm: { type: Date, default: null },
  },
  { timestamps: true, collection: "acessospainel" },
);

schema.index({ estado: 1, ultimaTentativaEm: -1 });

export default mongoose.model("AcessoPainel", schema);
