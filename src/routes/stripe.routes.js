/**
 * Rotas relacionadas ao Stripe
 */

import express from "express";
import {
  createCheckoutSession,
  cancelSubscription,
  confirmSession,
} from "../controllers/stripe.controller.js";
import { validateCheckoutRequest } from "../validators/stripe.validator.js";

import { limitarTaxa } from "../middleware/hardening.js";

const router = express.Router();
router.use(limitarTaxa({ nome: "stripe", max: 20 }));

/**
 * POST /api/stripe/create-checkout-session
 * Cria uma sessão de checkout no Stripe
 */
router.post(
  "/create-checkout-session",
  validateCheckoutRequest,
  createCheckoutSession
);

/**
 * POST /api/stripe/cancel-subscription
 * Cancela uma assinatura no Stripe
 */
router.post("/cancel-subscription", (req, res, next) => {
  console.log("Rota /cancel-subscription recebida");
  cancelSubscription(req, res, next);
});

/**
 * POST /api/stripe/confirm-session
 * Confirma sessão de checkout e ativa assinatura (fallback)
 */
router.post("/confirm-session", (req, res, next) => {
  console.log("Rota /confirm-session recebida");
  confirmSession(req, res, next);
});

// NOTA: A rota /webhook é tratada diretamente no server.js
// porque precisa do raw body antes do express.json()

export default router;
