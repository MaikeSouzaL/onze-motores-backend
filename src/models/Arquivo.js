import mongoose from "mongoose";

/** Registro de propriedade dos arquivos enviados pelo backend ao Drive (POST /v2/arquivos). */
const arquivoSchema = new mongoose.Schema(
  {
    uid: { type: String, required: true, index: true },
    driveId: { type: String, required: true, unique: true },
    url: { type: String, required: true },
    finalidade: { type: String, required: true },
    mime: { type: String, required: true },
    tamanho: { type: Number, required: true },
    nome: { type: String },
    criadoEm: { type: Date, default: Date.now },
  },
  { collection: "arquivos" }
);

export default mongoose.model("Arquivo", arquivoSchema);
