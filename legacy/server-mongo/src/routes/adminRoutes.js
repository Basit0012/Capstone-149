import { Router } from 'express';
import {
  createStaffUser,
  getAdminOverview,
  listOfficersAndLabs,
  listReminders,
  triggerExpirySweep,
} from '../controllers/adminController.js';
import { authenticateJwt } from '../middleware/auth.js';
import { authorizeRoles } from '../middleware/authorizeRoles.js';

const router = Router();

router.use(authenticateJwt);

router.get('/reminders', authorizeRoles('merchant', 'admin'), listReminders);
router.get('/overview', authorizeRoles('admin'), getAdminOverview);
router.get('/officers', authorizeRoles('admin'), listOfficersAndLabs);
router.post('/users', authorizeRoles('admin'), createStaffUser);
router.post('/expiry-sweep', authorizeRoles('admin'), triggerExpirySweep);

export default router;
