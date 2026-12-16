/**
 * Gravação do acervo a partir do arquivo (usada por `npm run seed:acervo`).
 * Upsert por chave estável. Fichas corrigidas pelo admin no painel (editadoNoPainel) ficam como estão:
 * o seed não as sobrescreve e o `limpar` não as apaga.
 */
import AcervoMotor from "../models/AcervoMotor.js";
import { gerarChaves, registroParaDoc } from "./acervoNormalizacao.js";

/**
 * @param {object[]} registros  registros brutos do arquivo (chaves curtas)
 * @param {string} versao       "gerado" do arquivo
 * @param {{ limpar?: boolean, lote?: number }} [opcoes]  limpar: remove o que não está mais no arquivo
 */
export async function semearAcervo(registros, versao, { limpar = false, lote = 500 } = {}) {
  const chaves = gerarChaves(registros);
  const editadas = new Set(await AcervoMotor.find({ editadoNoPainel: true }).distinct("chave"));
  let criados = 0;
  let atualizados = 0;
  let preservados = 0;
  for (let i = 0; i < registros.length; i += lote) {
    const ops = [];
    for (let j = i; j < Math.min(i + lote, registros.length); j++) {
      if (editadas.has(chaves[j])) {
        preservados++;
        continue;
      }
      const doc = registroParaDoc(registros[j], chaves[j], versao);
      ops.push({
        updateOne: {
          // editadoNoPainel no filtro: se a ficha for corrigida entre a leitura acima e esta gravação, o upsert não a
          // sobrescreve; ele tenta criar outra com a mesma chave, o índice único recusa e o seed para com erro (rode de novo).
          filter: { chave: doc.chave, editadoNoPainel: { $ne: true } },
          update: { $set: doc, $setOnInsert: { createdAt: new Date() }, $currentDate: { updatedAt: true } },
          upsert: true,
        },
      });
    }
    if (!ops.length) continue;
    const r = await AcervoMotor.bulkWrite(ops, { ordered: false });
    criados += r.upsertedCount;
    atualizados += r.modifiedCount;
  }
  let removidos = 0;
  if (limpar) {
    // Ficha que veio de fora do arquivo (origem: garimpo do YouTube) nunca é apagada pelo --limpar.
    const r = await AcervoMotor.deleteMany({ chave: { $nin: chaves }, editadoNoPainel: { $ne: true }, origem: { $exists: false } });
    removidos = r.deletedCount;
  }
  const editadasForaDoArquivo = limpar ? await AcervoMotor.countDocuments({ chave: { $nin: chaves }, editadoNoPainel: true }) : 0;
  return { criados, atualizados, removidos, preservados: preservados + editadasForaDoArquivo };
}
