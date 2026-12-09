import { Router } from 'express';
import {
  assignOfficer,
  createApplication,
  decideApplication,
  listApplications,
} from '../controllers/applicationController.js';
import { authenticateJwt } from '../middleware/auth.js';
import { authorizeRoles } from '../middleware/authorizeRoles.js';

const router = Router();

router.use(authenticateJwt);

router.post('/', authorizeRoles('merchant'), createApplication);
router.get('/', authorizeRoles('merchant', 'officer', 'lab', 'admin'), listApplications);
router.patch('/:id/assign', authorizeRoles('admin'), assignOfficer);
router.patch('/:id/decision', authorizeRoles('admin', 'officer'), decideApplication);

export default router;
