/**
 * Servidor principal da API (npm start -> node src/server.js).
 * A montagem do Express está em src/app.js (importável pelos testes).
 */

import { config } from "./config/index.js";
import { connectDB } from "./config/database.js";
import { buildApp } from "./app.js";
import { startMotorWatcher } from "./services/motorWatcher.service.js";
import { iniciarReconferenciaPlay } from "./services/googlePlay.service.js";
import { enviarPrecosPendentes } from "./services/playPrecos.service.js";
import { iniciarExclusoesAgendadas } from "./services/exclusaoAgendada.service.js";
import { iniciarTreinoContinuo } from "./services/modeloMotores.service.js";
import { iniciarGarimpo } from "./services/garimpoYoutube.service.js";
import { corrigirIndicesFavoritos } from "./services/indicesFavoritos.service.js";
import { retomarLeiturasDeVideo } from "./services/cadastroPorVideo.service.js";
import { retomarLeiturasDePdf } from "./services/cadastroPorPdf.service.js";

// Importar serviço de backup (CommonJS)
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const { backupService } = require("./services/backup.service.cjs");

async function createApp() {
  // Inicializar Serviços
  try {
    await connectDB(); // MongoDB (Banco de dados principal)
    // Banco antigo com uid_1 único em favoritos: cada conta só guardava 1 favorito (QA D-004).
    await corrigirIndicesFavoritos().catch((e) => console.error("[FAVORITOS] correção do índice falhou:", e?.message || e));
    startMotorWatcher(); // Watcher de mudanças
    // Cadastro por vídeo: o que estava na fila volta para a fila; o que estava no meio vira erro (o servidor reiniciou).
    retomarLeiturasDeVideo().catch((e) => console.error("[VIDEO] retomada das leituras falhou:", e?.message || e));
    retomarLeiturasDePdf().catch((e) => console.error("[PDF] retomada das leituras falhou:", e?.message || e));
    await iniciarReconferenciaPlay(); // Reconsulta as assinaturas da Google Play a cada 6 h (só com credencial)
    // Preço do admin que ainda não foi para a Play (credencial nova, ou falha no último envio): manda agora.
    enviarPrecosPendentes().catch((e) => console.error("[GOOGLE_PLAY] envio dos preços pendentes falhou:", e?.message || e));

    // Iniciar agendador de backups automáticos (desligável só fora de produção: cópia local não vai para o Drive)
    if (process.env.BACKUP_DESLIGADO === "1") {
      console.log("⏸️ Backup automático desligado (BACKUP_DESLIGADO=1)");
    } else {
      backupService.startScheduler();
      console.log("✅ Serviço de backup automático iniciado");
    }
    await iniciarExclusoesAgendadas(); // Apaga de hora em hora as contas cujo prazo de 30 dias acabou
    iniciarTreinoContinuo(); // Modelo de motores: treina de novo sozinho quando entram motores (IA_MOTORES_DESLIGADO=1 desliga)
    iniciarGarimpo(); // Garimpo de motores no YouTube, de madrugada (precisa de YOUTUBE_API_KEY; GARIMPO_DESLIGADO=1 desliga)
  } catch (error) {
    console.error("❌ Erro ao inicializar serviços:", error);
  }
  return buildApp();
}

// Para Vercel: criar e exportar o app
let appInstance = null;

async function getApp() {
  if (!appInstance) {
    appInstance = await createApp();
  }
  return appInstance;
}

// Função para iniciar o servidor (compatível com local e produção manual)
function startServer() {
  const PORT = config.port || 3000;

  createApp()
    .then((app) => {
      appInstance = appInstance || app;
      const servidor = app.listen(PORT, "0.0.0.0", () => {
        console.log(`🚀 Servidor rodando na porta ${PORT}`);
        console.log(`📡 Ambiente: ${config.nodeEnv}`);
        console.log(`🔗 Health check: http://localhost:${PORT}/api/health`);
      });
      // Cadastro por vídeo: um vídeo de até 1 GB enviado pelo celular passa dos 5 min que o Node dá para cada pedido.
      servidor.requestTimeout = 60 * 60_000;
    })
    .catch((error) => {
      console.error("❌ Falha ao iniciar servidor:", error);
      process.exit(1);
    });
}

// Iniciar servidor automaticamente (produção e desenvolvimento)
startServer();

// Exportar para Vercel
export default getApp;
