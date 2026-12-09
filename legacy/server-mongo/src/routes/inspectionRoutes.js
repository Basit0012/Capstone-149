import { Router } from 'express';
import {
  getInspectionByApplication,
  submitInspection,
} from '../controllers/inspectionController.js';
import { authenticateJwt } from '../middleware/auth.js';
import { authorizeRoles } from '../middleware/authorizeRoles.js';

const router = Router();

router.use(authenticateJwt);

router.post('/', authorizeRoles('officer', 'lab'), submitInspection);
router.get(
  '/application/:applicationId',
  authorizeRoles('merchant', 'officer', 'lab', 'admin'),
  getInspectionByApplication
);

export default router;
