import mongoose from 'mongoose';

/**
 * Cadastro por PDF (pedido do dono em 09/12/2026): cada PDF enviado vira uma leitura, que anda em segundo plano (a IA
 * lê o documento e o servidor cadastra os motores). O PDF não fica guardado: só os motores cadastrados.
 */
const motorDaLeitura = new mongoose.Schema(
  {
    rotulo: String,
    // cadastrado: virou motor novo; ja-tinha: a conta já tinha (mesma marca e modelo); sem-vaga: o plano chegou ao limite.
    situacao: { type: String, enum: ['cadastrado', 'ja-tinha', 'sem-vaga'] },
    motorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Motor' },
  },
  { _id: false },
);

const leituraPdfSchema = new mongoose.Schema(
  {
    uid: { type: String, required: true },
    nomeArquivo: String,
    tamanho: Number,
    // Arquivo recebido, até a leitura terminar (depois é apagado). Nunca sai na resposta.
    arquivoTemp: String,
    estado: { type: String, enum: ['na-fila', 'lendo', 'cadastrando', 'pronto', 'erro'], default: 'na-fila' },
    erro: { codigo: String, mensagem: String },
    modelo: String,
    motores: { type: [motorDaLeitura], default: [] },
    // A IA achou mais motores que o máximo por PDF: o resto ficou de fora.
    passou: { type: Boolean, default: false },
    duvidas: { type: [String], default: [] },
    // Limite de motores do plano no momento do pedido (null = sem limite), conferido de novo ao cadastrar.
    limiteMotores: { type: Number, default: null },
    // Dia (AAAA-MM-DD) em que o acesso do plano gratuito foi contado: devolvido se a leitura falhar ou não cadastrar nada.
    diaDoUso: String,
    iniciadoEm: Date,
    terminadoEm: Date,
  },
  { timestamps: true, collection: 'leituraspdf' },
);

leituraPdfSchema.index({ uid: 1, createdAt: -1 });
leituraPdfSchema.index({ estado: 1 });

export default mongoose.models.LeituraPdf || mongoose.model('LeituraPdf', leituraPdfSchema);
