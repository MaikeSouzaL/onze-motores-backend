import express from 'express';
import { exigirAdmin } from '../middleware/auth.js';
import {
  getSubscription,
  startTrial,
  updateSubscriptionStatus,
  markWelcomeShown,
} from '../controllers/subscriptionController.js';

import { guardaParamUid } from '../middleware/auth.js';

const router = express.Router();
router.param('uid', guardaParamUid);

router.get('/:uid', getSubscription);
router.post('/trial', startTrial);
router.post('/status', exigirAdmin, updateSubscriptionStatus); // D-004: somente admin
router.post('/welcome-shown', markWelcomeShown);

export default router;
