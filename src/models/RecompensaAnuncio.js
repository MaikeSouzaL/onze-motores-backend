import mongoose from "mongoose";

/**
 * Um anúncio premiado assistido até o fim, como o AdMob avisou (verificação no servidor, assinada pela Google).
 * `recurso` é a função que a pessoa quer liberar. A cada N anúncios da mesma função no dia, ela ganha 1 uso.
 * `transacao` é o transaction_id do AdMob: o mesmo aviso repetido não conta duas vezes. Apaga sozinho em 45 dias.
 */
const schema = new mongoose.Schema(
  {
    transacao: { type: String, required: true },
    uid: { type: String, required: true },
    recurso: { type: String, required: true },
    dia: { type: String, required: true }, // AAAA-MM-DD, horário de Brasília
    em: { type: Date, default: Date.now },
    bloco: { type: String, default: "" },
    criadoEm: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 45 },
  },
  { collection: "recompensasanuncio", versionKey: false }
);
schema.index({ transacao: 1 }, { unique: true });
schema.index({ uid: 1, dia: 1 });

export default mongoose.model("RecompensaAnuncio", schema);
