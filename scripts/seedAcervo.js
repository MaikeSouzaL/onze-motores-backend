/**
 * Seed idempotente do acervo de motores.
 *
 *   npm run seed:acervo            -> upsert (cria/atualiza por chave estável)
 *   npm run seed:acervo -- --limpar -> além do upsert, remove do acervo o que não está mais no arquivo
 *
 * Fichas corrigidas pelo admin no painel (editadoNoPainel) não são sobrescritas nem removidas.
 *
 * Só mexe na coleção "acervomotors". Usa MONGODB_URI (mesmo env do servidor).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import { config } from "../src/config/index.js";
import AcervoMotor from "../src/models/AcervoMotor.js";
import { semearAcervo } from "../src/utils/acervoSeed.js";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const arquivo = path.join(aqui, "..", "data", "acervo-motores.json");

async function main() {
  const limpar = process.argv.includes("--limpar");
  const bruto = JSON.parse(fs.readFileSync(arquivo, "utf-8"));
  const registros = bruto.m;
  const versao = String(bruto.gerado);

  const destino = config.mongoUri.replace(/\/\/[^@/]*@/, "//<credenciais>@");
  console.log(`[seed:acervo] ${registros.length} registros (gerado ${versao}) -> ${destino}`);

  await mongoose.connect(config.mongoUri);
  await AcervoMotor.createIndexes();

  const { criados, atualizados, removidos, preservados } = await semearAcervo(registros, versao, { limpar });
  const total = await AcervoMotor.countDocuments();
  console.log(
    `[seed:acervo] criados=${criados} atualizados=${atualizados} removidos=${removidos} corrigidas_no_painel_preservadas=${preservados} total_na_colecao=${total}`
  );
  await mongoose.disconnect();
}

main().catch(async (e) => {
  console.error("[seed:acervo] falhou:", e.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
