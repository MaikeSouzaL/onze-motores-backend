import express from 'express';
import { getSignatureConfig, saveSignatureConfig } from '../controllers/signatureConfigController.js';

import { guardaParamUid } from '../middleware/auth.js';

const router = express.Router();
router.param('uid', guardaParamUid);

router.get('/:uid', getSignatureConfig);
router.post('/', saveSignatureConfig);

export default router;
