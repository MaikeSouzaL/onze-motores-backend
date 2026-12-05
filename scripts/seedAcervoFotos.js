/**
 * Seed idempotente das fotos do acervo (passo 2 de 2; o passo 1 é scripts/prepararFotosAcervo.py).
 *
 *   npm run seed:acervo-fotos -- --pasta <saída do prepararFotosAcervo.py>
 *   npm run seed:acervo-fotos -- --pasta <...> --limpar   -> também apaga as fotos que nenhuma ficha usa mais
 *
 * Lê manifesto.json e fotos/<id>.jpg + fotos/<id>-mini.jpg, grava cada foto uma vez em "acervofotos" e põe
 * `foto` e `fotoVersao` em cada ficha de "acervomotors" (a ficha i do manifesto é o registro i de
 * data/acervo-motores.json, a mesma ordem do seed do acervo). Não mexe em nenhum outro campo nem coleção.
 * Usa MONGODB_URI (mesmo env do servidor).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import { config } from "../src/config/index.js";
import AcervoMotor from "../src/models/AcervoMotor.js";
import AcervoFoto from "../src/models/AcervoFoto.js";
import { gerarChaves } from "../src/utils/acervoNormalizacao.js";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const ID = /^[0-9a-f]{16}$/;

function argumento(nome) {
  const i = process.argv.indexOf(nome);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const pasta = argumento("--pasta");
  if (!pasta) throw new Error("informe --pasta <saída do prepararFotosAcervo.py>");
  const limpar = process.argv.includes("--limpar");
  const manifesto = JSON.parse(fs.readFileSync(path.join(pasta, "manifesto.json"), "utf-8"));
  const registros = JSON.parse(fs.readFileSync(path.join(aqui, "..", "data", "acervo-motores.json"), "utf-8")).m;
  if (manifesto.fichas.length !== registros.length) {
    throw new Error(`manifesto com ${manifesto.fichas.length} fichas, acervo com ${registros.length}`);
  }
  // Confere a ordem antes de gravar qualquer coisa: marca e carcaça de cada ficha batem com o registro.
  manifesto.fichas.forEach((f, i) => {
    const r = registros[i];
    if (f.i !== i || f.m !== (r.m || "Generico") || f.c !== (r.c || "")) throw new Error(`ficha ${i} fora de ordem`);
    if (f.foto !== null && !ID.test(f.foto)) throw new Error(`ficha ${i} com id de foto inválido`);
  });
  const chaves = gerarChaves(registros);
  const usadas = [...new Set(manifesto.fichas.map((f) => f.foto).filter(Boolean))];

  const destino = config.mongoUri.replace(/\/\/[^@/]*@/, "//<credenciais>@");
  console.log(`[seed:acervo-fotos] ${usadas.length} fotos, ${manifesto.fichas.length} fichas (versão ${manifesto.versao}) -> ${destino}`);
  await mongoose.connect(config.mongoUri);

  // 1) fotos: grava só as que faltam (o id vem do conteúdo, então a que já existe é igual)
  const existentes = new Set((await AcervoFoto.find({ _id: { $in: usadas } }).select("_id").lean()).map((d) => d._id));
  let gravadas = 0;
  for (let i = 0; i < usadas.length; i += 50) {
    const ops = [];
    for (const id of usadas.slice(i, i + 50)) {
      if (existentes.has(id)) continue;
      const meta = manifesto.fotos[id] || {};
      ops.push({
        insertOne: {
          document: {
            _id: id,
            largura: meta.largura,
            altura: meta.altura,
            arquivo: meta.arquivo,
            versao: manifesto.versao,
            grande: fs.readFileSync(path.join(pasta, "fotos", `${id}.jpg`)),
            mini: fs.readFileSync(path.join(pasta, "fotos", `${id}-mini.jpg`)),
          },
        },
      });
    }
    if (ops.length) gravadas += (await AcervoFoto.bulkWrite(ops, { ordered: false })).insertedCount;
  }

  // 2) fichas: foto e versão do lote
  let atualizadas = 0;
  let semFicha = 0;
  for (let i = 0; i < manifesto.fichas.length; i += 500) {
    const ops = manifesto.fichas.slice(i, i + 500).map((f) => ({
      updateOne: {
        filter: { chave: chaves[f.i] },
        update: f.foto ? { $set: { foto: f.foto, fotoVersao: manifesto.versao } } : { $set: { fotoVersao: manifesto.versao }, $unset: { foto: "" } },
        timestamps: false, // sem mexer no updatedAt: rodar de novo não muda nada
      },
    }));
    const r = await AcervoMotor.bulkWrite(ops, { ordered: false });
    atualizadas += r.modifiedCount;
    semFicha += ops.length - r.matchedCount;
  }

  let apagadas = 0;
  if (limpar) apagadas = (await AcervoFoto.deleteMany({ _id: { $nin: usadas } })).deletedCount;
  const [comFoto, totalFotos] = await Promise.all([AcervoMotor.countDocuments({ foto: { $exists: true } }), AcervoFoto.countDocuments()]);
  console.log(
    `[seed:acervo-fotos] fotos novas=${gravadas} fichas atualizadas=${atualizadas} fichas não achadas no banco=${semFicha} ` +
      `apagadas=${apagadas} | fichas com foto=${comFoto} fotos no banco=${totalFotos}`
  );
  await mongoose.disconnect();
}

main().catch(async (e) => {
  console.error("[seed:acervo-fotos] falhou:", e.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
