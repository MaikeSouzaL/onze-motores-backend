import mongoose from 'mongoose';

/**
 * Canal preferido do garimpo do YouTube (16/12/2026). Pedido do dono: "um lugar no painel onde passamos o link de
 * canais que quero que ele garimpe primeiro; quando não tiver, ele vai em busca de outros automaticamente".
 *
 * O garimpo vê os vídeos destes canais antes de tudo, na ordem da lista (`ordem`: 1 é o primeiro). Lê a lista de
 * envios do canal de 50 em 50 vídeos (`proximaPagina`), 2 unidades da cota grátis por página, não 100. Quando viu
 * todos (`vistoTudo`), confere uma vez por dia se o canal pôs vídeo novo. Pausado: não procura nem lê os vídeos dele.
 */
const canalGarimpoSchema = new mongoose.Schema(
  {
    canalId: { type: String, required: true, unique: true }, // "UC..." do YouTube
    titulo: String,
    handle: String, // "@canal"
    foto: String,
    link: String, // como o admin colou
    listaDeEnvios: String, // "UU..."
    videosNoCanal: Number, // quantos vídeos o canal tinha quando foi visto pela última vez
    ordem: { type: Number, required: true, index: true },
    pausado: { type: Boolean, default: false },

    proximaPagina: String, // de onde continuar na lista de envios
    vistoTudo: { type: Boolean, default: false },
    vistos: { type: Number, default: 0 }, // vídeos da lista de envios já olhados
    ultimaVez: Date, // última página lida
    erro: String,
    erroEm: Date,
    adicionadoPor: String,
  },
  { timestamps: true, collection: 'garimpocanais' },
);

export default mongoose.model('CanalGarimpo', canalGarimpoSchema);
