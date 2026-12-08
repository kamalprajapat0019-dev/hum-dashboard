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
            updatedAt: true,
            capacity: { select: { totalSystems: true, examNodes: true } },
          },
        },
      },
    });

    return assignments;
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
   * Retrieves Physical Audit form state + centre registration data + physical audit media.
   */
  static async getPhysicalAudit(userId: string, userRole: string, centreId: string) {
    await this.assertAuditorAccess(userId, userRole, centreId);
    const [centreData, latestLog, physicalAssets] = await Promise.all([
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
    ]);

    return {
      centre: centreData,
      latestAudit: latestLog,
      physicalAssets: physicalAssets.map((a) => ({
        ...a,
        fileUrl: `/api/v1/centre/media/${a.id}`,
      })),
    };
  }

  /**
   * Persists Physical Audit Form details and updates AuditAssignment score/status.
   */
  static async savePhysicalAudit(
    userId: string,
    userRole: string,
    userEmail: string,
    centreId: string,
    payload: Record<string, any>
  ) {
    await this.assertAuditorAccess(userId, userRole, centreId);

    const result = await prisma.$transaction(async (tx) => {
      const log = await tx.auditLog.create({
        data: {
          userId,
          userEmail,
          action: 'PHYSICAL_AUDIT_SUBMITTED',
          entity: 'Centre',
          entityId: centreId,
          details: { centreId, ...payload, submittedAt: new Date().toISOString() },
        },
      });

      if (payload.isFinalSubmit) {
        await tx.auditAssignment.updateMany({
          where: userRole === Role.ADMIN ? { centreId } : { centreId, auditorId: userId },
          data: {
            status: 'Completed',
            complianceScore: payload.complianceScore !== undefined ? Number(payload.complianceScore) : null,
            findingsSummary: payload.auditorNotes || null,
          },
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
