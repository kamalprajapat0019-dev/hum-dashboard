import { prisma } from '../../config/database.js';
import { Role } from '@prisma/client';
import { NotificationService } from '../notifications/notification.service.js';

const MODULE_LABELS: Record<string, string> = {
  BASIC_INFO: 'Basic Info',
  PERSONNEL: 'Personnel',
  DOCUMENTS: 'Documents',
  BUILDING_INFRA: 'Building & Labs',
  POWER_NETWORK: 'Power & Network',
  BANK_DETAILS: 'Bank Details',
};

export interface AttachmentSnapshot {
  kind: 'document' | 'media';
  id: string;
  fileName: string;
  version: number;
  fileUrl: string;
  mimeType: string;
  uploadedAt: string;
}

export interface ReworkHistoryItem {
  id: string;
  centreId: string;
  centreCode: string;
  centreName: string;
  submoduleKey: string;
  moduleLabel: string;
  fieldKey: string;
  fieldLabel: string;
  attachmentName: string | null;
  originalValue: string | AttachmentSnapshot | null;
  reworkRemark: string;
  raisedByAuditorName: string;
  raisedAt: string;
  reworkStatus: 'Pending Centre Action' | 'Resubmitted' | 'Verified' | 'Further Rework';
  updatedValue: string | AttachmentSnapshot | null;
  resubmittedAt: string | null;
  verifiedAt: string | null;
  verifiedByName: string | null;
}

function formatFieldLabel(key: string): string {
  if (!key) return 'Section Overview';
  return key
    .replace(/([A-Z])/g, ' $1')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function toDocSnapshot(d: any): AttachmentSnapshot {
  return {
    kind: 'document',
    id: d.id,
    fileName: d.fileName,
    version: d.version || 1,
    fileUrl: `/api/v1/centre/documents/${d.id}/download`,
    mimeType: d.mimeType || 'application/pdf',
    uploadedAt: d.createdAt ? new Date(d.createdAt).toISOString() : new Date().toISOString(),
  };
}

function toMediaSnapshot(m: any): AttachmentSnapshot {
  return {
    kind: 'media',
    id: m.id,
    fileName: m.fileName,
    version: m.version || 1,
    fileUrl: `/api/v1/centre/media/${m.id}`,
    mimeType: m.mimeType || 'image/jpeg',
    uploadedAt: m.createdAt ? new Date(m.createdAt).toISOString() : new Date().toISOString(),
  };
}

export function haversineDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function extractCentreCoordinates(centre: {
  latitude?: number | null;
  longitude?: number | null;
  googleMapLink?: string | null;
}): { latitude: number; longitude: number } | null {
  if (
    typeof centre.latitude === 'number' &&
    typeof centre.longitude === 'number' &&
    !Number.isNaN(centre.latitude) &&
    !Number.isNaN(centre.longitude)
  ) {
    return { latitude: centre.latitude, longitude: centre.longitude };
  }
  const link = centre.googleMapLink || '';
  const match =
    link.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/) ||
    link.match(/[?&](?:q|ll)=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (match) {
    const lat = parseFloat(match[1]);
    const lng = parseFloat(match[2]);
    if (!Number.isNaN(lat) && !Number.isNaN(lng)) {
      return { latitude: lat, longitude: lng };
    }
  }
  return null;
}

export class AuditService {
  /**
   * Returns all rework items raised across centres assigned to the logged-in AUDITOR
   * (or all centres with rework for ADMIN), including before/after values and versioned files.
   */
  static async getReworkHistory(
    userId: string,
    userRole: string,
    filters: {
      centreId?: string;
      submoduleKey?: string;
      reworkStatus?: string;
      search?: string;
    }
  ) {
    // 1. Resolve assigned centres for this auditor
    const assignments = await prisma.auditAssignment.findMany({
      where: userRole === Role.ADMIN ? {} : { auditorId: userId },
      select: { centreId: true },
    });

    const assignedCentreIds = Array.from(new Set(assignments.map((a) => a.centreId)));

    if (assignedCentreIds.length === 0) {
      return {
        items: [],
        summary: { total: 0, awaitingCentre: 0, resubmitted: 0, verified: 0 },
        assignedCentres: [],
      };
    }

    // 2. Fetch assigned centres with reviews, all document/media versions, and related fields
    const centres = await prisma.centre.findMany({
      where: { id: { in: assignedCentreIds } },
      select: {
        id: true,
        centreCode: true,
        centreName: true,
        centreStatus: true,
        reworkRemarks: true,
        updatedAt: true,
        infrastructure: true,
        bankAccount: {
          select: {
            accountName: true,
            bankName: true,
            branchName: true,
            accountNumber: true,
            ifscCode: true,
            accountType: true,
            verificationStatus: true,
          },
        },
        submoduleReviews: {
          orderBy: { updatedAt: 'desc' },
          include: {
            reviewedBy: { select: { id: true, name: true, email: true } },
            pmApprovedBy: { select: { id: true, name: true, email: true } },
          },
        },
        documents: {
          orderBy: [{ documentType: 'asc' }, { version: 'desc' }, { createdAt: 'desc' }],
          select: {
            id: true,
            documentType: true,
            documentName: true,
            fileName: true,
            mimeType: true,
            status: true,
            rejectionReason: true,
            remarks: true,
            version: true,
            isActive: true,
            replacedById: true,
            createdAt: true,
            updatedAt: true,
          },
        },
        mediaAssets: {
          orderBy: [{ fieldKey: 'asc' }, { version: 'desc' }, { createdAt: 'desc' }],
          select: {
            id: true,
            entityType: true,
            entityId: true,
            fieldKey: true,
            fileName: true,
            mimeType: true,
            status: true,
            reworkReason: true,
            version: true,
            isActive: true,
            replacedById: true,
            createdAt: true,
            updatedAt: true,
          },
        },
      },
    });

    // 3. Fetch relevant AuditLog entries for these centres
    const auditLogs = await prisma.auditLog.findMany({
      where: {
        action: {
          in: [
            'SUBMODULE_REVIEW_UPDATED',
            'AUDITOR_REWORK_CHECKED',
            'FIELD_CHECK_REWORK',
            'FIELD_CHECK_VERIFIED',
            'DOCUMENT_REJECTED',
            'DOCUMENT_UPLOADED',
            'MEDIA_ASSET_UPLOADED',
            'CENTRE_SUBMITTED',
            'DRAFT_SAVED',
          ],
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 500,
      include: {
        user: { select: { id: true, name: true, email: true, role: true } },
      },
    });

    const centreIdSet = new Set(assignedCentreIds);
    const logsByCentre = new Map<string, any[]>();
    for (const log of auditLogs) {
      const details: any = log.details && typeof log.details === 'object' ? log.details : {};
      const cid = details.centreId || (log.entity === 'Centre' ? log.entityId : null);
      if (!cid || !centreIdSet.has(cid)) continue;
      if (!logsByCentre.has(cid)) logsByCentre.set(cid, []);
      logsByCentre.get(cid)!.push(log);
    }

    const allItems: ReworkHistoryItem[] = [];

    for (const c of centres) {
      const cLogs = logsByCentre.get(c.id) || [];

      // Latest centre submission or draft save timestamps
      const latestSubmitLog = cLogs.find((l) => l.action === 'CENTRE_SUBMITTED' || l.action === 'DRAFT_SAVED');

      // A. Submodule & Section Review Rework Items
      for (const rev of c.submoduleReviews || []) {
        // Find if this submodule has or ever had REWORK_REQUIRED
        const reworkLogs = cLogs.filter(
          (l) =>
            (l.action === 'SUBMODULE_REVIEW_UPDATED' || l.action === 'FIELD_CHECK_REWORK') &&
            l.details?.submoduleKey === rev.submoduleKey &&
            (l.details?.sectionKey || '') === (rev.sectionKey || '') &&
            (l.details?.status === 'REWORK_REQUIRED' || l.action === 'FIELD_CHECK_REWORK')
        );

        if (rev.status !== 'REWORK_REQUIRED' && reworkLogs.length === 0) {
          continue;
        }

        const latestReworkLog = reworkLogs[0];
        const raisedAtDate = latestReworkLog?.createdAt || rev.reviewedAt || rev.createdAt;
        const raisedAtIso = new Date(raisedAtDate).toISOString();
        const reworkRemark =
          rev.reworkReason || latestReworkLog?.details?.reworkReason || 'Clarification / Rework requested';
        const raisedByName =
          latestReworkLog?.user?.name ||
          latestReworkLog?.userEmail ||
          rev.reviewedBy?.name ||
          rev.reviewedBy?.email ||
          'Auditor';

        // Check if centre resubmitted / uploaded anything after raisedAt
        const postReworkLogs = cLogs.filter(
          (l) =>
            new Date(l.createdAt).getTime() > new Date(raisedAtDate).getTime() &&
            ['CENTRE_SUBMITTED', 'DRAFT_SAVED', 'DOCUMENT_UPLOADED', 'MEDIA_ASSET_UPLOADED'].includes(l.action)
        );
        const auditorCheckedLog = cLogs.find(
          (l) =>
            new Date(l.createdAt).getTime() >= new Date(raisedAtDate).getTime() &&
            (l.action === 'AUDITOR_REWORK_CHECKED' || l.action === 'FIELD_CHECK_VERIFIED') &&
            l.details?.submoduleKey === rev.submoduleKey &&
            (l.details?.sectionKey || '') === (rev.sectionKey || '')
        );

        let reworkStatus: ReworkHistoryItem['reworkStatus'] = 'Pending Centre Action';
        let verifiedAt: string | null = null;
        let verifiedByName: string | null = null;
        let resubmittedAt: string | null = postReworkLogs[0]
          ? new Date(postReworkLogs[0].createdAt).toISOString()
          : null;

        if (rev.status === 'VERIFIED' || (rev.status === 'PM_REVIEW' && auditorCheckedLog)) {
          reworkStatus = 'Verified';
          verifiedAt = new Date(auditorCheckedLog?.createdAt || rev.pmApprovedAt || rev.reviewedAt || rev.updatedAt).toISOString();
          verifiedByName =
            auditorCheckedLog?.user?.name ||
            rev.pmApprovedBy?.name ||
            rev.reviewedBy?.name ||
            'Reviewer';
        } else if (rev.status === 'REWORK_REQUIRED') {
          if (reworkLogs.length > 1 && postReworkLogs.length === 0) {
            reworkStatus = 'Further Rework';
          } else if (postReworkLogs.length > 0) {
            reworkStatus = 'Resubmitted';
          } else {
            reworkStatus = 'Pending Centre Action';
          }
        } else if (['SUBMITTED', 'UNDER_AUDIT', 'PM_REVIEW'].includes(rev.status)) {
          reworkStatus = 'Resubmitted';
          if (!resubmittedAt && latestSubmitLog) {
            resubmittedAt = new Date(latestSubmitLog.createdAt).toISOString();
          }
        }

        const sectionLabel =
          latestReworkLog?.details?.itemLabel ||
          (rev.sectionKey ? formatFieldLabel(rev.sectionKey) : 'Full Submodule');

        allItems.push({
          id: `rev-${rev.id}`,
          centreId: c.id,
          centreCode: c.centreCode,
          centreName: c.centreName,
          submoduleKey: rev.submoduleKey,
          moduleLabel: MODULE_LABELS[rev.submoduleKey] || rev.submoduleKey,
          fieldKey: rev.sectionKey || rev.submoduleKey,
          fieldLabel: sectionLabel,
          attachmentName: null,
          originalValue: latestReworkLog?.details?.originalValue ?? 'Flagged during audit inspection',
          reworkRemark,
          raisedByAuditorName: raisedByName,
          raisedAt: raisedAtIso,
          reworkStatus,
          updatedValue:
            postReworkLogs.length > 0 || reworkStatus === 'Resubmitted' || reworkStatus === 'Verified'
              ? `Updated by centre (${postReworkLogs[0]?.action || rev.status})`
              : null,
          resubmittedAt,
          verifiedAt,
          verifiedByName,
        });
      }

      // B. Document Version & Rejection Rework Items
      const docsByType = new Map<string, any[]>();
      for (const d of c.documents || []) {
        if (!docsByType.has(d.documentType)) docsByType.set(d.documentType, []);
        docsByType.get(d.documentType)!.push(d);
      }

      for (const [docType, versions] of docsByType.entries()) {
        // Versions sorted newest first
        const latestDoc = versions[0];
        const rejectedOrArchived = versions.filter((v) => v.status === 'Rejected' || !v.isActive);
        if (rejectedOrArchived.length === 0) continue;

        const oldDoc = rejectedOrArchived[0];
        const hasNewer = latestDoc.id !== oldDoc.id && latestDoc.version > oldDoc.version;
        const docRejectLog = cLogs.find(
          (l) => l.action === 'DOCUMENT_REJECTED' && l.details?.documentType === docType
        );

        const raisedAtIso = new Date(docRejectLog?.createdAt || oldDoc.updatedAt || oldDoc.createdAt).toISOString();
        let reworkStatus: ReworkHistoryItem['reworkStatus'] = 'Pending Centre Action';
        if (latestDoc.status === 'Verified') {
          reworkStatus = 'Verified';
        } else if (hasNewer) {
          reworkStatus = 'Resubmitted';
        }

        allItems.push({
          id: `doc-${oldDoc.id}`,
          centreId: c.id,
          centreCode: c.centreCode,
          centreName: c.centreName,
          submoduleKey: 'DOCUMENTS',
          moduleLabel: MODULE_LABELS.DOCUMENTS,
          fieldKey: docType,
          fieldLabel: oldDoc.documentName || formatFieldLabel(docType),
          attachmentName: oldDoc.documentName || oldDoc.fileName,
          originalValue: toDocSnapshot(oldDoc),
          reworkRemark: oldDoc.rejectionReason || docRejectLog?.details?.rejectionReason || 'Document replaced / re-upload requested',
          raisedByAuditorName: docRejectLog?.user?.name || docRejectLog?.userEmail || 'Reviewer',
          raisedAt: raisedAtIso,
          reworkStatus,
          updatedValue: hasNewer ? toDocSnapshot(latestDoc) : null,
          resubmittedAt: hasNewer ? new Date(latestDoc.createdAt).toISOString() : null,
          verifiedAt: latestDoc.status === 'Verified' && latestDoc.updatedAt ? new Date(latestDoc.updatedAt).toISOString() : null,
          verifiedByName: null,
        });
      }

      // C. Media Asset Version & Rework Items
      const mediaByKey = new Map<string, any[]>();
      for (const m of c.mediaAssets || []) {
        const groupKey = `${m.entityType}:${m.entityId}:${m.fieldKey}`;
        if (!mediaByKey.has(groupKey)) mediaByKey.set(groupKey, []);
        mediaByKey.get(groupKey)!.push(m);
      }

      for (const [, versions] of mediaByKey.entries()) {
        const latestMedia = versions[0];
        const flaggedOld = versions.filter((v) => v.status === 'ReworkRequired' || v.status === 'Rejected' || !v.isActive);
        if (flaggedOld.length === 0) continue;

        const oldMedia = flaggedOld[0];
        const hasNewer = latestMedia.id !== oldMedia.id && latestMedia.version > oldMedia.version;

        let reworkStatus: ReworkHistoryItem['reworkStatus'] = 'Pending Centre Action';
        if (latestMedia.status === 'Verified') {
          reworkStatus = 'Verified';
        } else if (hasNewer) {
          reworkStatus = 'Resubmitted';
        }

        allItems.push({
          id: `media-${oldMedia.id}`,
          centreId: c.id,
          centreCode: c.centreCode,
          centreName: c.centreName,
          submoduleKey: oldMedia.entityType === 'POWER_NETWORK' ? 'POWER_NETWORK' : 'BUILDING_INFRA',
          moduleLabel: oldMedia.entityType === 'POWER_NETWORK' ? MODULE_LABELS.POWER_NETWORK : MODULE_LABELS.BUILDING_INFRA,
          fieldKey: oldMedia.fieldKey,
          fieldLabel: formatFieldLabel(oldMedia.fieldKey),
          attachmentName: oldMedia.fileName,
          originalValue: toMediaSnapshot(oldMedia),
          reworkRemark: oldMedia.reworkReason || 'Media asset replaced / updated by centre',
          raisedByAuditorName: 'Auditor',
          raisedAt: new Date(oldMedia.updatedAt || oldMedia.createdAt).toISOString(),
          reworkStatus,
          updatedValue: hasNewer ? toMediaSnapshot(latestMedia) : null,
          resubmittedAt: hasNewer ? new Date(latestMedia.createdAt).toISOString() : null,
          verifiedAt: latestMedia.status === 'Verified' && latestMedia.updatedAt ? new Date(latestMedia.updatedAt).toISOString() : null,
          verifiedByName: null,
        });
      }
    }

    // Sort newest raisedAt first
    allItems.sort((a, b) => new Date(b.raisedAt).getTime() - new Date(a.raisedAt).getTime());

    const summary = {
      total: allItems.length,
      awaitingCentre: allItems.filter((i) => i.reworkStatus === 'Pending Centre Action' || i.reworkStatus === 'Further Rework').length,
      resubmitted: allItems.filter((i) => i.reworkStatus === 'Resubmitted').length,
      verified: allItems.filter((i) => i.reworkStatus === 'Verified').length,
    };

    // Apply filters
    let filtered = allItems;
    if (filters.centreId && filters.centreId !== 'All') {
      filtered = filtered.filter((i) => i.centreId === filters.centreId);
    }
    if (filters.submoduleKey && filters.submoduleKey !== 'All') {
      filtered = filtered.filter((i) => i.submoduleKey === filters.submoduleKey);
    }
    if (filters.reworkStatus && filters.reworkStatus !== 'All') {
      filtered = filtered.filter((i) => i.reworkStatus === filters.reworkStatus);
    }
    if (filters.search && filters.search.trim()) {
      const q = filters.search.trim().toLowerCase();
      filtered = filtered.filter(
        (i) =>
          i.centreName.toLowerCase().includes(q) ||
          i.centreCode.toLowerCase().includes(q) ||
          i.fieldLabel.toLowerCase().includes(q) ||
          i.reworkRemark.toLowerCase().includes(q) ||
          (i.attachmentName && i.attachmentName.toLowerCase().includes(q))
      );
    }

    return {
      items: filtered,
      summary,
      assignedCentres: centres.map((c) => ({
        id: c.id,
        centreCode: c.centreCode,
        centreName: c.centreName,
      })),
    };
  }

  /**
   * Allows assigned auditor to Mark Checked or Raise Further Rework on a rework item.
   */
  static async reviewReworkItem(
    callerUserId: string,
    callerRole: string,
    callerEmail: string,
    centreId: string,
    input: {
      submoduleKey: string;
      sectionKey?: string;
      action: 'MARK_CHECKED' | 'RAISE_REWORK';
      reworkReason?: string;
    }
  ) {
    if (callerRole !== Role.ADMIN) {
      const assignment = await prisma.auditAssignment.findFirst({
        where: { centreId, auditorId: callerUserId },
      });
      if (!assignment) {
        throw new Error('Access denied: This centre is not assigned to you.');
      }
    }

    if (input.action === 'RAISE_REWORK' && (!input.reworkReason || !input.reworkReason.trim())) {
      throw new Error('A rework reason is mandatory when raising further rework.');
    }

    const sectionKey = input.sectionKey || '';
    const nextStatus = input.action === 'MARK_CHECKED' ? 'PM_REVIEW' : 'REWORK_REQUIRED';

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.centreSubmoduleReview.findUnique({
        where: {
          centreId_submoduleKey_sectionKey: {
            centreId,
            submoduleKey: input.submoduleKey,
            sectionKey,
          },
        },
      });

      const now = new Date();
      let review;
      if (existing) {
        review = await tx.centreSubmoduleReview.update({
          where: { id: existing.id },
          data: {
            status: nextStatus,
            reworkReason: input.action === 'RAISE_REWORK' ? input.reworkReason!.trim() : null,
            reviewedById: callerUserId,
            reviewedAt: now,
          },
        });
      } else {
        review = await tx.centreSubmoduleReview.create({
          data: {
            centreId,
            submoduleKey: input.submoduleKey,
            sectionKey,
            status: nextStatus,
            reworkReason: input.action === 'RAISE_REWORK' ? input.reworkReason!.trim() : null,
            reviewedById: callerUserId,
            reviewedAt: now,
          },
        });
      }

      if (input.action === 'RAISE_REWORK') {
        await tx.centre.update({
          where: { id: centreId },
          data: {
            centreStatus: 'Rework Required',
            rejectionReason: `[${input.submoduleKey}${sectionKey ? `:${sectionKey}` : ''}] ${input.reworkReason!.trim()}`,
          },
        });
      }

      await tx.auditLog.create({
        data: {
          userId: callerUserId,
          userEmail: callerEmail,
          action: input.action === 'MARK_CHECKED' ? 'AUDITOR_REWORK_CHECKED' : 'SUBMODULE_REVIEW_UPDATED',
          entity: 'CentreSubmoduleReview',
          entityId: review.id,
          details: {
            centreId,
            submoduleKey: input.submoduleKey,
            sectionKey,
            status: nextStatus,
            reworkReason: input.reworkReason?.trim() || null,
          },
        },
      });

      return review;
    });

    if (input.action === 'RAISE_REWORK') {
      await NotificationService.notifyCentreUsers({
        centreId,
        category: 'ONBOARDING',
        title: `Further Rework Requested (${input.submoduleKey})`,
        message: `Auditor requested rework on ${input.submoduleKey}: ${input.reworkReason!.trim()}`,
        actionUrl: '/centre/profile',
        entityId: centreId,
      });
    }

    return result;
  }

  /**
   * Lists all AuditAssignments & assigned centres for the logged-in AUDITOR (or all for ADMIN).
   */
  static async getAssignedCentres(userId: string, userRole: string) {
    const assignments = await prisma.auditAssignment.findMany({
      where: userRole === Role.ADMIN ? {} : { auditorId: userId },
      orderBy: { createdAt: 'desc' },
      include: {
        project: { select: { id: true, name: true, projectCode: true } },
        auditor: { select: { id: true, name: true, email: true } },
        centre: {
          select: {
            id: true,
            centreCode: true,
            centreName: true,
            centreCategory: true,
            regionId: true,
            stateName: true,
            cityName: true,
            centreAddress: true,
            centreStatus: true,
            eligibilityStatus: true,
            googleMapLink: true,
            latitude: true,
            longitude: true,
            updatedAt: true,
            capacity: { select: { totalSystems: true, examNodes: true } },
          },
        },
      },
    });

    return assignments;
  }

  /**
   * Lists all AuditAssignments for PM / Admin / Operations Audit Console (including PM Review flow).
   */
  static async listAllAssignments(filters: { status?: string; auditType?: string; search?: string }) {
    const where: any = {};
    if (filters.status && filters.status !== 'ALL') {
      where.status = filters.status;
    }
    if (filters.auditType && filters.auditType !== 'ALL') {
      where.auditType = filters.auditType;
    }

    const assignments = await prisma.auditAssignment.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        project: { select: { id: true, name: true, projectCode: true } },
        auditor: { select: { id: true, name: true, email: true } },
        centre: {
          select: {
            id: true,
            centreCode: true,
            centreName: true,
            cityName: true,
            stateName: true,
            centreStatus: true,
            capacity: { select: { totalSystems: true, examNodes: true } },
          },
        },
      },
    });

    if (filters.search && filters.search.trim()) {
      const q = filters.search.trim().toLowerCase();
      return assignments.filter(
        (a) =>
          a.assignmentCode.toLowerCase().includes(q) ||
          (a.centre?.centreName || '').toLowerCase().includes(q) ||
          (a.centre?.centreCode || '').toLowerCase().includes(q) ||
          (a.auditor?.name || '').toLowerCase().includes(q)
      );
    }
    return assignments;
  }

  /**
   * Online Audit Completion: transitions Online Audit to ONLINE_VERIFICATION_COMPLETE or REWORK_REQUIRED.
   */
  static async completeOnlineAudit(
    callerUserId: string,
    callerRole: string,
    callerEmail: string,
    centreId: string,
    input: { outcome: 'ONLINE_VERIFICATION_COMPLETE' | 'REWORK_REQUIRED'; remarks?: string }
  ) {
    await this.assertAuditorAccess(callerUserId, callerRole, centreId);

    if (input.outcome === 'REWORK_REQUIRED' && (!input.remarks || !input.remarks.trim())) {
      throw new Error('Remarks are mandatory when flagging Online Audit for Rework Required.');
    }

    const centre = await prisma.centre.findUnique({ where: { id: centreId } });
    if (!centre) throw new Error('Centre not found');

    const latestOnline = await prisma.auditAssignment.findFirst({
      where: {
        centreId,
        auditType: 'ONLINE',
        ...(callerRole === Role.ADMIN ? {} : { auditorId: callerUserId }),
      },
      orderBy: { createdAt: 'desc' },
    });

    const now = new Date();
    const isComplete = input.outcome === 'ONLINE_VERIFICATION_COMPLETE';

    const updated = await prisma.$transaction(async (tx) => {
      if (latestOnline) {
        await tx.auditAssignment.update({
          where: { id: latestOnline.id },
          data: {
            status: input.outcome,
            findingsSummary: input.remarks?.trim() || latestOnline.findingsSummary,
            completedAt: isComplete ? now : null,
          },
        });
      }

      const updatedCentre = await tx.centre.update({
        where: { id: centreId },
        data: {
          centreStatus: isComplete ? 'Online Verification Complete' : 'Rework Required',
          rejectionReason: isComplete ? null : input.remarks!.trim(),
        },
      });

      await tx.auditLog.create({
        data: {
          userId: callerUserId,
          userEmail: callerEmail,
          action: isComplete ? 'ONLINE_VERIFICATION_COMPLETE' : 'ONLINE_AUDIT_REWORK_REQUIRED',
          entity: 'Centre',
          entityId: centreId,
          details: {
            centreId,
            assignmentId: latestOnline?.id || null,
            outcome: input.outcome,
            remarks: input.remarks?.trim() || null,
          },
        },
      });

      return updatedCentre;
    });

    if (isComplete) {
      await NotificationService.notifyRole({
        roles: [Role.PM, Role.ADMIN],
        category: 'ONBOARDING',
        title: `Online Verification Complete — ${centre.centreName}`,
        message: `Auditor completed Online Verification for ${centre.centreName} (${centre.centreCode}). Ready for PM Review.`,
        actionUrl: '/pm/audit',
        entityId: centreId,
      });
    } else {
      await NotificationService.notifyCentreUsers({
        centreId,
        category: 'ONBOARDING',
        title: 'Online Audit: Rework Required',
        message: `Auditor flagged ${centre.centreName} for rework: ${input.remarks!.trim()}`,
        actionUrl: '/centre/profile',
        entityId: centreId,
      });
    }

    return updated;
  }

  /**
   * PM Reviews Auditor's Work for Online Verification Complete centres.
   */
  static async pmReviewAuditorWork(
    pmUserId: string,
    pmEmail: string,
    assignmentId: string,
    input: { decision: 'APPROVE_FOR_PHYSICAL' | 'REQUEST_RE_AUDIT'; remarks?: string }
  ) {
    const assignment = await prisma.auditAssignment.findUnique({
      where: { id: assignmentId },
      include: { centre: true },
    });
    if (!assignment) throw new Error('Audit assignment not found');

    const isApprove = input.decision === 'APPROVE_FOR_PHYSICAL';
    if (!isApprove && (!input.remarks || !input.remarks.trim())) {
      throw new Error('Remarks are mandatory when requesting re-audit.');
    }

    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.auditAssignment.update({
        where: { id: assignmentId },
        data: {
          status: isApprove ? 'PM_APPROVED' : 'ReworkRequired',
          findingsSummary: input.remarks?.trim()
            ? `[PM Review] ${input.remarks.trim()}`
            : assignment.findingsSummary,
        },
      });

      await tx.auditLog.create({
        data: {
          userId: pmUserId,
          userEmail: pmEmail,
          action: 'PM_REVIEWED_AUDITOR_WORK',
          entity: 'Centre',
          entityId: assignment.centreId,
          details: {
            assignmentId,
            decision: input.decision,
            remarks: input.remarks?.trim() || null,
          },
        },
      });

      return saved;
    });

    if (assignment.auditorId) {
      await NotificationService.notifyUser({
        userId: assignment.auditorId,
        category: 'ONBOARDING',
        title: isApprove
          ? `PM Approved Online Audit — ${assignment.centre.centreName}`
          : `PM Requested Re-Audit — ${assignment.centre.centreName}`,
        message: isApprove
          ? `PM reviewed and approved your online verification for ${assignment.centre.centreName}.`
          : `PM requested re-audit: ${input.remarks!.trim()}`,
        actionUrl: '/auditor',
        entityId: assignmentId,
      });
    }

    return updated;
  }

  /**
   * Physical Audit Unlock (2 conditions):
   * 1) Priority === 'Critical' -> unlocked immediately.
   * 2) High/Medium/Low -> Haversine distance <= 1000 meters from Centre coordinates.
   */
  static async unlockPhysicalAudit(
    callerUserId: string,
    callerRole: string,
    callerEmail: string,
    centreId: string,
    coords: { latitude: number; longitude: number }
  ) {
    await this.assertAuditorAccess(callerUserId, callerRole, centreId);

    const [centre, assignment] = await Promise.all([
      prisma.centre.findUnique({
        where: { id: centreId },
        select: { id: true, centreCode: true, centreName: true, latitude: true, longitude: true, googleMapLink: true },
      }),
      prisma.auditAssignment.findFirst({
        where: {
          centreId,
          auditType: 'PHYSICAL',
          ...(callerRole === Role.ADMIN ? {} : { auditorId: callerUserId }),
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    if (!centre) throw new Error('Centre not found');
    if (!assignment) throw new Error('No Physical Audit assignment found for this centre.');
    if (assignment.status === 'PHYSICAL_AUDIT_COMPLETE_LOCKED') {
      throw new Error('Physical Audit is already completed and locked (Read-only).');
    }

    const now = new Date();
    if (assignment.priority === 'Critical') {
      const updated = await prisma.auditAssignment.update({
        where: { id: assignment.id },
        data: {
          isPhysicalLocked: false,
          unlockReason: 'CRITICAL_PRIORITY_OVERRIDE',
          unlockedAt: assignment.unlockedAt || now,
        },
      });
      return { unlocked: true, unlockReason: 'CRITICAL_PRIORITY_OVERRIDE', distanceMeters: null, assignment: updated };
    }

    const centreCoords = extractCentreCoordinates(centre);
    if (!centreCoords) {
      throw new Error(
        'Centre GPS coordinates are not available on the centre profile. Contact PM/Admin to update coordinates or assign Critical priority.'
      );
    }

    const distanceMeters = Math.round(
      haversineDistanceMeters(coords.latitude, coords.longitude, centreCoords.latitude, centreCoords.longitude)
    );

    if (distanceMeters > 1000) {
      await prisma.auditAssignment.update({
        where: { id: assignment.id },
        data: {
          isPhysicalLocked: true,
          verifiedLatitude: coords.latitude,
          verifiedLongitude: coords.longitude,
          verifiedDistanceMeters: distanceMeters,
        },
      });
      throw new Error(
        `Physical Audit remains locked: You are ${distanceMeters} meters away from the centre (must be within 1000 meters).`
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.auditAssignment.update({
        where: { id: assignment.id },
        data: {
          isPhysicalLocked: false,
          unlockReason: 'GEOFENCE_VERIFIED',
          verifiedLatitude: coords.latitude,
          verifiedLongitude: coords.longitude,
          verifiedDistanceMeters: distanceMeters,
          unlockedAt: now,
        },
      });

      await tx.auditLog.create({
        data: {
          userId: callerUserId,
          userEmail: callerEmail,
          action: 'PHYSICAL_AUDIT_UNLOCKED',
          entity: 'Centre',
          entityId: centreId,
          details: {
            assignmentId: assignment.id,
            distanceMeters,
            latitude: coords.latitude,
            longitude: coords.longitude,
          },
        },
      });

      return saved;
    });

    return {
      unlocked: true,
      unlockReason: 'GEOFENCE_VERIFIED',
      distanceMeters,
      assignment: updated,
    };
  }

  private static async assertAuditorAccess(userId: string, userRole: string, centreId: string) {
    if (userRole === Role.ADMIN) return;
    const assignment = await prisma.auditAssignment.findFirst({
      where: { centreId, auditorId: userId },
      select: { id: true },
    });
    if (!assignment) {
      throw new Error('Access denied: This centre is not assigned to you.');
    }
  }

  /**
   * Returns full centre form data + granular field/photo/document check states.
   */
  static async getCentreFormCheck(userId: string, userRole: string, centreId: string) {
    await this.assertAuditorAccess(userId, userRole, centreId);

    const centre = await prisma.centre.findUnique({
      where: { id: centreId },
      include: {
        contacts: true,
        capacity: true,
        infrastructure: true,
        bankAccount: true,
        documents: {
          where: { isActive: true },
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            documentType: true,
            documentName: true,
            fileName: true,
            mimeType: true,
            status: true,
            rejectionReason: true,
            remarks: true,
            version: true,
            createdAt: true,
          },
        },
        mediaAssets: {
          where: { isActive: true },
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            entityType: true,
            entityId: true,
            fieldKey: true,
            assetCategory: true,
            fileName: true,
            mimeType: true,
            status: true,
            reworkReason: true,
            version: true,
            createdAt: true,
          },
        },
        buildings: {
          orderBy: { buildingOrder: 'asc' },
          include: {
            floors: {
              orderBy: { floorOrder: 'asc' },
              include: { labs: { orderBy: { labOrder: 'asc' } } },
            },
          },
        },
        submoduleReviews: true,
      },
    });

    if (!centre) throw new Error('Centre not found');

    const maskedBank = centre.bankAccount
      ? {
          ...centre.bankAccount,
          accountNumber:
            centre.bankAccount.accountNumber && centre.bankAccount.accountNumber.length > 4
              ? `XXXX XXXX ${centre.bankAccount.accountNumber.slice(-4)}`
              : centre.bankAccount.accountNumber,
        }
      : null;

    return {
      ...centre,
      bankAccount: maskedBank,
      documents: (centre.documents || []).map((d) => ({
        ...d,
        fileUrl: `/api/v1/centre/documents/${d.id}/download`,
      })),
      mediaAssets: (centre.mediaAssets || []).map((m) => ({
        ...m,
        fileUrl: `/api/v1/centre/media/${m.id}`,
      })),
    };
  }

  /**
   * Persists Verify or Rework action on any individual field, photo, or document.
   */
  static async submitFieldCheck(
    callerUserId: string,
    callerRole: string,
    callerEmail: string,
    centreId: string,
    input: {
      submoduleKey: string;
      itemKey: string;
      itemType: 'FIELD' | 'PHOTO' | 'DOCUMENT';
      itemLabel: string;
      action: 'VERIFY' | 'REWORK';
      originalValue?: string | null;
      remark?: string;
      targetId?: string;
    }
  ) {
    await this.assertAuditorAccess(callerUserId, callerRole, centreId);

    if (input.action === 'REWORK' && (!input.remark || !input.remark.trim())) {
      throw new Error('A rework remark is mandatory when flagging an item for rework.');
    }

    const nextStatus = input.action === 'VERIFY' ? 'VERIFIED' : 'REWORK_REQUIRED';
    const cleanRemark = input.remark?.trim() || null;
    const now = new Date();

    const review = await prisma.$transaction(async (tx) => {
      const existing = await tx.centreSubmoduleReview.findUnique({
        where: {
          centreId_submoduleKey_sectionKey: {
            centreId,
            submoduleKey: input.submoduleKey,
            sectionKey: input.itemKey,
          },
        },
      });

      const saved = existing
        ? await tx.centreSubmoduleReview.update({
            where: { id: existing.id },
            data: {
              status: nextStatus,
              reworkReason: input.action === 'REWORK' ? cleanRemark : null,
              reviewedById: callerUserId,
              reviewedAt: now,
            },
          })
        : await tx.centreSubmoduleReview.create({
            data: {
              centreId,
              submoduleKey: input.submoduleKey,
              sectionKey: input.itemKey,
              status: nextStatus,
              reworkReason: input.action === 'REWORK' ? cleanRemark : null,
              reviewedById: callerUserId,
              reviewedAt: now,
            },
          });

      if (input.itemType === 'DOCUMENT' && input.targetId) {
        await tx.centreDocument.update({
          where: { id: input.targetId },
          data: {
            status: input.action === 'VERIFY' ? 'Verified' : 'Rejected',
            rejectionReason: input.action === 'REWORK' ? cleanRemark : null,
            remarks: input.action === 'VERIFY' ? cleanRemark || 'Verified by Auditor' : null,
            verifiedBy: callerEmail,
            verifiedAt: now,
          },
        });
      }

      if (input.itemType === 'PHOTO' && input.targetId) {
        await tx.centreMediaAsset.update({
          where: { id: input.targetId },
          data: {
            status: input.action === 'VERIFY' ? 'Verified' : 'ReworkRequired',
            reworkReason: input.action === 'REWORK' ? cleanRemark : null,
            verifiedById: callerUserId,
            verifiedAt: now,
          },
        });
      }

      await tx.auditLog.create({
        data: {
          userId: callerUserId,
          userEmail: callerEmail,
          action: input.action === 'VERIFY' ? 'FIELD_CHECK_VERIFIED' : 'FIELD_CHECK_REWORK',
          entity: 'Centre',
          entityId: centreId,
          details: {
            centreId,
            submoduleKey: input.submoduleKey,
            sectionKey: input.itemKey,
            itemType: input.itemType,
            itemLabel: input.itemLabel,
            originalValue: input.originalValue ?? null,
            status: nextStatus,
            reworkReason: cleanRemark,
          },
        },
      });

      return saved;
    });

    if (input.action === 'REWORK') {
      await NotificationService.notifyCentreUsers({
        centreId,
        category: 'ONBOARDING',
        title: `Rework Requested: ${input.itemLabel}`,
        message: `Auditor requested rework on ${input.itemLabel}: ${cleanRemark}`,
        actionUrl: '/centre/profile',
        entityId: centreId,
      });
    }

    return review;
  }

  /**
   * Retrieves IP/Network scan history for a centre (Online or Physical Audit).
   */
  static async getIpScans(userId: string, userRole: string, centreId: string, mode: 'online' | 'physical') {
    await this.assertAuditorAccess(userId, userRole, centreId);
    const actionName = mode === 'physical' ? 'PHYSICAL_IP_SCAN_SAVED' : 'ONLINE_IP_SCAN_SAVED';
    const logs = await prisma.auditLog.findMany({
      where: { entity: 'Centre', entityId: centreId, action: actionName },
      orderBy: { createdAt: 'desc' },
      take: 20,
      include: { user: { select: { name: true, email: true } } },
    });
    return {
      latest: logs[0] || null,
      history: logs,
    };
  }

  /**
   * Saves an IP/Network scan result for Online or Physical Audit.
   */
  static async saveIpScan(
    userId: string,
    userRole: string,
    userEmail: string,
    centreId: string,
    mode: 'online' | 'physical',
    payload: Record<string, unknown>
  ) {
    await this.assertAuditorAccess(userId, userRole, centreId);
    const actionName = mode === 'physical' ? 'PHYSICAL_IP_SCAN_SAVED' : 'ONLINE_IP_SCAN_SAVED';
    return prisma.auditLog.create({
      data: {
        userId,
        userEmail,
        action: actionName,
        entity: 'Centre',
        entityId: centreId,
        details: { centreId, mode, ...payload, scannedAt: new Date().toISOString() },
      },
    });
  }

  /**
   * Retrieves Physical Audit form state + centre registration data + physical audit media + lock state.
   */
  static async getPhysicalAudit(userId: string, userRole: string, centreId: string) {
    await this.assertAuditorAccess(userId, userRole, centreId);
    const [centreData, latestLog, physicalAssets, physicalAssignment] = await Promise.all([
      this.getCentreFormCheck(userId, userRole, centreId),
      prisma.auditLog.findFirst({
        where: { entity: 'Centre', entityId: centreId, action: 'PHYSICAL_AUDIT_SUBMITTED' },
        orderBy: { createdAt: 'desc' },
        include: { user: { select: { name: true, email: true } } },
      }),
      prisma.centreMediaAsset.findMany({
        where: { centreId, entityType: 'PHYSICAL_AUDIT', isActive: true },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          fieldKey: true,
          assetCategory: true,
          fileName: true,
          mimeType: true,
          version: true,
          createdAt: true,
        },
      }),
      prisma.auditAssignment.findFirst({
        where: {
          centreId,
          auditType: 'PHYSICAL',
          ...(userRole === Role.ADMIN ? {} : { auditorId: userId }),
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const centreCoordinates = extractCentreCoordinates(centreData);

    // Ensure Critical Priority is never treated as locked prior to completion
    let effectiveAssignment = physicalAssignment;
    if (
      effectiveAssignment &&
      effectiveAssignment.priority === 'Critical' &&
      effectiveAssignment.isPhysicalLocked &&
      effectiveAssignment.status !== 'PHYSICAL_AUDIT_COMPLETE_LOCKED'
    ) {
      effectiveAssignment = await prisma.auditAssignment.update({
        where: { id: effectiveAssignment.id },
        data: {
          isPhysicalLocked: false,
          unlockReason: 'CRITICAL_PRIORITY_OVERRIDE',
          unlockedAt: effectiveAssignment.unlockedAt || new Date(),
        },
      });
    }

    return {
      centre: centreData,
      latestAudit: latestLog,
      assignment: effectiveAssignment,
      centreCoordinates,
      physicalAssets: physicalAssets.map((a) => ({
        ...a,
        fileUrl: `/api/v1/centre/media/${a.id}`,
      })),
    };
  }

  private static async assertPhysicalAuditUnlocked(
    userId: string,
    userRole: string,
    centreId: string
  ) {
    const physicalAssignment = await prisma.auditAssignment.findFirst({
      where: {
        centreId,
        auditType: 'PHYSICAL',
        ...(userRole === Role.ADMIN ? {} : { auditorId: userId }),
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!physicalAssignment) {
      throw new Error('No Physical Audit assignment exists for this centre.');
    }
    if (physicalAssignment.status === 'PHYSICAL_AUDIT_COMPLETE_LOCKED') {
      throw new Error('Physical Audit is already completed and locked (Read-only).');
    }
    if (physicalAssignment.priority !== 'Critical' && physicalAssignment.isPhysicalLocked) {
      throw new Error(
        'Physical Audit is locked. Verify your GPS location within 1000 meters of the centre (or have PM set Critical priority) to unlock.'
      );
    }
    return physicalAssignment;
  }

  /**
   * Persists Physical Audit Form details and locks assignment on final submission.
   */
  static async savePhysicalAudit(
    userId: string,
    userRole: string,
    userEmail: string,
    centreId: string,
    payload: Record<string, any>
  ) {
    await this.assertAuditorAccess(userId, userRole, centreId);
    const physicalAssignment = await this.assertPhysicalAuditUnlocked(userId, userRole, centreId);

    const result = await prisma.$transaction(async (tx) => {
      const log = await tx.auditLog.create({
        data: {
          userId,
          userEmail,
          action: payload.isFinalSubmit ? 'PHYSICAL_AUDIT_COMPLETE_LOCKED' : 'PHYSICAL_AUDIT_SUBMITTED',
          entity: 'Centre',
          entityId: centreId,
          details: { centreId, assignmentId: physicalAssignment.id, ...payload, submittedAt: new Date().toISOString() },
        },
      });

      if (payload.isFinalSubmit) {
        await tx.auditAssignment.update({
          where: { id: physicalAssignment.id },
          data: {
            status: 'PHYSICAL_AUDIT_COMPLETE_LOCKED',
            isPhysicalLocked: true,
            completedAt: new Date(),
            complianceScore: payload.complianceScore !== undefined ? Number(payload.complianceScore) : null,
            findingsSummary: payload.auditorNotes || physicalAssignment.findingsSummary,
          },
        });

        await tx.centre.update({
          where: { id: centreId },
          data: { centreStatus: 'Physical Audit Complete' },
        });
      }

      return log;
    });

    return result;
  }

  /**
   * Uploads a Physical Audit photo or document directly for an assigned centre.
   */
  static async uploadPhysicalAuditAsset(
    userId: string,
    userRole: string,
    userEmail: string,
    centreId: string,
    payload: { fieldKey: string; assetCategory: 'PHOTO' | 'DOCUMENT'; fileName: string; fileUrl: string; mimeType: string }
  ) {
    await this.assertAuditorAccess(userId, userRole, centreId);
    await this.assertPhysicalAuditUnlocked(userId, userRole, centreId);

    const existing = await prisma.centreMediaAsset.findFirst({
      where: { centreId, entityType: 'PHYSICAL_AUDIT', fieldKey: payload.fieldKey, isActive: true },
      orderBy: { version: 'desc' },
    });

    const version = existing ? existing.version + 1 : 1;

    return prisma.$transaction(async (tx) => {
      const created = await tx.centreMediaAsset.create({
        data: {
          centreId,
          entityType: 'PHYSICAL_AUDIT',
          entityId: centreId,
          fieldKey: payload.fieldKey,
          assetCategory: payload.assetCategory,
          fileName: payload.fileName,
          fileUrl: payload.fileUrl,
          mimeType: payload.mimeType,
          version,
          isActive: true,
          uploadedById: userId,
          status: 'Verified',
        },
      });

      if (existing) {
        await tx.centreMediaAsset.update({
          where: { id: existing.id },
          data: { isActive: false, replacedById: created.id },
        });
      }

      await tx.auditLog.create({
        data: {
          userId,
          userEmail,
          action: 'PHYSICAL_AUDIT_ASSET_UPLOADED',
          entity: 'Centre',
          entityId: centreId,
          details: { centreId, assetId: created.id, fieldKey: payload.fieldKey, fileName: payload.fileName, version },
        },
      });

      return {
        ...created,
        fileUrl: `/api/v1/centre/media/${created.id}`,
      };
    });
  }
}
