import { Router } from 'express';
import { guest, login, register } from '../controllers/auth.controller.js';
import { validateBody } from '../middleware/validate.middleware.js';
import {
  guestSchema,
  loginSchema,
  registerSchema,
} from '../validators/auth.validator.js';

const router = Router();

router.post('/register', validateBody(registerSchema), register);
router.post('/login', validateBody(loginSchema), login);
router.post('/guest', validateBody(guestSchema), guest);

export default router;
