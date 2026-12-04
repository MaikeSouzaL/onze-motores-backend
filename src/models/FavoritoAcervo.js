import mongoose from "mongoose";

/** Favoritos de itens do acervo (o modelo Favorite existente só referencia Motor). */
const schema = new mongoose.Schema(
  {
    uid: { type: String, required: true, index: true },
    acervoId: { type: String, required: true }, // AcervoMotor.chave
  },
  { timestamps: true, collection: "favoritosacervo" }
);
schema.index({ uid: 1, acervoId: 1 }, { unique: true });

export default mongoose.model("FavoritoAcervo", schema);
