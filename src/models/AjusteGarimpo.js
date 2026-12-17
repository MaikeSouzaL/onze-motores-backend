import mongoose from 'mongoose';

/**
 * Ajustes do garimpo do YouTube feitos no painel (17/12/2026). Pedido do dono: "o servidor assistir apenas os canais
 * que eu adicionei e dar a opção de quantos vídeos quero que ele cadastre por dia". Um documento só (`_id: 'garimpo'`).
 *
 *  - soCanais: só os canais preferidos (a lista do painel). Sem busca geral pelas palavras nem os vídeos que ela achou.
 *  - videosPorDia: quantos vídeos a IA assiste por noite (vídeo longo conta um por pedaço de 25 min). Vale mais que o
 *    GARIMPO_VIDEOS_POR_DIA do .env, que fica só como o padrão de quando ninguém escolheu no painel.
 */
const ajusteGarimpoSchema = new mongoose.Schema(
  {
    _id: { type: String, default: 'garimpo' },
    soCanais: { type: Boolean, default: true },
    videosPorDia: { type: Number, min: 0, max: 100 },
    atualizadoPor: String,
  },
  { timestamps: true, collection: 'garimpoajustes' },
);

export default mongoose.models.AjusteGarimpo || mongoose.model('AjusteGarimpo', ajusteGarimpoSchema);
