import { Router } from 'express';
import {
  downloadCertificatePdf,
  issueCertificate,
  listCertificates,
  revokeCertificate,
} from '../controllers/certificateController.js';
import { authenticateJwt } from '../middleware/auth.js';
import { authorizeRoles } from '../middleware/authorizeRoles.js';

const router = Router();

router.use(authenticateJwt);

router.get('/', authorizeRoles('merchant', 'officer', 'lab', 'admin'), listCertificates);
router.post('/issue/:applicationId', authorizeRoles('admin'), issueCertificate);
router.get(
  '/:certNumber/pdf',
  authorizeRoles('merchant', 'officer', 'lab', 'admin'),
  downloadCertificatePdf
);
router.patch('/:certNumber/revoke', authorizeRoles('admin'), revokeCertificate);

export default router;
