import mongoose from "mongoose";

/**
 * Versões do modelo de motores (pedido do dono em 16/12/2026): treinado com o acervo e com os motores cadastrados,
 * de novo a cada vez que os dados mudam. Só uma versão fica "ativo"; a que não passou na conferência fica "recusado"
 * (com o motivo) e a ativa anterior continua valendo. As 5 mais novas ficam guardadas.
 */
const modeloMotoresSchema = new mongoose.Schema(
  {
    versao: { type: Number, required: true, unique: true },
    situacao: { type: String, enum: ["ativo", "reserva", "recusado"], required: true, index: true },
    motivo: { type: String }, // por que treinou: primeiro treino, dados novos, pedido do admin
    recusa: { type: String }, // por que não passou a valer
    treinadoEm: { type: Date, required: true },
    duracaoMs: { type: Number },
    // Quantos motores havia e quando mudaram por último: se mudar, treina de novo
    assinatura: { type: mongoose.Schema.Types.Mixed },
    // Motores aproveitados: do acervo, dos usuários, repetidos e sem dado suficiente
    amostras: { type: mongoose.Schema.Types.Mixed },
    // Erro medido em núcleos que o modelo não viu, por tipo (tri, mono) e alvo
    metricas: { type: mongoose.Schema.Types.Mixed },
    tamanho: { type: Number }, // bytes do modelo comprimido
    modelo: { type: Buffer, required: true }, // JSON comprimido (gzip)
  },
  { timestamps: true, collection: "modelosmotores" }
);

export default mongoose.model("ModeloMotores", modeloMotoresSchema);
