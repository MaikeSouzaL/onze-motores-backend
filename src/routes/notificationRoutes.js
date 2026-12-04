import express from 'express';
import * as notificationController from '../controllers/notificationController.js';

import { guardaParamUid } from '../middleware/auth.js';

const router = express.Router();
router.param('uid', guardaParamUid);

// Listar notificações do usuário
router.get('/:uid', notificationController.getUserNotifications);

// Marcar notificação como lida
router.put('/:uid/:notificationId/read', notificationController.markAsRead);

// Marcar todas como lidas
router.put('/:uid/read-all', notificationController.markAllAsRead);

// Deletar notificação
router.delete('/:uid/:notificationId', notificationController.deleteNotification);

export default router;
