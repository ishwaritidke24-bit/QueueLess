import { Router } from 'express';
import {
  callNext,
  cancelEntry,
  completeService,
  createQueue,
  getQueue,
  getQueueStats,
  getEntry,
  joinQueue,
  markNoShow,
  markServing,
  updateQueueStatus,
} from '../controllers/queue.controller.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import {
  validateBody,
  validateParams,
  validateQuery,
} from '../middleware/validate.middleware.js';
import {
  clinicParamsSchema,
  createQueueSchema,
  entryParamsSchema,
  getEntryParamsSchema,
  joinQueueSchema,
  queueListQuerySchema,
  queueParamsSchema,
  queueStatusSchema,
} from '../validators/queue.validator.js';

const router = Router();
const staffOnly = [authenticate, authorize('staff', 'admin')];

router.post(
  '/clinics/:clinicId/queues',
  ...staffOnly,
  validateParams(clinicParamsSchema),
  validateBody(createQueueSchema),
  createQueue
);
router.get(
  '/:queueId',
  ...staffOnly,
  validateParams(queueParamsSchema),
  validateQuery(queueListQuerySchema),
  getQueue
);
router.get(
  '/:queueId/stats',
  ...staffOnly,
  validateParams(queueParamsSchema),
  getQueueStats
);
router.patch(
  '/:queueId/status',
  ...staffOnly,
  validateParams(queueParamsSchema),
  validateBody(queueStatusSchema),
  updateQueueStatus
);
router.post(
  '/:queueId/entries',
  authenticate,
  validateParams(queueParamsSchema),
  validateBody(joinQueueSchema),
  joinQueue
);
router.get(
  '/:queueId/entries/:entryId',
  authenticate,
  validateParams(getEntryParamsSchema),
  getEntry
);
router.post(
  '/:queueId/next',
  ...staffOnly,
  validateParams(queueParamsSchema),
  callNext
);
router.patch(
  '/:queueId/entries/:entryId/serving',
  ...staffOnly,
  validateParams(entryParamsSchema),
  markServing
);
router.patch(
  '/:queueId/entries/:entryId/complete',
  ...staffOnly,
  validateParams(entryParamsSchema),
  completeService
);
router.patch(
  '/:queueId/entries/:entryId/no-show',
  ...staffOnly,
  validateParams(entryParamsSchema),
  markNoShow
);
router.patch(
  '/:queueId/entries/:entryId/cancel',
  authenticate,
  validateParams(entryParamsSchema),
  cancelEntry
);

export default router;
