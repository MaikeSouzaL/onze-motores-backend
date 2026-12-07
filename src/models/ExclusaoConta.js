import mongoose from "mongoose";

/**
 * Pedido de exclusão feito no app, confirmado com a assinatura na tela e a prova de vida (rosto).
 *
 * A conta deixa de aparecer na hora e é apagada de vez em `apagarEm` (30 dias depois). Até lá, quem entra de novo vê
 * "Bem-vindo de volta" e pode cancelar. Este registro fica depois da exclusão como prova de que o pedido foi do dono
 * da conta (nome, e-mail, assinatura, foto do rosto, data e IP) até `guardarAte` (5 anos); o índice TTL o apaga
 * sozinho. Quando a pessoa volta atrás, a assinatura e a foto saem na hora.
 */
const imagemSchema = new mongoose.Schema({ mime: String, dados: Buffer }, { _id: false });

const exclusaoContaSchema = new mongoose.Schema(
  {
    uid: { type: String, required: true },
    email: { type: String, default: "" },
    nome: { type: String, default: "" },
    situacao: { type: String, enum: ["agendada", "apagando", "apagada", "cancelada"], default: "agendada", index: true },
    pedidaEm: { type: Date, required: true },
    apagarEm: { type: Date, required: true, index: true },
    canceladaEm: { type: Date },
    apagadaEm: { type: Date },
    guardarAte: { type: Date },
    nomeAssinatura: { type: String, default: "" },
    assinatura: { type: imagemSchema },
    selfie: { type: imagemSchema },
    provaDeVida: {
      gestos: [{ type: String }],
      concluidaEm: { type: Date },
    },
    app: {
      versao: { type: String, default: "" },
      plataforma: { type: String, default: "" },
    },
    ip: { type: String, default: "" },
    resumo: { type: mongoose.Schema.Types.Mixed },
  },
  { timestamps: true, collection: "exclusoesconta" }
);

// Um pedido aberto por conta (dois toques ao mesmo tempo não criam dois).
exclusaoContaSchema.index({ uid: 1 }, { unique: true, partialFilterExpression: { situacao: "agendada" }, name: "uid_agendada_unico" });
// O registro some sozinho quando passa de `guardarAte` (sem `guardarAte`, fica).
exclusaoContaSchema.index({ guardarAte: 1 }, { expireAfterSeconds: 0, name: "guardarAte_ttl" });

export default mongoose.model("ExclusaoConta", exclusaoContaSchema);
