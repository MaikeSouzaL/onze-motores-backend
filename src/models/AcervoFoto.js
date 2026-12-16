import mongoose from "mongoose";

/**
 * Fotos do acervo de motores — coleção própria "acervofotos".
 * Populada por `npm run seed:acervo-fotos` a partir da pasta gerada por scripts/prepararFotosAcervo.py.
 * Cada foto é gravada uma vez (o _id é o começo do SHA-1 do arquivo original) e várias fichas podem usá-la
 * pelo campo `foto` do AcervoMotor. Sempre JPEG: `grande` (até 900 px) para a ficha, `mini` (até 200 px) para a lista.
 * As fichas do garimpo do YouTube guardam aqui as imagens públicas do vídeo: `grande` até 1280 px e `mini` a de 320 px.
 * Servida em público por GET /api/v2/midia/acervo/<id>.jpg e <id>-mini.jpg.
 */
const acervoFotoSchema = new mongoose.Schema(
  {
    _id: { type: String, match: /^[0-9a-f]{16}$/ },
    largura: Number,
    altura: Number,
    grande: { type: Buffer, required: true },
    mini: { type: Buffer, required: true },
    /** Nome do arquivo de onde veio (pasta da calculadora desktop), para conferência. */
    arquivo: String,
    versao: String,
  },
  { timestamps: true, collection: "acervofotos", versionKey: false }
);

export default mongoose.model("AcervoFoto", acervoFotoSchema);
