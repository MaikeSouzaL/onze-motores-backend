import express from 'express';
import { loginWithGoogle } from '../controllers/authController.js';

import { limiteAuth } from '../middleware/hardening.js';

const router = express.Router();
router.use(limiteAuth);

router.post('/google', loginWithGoogle);

export default router;
