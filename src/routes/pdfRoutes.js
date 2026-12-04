import express from 'express';
import { savePDF, getUserPDFs, deletePDF, updatePDFMetadata, mergePDFs, generateMotorPDF, renamePDFFile, renderHTMLToPDF, updatePDFFileData } from '../controllers/pdfController.js';

import { exigirLogin } from '../middleware/auth.js';
import { limitePdf } from '../middleware/hardening.js';
import { guardaParamUid } from '../middleware/auth.js';

const router = express.Router();
router.param('uid', guardaParamUid);

router.post('/', savePDF);
router.get('/:uid', getUserPDFs);
router.delete('/:id', deletePDF);
router.patch('/:id/metadata', updatePDFMetadata);
router.patch('/:id/rename', renamePDFFile);
router.patch('/:id/file', updatePDFFileData);
router.post('/merge', limitePdf, mergePDFs);
router.post('/generate-motor', limitePdf, generateMotorPDF);
router.post('/render-html', exigirLogin, limitePdf, renderHTMLToPDF) // D-005: exige login;

export default router;