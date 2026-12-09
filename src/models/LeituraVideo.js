import mongoose from 'mongoose';

/**
 * Cadastro por vídeo (09/12/2026): cada pedido vira uma leitura, que anda em segundo plano (baixar, cortar em
 * quadros, transcrever, entender o motor, cadastrar) e guarda o que a IA ouviu e viu, com os tempos.
 * O vídeo não fica guardado: só as fotos tiradas dele vão para o motor.
 */
const trecho = new mongoose.Schema({ inicio: Number, fim: Number, texto: String }, { _id: false });
const textoNaTela = new mongoose.Schema({ tempo: Number, texto: String }, { _id: false });
const cena = new mongoose.Schema({ tempo: Number, descricao: String }, { _id: false });
const evidencia = new mongoose.Schema({ campo: String, tempo: Number, fonte: String, trecho: String }, { _id: false });
const foto = new mongoose.Schema({ url: String, tempo: Number, tipo: String }, { _id: false });
const mudanca = new mongoose.Schema({ campo: String, antes: String, depois: String }, { _id: false });
// O motor da conta que parece o do vídeo (pedido do dono em 09/12/2026): a leitura para e pergunta o que fazer.
const parecido = new mongoose.Schema(
  {
    motorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Motor' },
    mesmoVideo: Boolean,
    iguais: [String],
    resumo: { marca: String, modelo: String, potencia: String, rotacao: String, voltagem: String, fase: String, canal: String },
    foto: String,
    mudancas: [mudanca],
  },
  { _id: false },
);

const leituraVideoSchema = new mongoose.Schema(
  {
    uid: { type: String, required: true },
    origem: { type: String, enum: ['youtube', 'arquivo'], required: true },
    url: String,
    videoId: String,
    nomeArquivo: String,
    mime: String,
    tamanho: Number,
    // Arquivo recebido, até a leitura terminar (depois é apagado). Nunca sai na resposta.
    arquivoTemp: String,
    estado: { type: String, enum: ['na-fila', 'baixando', 'cortando', 'transcrevendo', 'entendendo', 'cadastrando', 'escolher', 'pronto', 'cancelado', 'erro'], default: 'na-fila' },
    etapaDoErro: String,
    // Quando a etapa de agora começou e quanto dela já andou (0 a 1, quando o servidor sabe): a barra de % das telas.
    etapaDesde: Date,
    fracao: Number,
    puladas: { type: [String], default: [] },
    erro: { codigo: String, mensagem: String },
    // download: o servidor baixou e cortou; link: a IA assistiu pelo link do YouTube (sem foto).
    via: { type: String, enum: ['download', 'link'] },
    modelo: String,
    titulo: String,
    duracao: Number,
    quadros: Number,
    transcricao: { type: [trecho], default: [] },
    textosNaTela: { type: [textoNaTela], default: [] },
    cenas: { type: [cena], default: [] },
    evidencias: { type: [evidencia], default: [] },
    duvidas: { type: [String], default: [] },
    maisDeUmMotor: { type: Boolean, default: false },
    fotos: { type: [foto], default: [] },
    motorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Motor' },
    jaExistia: Boolean,
    parecido: { type: parecido, default: undefined },
    // O que o vídeo trouxe ({ motor, duvidas }), guardado só enquanto a pessoa não escolhe.
    dadosLidos: mongoose.Schema.Types.Mixed,
    // atualizar: o vídeo atualizou o motor parecido; novo: cadastrou outro; cancelar: deixou como estava.
    escolha: { type: String, enum: ['atualizar', 'novo', 'cancelar'] },
    escolhidoEm: Date,
    // Limite de motores do plano no momento do pedido (null = sem limite), conferido de novo ao cadastrar.
    limiteMotores: { type: Number, default: null },
    // Dia (AAAA-MM-DD) em que o acesso do plano gratuito foi contado: devolvido se a leitura falhar.
    diaDoUso: String,
    iniciadoEm: Date,
    terminadoEm: Date,
  },
  { timestamps: true, collection: 'leiturasvideo' },
);

leituraVideoSchema.index({ uid: 1, createdAt: -1 });
leituraVideoSchema.index({ uid: 1, videoId: 1, estado: 1 });
leituraVideoSchema.index({ estado: 1 });

export default mongoose.models.LeituraVideo || mongoose.model('LeituraVideo', leituraVideoSchema);
