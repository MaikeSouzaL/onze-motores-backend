/**
 * Rotas principais da API
 */

import express from "express";
import stripeRoutes from "./stripe.routes.js";
import notificationRoutes from "./notification.routes.js";
import inAppNotificationRoutes from "./notificationRoutes.js";
import authRoutes from "./authRoutes.js";
import motorRoutes from "./motorRoutes.js";
import empresaRoutes from "./empresaRoutes.js";
import subscriptionRoutes from "./subscriptionRoutes.js";
import configRoutes from "./configRoutes.js";
import pdfConfigRoutes from "./pdfConfigRoutes.js";

import paymentReceiptRoutes from "./paymentReceiptRoutes.js";
import pdfRoutes from "./pdfRoutes.js";

import signatureConfigRoutes from "./signatureConfigRoutes.js";

import adminRoutes from "./adminRoutes.js";
import termoRetiradaRoutes from "./termoRetiradaRoutes.js";
import termoNotificationRoutes from "./termoNotificationRoutes.js";
import userRoutes from "./userRoutes.js";

import satelliteRoutes from "./satelliteRoutes.js";
import savedSchemaRoutes from "./savedSchemaRoutes.js";
import funcionarioRoutes from "./funcionarioRoutes.js";
import clientRoutes from "./clientRoutes.js";
import exportRoutes from "./exportRoutes.js";
import v2Routes from "./v2/index.js";
import { exigirAdmin } from "../middleware/auth.js";
import { limiteBackup, limitarTaxa } from "../middleware/hardening.js";
import { receberRtdn } from "../controllers/googlePlay.controller.js";
import { criarPedidoPublico } from "../controllers/exclusaoPublica.controller.js";
import User from "../models/User.js";

// Importar rotas de backup (CommonJS)
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const backupRoutes = require("./backupRoutes.cjs");

const router = express.Router();

// Index da API
router.get("/", (req, res) => {
  res.json({
    success: true,
    message: "API Onze Motores - Backend",
    version: "1.0.0",
    endpoints: {
      health: "/api/health",
    },
  });
});

// Health check
router.get("/health", (req, res) => {
  res.json({
    success: true,
    message: "API está funcionando",
    timestamp: new Date().toISOString(),
  });
});

// Públicas (sem login): aviso em tempo real da Google Play (token OIDC da Google ou ?token=) e pedido de exclusão de conta.
const assinc = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
router.post("/google-play/rtdn", limitarTaxa({ nome: "rtdn", max: 300 }), assinc(receberRtdn));
router.post("/public/pedido-exclusao", limitarTaxa({ nome: "pedidoexclusao", max: 5, janelaMs: 60 * 60 * 1000 }), assinc(criarPedidoPublico));

// Admin (D-006): TODAS as rotas /admin/* exigem login + papel admin, nos dois modos
router.use("/admin", exigirAdmin);
router.use("/admin", adminRoutes);

// Painel admin na web: quem entrou. Fica fora do /v2 de propósito: lá o primeiro acesso cria a conta, e entrar
// no painel com uma conta Google qualquer não pode criar usuário. Quem não é admin recebe 403 e nada é gravado.
router.get("/painel/eu", exigirAdmin, assinc(async (req, res) => {
  const u = await User.findOne({ uid: req.user.uid }).select("uid name email photoUrl").lean();
  res.json({ success: true, data: { uid: req.user.uid, nome: u?.name ?? null, email: u?.email ?? req.user.email ?? null, foto: u?.photoUrl ?? null } });
}));

// Rotas de Backup (Admin)
router.use("/admin/backup", limiteBackup, backupRoutes);

// API nova (app redesenhado): sempre exige token
router.use("/v2", v2Routes);

// Configurações Globais
router.use("/config", configRoutes);

// IMPORTANTE: Rotas mais específicas devem vir ANTES das genéricas
router.use("/termos/notifications", termoNotificationRoutes);
router.use("/termos", termoRetiradaRoutes);

// Rotas de Autenticação
router.use("/auth", authRoutes);

// Rotas de Usuário
router.use("/users", userRoutes);

// Rotas de Negócio
router.use("/motors", motorRoutes);
router.use("/empresas", empresaRoutes);
router.use("/subscriptions", subscriptionRoutes);
router.use("/pdf-config", pdfConfigRoutes);
router.use("/signature-config", signatureConfigRoutes);
router.use("/payment-receipts", paymentReceiptRoutes);
router.use("/pdfs", pdfRoutes);

// Rotas Satélites (Signature, Version, Coil, Esquema)
router.use("/satellites", satelliteRoutes);

// Rotas de Schemas Salvos
router.use("/saved-schemas", savedSchemaRoutes);

// Rotas de Funcionários
router.use("/funcionarios", funcionarioRoutes);

// Rotas de Clientes
router.use("/clients", clientRoutes);

// Rotas de Exportação
router.use("/export", exportRoutes);

// Rotas do Stripe
router.use("/stripe", stripeRoutes);

// Rotas de notificações (Push Notifications)
router.use("/notifications", notificationRoutes);

// Rotas de notificações in-app (histórico, leitura, etc)
router.use("/in-app-notifications", inAppNotificationRoutes);

export default router;
