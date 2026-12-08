import { Response } from 'express';
import { AuthenticatedRequest } from '../../middleware/auth.middleware.js';
import { AuditService } from './audit.service.js';
import { sendSuccess, sendError } from '../../utils/response.js';

export class AuditController {
  static async getReworkHistory(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { centreId, submoduleKey, reworkStatus, search } = req.query as Record<string, string | undefined>;
      const data = await AuditService.getReworkHistory(req.user!.userId, req.user!.role, {
        centreId,
        submoduleKey,
        reworkStatus,
        search,
      });
      sendSuccess(res, data);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to retrieve centre rework history';
      sendError(res, 500, 'REWORK_HISTORY_ERROR', msg);
    }
  }

  static async reviewReworkItem(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const centreId = String(req.params.centreId || '');
      const { submoduleKey, sectionKey, action, reworkReason } = req.body;
      const result = await AuditService.reviewReworkItem(
        req.user!.userId,
        req.user!.role,
        req.user!.email,
        centreId,
        { submoduleKey, sectionKey, action, reworkReason }
      );
      sendSuccess(res, result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to update rework item status';
      sendError(res, 400, 'REWORK_REVIEW_FAILED', msg);
    }
  }

  static async getAssignedCentres(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const data = await AuditService.getAssignedCentres(req.user!.userId, req.user!.role);
      sendSuccess(res, data);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to load assigned centres';
      sendError(res, 500, 'ASSIGNED_CENTRES_ERROR', msg);
    }
  }

  static async getCentreFormCheck(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const data = await AuditService.getCentreFormCheck(
        req.user!.userId,
        req.user!.role,
        String(req.params.centreId)
      );
      sendSuccess(res, data);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to load centre form';
      sendError(res, 403, 'FORM_CHECK_ERROR', msg);
    }
  }

  static async submitFieldCheck(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const result = await AuditService.submitFieldCheck(
        req.user!.userId,
        req.user!.role,
        req.user!.email,
        String(req.params.centreId),
        req.body
      );
      sendSuccess(res, result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to save field check';
      sendError(res, 400, 'FIELD_CHECK_FAILED', msg);
    }
  }

  static async getIpScans(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const mode = req.query.mode === 'physical' ? 'physical' : 'online';
      const data = await AuditService.getIpScans(
        req.user!.userId,
        req.user!.role,
        String(req.params.centreId),
        mode
      );
      sendSuccess(res, data);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to load IP scan records';
      sendError(res, 403, 'IP_SCAN_ERROR', msg);
    }
  }

  static async saveIpScan(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const mode = req.body.mode === 'physical' ? 'physical' : 'online';
      const data = await AuditService.saveIpScan(
        req.user!.userId,
        req.user!.role,
        req.user!.email,
        String(req.params.centreId),
        mode,
        req.body
      );
      sendSuccess(res, data, 201);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to save IP scan';
      sendError(res, 400, 'IP_SCAN_SAVE_FAILED', msg);
    }
  }

  static async getPhysicalAudit(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const data = await AuditService.getPhysicalAudit(
        req.user!.userId,
        req.user!.role,
        String(req.params.centreId)
      );
      sendSuccess(res, data);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to load physical audit form';
      sendError(res, 403, 'PHYSICAL_AUDIT_ERROR', msg);
    }
  }

  static async savePhysicalAudit(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const data = await AuditService.savePhysicalAudit(
        req.user!.userId,
        req.user!.role,
        req.user!.email,
        String(req.params.centreId),
        req.body
      );
      sendSuccess(res, data, 201);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to save physical audit';
      sendError(res, 400, 'PHYSICAL_AUDIT_SAVE_FAILED', msg);
    }
  }

  static async uploadPhysicalAuditAsset(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const data = await AuditService.uploadPhysicalAuditAsset(
        req.user!.userId,
        req.user!.role,
        req.user!.email,
        String(req.params.centreId),
        req.body
      );
      sendSuccess(res, data, 201);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to upload physical audit attachment';
      sendError(res, 400, 'PHYSICAL_AUDIT_UPLOAD_FAILED', msg);
    }
  }

  static async listAllAssignments(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { status, auditType, search } = req.query as Record<string, string | undefined>;
      const data = await AuditService.listAllAssignments({ status, auditType, search });
      sendSuccess(res, data);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to list audit assignments';
      sendError(res, 500, 'AUDIT_LIST_ERROR', msg);
    }
  }

  static async completeOnlineAudit(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const data = await AuditService.completeOnlineAudit(
        req.user!.userId,
        req.user!.role,
        req.user!.email,
        String(req.params.centreId),
        req.body
      );
      sendSuccess(res, data);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to complete online audit';
      sendError(res, 400, 'ONLINE_AUDIT_COMPLETE_FAILED', msg);
    }
  }

  static async pmReviewAuditorWork(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const data = await AuditService.pmReviewAuditorWork(
        req.user!.userId,
        req.user!.email,
        String(req.params.assignmentId),
        req.body
      );
      sendSuccess(res, data);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to save PM review';
      sendError(res, 400, 'PM_REVIEW_FAILED', msg);
    }
  }

  static async unlockPhysicalAudit(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const data = await AuditService.unlockPhysicalAudit(
        req.user!.userId,
        req.user!.role,
        req.user!.email,
        String(req.params.centreId),
        req.body
      );
      sendSuccess(res, data);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to unlock physical audit';
      sendError(res, 400, 'PHYSICAL_UNLOCK_FAILED', msg);
    }
  }
}
