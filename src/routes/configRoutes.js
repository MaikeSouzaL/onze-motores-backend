import express from 'express';
import { exigirAdmin } from '../middleware/auth.js';
import { getAppConfig, updateAppConfig } from '../controllers/configController.js';

const router = express.Router();

router.get('/', getAppConfig);
router.post('/', exigirAdmin, updateAppConfig); // D-003: somente admin

export default router;
