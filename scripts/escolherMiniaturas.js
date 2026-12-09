/**
 * Escolhe pela IA a miniatura da lista (a foto do motor em si, nunca o selo) dos motores com fotos que a IA ainda não viu
 * (pedido do dono em 09/12/2026). Os motores novos já passam pela IA sozinhos; este é para os antigos e para o que ficou
 * na fila quando o servidor reiniciou.
 *
 *   node scripts/escolherMiniaturas.js                      -> só conta quantos faltam
 *   node scripts/escolherMiniaturas.js --gravar [--limite N]
 *
 * Um motor por vez (cada um é uma chamada ao Gemini). Erro num motor não para os outros; 5 erros seguidos param tudo
 * (chave recusada, limite do dia). Não muda a data de alteração dos motores (a ordem da lista fica a mesma).
 * Usa MONGODB_URI e GEMINI_API_KEY (mesmo env do servidor); nenhum dos dois aparece na saída.
 */
import mongoose from "mongoose";
import { config } from "../src/config/index.js";
import Motor from "../src/models/Motor.js";
import { videoIaLigada } from "../src/services/leituraVideo.service.js";
import { escolherMiniatura } from "../src/services/miniaturaMotor.service.js";

const FILTRO = { "fotosMotorUrls.0": { $exists: true }, miniaturaEm: { $exists: false } };

function lerLimite() {
  const i = process.argv.indexOf("--limite");
  const n = i > 0 ? Number(process.argv[i + 1]) : Infinity;
  return Number.isInteger(n) && n > 0 ? n : Infinity;
}

async function main() {
  const gravar = process.argv.includes("--gravar");
  const limite = lerLimite();
  await mongoose.connect(config.mongoUri);
  const faltam = await Motor.countDocuments(FILTRO);
  console.log(`[miniaturas] motores com fotos que a IA ainda não viu: ${faltam}`);
  if (!gravar) return mongoose.disconnect();
  if (!videoIaLigada()) {
    console.log("[miniaturas] a IA (Gemini) não está ligada neste servidor: nada a fazer.");
    return mongoose.disconnect();
  }
  const ids = (await Motor.find(FILTRO).select("_id").sort({ updatedAt: -1 }).lean()).map((m) => m._id).slice(0, limite);
  const contas = { escolhida: 0, nenhuma: 0, pulado: 0, erro: 0 };
  let errosSeguidos = 0;
  for (const [i, id] of ids.entries()) {
    try {
      const url = await escolherMiniatura(id);
      contas[url ? "escolhida" : url === null ? "nenhuma" : "pulado"]++;
      errosSeguidos = 0;
    } catch (e) {
      contas.erro++;
      errosSeguidos++;
      console.warn(`[miniaturas] motor ${id}: ${e?.codigo || e?.message || e}`);
      if (errosSeguidos >= 5) {
        console.warn("[miniaturas] 5 erros seguidos: parei. Rode de novo mais tarde (continua de onde parou).");
        break;
      }
    }
    if ((i + 1) % 20 === 0) console.log(`[miniaturas] ${i + 1} de ${ids.length}...`);
  }
  console.log(
    `[miniaturas] com foto do motor: ${contas.escolhida}; nenhuma foto mostra o motor: ${contas.nenhuma}; sem decisão (fotos que não abrem ou resposta vazia): ${contas.pulado}; erros: ${contas.erro}`,
  );
  await mongoose.disconnect();
}

main().catch(async (e) => {
  console.error("[miniaturas] falhou:", e?.message || e);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
