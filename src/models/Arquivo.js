import mongoose from "mongoose";

/**
 * Registro de dono dos arquivos guardados pela API (POST /v2/arquivos e cópia do Drive).
 * `driveId` guarda o id do arquivo no armazenamento (no banco desde dez/2026; o nome ficou do tempo do Drive).
 */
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
