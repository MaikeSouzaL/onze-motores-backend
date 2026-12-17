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
 *  - aprovado: virou a ficha `acervoChave` do acervo (pelo admin, ou sozinho no canal preferido: decididoPor 'garimpo').
 *  - repetido: já temos (a ficha no acervo, um motor do app com este vídeo ou com os mesmos dados); não entra de novo.
 *  - recusado: o admin recusou.
 *  - erro: a leitura falhou (`erro`).
 *
 * Vídeo com mais de um motor: o 1º fica neste registro e cada outro ganha o seu, com `videoId` "<id>~2", "<id>~3"...,
 * `youtubeId` (o vídeo de verdade) e `numeroDoMotor` / `motoresNoVideo`.
 */
const videoGarimpoSchema = new mongoose.Schema(
  {
    videoId: { type: String, required: true, unique: true },
    youtubeId: String, // só nos motores 2, 3... de um vídeo: o id do vídeo no YouTube
    numeroDoMotor: Number,
    parecidoMotor: String, // "Já temos" um motor do app (conta de admin): o id dele
    // As imagens do vídeo que mostram este motor (1 = capa; 2 a 4 = quadros do YouTube), como a IA disse na leitura:
    // viram as fotos da ficha no acervo. Sem o campo, a IA não disse (as fotos saem depois, por fotosQueFaltam).
    imagens: { type: [{ numero: Number, mostra: { type: String, enum: ['motor', 'selo'] }, _id: false }], default: undefined },
    motoresNoVideo: Number,
    titulo: String,
    descricao: String,
    canal: String,
    canalId: { type: String, index: true },
    publicadoEm: Date,
    duracaoSeg: Number,
    consulta: String, // a busca (ou "canal ...") que achou o vídeo
    nota: Number, // pelo título e pela descrição: quanto maior, antes é lido
    preferido: Boolean, // veio de um canal da lista de canais preferidos do admin
    novo: Boolean, // vídeo novo do canal preferido (achado na conferência de toda noite): a IA assiste antes dos outros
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
    leiturasNoDia: Number, // pedaços que a IA assistiu no `lidoDia` (vídeo longo: um pedaço de 25 min por passo)
    pedacos: Number, // vídeo longo de canal preferido: em quantos pedaços a IA assiste
    pedacosLidos: Number,
    parcial: mongoose.Schema.Types.Mixed, // motores lidos nos pedaços já assistidos [{ motor, duvidas }]
    transcricao: mongoose.Schema.Types.Mixed, // o que é falado, como a IA transcreveu: [{ inicio, fim, texto }]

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
videoGarimpoSchema.index({ situacao: 1, novo: -1, prioridade: -1, nota: -1, publicadoEm: -1 });

export default mongoose.model('VideoGarimpo', videoGarimpoSchema);
