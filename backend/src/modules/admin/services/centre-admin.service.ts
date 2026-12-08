import { prisma } from '../../../config/database.js';
import { Prisma, Role } from '@prisma/client';
import { NotificationService } from '../../notifications/notification.service.js';

export class CentreAdminService {
  static async listCentres(params: {
    page: number;
    limit: number;
    search?: string;
    regionId?: string;
    stateId?: string;
    cityId?: string;
    centreCategory?: string;
    status?: string;
    eligibilityStatus?: string;
    clientId?: string;
    sortBy?: 'centreName' | 'centreCode' | 'actualNodes' | 'examNodes' | 'createdAt';
    sortOrder?: 'asc' | 'desc';
  }) {
    const {
      page,
      limit,
      search,
      regionId,
      stateId,
      cityId,
      centreCategory,
      status,
      eligibilityStatus,
      clientId,
      sortBy = 'createdAt',
      sortOrder = 'desc',
    } = params;
    const skip = (page - 1) * limit;

    const conditions: Prisma.CentreWhereInput[] = [];

    if (status && status !== 'All') {
      conditions.push({ centreStatus: status });
    }
    if (eligibilityStatus && eligibilityStatus !== 'All') {
      conditions.push({ eligibilityStatus });
    }
    if (regionId && regionId !== 'All') {
      conditions.push({ regionId });
    }
    if (centreCategory && centreCategory !== 'All') {
      conditions.push({ centreCategory });
    }
    if (stateId && stateId.trim()) {
      const s = stateId.trim();
      conditions.push({
        OR: [
          { stateId: { contains: s } },
          { stateName: { contains: s } },
        ],
      });
    }
    if (cityId && cityId.trim()) {
      const c = cityId.trim();
      conditions.push({
        OR: [
          { cityId: { contains: c } },
          { cityName: { contains: c } },
        ],
      });
    }
    if (clientId && clientId.trim()) {
      const cid = clientId.trim();
      conditions.push({
        OR: [
          { bookings: { some: { project: { clientId: cid } } } },
          { audits: { some: { project: { clientId: cid } } } },
        ],
      });
    }
    if (search && search.trim()) {
      const term = search.trim();
      conditions.push({
        OR: [
          { centreName: { contains: term } },
          { officialEmail: { contains: term } },
          { centreOfficialEmail: { contains: term } },
          { centreCode: { contains: term } },
          { eduCode: { contains: term } },
          { tcCode: { contains: term } },
          { cityName: { contains: term } },
        ],
      });
    }

    const where: Prisma.CentreWhereInput = conditions.length > 0 ? { AND: conditions } : {};

    const orderBy: Prisma.CentreOrderByWithRelationInput =
      sortBy === 'centreName'
        ? { centreName: sortOrder }
        : sortBy === 'centreCode'
          ? { centreCode: sortOrder }
          : sortBy === 'actualNodes'
            ? { capacity: { totalSystems: sortOrder } }
            : sortBy === 'examNodes'
              ? { capacity: { examNodes: sortOrder } }
              : { createdAt: sortOrder };

    const [centres, total] = await Promise.all([
      prisma.centre.findMany({
        where,
        skip,
        take: limit,
        orderBy,
        include: {
          capacity: true,
          contacts: { where: { isPrimary: true } },
          _count: { select: { bookings: true, audits: true } },
        },
      }),
      prisma.centre.count({ where }),
    ]);

    return {
      centres,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  static async createCentre(
    data: Prisma.CentreCreateInput,
    adminUserId: string,
    adminEmail: string
  ) {
    const existing = await prisma.centre.findUnique({
      where: { centreCode: data.centreCode },
    });
    if (existing) {
      throw new Error(`Centre code "${data.centreCode}" already exists`);
    }

    return prisma.$transaction(async (tx: any) => {
      const centre = await tx.centre.create({
        data,
      });

      await tx.auditLog.create({
        data: {
          userId: adminUserId,
          userEmail: adminEmail,
          action: 'CENTRE_CREATED',
          entity: 'Centre',
          entityId: centre.id,
          details: { name: centre.centreName, code: centre.centreCode },
        },
      });

      return centre;
    });
  }

  static async getCentreById(id: string) {
    const centre = await prisma.centre.findUnique({
      where: { id },
      include: {
        contacts: true,
        capacity: true,
        bookings: { include: { project: true } },
        audits: { include: { project: true, auditor: { select: { name: true } } } },
        blacklists: { where: { isActive: true } },
      },
    });

    if (!centre) {
      throw new Error('Centre not found');
    }
    return centre;
  }

  static async updateCentre(
    id: string,
    data: Prisma.CentreUpdateInput,
    adminUserId: string,
    adminEmail: string
  ) {
    const existing = await prisma.centre.findUnique({ where: { id } });
    if (!existing) {
      throw new Error('Centre not found');
    }

    return prisma.$transaction(async (tx: any) => {
      const updated = await tx.centre.update({
        where: { id },
        data,
      });

      await tx.auditLog.create({
        data: {
          userId: adminUserId,
          userEmail: adminEmail,
          action: 'CENTRE_UPDATED',
          entity: 'Centre',
          entityId: id,
          details: JSON.parse(JSON.stringify(data)),
        },
      });

      return updated;
    });
  }

  static async updateCentreStatus(
    id: string,
    status: string,
    reason: string | undefined,
    adminUserId: string,
    adminEmail: string
  ) {
    const existing = await prisma.centre.findUnique({ where: { id } });
    if (!existing) {
      throw new Error('Centre not found');
    }

    return prisma.$transaction(async (tx: any) => {
      const updateData: any = { centreStatus: status };
      if (status === 'Rejected' && reason) {
        updateData.rejectionReason = reason;
      }

      const updated = await tx.centre.update({
        where: { id },
        data: updateData,
      });

      await tx.auditLog.create({
        data: {
          userId: adminUserId,
          userEmail: adminEmail,
          action: `CENTRE_STATUS_${status.toUpperCase().replace(/\s+/g, '_')}`,
          entity: 'Centre',
          entityId: id,
          details: { priorStatus: existing.centreStatus, newStatus: status, reason },
        },
      });

      return updated;
    });
  }

  // ── Centre Master Overview Summary (4 Status Cards per OEMP PDF) ────────
  static async getCentresSummary(clientId?: string) {
    let where: Prisma.CentreWhereInput = {};
    if (clientId) {
      where = {
        OR: [
          { bookings: { some: { project: { clientId } } } },
          { audits: { some: { project: { clientId } } } },
        ],
      };
    }

    const [statusGroups, activeBlacklists, totalCount] = await Promise.all([
      prisma.centre.groupBy({
        by: ['centreStatus'],
        where,
        _count: { _all: true },
      }),
      prisma.blacklistRecord.count({
        where: {
          isActive: true,
          ...(clientId ? { centre: where } : {}),
        },
      }),
      prisma.centre.count({ where }),
    ]);

    const counts: Record<string, number> = {};
    for (const sg of statusGroups) {
      counts[sg.centreStatus] = sg._count._all;
    }

    // FRD Sec. 3.1 Summary Cards:
    // Card 1: All & Registered (plus readyForBooking for backward compatibility)
    // Card 2: Audited & Centre Invited
    // Card 3: Booked & Allocated
    // Card 4: Rejected & Blacklisted
    const all = totalCount;
    const registered = counts['Registered'] || 0;
    const readyForBooking = (counts['Ready to Book'] || 0) + (counts['Approved'] || 0);
    const invited = counts['Invited'] || 0;
    const booked = counts['Booked'] || 0;
    const allocated = counts['Allocated'] || 0;
    const auditorAssigned = counts['Auditor Assigned'] || 0;
    const audited = counts['Audited'] || 0;
    const rejected = counts['Rejected'] || 0;
    const blacklisted = activeBlacklists || (counts['Blacklisted'] || 0);

    return {
      card1: { all, registered, readyForBooking },
      card2: { audited, invited, booked },
      card3: { booked, allocated, auditorAssigned, audited },
      card4: { rejected, blacklisted },
      rawCounts: counts,
    };
  }

  // ── Centre Complete 8-Tab Profile ────────────────────────────────────────
  static async getCentreProfile(
    id: string,
    userRole: string,
    adminUserId: string,
    adminEmail: string
  ) {
    const [centre, activityHistory] = await Promise.all([
      prisma.centre.findUnique({
        where: { id },
        include: {
          contacts: true,
          capacity: true,
          documents: {
            where: { isActive: true },
            orderBy: { createdAt: 'desc' },
            select: {
              id: true,
              centreId: true,
              documentType: true,
              documentName: true,
              fileName: true,
              fileSize: true,
              mimeType: true,
              status: true,
              remarks: true,
              rejectionReason: true,
              version: true,
              verifiedBy: true,
              verifiedAt: true,
              createdAt: true,
              updatedAt: true,
            },
          },
          infrastructure: true,
          bankAccount: true,
          buildings: {
            orderBy: { buildingOrder: 'asc' },
            include: {
              floors: {
                orderBy: { floorOrder: 'asc' },
                include: {
                  labs: {
                    orderBy: { labOrder: 'asc' },
                  },
                },
              },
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
              storageProvider: true,
              version: true,
              isActive: true,
              createdAt: true,
            },
          },
          submoduleReviews: {
            orderBy: [{ submoduleKey: 'asc' }, { sectionKey: 'asc' }],
          },
          bookings: { include: { project: { select: { id: true, name: true, projectCode: true } } } },
          audits: {
            include: {
              project: { select: { id: true, name: true, projectCode: true } },
              auditor: { select: { id: true, name: true, email: true } },
            },
          },
          blacklists: { where: { isActive: true } },
        },
      }),
      prisma.auditLog.findMany({
        where: {
          OR: [
            { entity: 'Centre', entityId: id },
            { entityId: id },
          ],
        },
        orderBy: { createdAt: 'desc' },
        take: 50,
        include: { user: { select: { name: true, role: true } } },
      }),
    ]);

    if (!centre) {
      throw new Error('Centre not found');
    }

    // Attach lazy download URLs so large base64 PDFs/photos never bloat the profile response (Vercel 4.5MB limit)
    const leanDocuments = (centre.documents || []).map((d: any) => ({
      ...d,
      fileUrl: `/api/v1/centre/documents/${d.id}/download`,
    }));

    const leanMediaAssets = (centre.mediaAssets || []).map((a: any) => ({
      ...a,
      fileUrl: `/api/v1/centre/media/${a.id}`,
    }));

    // Resolve contact media attachments from mediaAssets when missing on contact row
    const normPersonType = (pt?: string | null) =>
      String(pt || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

    const enrichedContacts = (centre.contacts || []).map((c: any) => {
      const nt = normPersonType(c.personType);
      const roleKey =
        nt === 'OWNER'
          ? 'owner'
          : [
              'CENTRECS',
              'TCA',
              'TCACS',
              'CS',
              'CSTCA',
              'CENTREHEADVENUECS',
              'CENTRESUPERINTENDENT',
              'SUPERINTENDENT',
            ].includes(nt)
          ? 'cs'
          : ['ITPERSON', 'ITLEAD', 'ITADMIN'].includes(nt)
          ? 'it'
          : nt === 'ELECTRICIAN'
          ? 'electrician'
          : null;

      const contactAssets = roleKey
        ? leanMediaAssets.filter(
            (a: any) => a.entityType === 'CONTACT' && a.entityId === roleKey
          )
        : [];
      const findAssetUrl = (key: string) => {
        const asset = contactAssets.find((a: any) => a.fieldKey === key);
        return asset ? `/api/v1/centre/media/${asset.id}` : null;
      };
      const sanitizeContactUrl = (rawUrl: string | null | undefined, assetKey: string) => {
        const assetUrl = findAssetUrl(assetKey);
        if (assetUrl) return assetUrl;
        if (rawUrl && String(rawUrl).length > 50000) return null;
        return rawUrl || null;
      };

      return {
        ...c,
        photoUrl: sanitizeContactUrl(c.photoUrl, 'photo'),
        idProofUrl: sanitizeContactUrl(c.idProofUrl, 'idProof'),
        policeVerificationUrl: sanitizeContactUrl(c.policeVerificationUrl, 'policeVerification'),
        tcaLetterUrl: sanitizeContactUrl(c.tcaLetterUrl, 'tcaLetter'),
      };
    });

    // Mask bank account number if not authorized (Admin and Operations see full details)
    // and resolve lazy bank proof URLs from uploaded documents
    let bankAccount: any = centre.bankAccount;
    if (bankAccount) {
      const chequeDoc = leanDocuments.find(
        (d: any) => String(d.documentType || '').toLowerCase() === 'cancelled_cheque'
      );
      const passbookDoc = leanDocuments.find(
        (d: any) => String(d.documentType || '').toLowerCase() === 'bank_passbook'
      );
      const rawCheque =
        chequeDoc?.fileUrl ||
        (bankAccount.cancelledChequeUrl && String(bankAccount.cancelledChequeUrl).length <= 50000
          ? bankAccount.cancelledChequeUrl
          : null);
      const rawPassbook =
        passbookDoc?.fileUrl ||
        (bankAccount.passbookUrl && String(bankAccount.passbookUrl).length <= 50000
          ? bankAccount.passbookUrl
          : null);
      bankAccount = {
        ...bankAccount,
        cancelledChequeUrl: rawCheque,
        passbookUrl: rawPassbook,
      };
      if (userRole !== 'ADMIN' && userRole !== 'OPERATIONS') {
        const rawAcc = bankAccount.accountNumber || '';
        bankAccount = {
          ...bankAccount,
          accountNumber: rawAcc.length > 4 ? `XXXX XXXX ${rawAcc.slice(-4)}` : rawAcc,
        };
      }
    }

    return {
      ...centre,
      documents: leanDocuments,
      mediaAssets: leanMediaAssets,
      contacts: enrichedContacts,
      bankAccount,
      activityHistory,
    };
  }

  // ── Verify or Reject Individual Document ──────────────────────────────────
  static async verifyDocument(
    centreId: string,
    documentId: string,
    status: 'Verified' | 'Rejected',
    remarks: string | undefined,
    rejectionReason: string | undefined,
    adminUserId: string,
    adminEmail: string
  ) {
    const doc = await prisma.centreDocument.findFirst({
      where: { id: documentId, centreId },
    });
    if (!doc) throw new Error('Document not found for this centre');

    if (status === 'Rejected' && !rejectionReason?.trim()) {
      throw new Error('Rejection reason is mandatory when rejecting a document');
    }

    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.centreDocument.update({
        where: { id: documentId },
        data: {
          status,
          remarks: remarks || null,
          rejectionReason: status === 'Rejected' ? rejectionReason : null,
          verifiedBy: adminEmail,
          verifiedAt: new Date(),
        },
      });

      await tx.auditLog.create({
        data: {
          userId: adminUserId,
          userEmail: adminEmail,
          action: status === 'Verified' ? 'DOCUMENT_VERIFIED' : 'DOCUMENT_REJECTED',
          entity: 'CentreDocument',
          entityId: documentId,
          details: { centreId, documentType: doc.documentType, status, rejectionReason },
        },
      });

      return saved;
    });

    await NotificationService.notifyCentreUsers({
      centreId,
      category: 'ONBOARDING',
      title: status === 'Verified' ? 'Document Verified' : 'Document Clarification / Rejected',
      message:
        status === 'Verified'
          ? `Document "${doc.documentName || doc.documentType}" has been verified.`
          : `Document "${doc.documentName || doc.documentType}" requires attention: ${rejectionReason}`,
      actionUrl: '/centre/profile',
      entityId: documentId,
    });

    return updated;
  }

  // ── Verify or Reject Bank Account Details ─────────────────────────────────
  static async verifyBank(
    centreId: string,
    status: 'Verified' | 'Rejected',
    remarks: string | undefined,
    rejectionReason: string | undefined,
    adminUserId: string,
    adminEmail: string
  ) {
    const bank = await prisma.centreBankAccount.findUnique({
      where: { centreId },
    });
    if (!bank) throw new Error('Bank account record not found for this centre');

    if (status === 'Rejected' && !rejectionReason?.trim()) {
      throw new Error('Rejection reason is mandatory when rejecting bank details');
    }

    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.centreBankAccount.update({
        where: { centreId },
        data: {
          verificationStatus: status,
          isPaymentEligible: status === 'Verified',
          remarks: remarks || null,
          rejectionReason: status === 'Rejected' ? rejectionReason : null,
          verifiedBy: adminEmail,
          verifiedAt: new Date(),
        },
      });

      await tx.auditLog.create({
        data: {
          userId: adminUserId,
          userEmail: adminEmail,
          action: status === 'Verified' ? 'BANK_VERIFIED' : 'BANK_REJECTED',
          entity: 'CentreBankAccount',
          entityId: bank.id,
          details: { centreId, status, rejectionReason },
        },
      });

      return saved;
    });

    await NotificationService.notifyCentreUsers({
      centreId,
      category: 'ONBOARDING',
      title: status === 'Verified' ? 'Bank Details Verified' : 'Bank Details Rejected',
      message:
        status === 'Verified'
          ? 'Your centre bank account has been verified and marked payment-eligible.'
          : `Bank details rejected: ${rejectionReason}`,
      actionUrl: '/centre/profile',
      entityId: centreId,
    });

    return updated;
  }

  // ── Approve Centre Application ───────────────────────────────────────────
  static async approveApplication(
    centreId: string,
    remarks: string | undefined,
    adminUserId: string,
    adminEmail: string
  ) {
    const centre = await prisma.centre.findUnique({
      where: { id: centreId },
    });
    if (!centre) throw new Error('Centre not found');

    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.centre.update({
        where: { id: centreId },
        data: {
          centreStatus: 'Ready to Book',
          rejectionReason: null,
          remarks: remarks || centre.remarks,
        },
      });

      await tx.auditLog.create({
        data: {
          userId: adminUserId,
          userEmail: adminEmail,
          action: 'CENTRE_APPLICATION_APPROVED',
          entity: 'Centre',
          entityId: centreId,
          details: { priorStatus: centre.centreStatus, newStatus: 'Ready to Book', remarks },
        },
      });

      return saved;
    });

    await NotificationService.notifyCentreUsers({
      centreId,
      category: 'ONBOARDING',
      title: 'Centre Profile Approved',
      message: `Congratulations! ${centre.centreName} (${centre.centreCode}) has been approved and is now Ready to Book.`,
      actionUrl: '/centre/profile',
      entityId: centreId,
    });

    return updated;
  }

  // ── Reject Centre Application ────────────────────────────────────────────
  static async rejectApplication(
    centreId: string,
    reason: string,
    adminUserId: string,
    adminEmail: string
  ) {
    if (!reason?.trim()) {
      throw new Error('A rejection reason is mandatory');
    }

    const centre = await prisma.centre.findUnique({ where: { id: centreId } });
    if (!centre) throw new Error('Centre not found');

    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.centre.update({
        where: { id: centreId },
        data: {
          centreStatus: 'Rejected',
          rejectionReason: reason,
        },
      });

      await tx.auditLog.create({
        data: {
          userId: adminUserId,
          userEmail: adminEmail,
          action: 'CENTRE_APPLICATION_REJECTED',
          entity: 'Centre',
          entityId: centreId,
          details: { priorStatus: centre.centreStatus, newStatus: 'Rejected', reason },
        },
      });

      return saved;
    });

    await NotificationService.notifyCentreUsers({
      centreId,
      category: 'ONBOARDING',
      title: 'Centre Application Rejected',
      message: `Your application for ${centre.centreName} was rejected: ${reason}`,
      actionUrl: '/centre/profile',
      entityId: centreId,
    });

    return updated;
  }

  // ── List Active Auditors for Assign Auditor Dropdown ──────────────────────
  static async listActiveAuditors() {
    return prisma.user.findMany({
      where: {
        role: Role.AUDITOR,
        status: 'Active',
      },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        email: true,
        phoneNumber: true,
      },
    });
  }

  // ── Centre Activity Logs (Descending Order, Latest First) ─────────────────
  static async getCentreActivityLogs(centreId: string) {
    const centre = await prisma.centre.findUnique({
      where: { id: centreId },
      select: { id: true, centreCode: true, centreName: true },
    });
    if (!centre) throw new Error('Centre not found');

    const logs = await prisma.auditLog.findMany({
      where: {
        OR: [
          { entity: 'Centre', entityId: centreId },
          { entityId: centreId },
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        user: { select: { name: true, email: true, role: true } },
      },
    });

    return {
      centre,
      logs,
    };
  }

  // ── Assign Auditor to Centre ─────────────────────────────────────────────
  static async assignAuditor(
    centreId: string,
    auditorId: string,
    auditDate: string | undefined,
    remarks: string | undefined,
    adminUserId: string,
    adminEmail: string,
    priority: string = 'Medium',
    notifyAuditor: boolean = true,
    auditType: string = 'ONLINE'
  ) {
    const centre = await prisma.centre.findUnique({ where: { id: centreId } });
    if (!centre) throw new Error('Centre not found');

    const auditor = await prisma.user.findUnique({ where: { id: auditorId } });
    if (!auditor) throw new Error('Selected auditor not found');

    const firstProject = await prisma.project.findFirst({ select: { id: true } });
    if (!firstProject) throw new Error('At least one examination project must exist to assign an auditor');

    const normPriority = ['Low', 'Medium', 'High', 'Critical'].includes(priority) ? priority : 'Medium';
    const normAuditType = String(auditType || 'ONLINE').toUpperCase() === 'PHYSICAL' ? 'PHYSICAL' : 'ONLINE';
    const isCritical = normPriority === 'Critical';
    const isPhysical = normAuditType === 'PHYSICAL';
    const isPhysicalLocked = isPhysical ? !isCritical : false;
    const unlockReason = isPhysical && isCritical ? 'CRITICAL_PRIORITY_OVERRIDE' : null;
    const unlockedAt = isPhysical && isCritical ? new Date() : null;

    const summaryText = remarks?.trim()
      ? `[${normAuditType} | Priority: ${normPriority}] ${remarks.trim()}`
      : `[${normAuditType} | Priority: ${normPriority}]`;

    const result = await prisma.$transaction(async (tx) => {
      const assignmentCode = `AUD-${Date.now().toString().slice(-6)}`;
      const assignment = await tx.auditAssignment.create({
        data: {
          assignmentCode,
          projectId: firstProject.id,
          centreId,
          auditorId,
          auditDate: auditDate ? new Date(auditDate) : new Date(),
          auditType: normAuditType,
          priority: normPriority,
          isPhysicalLocked,
          unlockReason,
          unlockedAt,
          status: 'Assigned',
          findingsSummary: summaryText,
        },
      });

      const updated = await tx.centre.update({
        where: { id: centreId },
        data: { centreStatus: 'Auditor Assigned' },
      });

      await tx.auditLog.create({
        data: {
          userId: adminUserId,
          userEmail: adminEmail,
          action: 'AUDITOR_ASSIGNED',
          entity: 'Centre',
          entityId: centreId,
          details: {
            auditorId,
            auditorName: auditor.name,
            auditorEmail: auditor.email,
            assignmentCode,
            auditType: normAuditType,
            priority: normPriority,
            isPhysicalLocked,
            notifyAuditor,
            remarks: remarks || null,
          },
        },
      });

      return { assignment, centre: updated };
    });

    const notifications: Promise<void>[] = [
      NotificationService.notifyCentreUsers({
        centreId,
        category: 'ONBOARDING',
        title: `${normAuditType === 'PHYSICAL' ? 'Physical' : 'Online'} Auditor Assigned`,
        message: `Auditor ${auditor.name} has been assigned (${normAuditType} Audit) to inspect ${centre.centreName}.`,
        actionUrl: '/centre/profile',
        entityId: centreId,
      }),
    ];

    if (notifyAuditor !== false) {
      notifications.push(
        NotificationService.notifyUser({
          userId: auditorId,
          category: 'ONBOARDING',
          title: `New ${normAuditType === 'PHYSICAL' ? 'Physical' : 'Online'} Audit Assigned (${normPriority})`,
          message: `You have been assigned a ${normAuditType} audit for ${centre.centreName} (${centre.centreCode}).`,
          actionUrl: normAuditType === 'PHYSICAL' ? '/auditor/physical/audit-form' : '/auditor/online/form-checking',
          entityId: result.assignment.id,
        })
      );
    }

    await Promise.all(notifications);

    return result;
  }

  // ── 5. Eligibility & Blacklist Oversight ─────────────────────────────────
  static async blacklistCentre(
    centreId: string,
    reason: string,
    adminUserId: string,
    adminEmail: string
  ) {
    const centre = await prisma.centre.findUnique({ where: { id: centreId } });
    if (!centre) {
      throw new Error('Centre not found');
    }

    return prisma.$transaction(async (tx: any) => {
      // Mark active blacklist record
      const record = await tx.blacklistRecord.create({
        data: {
          centreId,
          reason,
          flaggedBy: adminEmail,
          isActive: true,
        },
      });

      // Update centre eligibility
      await tx.centre.update({
        where: { id: centreId },
        data: { eligibilityStatus: 'Blacklisted' },
      });

      await tx.auditLog.create({
        data: {
          userId: adminUserId,
          userEmail: adminEmail,
          action: 'CENTRE_BLACKLISTED',
          entity: 'Centre',
          entityId: centreId,
          details: { reason, recordId: record.id },
        },
      });

      return record;
    });
  }

  static async overrideEligibility(
    centreId: string,
    eligibilityStatus: string,
    overrideReason: string,
    adminUserId: string,
    adminEmail: string
  ) {
    const centre = await prisma.centre.findUnique({ where: { id: centreId } });
    if (!centre) {
      throw new Error('Centre not found');
    }

    return prisma.$transaction(async (tx: any) => {
      // If was blacklisted, deactivate existing blacklist records
      if (centre.eligibilityStatus === 'Blacklisted' && eligibilityStatus !== 'Blacklisted') {
        await tx.blacklistRecord.updateMany({
          where: { centreId, isActive: true },
          data: {
            isActive: false,
            overrideReason,
            overriddenBy: adminEmail,
            overriddenAt: new Date(),
          },
        });
      }

      const updatedCentre = await tx.centre.update({
        where: { id: centreId },
        data: { eligibilityStatus },
      });

      await tx.auditLog.create({
        data: {
          userId: adminUserId,
          userEmail: adminEmail,
          action: 'ELIGIBILITY_OVERRIDDEN',
          entity: 'Centre',
          entityId: centreId,
          details: {
            priorEligibility: centre.eligibilityStatus,
            newEligibility: eligibilityStatus,
            overrideReason,
          },
        },
      });

      return updatedCentre;
    });
  }

  // ── 6. Audit Trail & System Config ───────────────────────────────────────
}
