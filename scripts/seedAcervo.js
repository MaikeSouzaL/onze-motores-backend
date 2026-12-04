/**
 * Seed idempotente do acervo de motores.
 *
 *   npm run seed:acervo            -> upsert (cria/atualiza por chave estável)
 *   npm run seed:acervo -- --limpar -> além do upsert, remove do acervo o que não está mais no arquivo
 *
 * Só mexe na coleção "acervomotors". Usa MONGODB_URI (mesmo env do servidor).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import { config } from "../src/config/index.js";
import AcervoMotor from "../src/models/AcervoMotor.js";
import { gerarChaves, registroParaDoc } from "../src/utils/acervoNormalizacao.js";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const arquivo = path.join(aqui, "..", "data", "acervo-motores.json");

async function main() {
  const limpar = process.argv.includes("--limpar");
  const bruto = JSON.parse(fs.readFileSync(arquivo, "utf-8"));
  const registros = bruto.m;
  const versao = String(bruto.gerado);
  const chaves = gerarChaves(registros);

  const destino = config.mongoUri.replace(/\/\/[^@/]*@/, "//<credenciais>@");
  console.log(`[seed:acervo] ${registros.length} registros (gerado ${versao}) -> ${destino}`);

  await mongoose.connect(config.mongoUri);
  await AcervoMotor.createIndexes();

  const LOTE = 500;
  let criados = 0;
  let atualizados = 0;
  for (let i = 0; i < registros.length; i += LOTE) {
    const ops = [];
    for (let j = i; j < Math.min(i + LOTE, registros.length); j++) {
      const doc = registroParaDoc(registros[j], chaves[j], versao);
      ops.push({
        updateOne: {
          filter: { chave: doc.chave },
          update: { $set: doc, $setOnInsert: { createdAt: new Date() }, $currentDate: { updatedAt: true } },
          upsert: true,
        },
      });
    }
    const r = await AcervoMotor.bulkWrite(ops, { ordered: false });
    criados += r.upsertedCount;
    atualizados += r.modifiedCount;
  }

  let removidos = 0;
  if (limpar) {
    const r = await AcervoMotor.deleteMany({ chave: { $nin: chaves } });
    removidos = r.deletedCount;
  }
  const total = await AcervoMotor.countDocuments();
  console.log(`[seed:acervo] criados=${criados} atualizados=${atualizados} removidos=${removidos} total_na_colecao=${total}`);
  await mongoose.disconnect();
}

main().catch(async (e) => {
  console.error("[seed:acervo] falhou:", e.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
