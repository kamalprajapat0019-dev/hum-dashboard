import { Router } from 'express';
import { Role } from '@prisma/client';
import { z } from 'zod';
import { authMiddleware } from '../../middleware/auth.middleware.js';
import { requireRole } from '../../middleware/role.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { AuditController } from './audit.controller.js';

const router = Router();

router.use(authMiddleware);
router.use(requireRole(Role.AUDITOR, Role.ADMIN));

const reviewReworkSchema = z.object({
  submoduleKey: z.string().min(1),
  sectionKey: z.string().optional(),
  action: z.enum(['MARK_CHECKED', 'RAISE_REWORK']),
  reworkReason: z.string().optional(),
});

const fieldCheckSchema = z.object({
  submoduleKey: z.string().min(1),
  itemKey: z.string().min(1),
  itemType: z.enum(['FIELD', 'PHOTO', 'DOCUMENT']),
  itemLabel: z.string().min(1),
  action: z.enum(['VERIFY', 'REWORK']),
  originalValue: z.string().optional().nullable(),
  remark: z.string().optional(),
  targetId: z.string().optional(),
});

router.get('/assigned-centres', AuditController.getAssignedCentres);
router.get('/centres/:centreId/form-check', AuditController.getCentreFormCheck);
router.post(
  '/centres/:centreId/field-check',
  validateRequest({ body: fieldCheckSchema }),
  AuditController.submitFieldCheck
);
router.get('/centres/:centreId/ip-scan', AuditController.getIpScans);
router.post('/centres/:centreId/ip-scan', AuditController.saveIpScan);
router.get('/centres/:centreId/physical-audit', AuditController.getPhysicalAudit);
router.post('/centres/:centreId/physical-audit', AuditController.savePhysicalAudit);
router.post('/centres/:centreId/physical-audit/upload', AuditController.uploadPhysicalAuditAsset);

router.get('/rework-history', AuditController.getReworkHistory);
router.post(
  '/rework-history/:centreId/review',
  validateRequest({ body: reviewReworkSchema }),
  AuditController.reviewReworkItem
);

export default router;
