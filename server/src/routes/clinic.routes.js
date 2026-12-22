import { Router } from 'express';
import {
  assignStaff,
  createClinic,
  discoverClinic,
  getClinic,
  listClinics,
  removeStaff,
  updateClinic,
  updateClinicStatus,
} from '../controllers/clinic.controller.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validateBody, validateParams } from '../middleware/validate.middleware.js';
import {
  assignStaffSchema,
  clinicCodeParamsSchema,
  clinicIdParamsSchema,
  clinicStaffParamsSchema,
  clinicStatusSchema,
  createClinicSchema,
  updateClinicSchema,
} from '../validators/clinic.validator.js';

const router = Router();
const adminOnly = [authenticate, authorize('admin')];

// Public/patient clinic discovery by clinic code
router.get(
  '/code/:clinicCode',
  validateParams(clinicCodeParamsSchema),
  discoverClinic
);

// Admin clinic management
router.post('/', ...adminOnly, validateBody(createClinicSchema), createClinic);
router.get('/', ...adminOnly, listClinics);
router.get(
  '/:clinicId',
  ...adminOnly,
  validateParams(clinicIdParamsSchema),
  getClinic
);
router.patch(
  '/:clinicId',
  ...adminOnly,
  validateParams(clinicIdParamsSchema),
  validateBody(updateClinicSchema),
  updateClinic
);
router.patch(
  '/:clinicId/status',
  ...adminOnly,
  validateParams(clinicIdParamsSchema),
  validateBody(clinicStatusSchema),
  updateClinicStatus
);
router.post(
  '/:clinicId/staff',
  ...adminOnly,
  validateParams(clinicIdParamsSchema),
  validateBody(assignStaffSchema),
  assignStaff
);
router.delete(
  '/:clinicId/staff/:staffId',
  ...adminOnly,
  validateParams(clinicStaffParamsSchema),
  removeStaff
);

export default router;
