/**
 * Tira os arquivos do Google Drive: copia para o banco (armazenamento da API) as fotos e PDFs que os documentos
 * citam no Drive e troca os endereços. As cópias do Drive ficam lá como reserva até o dono mandar apagar.
 *
 *   npm run arquivos:copiar-do-drive                  só simula: conta, confere no Drive e soma o tamanho
 *   npm run arquivos:copiar-do-drive -- --aplicar     copia e troca os endereços (faça backup do banco antes)
 *   npm run arquivos:copiar-do-drive -- --desfazer    volta os endereços do Drive (as cópias ficam no banco)
 * Opções: --limite N (só os N primeiros arquivos), --uid <uid> (só os documentos de um usuário).
 *
 * Pode rodar de novo: o que já foi copiado não é baixado outra vez (ver services/copiaDoDrive.service.js).
 * Usa MONGODB_URI e as credenciais do Drive do servidor (as mesmas do backup). Não imprime endereço do banco
 * nem credencial.
 */
import mongoose from "mongoose";
import { config } from "../src/config/index.js";
import { driveConfigurado } from "../src/services/armazenamento.service.js";
import { copiarArquivosDoDrive, desfazerCopiaDoDrive, driveDoServidor } from "../src/services/copiaDoDrive.service.js";

function argumento(nome) {
  const i = process.argv.indexOf(nome);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const hora = () => new Date().toISOString().slice(11, 19);
const log = (msg) => console.log(`[copiar-do-drive ${hora()}] ${msg}`);

async function main() {
  const aplicar = process.argv.includes("--aplicar");
  const desfazer = process.argv.includes("--desfazer");
  const limite = argumento("--limite") ? Number(argumento("--limite")) : Infinity;
  const uid = argumento("--uid");
  if (aplicar && desfazer) throw new Error("use --aplicar ou --desfazer, não os dois");
  if (!(limite > 0)) throw new Error("--limite precisa ser um número maior que zero");

  await mongoose.connect(config.mongoUri);
  try {
    if (desfazer) {
      log("desfazendo: os documentos voltam a apontar para o Drive");
      console.log(JSON.stringify(await desfazerCopiaDoDrive({ log }), null, 1));
      return;
    }
    if (!driveConfigurado({ exigirPasta: false })) throw new Error("credenciais do Drive ausentes no .env (as mesmas do backup)");
    log(aplicar ? "APLICANDO: copia para o banco e troca os endereços" : "simulação: nada é gravado (use --aplicar para copiar)");
    const resumo = await copiarArquivosDoDrive({ aplicar, limite, uid, drive: driveDoServidor(), log });
    console.log(JSON.stringify({ ...resumo, megabytes: Math.round((resumo.bytes / 1048576) * 10) / 10 }, null, 1));
    if (resumo.falhas.length) process.exitCode = 2;
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((e) => {
  console.error(`[copiar-do-drive] erro: ${e?.message || e}`);
  process.exit(1);
});
