import { Router } from 'express';
import {
  createInstrument,
  getInstrumentById,
  listInstruments,
} from '../controllers/instrumentController.js';
import { authenticateJwt } from '../middleware/auth.js';
import { authorizeRoles } from '../middleware/authorizeRoles.js';

const router = Router();

router.use(authenticateJwt);

router.post('/', authorizeRoles('merchant'), createInstrument);
router.get('/', authorizeRoles('merchant', 'officer', 'lab', 'admin'), listInstruments);
router.get('/:id', authorizeRoles('merchant', 'officer', 'lab', 'admin'), getInstrumentById);

export default router;
