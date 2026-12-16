import mongoose from 'mongoose';

/**
 * Cada busca que o garimpo fez no YouTube (16/12/2026): pela palavra (tipo "busca", gasta 100 unidades da cota grátis
 * do dia) ou pelos envios de um canal que já deu ficha aprovada (tipo "canal", gasta 1). Conta o limite do dia e faz o
 * rodízio das buscas.
 */
const buscaGarimpoSchema = new mongoose.Schema(
  {
    tipo: { type: String, required: true }, // busca | canal | preferido (uma página dos envios de um canal preferido, 2 unidades)
    consulta: String,
    canalId: String,
    dia: { type: String, index: true }, // AAAA-MM-DD no horário de Brasília
    achados: Number,
    novos: Number,
    servem: Number,
    erro: String,
  },
  { timestamps: true, collection: 'garimpobuscas' },
);

buscaGarimpoSchema.index({ tipo: 1, canalId: 1, createdAt: -1 });

export default mongoose.model('BuscaGarimpo', buscaGarimpoSchema);
