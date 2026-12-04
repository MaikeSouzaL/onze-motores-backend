import express from 'express';
import { getEmpresa, saveEmpresa } from '../controllers/empresaController.js';

import { guardaParamUid } from '../middleware/auth.js';

const router = express.Router();
router.param('uid', guardaParamUid);

router.get('/:uid', getEmpresa);
router.post('/', saveEmpresa);

export default router;
