import mongoose from 'mongoose';

/**
 * Canal preferido do garimpo do YouTube (16/12/2026). Pedido do dono: "um lugar no painel onde passamos o link de
 * canais que quero que ele garimpe primeiro; quando não tiver, ele vai em busca de outros automaticamente".
 *
 * O garimpo vê os vídeos destes canais antes de tudo, na ordem da lista (`ordem`: 1 é o primeiro). Lê a lista de
 * envios do canal de 50 em 50 vídeos (`proximaPagina`), 2 unidades da cota grátis por página, não 100. Quando viu
 * todos (`vistoTudo`), confere uma vez por dia se o canal pôs vídeo novo. Pausado: não procura nem lê os vídeos dele.
 *
 * 17/12 (pedido do dono: "sempre que ele detectar novos vídeos desse canal ele já assiste também"): toda noite, antes
 * de assistir o resto, confere a 1ª página da lista de envios (onde entram os vídeos novos), mesmo enquanto ainda vê os
 * antigos (`novosEm`); o vídeo novo entra na frente da fila (VideoGarimpo `novo`).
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
    novosEm: Date, // última conferência dos vídeos novos (a 1ª página da lista de envios)
    novosAchados: { type: Number, default: 0 }, // vídeos novos que o canal pôs depois de entrar na lista
    ultimoNovoEm: Date, // quando achou o último vídeo novo
    erro: String,
    erroEm: Date,
    adicionadoPor: String,
  },
  { timestamps: true, collection: 'garimpocanais' },
);

export default mongoose.model('CanalGarimpo', canalGarimpoSchema);
