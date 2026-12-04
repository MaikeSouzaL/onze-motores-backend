import express from 'express';
import { getPdfConfig, savePdfConfig } from '../controllers/pdfConfigController.js';

import { guardaParamUid } from '../middleware/auth.js';

const router = express.Router();
router.param('uid', guardaParamUid);

router.get('/:uid', getPdfConfig);
router.post('/', savePdfConfig);

export default router;
