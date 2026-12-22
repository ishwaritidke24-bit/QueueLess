import { Router } from 'express';
import { getMyQueueHistory } from '../controllers/patient.controller.js';
import {
  authenticate,
  authorize,
  requireRegisteredUser,
} from '../middleware/auth.middleware.js';
import { validateQuery } from '../middleware/validate.middleware.js';
import { patientHistoryQuerySchema } from '../validators/patient.validator.js';

const router = Router();

router.get(
  '/me/queue-history',
  authenticate,
  requireRegisteredUser,
  authorize('patient'),
  validateQuery(patientHistoryQuerySchema),
  getMyQueueHistory
);

export default router;
