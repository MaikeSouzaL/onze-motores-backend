/**
 * Favoritos (QA D-004, 07/12/2026): bancos antigos têm o índice "uid_1" ÚNICO em favoritos, de uma versão em que cada
 * conta guardava um favorito só. O esquema atual pede "uid_1" comum, mas o Mongo não troca um índice que já existe com o
 * mesmo nome: o 2º favorito de qualquer conta dava E11000 e a API respondia que tinha gravado. Aqui o índice antigo sai e
 * volta sem o "único". Idempotente: sem o índice errado, não faz nada.
 */
import mongoose from "mongoose";

export async function corrigirIndicesFavoritos(db = mongoose.connection.db) {
  const col = db.collection("favoritos");
  let indices;
  try {
    indices = await col.indexes();
  } catch (e) {
    if (e?.code === 26) return false; // a coleção ainda não existe: nada a corrigir
    throw e;
  }
  if (!indices.some((i) => i.name === "uid_1" && i.unique)) return false;
  await col.dropIndex("uid_1");
  await col.createIndex({ uid: 1 }, { name: "uid_1" });
  console.log("[FAVORITOS] índice antigo uid_1 (único) trocado por uid_1 comum: cada conta volta a guardar vários favoritos");
  return true;
}
