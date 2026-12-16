/**
 * Treina o modelo de motores agora, pelo terminal (mesmo caminho do treino automático do servidor).
 *   npm run ia:treinar            treina com o acervo e os motores cadastrados
 *   IA_MOTORES_SO_ACERVO=1 ...    só com o acervo
 * Usa o MONGODB_URI do .env (sem imprimir). Grava a versão nova em "modelosmotores".
 */
import "dotenv/config";
import mongoose from "mongoose";
import { estadoDoModelo, treinarAgora } from "../../src/services/modeloMotores.service.js";

const uri = process.env.MONGODB_URI || process.env.MONGO_URI;
if (!uri) {
  console.error("Falta o MONGODB_URI no .env");
  process.exit(1);
}
await mongoose.connect(uri);
try {
  const r = await treinarAgora("terminal");
  const e = await estadoDoModelo({ completo: true });
  console.log(`Versão ${r.versao}: ${r.situacao}${r.recusa ? " (" + r.recusa + ")" : ""}`);
  const m = e.versoes.find((v) => v.versao === r.versao)?.metricas || {};
  for (const tipo of Object.keys(m)) {
    for (const [alvo, x] of Object.entries(m[tipo])) {
      if (x.pulado) continue;
      const erro = x.erroTipico !== undefined ? `erro típico ${(x.erroTipico * 100).toFixed(1)} %` : `acerto ${(x.acerto * 100).toFixed(0)} %`;
      const base = x.base ? ` (sem o modelo: ${x.base.erroTipico !== undefined ? (x.base.erroTipico * 100).toFixed(1) + " %" : (x.base.acerto * 100).toFixed(0) + " %"})` : "";
      console.log(`  ${tipo.padEnd(4)} ${alvo.padEnd(11)} ${erro}${base}, ${x.amostras} motores`);
    }
  }
} finally {
  await mongoose.disconnect();
}
