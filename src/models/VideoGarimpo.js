import mongoose from 'mongoose';

/**
 * Vídeo do YouTube visto pelo garimpo de motores (16/12/2026). Todo vídeo achado fica guardado (mesmo os que não
 * servem), para nunca ser visto nem lido duas vezes.
 *
 * situacao:
 *  - fora: não serve (privado, longo, sem cara de rebobinagem); `motivo` diz por quê. Não é lido.
 *  - achado: serve e espera a IA assistir.
 *  - lendo: a IA está assistindo.
 *  - sem-dados: a IA assistiu e o vídeo não tem os dados de rebobinagem (`falta`).
 *  - pendente: tem a ficha; espera o admin conferir no painel.
 *  - aprovado: virou a ficha `acervoChave` do acervo.
 *  - recusado: o admin recusou.
 *  - erro: a leitura falhou (`erro`).
 */
const videoGarimpoSchema = new mongoose.Schema(
  {
    videoId: { type: String, required: true, unique: true },
    titulo: String,
    descricao: String,
    canal: String,
    canalId: { type: String, index: true },
    publicadoEm: Date,
    duracaoSeg: Number,
    consulta: String, // a busca (ou "canal ...") que achou o vídeo
    nota: Number, // pelo título e pela descrição: quanto maior, antes é lido
    preferido: Boolean, // veio de um canal da lista de canais preferidos do admin
    prioridade: { type: Number, default: 0 }, // canais preferidos: o 1º da lista tem a maior; é lido antes de todos
    situacao: { type: String, required: true, index: true },
    motivo: String,

    // leitura da IA
    motor: mongoose.Schema.Types.Mixed, // campos do cadastro, como a IA leu
    ficha: mongoose.Schema.Types.Mixed, // ficha do acervo no formato curto
    resumo: String,
    falta: [String],
    duvidas: [String],
    maisDeUmMotor: Boolean,
    parecidoCom: [String], // chaves de fichas do acervo que parecem a mesma
    modeloIA: String,
    erro: String,
    lidoEm: Date,
    lidoDia: { type: String, index: true }, // AAAA-MM-DD no horário de Brasília (limite de leituras do dia)

    // decisão do admin
    decididoEm: Date,
    decididoPor: String,
    motivoRecusa: String,
    acervoChave: String,
  },
  { timestamps: true, collection: 'garimpovideos' },
);

videoGarimpoSchema.index({ situacao: 1, nota: -1, publicadoEm: -1 });
videoGarimpoSchema.index({ situacao: 1, prioridade: -1, nota: -1, publicadoEm: -1 });

export default mongoose.model('VideoGarimpo', videoGarimpoSchema);
