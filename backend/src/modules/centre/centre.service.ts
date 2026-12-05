import { prisma } from '../../config/database.js';
import { Prisma, Role } from '@prisma/client';
import { StorageService, hasValidMagicBytes } from '../../services/storage.service.js';
import { NotificationService } from '../notifications/notification.service.js';
import { ReviewSubmoduleInput, UploadMediaAssetInput } from './centre.schemas.js';

export function normalizeCentreType(type?: string | null): 'TRUST_SOCIETY' | 'PARTNERSHIP_FIRM' | 'PROPRIETORSHIP' {
  if (!type) return 'TRUST_SOCIETY';
  const upper = String(type).toUpperCase().trim();
  if (upper === 'PARTNERSHIP_FIRM' || upper === 'PARTNERSHIP' || upper === 'PARTNERSHIP FIRM') {
    return 'PARTNERSHIP_FIRM';
  }
  if (upper === 'PROPRIETORSHIP' || upper === 'INDIVIDUAL' || upper === 'SOLE_PROPRIETORSHIP' || upper === 'PROPRIETOR') {
    return 'PROPRIETORSHIP';
  }
  return 'TRUST_SOCIETY';
}

function toNullableBool(val: unknown): boolean | null {
  if (val === true || val === 'true') return true;
  if (val === false || val === 'false') return false;
  return null;
}

function toNullableBoolUpdate(val: unknown): boolean | null | undefined {
  if (val === undefined) return undefined;
  return toNullableBool(val);
}

function toNullableInt(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) ? Math.trunc(num) : null;
}

function toNullableFloat(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

export class CentreService {
  private static centreMutationQueues = new Map<string, Promise<unknown>>();

  /**
   * Serializes mutations for the same centreId within this Node process
   * to prevent concurrent write conflicts when multiple documents/photos upload together.
   */
  private static runSerializedForCentre<T>(centreId: string, task: () => Promise<T>): Promise<T> {
    const prev = this.centreMutationQueues.get(centreId) || Promise.resolve();
    const next = prev.catch(() => undefined).then(() => task());
    const cleanup = next.finally(() => {
      if (this.centreMutationQueues.get(centreId) === cleanup) {
        this.centreMutationQueues.delete(centreId);
      }
    });
    this.centreMutationQueues.set(centreId, cleanup);
    return next;
  }

  /**
   * Retries transient MySQL deadlock / write-conflict errors (P2034 / 1213 / 1205).
   */
  private static async withDeadlockRetry<T>(fn: () => Promise<T>, maxAttempts = 4): Promise<T> {
    let attempt = 0;
    while (true) {
      try {
        return await fn();
      } catch (err: any) {
        const msg = String(err?.message || '').toLowerCase();
        const isConflict =
          err?.code === 'P2034' ||
          msg.includes('write conflict') ||
          msg.includes('deadlock');
        if (isConflict && attempt < maxAttempts - 1) {
          attempt++;
          const backoffMs = 80 * attempt + Math.floor(Math.random() * 60);
          await new Promise((r) => setTimeout(r, backoffMs));
          continue;
        }
        throw err;
      }
    }
  }
  /**
   * Helper: Resolves the Centre for a given User using both Centre.userId, User.centreId,
   * and any assigned centres in user.scope.centres.
   */
  static async resolveCentreForUser(userId: string, tx: any = prisma) {
    const user = await tx.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, centreId: true, scope: true },
    });

    if (!user) {
      return null;
    }

    const orConditions: Prisma.CentreWhereInput[] = [{ userId }];

    if (user.centreId) {
      orConditions.push({ id: user.centreId });
    }

    const scopeCentres = (user.scope as any)?.centres;
    if (Array.isArray(scopeCentres) && scopeCentres.length > 0 && !scopeCentres.includes('all')) {
      orConditions.push({ id: { in: scopeCentres } });
    }

    const centre = await tx.centre.findFirst({
      where: { OR: orConditions },
    });

    return centre;
  }

  /**
   * Masks sensitive Aadhaar number: formats as XXXX-XXXX-1234 (or last 4 digits)
   */
  static maskAadhaar(aadhaar: string | null | undefined): string | null {
    if (!aadhaar) return null;
    const clean = aadhaar.replace(/[^0-9]/g, '');
    if (clean.length >= 4) {
      return `XXXX-XXXX-${clean.slice(-4)}`;
    }
    return 'XXXX';
  }

  /**
   * Masks sensitive bank account number: formats as XXXX XXXX 1234
   */
  static maskAccountNumber(acc: string | null | undefined): string | null {
    if (!acc) return null;
    const clean = acc.trim();
    if (clean.length > 4) {
      return `XXXX XXXX ${clean.slice(-4)}`;
    }
    return clean;
  }

  /**
   * Generates a unique, concurrency-safe Centre ID in format: CTR-2026-XXXX
   */
  static async generateCentreCode(tx: any = prisma): Promise<string> {
    const year = new Date().getFullYear();
    const prefix = `CTR-${year}-`;

    const centres = await tx.centre.findMany({
      where: {
        centreCode: { startsWith: prefix },
      },
      select: { centreCode: true },
    });

    let maxNumber = 0;
    for (const c of centres) {
      if (c.centreCode) {
        const parts = c.centreCode.split('-');
        if (parts.length === 3) {
          const num = parseInt(parts[2], 10);
          if (!isNaN(num) && num > maxNumber) {
            maxNumber = num;
          }
        }
      }
    }

    let candidateNumber = maxNumber + 1;
    while (
      await tx.centre.findUnique({
        where: { centreCode: `${prefix}${String(candidateNumber).padStart(4, '0')}` },
      })
    ) {
      candidateNumber++;
    }

    return `${prefix}${String(candidateNumber).padStart(4, '0')}`;
  }

  /**
   * Retrieves the authenticated Centre User's centre profile with lean queries
   * (omitting heavy Base64 blobs from documents and media assets)
   */
  static async getMyCentre(userId: string) {
    const centre = await this.resolveCentreForUser(userId);
    if (!centre) {
      return null;
    }

    const [
      contacts,
      capacity,
      documents,
      infrastructure,
      bankAccount,
      buildings,
      submoduleReviews,
      mediaAssets,
    ] = await Promise.all([
      // 1. Contacts with masked Aadhaar
      prisma.centreContact.findMany({
        where: { centreId: centre.id },
      }),
      // 2. Capacity
      prisma.centreCapacity.findUnique({
        where: { centreId: centre.id },
      }),
      // 3. Documents - LEAN QUERY (omits @db.LongText fileUrl)
      prisma.centreDocument.findMany({
        where: { centreId: centre.id },
        select: {
          id: true,
          centreId: true,
          documentType: true,
          documentName: true,
          fileName: true,
          fileSize: true,
          mimeType: true,
          status: true,
          rejectionReason: true,
          remarks: true,
          version: true,
          verifiedAt: true,
          verifiedBy: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      // 4. Infrastructure
      prisma.centreInfrastructure.findUnique({
        where: { centreId: centre.id },
      }),
      // 5. Bank Account
      prisma.centreBankAccount.findUnique({
        where: { centreId: centre.id },
      }),
      // 6. Nested Buildings -> Floors -> Labs
      prisma.centreBuilding.findMany({
        where: { centreId: centre.id },
        include: {
          floors: {
            include: {
              labs: {
                orderBy: { labOrder: 'asc' },
              },
            },
            orderBy: { floorOrder: 'asc' },
          },
        },
        orderBy: { buildingOrder: 'asc' },
      }),
      // 7. Submodule Reviews
      prisma.centreSubmoduleReview.findMany({
        where: { centreId: centre.id },
        select: {
          id: true,
          submoduleKey: true,
          sectionKey: true,
          status: true,
          reworkReason: true,
          reviewedAt: true,
          pmApprovedAt: true,
        },
      }),
      // 8. Media Assets - LEAN QUERY (omits Base64 fileUrl)
      prisma.centreMediaAsset.findMany({
        where: { centreId: centre.id, isActive: true },
        select: {
          id: true,
          entityType: true,
          entityId: true,
          fieldKey: true,
          assetCategory: true,
          fileName: true,
          storageProvider: true,
          storageKey: true,
          mimeType: true,
          originalSizeBytes: true,
          finalSizeBytes: true,
          isCompressed: true,
          version: true,
          isActive: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    // Mask contacts Aadhaar and resolve contact documents/photos
    const normPersonType = (pt?: string | null) =>
      String(pt || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

    const maskedContacts = contacts.map((c) => {
      const nt = normPersonType(c.personType);
      const roleKey =
        nt === 'OWNER'
          ? 'owner'
          : ['CENTRECS', 'TCA', 'TCACS', 'CS', 'CSTCA', 'CENTREHEADVENUECS', 'CENTRESUPERINTENDENT', 'SUPERINTENDENT'].includes(nt)
          ? 'cs'
          : ['ITPERSON', 'ITLEAD', 'ITADMIN'].includes(nt)
          ? 'it'
          : nt === 'ELECTRICIAN'
          ? 'electrician'
          : null;

      const contactAssets = roleKey
        ? mediaAssets.filter((a) => a.entityType === 'CONTACT' && a.entityId === roleKey)
        : [];
      const photoAsset = contactAssets.find((a) => a.fieldKey === 'photo');
      const idProofAsset = contactAssets.find((a) => a.fieldKey === 'idProof');
      const policeAsset = contactAssets.find((a) => a.fieldKey === 'policeVerification');
      const tcaLetterAsset = contactAssets.find((a) => a.fieldKey === 'tcaLetter');

      return {
        ...c,
        photoUrl: (c as any).photoUrl || (photoAsset ? `/api/v1/centre/media/${photoAsset.id}/download` : null),
        idProofUrl: (c as any).idProofUrl || (idProofAsset ? `/api/v1/centre/media/${idProofAsset.id}/download` : null),
        policeVerificationUrl: (c as any).policeVerificationUrl || (policeAsset ? `/api/v1/centre/media/${policeAsset.id}/download` : null),
        tcaLetterUrl: (c as any).tcaLetterUrl || (tcaLetterAsset ? `/api/v1/centre/media/${tcaLetterAsset.id}/download` : null),
        aadhaarNumber: this.maskAadhaar(c.aadhaarNumber),
      };
    });

    // Mask bank account number
    let maskedBank = null;
    if (bankAccount) {
      maskedBank = {
        ...bankAccount,
        accountNumber: this.maskAccountNumber(bankAccount.accountNumber),
        // Omit raw Base64 data from cancelledChequeUrl/passbookUrl in list/profile view
        cancelledChequeUrl: bankAccount.cancelledChequeUrl
          ? `/api/v1/centre/bank-proof/cancelled-cheque`
          : null,
        passbookUrl: bankAccount.passbookUrl
          ? `/api/v1/centre/bank-proof/passbook`
          : null,
      };
    }

    return {
      ...centre,
      centreType: centre.organizationType ? normalizeCentreType(centre.organizationType) : null,
      centre_type: centre.organizationType ? normalizeCentreType(centre.organizationType) : null,
      centreOfficialEmail: centre.centreOfficialEmail || centre.officialEmail,
      officialEmail: centre.officialEmail || centre.centreOfficialEmail,
      centreOfficialMobile: centre.officialMobile,
      centreWhatsappMobile: centre.whatsappMobile,
      centreAlternateMobile: centre.alternateMobile,
      centreAlternateEmail: centre.alternativeEmail,
      centrePhoneNumberWithStdCode: centre.phoneStd || centre.landlineStd,
      busStandDistanceKm: centre.busStandDistanceKm,
      railwayStationDistanceKm: centre.railwayStationDistanceKm,
      contacts: maskedContacts,
      capacity,
      documents,
      infrastructure,
      bankAccount: maskedBank,
      buildings,
      submoduleReviews,
      mediaAssets,
    };
  }

  /**
   * Saves or updates a draft centre registration for the logged-in Centre User
   * Supports basic info, capacity, contacts, infrastructure, bank details,
   * and nested building -> floor -> lab hierarchy.
   */
  static async saveDraft(userId: string, userEmail: string, data: any) {
    let attempts = 0;
    while (attempts < 5) {
      try {
        let centre = await this.resolveCentreForUser(userId);
        const isNew = !centre;

        return await prisma.$transaction(
          async (tx) => {
            const centreCode = centre ? centre.centreCode : (await this.generateCentreCode(tx));
            // 1. Upsert Centre Basic Information
            const centreData: Prisma.CentreCreateInput = {
              centreCode,
              userId,
              centreName: data.centreName ?? '',
              centreCategory: data.centreCategory || null,
              customCentreCategory: data.customCentreCategory || null,
              regionId: data.regionId || null,
              stateId: data.stateId || null,
              cityId: data.cityId || null,
              stateName: data.stateName || null,
              cityName: data.cityName || null,
              district: data.district || null,
              taluka: data.taluka || null,
              centreAddress: data.centreAddress || '',
              pincode: data.pincode || '',
              eduCode: data.eduCode || null,
              tcCode: data.tcCode || null,
              venueStatus: data.venueStatus || null,
              previousExamConducted: toNullableBool(data.previousExamConducted),
              previousEduExam: data.previousEduExam || null,
              previousExamName: data.previousExamName || null,
              previousExamDate: data.previousExamDate ? new Date(data.previousExamDate) : null,
              officialEmail: data.centreOfficialEmail || data.officialEmail || userEmail,
              centreOfficialEmail: data.centreOfficialEmail || data.officialEmail || userEmail,
              alternativeEmail: data.centreAlternateEmail || data.alternativeEmail || null,
              officialMobile: data.centreOfficialMobile || data.officialMobile || null,
              whatsappMobile: data.centreWhatsappMobile || data.whatsappMobile || null,
              alternateMobile: data.centreAlternateMobile || data.alternateMobile || null,
              phoneStd: data.centrePhoneNumberWithStdCode || data.phoneStd || null,
              landlineStd: data.landlineStd || null,
              googleMapLink: data.googleMapLink || null,
              busStandNearby: Boolean(data.busStandNearby || (data.busStandDistanceKm !== undefined && data.busStandDistanceKm !== null)),
              busStandDistanceKm: data.busStandDistanceKm !== undefined && data.busStandDistanceKm !== '' ? Number(data.busStandDistanceKm) : null,
              busStandName: data.busStandName || null,
              railwayStationNearby: Boolean(data.railwayStationNearby || (data.railwayStationDistanceKm !== undefined && data.railwayStationDistanceKm !== null)),
              railwayStationDistanceKm: data.railwayStationDistanceKm !== undefined && data.railwayStationDistanceKm !== '' ? Number(data.railwayStationDistanceKm) : null,
              railwayStationName: data.railwayStationName || null,
              mainRoadDistanceKm: data.mainRoadDistanceKm !== undefined && data.mainRoadDistanceKm !== '' ? Number(data.mainRoadDistanceKm) : null,
              signBoardsAvailable: toNullableBool(data.signBoardsAvailable),
              hotelsNearby: toNullableBool(data.hotelsNearby),
              nearestHotelDistanceKm: data.nearestHotelDistanceKm !== undefined && data.nearestHotelDistanceKm !== '' ? Number(data.nearestHotelDistanceKm) : null,
              canteenAvailable: toNullableBool(data.canteenAvailable),
              canteenFoodForStaff: toNullableBool(data.canteenFoodForStaff),
              foodForTestingDays: toNullableBool(data.foodForTestingDays),
              foodForMockDays: toNullableBool(data.foodForMockDays),
              outsideFoodPossible: toNullableBool(data.outsideFoodPossible),
              outsideFoodDetails: data.outsideFoodDetails || null,
              remarks: data.remarks || null,
              organizationType: (
                data.centreType === 'PARTNERSHIP_FIRM' || data.centre_type === 'PARTNERSHIP_FIRM' ? 'Partnership' :
                data.centreType === 'PROPRIETORSHIP' || data.centre_type === 'PROPRIETORSHIP' ? 'Proprietorship' :
                data.centreType === 'TRUST_SOCIETY' || data.centre_type === 'TRUST_SOCIETY' ? 'Trust/Society' :
                data.organizationType || null
              ),
              centreStatus: centre?.centreStatus === 'Registered' ? 'Registered' : 'Draft',
            };

            let savedCentre: any;
            if (isNew) {
              savedCentre = await tx.centre.create({
                data: centreData,
              });
              // Link centreId on User if not present
              await tx.user.update({
                where: { id: userId },
                data: { centreId: savedCentre.id },
              });
            } else {
          savedCentre = await tx.centre.update({
            where: { id: centre.id },
            data: {
              centreName: data.centreName ?? centre.centreName,
              centreCategory: data.centreCategory ?? centre.centreCategory,
              customCentreCategory: data.customCentreCategory ?? centre.customCentreCategory,
              regionId: data.regionId ?? centre.regionId,
              stateId: data.stateId ?? centre.stateId,
              cityId: data.cityId ?? centre.cityId,
              stateName: data.stateName ?? centre.stateName,
              cityName: data.cityName ?? centre.cityName,
              district: data.district ?? centre.district,
              taluka: data.taluka ?? centre.taluka,
              centreAddress: data.centreAddress ?? centre.centreAddress,
              pincode: data.pincode ?? centre.pincode,
              eduCode: data.eduCode ?? centre.eduCode,
              tcCode: data.tcCode ?? centre.tcCode,
              venueStatus: data.venueStatus ?? centre.venueStatus,
              previousExamConducted:
                data.previousExamConducted !== undefined
                  ? Boolean(data.previousExamConducted)
                  : centre.previousExamConducted,
              previousEduExam: data.previousEduExam ?? centre.previousEduExam,
              previousExamName: data.previousExamName ?? centre.previousExamName,
              previousExamDate: data.previousExamDate ? new Date(data.previousExamDate) : centre.previousExamDate,
              officialEmail: data.centreOfficialEmail ?? data.officialEmail ?? centre.officialEmail,
              centreOfficialEmail: data.centreOfficialEmail ?? data.officialEmail ?? centre.centreOfficialEmail ?? centre.officialEmail,
              alternativeEmail: data.centreAlternateEmail ?? data.alternativeEmail ?? centre.alternativeEmail,
              officialMobile: data.centreOfficialMobile ?? data.officialMobile ?? centre.officialMobile,
              whatsappMobile: data.centreWhatsappMobile ?? data.whatsappMobile ?? centre.whatsappMobile,
              alternateMobile: data.centreAlternateMobile ?? data.alternateMobile ?? centre.alternateMobile,
              phoneStd: data.centrePhoneNumberWithStdCode ?? data.phoneStd ?? centre.phoneStd,
              landlineStd: data.landlineStd ?? centre.landlineStd,
              googleMapLink: data.googleMapLink ?? centre.googleMapLink,
              busStandNearby: data.busStandNearby !== undefined ? Boolean(data.busStandNearby) : (data.busStandDistanceKm !== undefined ? Boolean(data.busStandDistanceKm !== null) : centre.busStandNearby),
              busStandDistanceKm: data.busStandDistanceKm !== undefined ? (data.busStandDistanceKm !== '' ? Number(data.busStandDistanceKm) : null) : centre.busStandDistanceKm,
              busStandName: data.busStandName ?? centre.busStandName,
              railwayStationNearby: data.railwayStationNearby !== undefined ? Boolean(data.railwayStationNearby) : (data.railwayStationDistanceKm !== undefined ? Boolean(data.railwayStationDistanceKm !== null) : centre.railwayStationNearby),
              railwayStationDistanceKm: data.railwayStationDistanceKm !== undefined ? (data.railwayStationDistanceKm !== '' ? Number(data.railwayStationDistanceKm) : null) : centre.railwayStationDistanceKm,
              railwayStationName: data.railwayStationName ?? centre.railwayStationName,
              mainRoadDistanceKm: data.mainRoadDistanceKm !== undefined ? (data.mainRoadDistanceKm !== '' ? Number(data.mainRoadDistanceKm) : null) : centre.mainRoadDistanceKm,
              signBoardsAvailable: data.signBoardsAvailable !== undefined ? Boolean(data.signBoardsAvailable) : centre.signBoardsAvailable,
              hotelsNearby: data.hotelsNearby !== undefined ? Boolean(data.hotelsNearby) : centre.hotelsNearby,
              nearestHotelDistanceKm: data.nearestHotelDistanceKm !== undefined ? Number(data.nearestHotelDistanceKm) : centre.nearestHotelDistanceKm,
              canteenAvailable: data.canteenAvailable !== undefined ? Boolean(data.canteenAvailable) : centre.canteenAvailable,
              canteenFoodForStaff: data.canteenFoodForStaff !== undefined ? Boolean(data.canteenFoodForStaff) : centre.canteenFoodForStaff,
              foodForTestingDays: data.foodForTestingDays !== undefined ? Boolean(data.foodForTestingDays) : centre.foodForTestingDays,
              foodForMockDays: data.foodForMockDays !== undefined ? Boolean(data.foodForMockDays) : centre.foodForMockDays,
              outsideFoodPossible: data.outsideFoodPossible !== undefined ? Boolean(data.outsideFoodPossible) : centre.outsideFoodPossible,
              outsideFoodDetails: data.outsideFoodDetails ?? centre.outsideFoodDetails,
              remarks: data.remarks ?? centre.remarks,
              organizationType: (
                data.centreType === 'PARTNERSHIP_FIRM' || data.centre_type === 'PARTNERSHIP_FIRM' ? 'Partnership' :
                data.centreType === 'PROPRIETORSHIP' || data.centre_type === 'PROPRIETORSHIP' ? 'Proprietorship' :
                data.centreType === 'TRUST_SOCIETY' || data.centre_type === 'TRUST_SOCIETY' ? 'Trust/Society' :
                data.organizationType ?? centre.organizationType
              ),
            },
          });
        }

        const centreId = savedCentre.id;

        // 2. Capacity (Total Nodes, Exam Nodes)
        if (
          data.totalNodes !== undefined ||
          data.actualNodes !== undefined ||
          data.examNodes !== undefined ||
          data.capacity !== undefined
        ) {
          const totalNodes = Number(
            data.actualNodes || data.totalNodes || data.capacity?.totalSystems || data.capacity?.examNodes || 0
          );
          const examNodes = Number(data.examNodes || data.capacity?.examNodes || totalNodes);
          const regDeskCount = Number(data.capacity?.regDeskCount || 2);
          const serverCount = Number(data.capacity?.serverCount || 1);

          await tx.centreCapacity.upsert({
            where: { centreId },
            create: {
              centreId,
              totalSystems: totalNodes,
              examNodes,
              regDeskCount,
              serverCount,
            },
            update: {
              totalSystems: totalNodes,
              examNodes,
              regDeskCount,
              serverCount,
            },
          });
        }

        // 3. Key Personnel (Owner, TCA_CS, IT_PERSON, Electrician)
        if (data.contacts && Array.isArray(data.contacts)) {
          const csAliases = ['Centre CS', 'TCA', 'TCA_CS', 'CS', 'CS / TCA', 'Centre Head / Venue CS', 'CENTRE_SUPERINTENDENT', 'SUPERINTENDENT'];
          const ownerAliases = ['Owner', 'OWNER'];
          const itAliases = ['IT Person', 'IT_PERSON', 'IT Lead', 'IT Admin'];
          const elecAliases = ['Electrician', 'ELECTRICIAN'];
          const resolveAliasList = (pt: string) => {
            const norm = String(pt || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
            if (norm === 'OWNER') return ownerAliases;
            if (['CENTRECS', 'TCA', 'TCACS', 'CS', 'CSTCA', 'CENTREHEADVENUECS', 'CENTRESUPERINTENDENT', 'SUPERINTENDENT'].includes(norm)) return csAliases;
            if (['ITPERSON', 'ITLEAD', 'ITADMIN'].includes(norm)) return itAliases;
            if (norm === 'ELECTRICIAN') return elecAliases;
            return [pt];
          };

          for (const c of data.contacts) {
            if (!c.personType) continue;
            const hasAnyValue = Boolean(
              (c.fullName && String(c.fullName).trim()) ||
              (c.contactNumber && String(c.contactNumber).trim()) ||
              (c.email && String(c.email).trim()) ||
              (c.aadhaarNumber && String(c.aadhaarNumber).trim())
            );
            const existingContact = await tx.centreContact.findFirst({
              where: { centreId, personType: { in: resolveAliasList(c.personType) } },
            });

            if (!existingContact && !hasAnyValue) {
              continue;
            }

            if (existingContact) {
              await tx.centreContact.update({
                where: { id: existingContact.id },
                data: {
                  fullName: c.fullName || existingContact.fullName,
                  designation: c.designation !== undefined ? c.designation : (existingContact as any).designation,
                  contactNumber: c.contactNumber || existingContact.contactNumber,
                  email: c.email ?? existingContact.email,
                  aadhaarNumber:
                    c.aadhaarNumber && !c.aadhaarNumber.includes('X')
                      ? c.aadhaarNumber
                      : existingContact.aadhaarNumber,
                  panNumber: c.panNumber ?? existingContact.panNumber,
                  fatherName: c.fatherName ?? existingContact.fatherName,
                  motherName: c.motherName ?? existingContact.motherName,
                  permanentAddress: c.permanentAddress ?? existingContact.permanentAddress,
                  currentAddress: c.currentAddress ?? existingContact.currentAddress,
                  photoUrl: c.photoUrl !== undefined ? c.photoUrl : (existingContact as any).photoUrl,
                  idProofUrl: c.idProofUrl !== undefined ? c.idProofUrl : (existingContact as any).idProofUrl,
                  policeVerificationUrl: c.policeVerificationUrl !== undefined ? c.policeVerificationUrl : (existingContact as any).policeVerificationUrl,
                  tcaLetterUrl: c.tcaLetterUrl !== undefined ? c.tcaLetterUrl : (existingContact as any).tcaLetterUrl,
                  alternateContactNumber: c.alternateNumber || c.alternateContactNumber || existingContact.alternateContactNumber,
                  qualification: c.qualification ?? existingContact.qualification,
                  experienceYears: c.experienceYears !== undefined ? Number(c.experienceYears) : existingContact.experienceYears,
                  isPrimary: c.personType === 'Owner' || c.personType === 'OWNER',
                } as any,
              });
            } else {
              await tx.centreContact.create({
                data: {
                  centreId,
                  personType: c.personType,
                  fullName: c.fullName || '—',
                  designation: c.designation || null,
                  contactNumber: c.contactNumber || '—',
                  alternateContactNumber: c.alternateNumber || c.alternateContactNumber || null,
                  email: c.email || null,
                  aadhaarNumber: c.aadhaarNumber || null,
                  panNumber: c.panNumber || null,
                  fatherName: c.fatherName || null,
                  motherName: c.motherName || null,
                  permanentAddress: c.permanentAddress || null,
                  currentAddress: c.currentAddress || null,
                  photoUrl: c.photoUrl || null,
                  idProofUrl: c.idProofUrl || null,
                  policeVerificationUrl: c.policeVerificationUrl || null,
                  tcaLetterUrl: c.tcaLetterUrl || null,
                  qualification: c.qualification || null,
                  experienceYears: c.experienceYears !== undefined ? Number(c.experienceYears) : null,
                  isPrimary: c.personType === 'Owner' || c.personType === 'OWNER',
                } as any,
              });
            }
          }
        }

        // 4. Infrastructure Details (Power, Network, Generators, Medical)
        if (data.infrastructure) {
          const inf = data.infrastructure;
          await tx.centreInfrastructure.upsert({
            where: { centreId },
            create: {
              centreId,
              busStandNearby: Boolean(inf.busStandNearby),
              busStandName: inf.busStandName || null,
              metroNearby: Boolean(inf.metroNearby),
              metroStationName: inf.metroStationName || null,
              distanceFromMainRoad:
                inf.distanceFromMainRoad !== undefined ? Number(inf.distanceFromMainRoad) : null,
              signBoards: Boolean(inf.signBoards),
              printerAvailable: Boolean(inf.printerAvailable),
              jammerAvailable: Boolean(inf.jammerAvailable),
              phFriendly: Boolean(inf.phFriendly),
              phCandidateCount: inf.phCandidateCount ? Number(inf.phCandidateCount) : null,
              elevatorAvailable: toNullableBool(inf.elevatorAvailable),
              wheelchairAvailable: toNullableBool(inf.wheelchairAvailable),
              noOfFloors: toNullableInt(inf.noOfFloors),
              buildingType: inf.buildingType || null,
              specifiedBuildingType: inf.specifiedBuildingType || null,
              noOfLifts: toNullableInt(inf.noOfLifts),
              noOfEntryGates: toNullableInt(inf.noOfEntryGates),
              noOfExitGates: toNullableInt(inf.noOfExitGates),
              buildingNameWing: inf.buildingNameWing || null,
              floorBuildingDetails: inf.floorBuildingDetails || null,
              washroomsEachFloor: toNullableInt(inf.washroomsEachFloor),
              maleWashroomsEachFloor: toNullableInt(inf.maleWashroomsEachFloor),
              femaleWashroomsEachFloor: toNullableInt(inf.femaleWashroomsEachFloor),
              noOfCctvCameras: toNullableInt(inf.noOfCctvCameras),
              cctvAreas: inf.cctvAreas || null,
              drinkingWaterArea: inf.drinkingWaterArea || null,
              parkingAvailable: Boolean(inf.parkingAvailable),
              candidateParkingInside: Boolean(inf.candidateParkingInside),
              receptionArea: Boolean(inf.receptionArea),
              waitingArea: Boolean(inf.waitingArea),
              maleWashroom: Boolean(inf.maleWashroom),
              femaleWashroom: Boolean(inf.femaleWashroom),
              separateWashrooms: Boolean(inf.separateWashrooms),
              drinkingWater: Boolean(inf.drinkingWater),
              acAvailable: Boolean(inf.acAvailable),
              lockerFacility: Boolean(inf.lockerFacility),
              separateEntryExit: Boolean(inf.separateEntryExit),
              suitablePwd: toNullableBool(inf.suitablePwd),
              rampFacility: toNullableBool(inf.rampFacility),
              railingSupport: toNullableBool(inf.railingSupport),
              cctvLobby: Boolean(inf.cctvLobby),
              serverRoomAvailable: toNullableBool(inf.serverRoomAvailable),
              acInServerRoom: toNullableBool(inf.acInServerRoom),
              serverRoomUpsNetwork: toNullableBool(inf.serverRoomUpsNetwork),
              dedicatedServerRoom: toNullableBool(inf.dedicatedServerRoom),
              serverRoomCctvAvailable: toNullableBool(inf.serverRoomCctvAvailable),
              serverRoomCctvCount: toNullableInt(inf.serverRoomCctvCount),
              // Extended Power & Generators
              electricityConnectionAvailable: toNullableBool(inf.electricityConnectionAvailable),
              electricityProvider: inf.electricityProvider || null,
              connectionType: inf.connectionType || null,
              specifiedConnectionType: inf.specifiedConnectionType || null,
              sanctionedLoadKw: toNullableFloat(inf.sanctionedLoadKw),
              avgMonthlyKwh: toNullableFloat(inf.avgMonthlyKwh),
              electricityBillAvailable: toNullableBool(inf.electricityBillAvailable),
              upsAvailable: toNullableBool(inf.upsAvailable),
              upsCapacityKva: toNullableFloat(inf.upsCapacityKva),
              upsModel: inf.upsModel || null,
              upsBackupDurationMins: toNullableInt(inf.upsBackupDurationMins),
              gensetAvailable: toNullableBool(inf.gensetAvailable),
              gensetCapacityKva: toNullableFloat(inf.gensetCapacityKva),
              generatorFuelType: inf.generatorFuelType || null,
              generatorModel: inf.generatorModel || null,
              generatorAutoSwitchover: toNullableBool(inf.generatorAutoSwitchover),
              backupGensetAvailable: toNullableBool(inf.backupGensetAvailable),
              backupGensetCapacityKva: toNullableFloat(inf.backupGensetCapacityKva),
              backupGeneratorFuelType: inf.backupGeneratorFuelType || null,
              backupGeneratorModel: inf.backupGeneratorModel || null,
              powerBackupSufficient: toNullableBool(inf.powerBackupSufficient),
              electricianAvailableOnsite: toNullableBool(inf.electricianAvailableOnsite),
              electricianArrangementSlaHours: toNullableInt(inf.electricianArrangementSlaHours),
              electricianArrangementTime: inf.electricianArrangementTime || null,
              electricianArrangementRemarks: inf.electricianArrangementRemarks || null,
              powerBackupRemarks: inf.powerBackupRemarks || null,
              // Extended Network & LAN
              coreSwitch1Gbps: toNullableBool(inf.coreSwitch1Gbps),
              primaryInternet: toNullableBool(inf.primaryInternet),
              backupInternet: toNullableBool(inf.backupInternet),
              primaryIspName: inf.primaryIspName || null,
              primaryIspBandwidthMbps: toNullableFloat(inf.primaryIspBandwidthMbps),
              primaryBandwidthLabel: inf.primaryBandwidthLabel || null,
              secondaryIspName: inf.secondaryIspName || null,
              secondaryIspBandwidthMbps: toNullableFloat(inf.secondaryIspBandwidthMbps),
              secondaryBandwidthLabel: inf.secondaryBandwidthLabel || null,
              backupDonglesAvailable: toNullableBool(inf.backupDonglesAvailable),
              backupDonglesCount: toNullableInt(inf.backupDonglesCount),
              backupDonglesDetails: inf.backupDonglesDetails || null,
              networkAdminsCount: toNullableInt(inf.networkAdminsCount),
              networkAdminsDetails: inf.networkAdminsDetails || null,
              extraHardwareAvailable: toNullableBool(inf.extraHardwareAvailable),
              spareHardwareItems: inf.spareHardwareItems || null,
              spareArrangeShortNotice: toNullableBool(inf.spareArrangeShortNotice),
              spareArrangementTimeHours: toNullableInt(inf.spareArrangementTimeHours),
              spareArrangementTimeLabel: inf.spareArrangementTimeLabel || null,
              switchType: inf.switchType || null,
              ipScanningAvailable: toNullableBool(inf.ipScanningAvailable),
              networkDiagramAvailable: toNullableBool(inf.networkDiagramAvailable),
              lanType: inf.lanType || null,
              // Safety & Medical
              noOfFireExtinguishers: toNullableInt(inf.noOfFireExtinguishers),
              fireSafetyClearanceDate: inf.fireSafetyClearanceDate ? new Date(inf.fireSafetyClearanceDate) : null,
              fireExtinguisherRefillDate: inf.fireExtinguisherRefillDate ? new Date(inf.fireExtinguisherRefillDate) : null,
              firstAidKit: toNullableBool(inf.firstAidKit),
              fireExtinguisherEachFloor: toNullableBool(inf.fireExtinguisherEachFloor),
              fireEmergencyAccessible: toNullableBool(inf.fireEmergencyAccessible),
              emergencyExitSignage: toNullableBool(inf.emergencyExitSignage),
              assemblyArea: toNullableBool(inf.assemblyArea),
              safetySignage: toNullableBool(inf.safetySignage),
              safeArea: toNullableBool(inf.safeArea),
              safeLateHours: toNullableBool(inf.safeLateHours),
              adequateHygiene: toNullableBool(inf.adequateHygiene),
              insuranceCoverage: toNullableBool(inf.insuranceCoverage),
              medicalFacilityNearby: toNullableBool(inf.medicalFacilityNearby),
              nearestHospitalDistanceKm: toNullableFloat(inf.nearestHospitalDistanceKm),
              nearestMedicalFacilityName: inf.nearestMedicalFacilityName || null,
              doctorOnCall: Boolean(inf.doctorOnCall),
              ambulanceContactNumber: inf.ambulanceContactNumber || null,
            },
            update: {
              busStandNearby: Boolean(inf.busStandNearby),
              busStandName: inf.busStandName ?? undefined,
              metroNearby: Boolean(inf.metroNearby),
              metroStationName: inf.metroStationName ?? undefined,
              distanceFromMainRoad: inf.distanceFromMainRoad !== undefined ? Number(inf.distanceFromMainRoad) : undefined,
              signBoards: Boolean(inf.signBoards),
              printerAvailable: Boolean(inf.printerAvailable),
              jammerAvailable: Boolean(inf.jammerAvailable),
              phFriendly: Boolean(inf.phFriendly),
              phCandidateCount: inf.phCandidateCount ? Number(inf.phCandidateCount) : undefined,
              elevatorAvailable: toNullableBoolUpdate(inf.elevatorAvailable),
              wheelchairAvailable: toNullableBoolUpdate(inf.wheelchairAvailable),
              noOfFloors: inf.noOfFloors !== undefined ? toNullableInt(inf.noOfFloors) : undefined,
              buildingType: inf.buildingType ?? undefined,
              specifiedBuildingType: inf.specifiedBuildingType ?? undefined,
              noOfLifts: inf.noOfLifts !== undefined ? toNullableInt(inf.noOfLifts) : undefined,
              noOfEntryGates: inf.noOfEntryGates !== undefined ? toNullableInt(inf.noOfEntryGates) : undefined,
              noOfExitGates: inf.noOfExitGates !== undefined ? toNullableInt(inf.noOfExitGates) : undefined,
              buildingNameWing: inf.buildingNameWing ?? undefined,
              floorBuildingDetails: inf.floorBuildingDetails ?? undefined,
              washroomsEachFloor: inf.washroomsEachFloor !== undefined ? toNullableInt(inf.washroomsEachFloor) : undefined,
              maleWashroomsEachFloor: inf.maleWashroomsEachFloor !== undefined ? toNullableInt(inf.maleWashroomsEachFloor) : undefined,
              femaleWashroomsEachFloor: inf.femaleWashroomsEachFloor !== undefined ? toNullableInt(inf.femaleWashroomsEachFloor) : undefined,
              noOfCctvCameras: inf.noOfCctvCameras !== undefined ? toNullableInt(inf.noOfCctvCameras) : undefined,
              cctvAreas: inf.cctvAreas ?? undefined,
              drinkingWaterArea: inf.drinkingWaterArea ?? undefined,
              parkingAvailable: Boolean(inf.parkingAvailable),
              candidateParkingInside: Boolean(inf.candidateParkingInside),
              receptionArea: Boolean(inf.receptionArea),
              waitingArea: Boolean(inf.waitingArea),
              maleWashroom: Boolean(inf.maleWashroom),
              femaleWashroom: Boolean(inf.femaleWashroom),
              separateWashrooms: Boolean(inf.separateWashrooms),
              drinkingWater: Boolean(inf.drinkingWater),
              acAvailable: Boolean(inf.acAvailable),
              lockerFacility: Boolean(inf.lockerFacility),
              separateEntryExit: Boolean(inf.separateEntryExit),
              suitablePwd: toNullableBoolUpdate(inf.suitablePwd),
              rampFacility: toNullableBoolUpdate(inf.rampFacility),
              railingSupport: toNullableBoolUpdate(inf.railingSupport),
              cctvLobby: Boolean(inf.cctvLobby),
              serverRoomAvailable: toNullableBoolUpdate(inf.serverRoomAvailable),
              acInServerRoom: toNullableBoolUpdate(inf.acInServerRoom),
              serverRoomUpsNetwork: toNullableBoolUpdate(inf.serverRoomUpsNetwork),
              dedicatedServerRoom: toNullableBoolUpdate(inf.dedicatedServerRoom),
              serverRoomCctvAvailable: toNullableBoolUpdate(inf.serverRoomCctvAvailable),
              serverRoomCctvCount: inf.serverRoomCctvCount !== undefined ? toNullableInt(inf.serverRoomCctvCount) : undefined,
              // Extended Power & Generators
              electricityConnectionAvailable: toNullableBoolUpdate(inf.electricityConnectionAvailable),
              electricityProvider: inf.electricityProvider !== undefined ? (inf.electricityProvider || null) : undefined,
              connectionType: inf.connectionType !== undefined ? (inf.connectionType || null) : undefined,
              specifiedConnectionType: inf.specifiedConnectionType !== undefined ? (inf.specifiedConnectionType || null) : undefined,
              sanctionedLoadKw: inf.sanctionedLoadKw !== undefined ? toNullableFloat(inf.sanctionedLoadKw) : undefined,
              avgMonthlyKwh: inf.avgMonthlyKwh !== undefined ? toNullableFloat(inf.avgMonthlyKwh) : undefined,
              electricityBillAvailable: toNullableBoolUpdate(inf.electricityBillAvailable),
              upsAvailable: toNullableBoolUpdate(inf.upsAvailable),
              upsCapacityKva: inf.upsCapacityKva !== undefined ? toNullableFloat(inf.upsCapacityKva) : undefined,
              upsModel: inf.upsModel !== undefined ? (inf.upsModel || null) : undefined,
              upsBackupDurationMins: inf.upsBackupDurationMins !== undefined ? toNullableInt(inf.upsBackupDurationMins) : undefined,
              gensetAvailable: toNullableBoolUpdate(inf.gensetAvailable),
              gensetCapacityKva: inf.gensetCapacityKva !== undefined ? toNullableFloat(inf.gensetCapacityKva) : undefined,
              generatorFuelType: inf.generatorFuelType !== undefined ? (inf.generatorFuelType || null) : undefined,
              generatorModel: inf.generatorModel !== undefined ? (inf.generatorModel || null) : undefined,
              generatorAutoSwitchover: toNullableBoolUpdate(inf.generatorAutoSwitchover),
              backupGensetAvailable: toNullableBoolUpdate(inf.backupGensetAvailable),
              backupGensetCapacityKva: inf.backupGensetCapacityKva !== undefined ? toNullableFloat(inf.backupGensetCapacityKva) : undefined,
              backupGeneratorFuelType: inf.backupGeneratorFuelType !== undefined ? (inf.backupGeneratorFuelType || null) : undefined,
              backupGeneratorModel: inf.backupGeneratorModel !== undefined ? (inf.backupGeneratorModel || null) : undefined,
              powerBackupSufficient: toNullableBoolUpdate(inf.powerBackupSufficient),
              electricianAvailableOnsite: toNullableBoolUpdate(inf.electricianAvailableOnsite),
              electricianArrangementSlaHours: inf.electricianArrangementSlaHours !== undefined ? toNullableInt(inf.electricianArrangementSlaHours) : undefined,
              electricianArrangementTime: inf.electricianArrangementTime !== undefined ? (inf.electricianArrangementTime || null) : undefined,
              electricianArrangementRemarks: inf.electricianArrangementRemarks !== undefined ? (inf.electricianArrangementRemarks || null) : undefined,
              powerBackupRemarks: inf.powerBackupRemarks !== undefined ? (inf.powerBackupRemarks || null) : undefined,
              // Extended Network & LAN
              coreSwitch1Gbps: toNullableBoolUpdate(inf.coreSwitch1Gbps),
              primaryInternet: toNullableBoolUpdate(inf.primaryInternet),
              backupInternet: toNullableBoolUpdate(inf.backupInternet),
              primaryIspName: inf.primaryIspName !== undefined ? (inf.primaryIspName || null) : undefined,
              primaryIspBandwidthMbps: inf.primaryIspBandwidthMbps !== undefined ? toNullableFloat(inf.primaryIspBandwidthMbps) : undefined,
              primaryBandwidthLabel: inf.primaryBandwidthLabel !== undefined ? (inf.primaryBandwidthLabel || null) : undefined,
              secondaryIspName: inf.secondaryIspName !== undefined ? (inf.secondaryIspName || null) : undefined,
              secondaryIspBandwidthMbps: inf.secondaryIspBandwidthMbps !== undefined ? toNullableFloat(inf.secondaryIspBandwidthMbps) : undefined,
              secondaryBandwidthLabel: inf.secondaryBandwidthLabel !== undefined ? (inf.secondaryBandwidthLabel || null) : undefined,
              backupDonglesAvailable: toNullableBoolUpdate(inf.backupDonglesAvailable),
              backupDonglesCount: inf.backupDonglesCount !== undefined ? toNullableInt(inf.backupDonglesCount) : undefined,
              backupDonglesDetails: inf.backupDonglesDetails !== undefined ? (inf.backupDonglesDetails || null) : undefined,
              networkAdminsCount: inf.networkAdminsCount !== undefined ? toNullableInt(inf.networkAdminsCount) : undefined,
              networkAdminsDetails: inf.networkAdminsDetails !== undefined ? inf.networkAdminsDetails : undefined,
              extraHardwareAvailable: toNullableBoolUpdate(inf.extraHardwareAvailable),
              spareHardwareItems: inf.spareHardwareItems !== undefined ? inf.spareHardwareItems : undefined,
              spareArrangeShortNotice: toNullableBoolUpdate(inf.spareArrangeShortNotice),
              spareArrangementTimeHours: inf.spareArrangementTimeHours !== undefined ? toNullableInt(inf.spareArrangementTimeHours) : undefined,
              spareArrangementTimeLabel: inf.spareArrangementTimeLabel !== undefined ? (inf.spareArrangementTimeLabel || null) : undefined,
              switchType: inf.switchType !== undefined ? (inf.switchType || null) : undefined,
              ipScanningAvailable: toNullableBoolUpdate(inf.ipScanningAvailable),
              networkDiagramAvailable: toNullableBoolUpdate(inf.networkDiagramAvailable),
              lanType: inf.lanType !== undefined ? (inf.lanType || null) : undefined,
              // Safety & Medical
              noOfFireExtinguishers: inf.noOfFireExtinguishers !== undefined ? toNullableInt(inf.noOfFireExtinguishers) : undefined,
              fireSafetyClearanceDate: inf.fireSafetyClearanceDate ? new Date(inf.fireSafetyClearanceDate) : inf.fireSafetyClearanceDate === null || inf.fireSafetyClearanceDate === '' ? null : undefined,
              fireExtinguisherRefillDate: inf.fireExtinguisherRefillDate ? new Date(inf.fireExtinguisherRefillDate) : inf.fireExtinguisherRefillDate === null || inf.fireExtinguisherRefillDate === '' ? null : undefined,
              firstAidKit: toNullableBoolUpdate(inf.firstAidKit),
              fireExtinguisherEachFloor: toNullableBoolUpdate(inf.fireExtinguisherEachFloor),
              fireEmergencyAccessible: toNullableBoolUpdate(inf.fireEmergencyAccessible),
              emergencyExitSignage: toNullableBoolUpdate(inf.emergencyExitSignage),
              assemblyArea: toNullableBoolUpdate(inf.assemblyArea),
              safetySignage: toNullableBoolUpdate(inf.safetySignage),
              safeArea: toNullableBoolUpdate(inf.safeArea),
              safeLateHours: toNullableBoolUpdate(inf.safeLateHours),
              adequateHygiene: toNullableBoolUpdate(inf.adequateHygiene),
              insuranceCoverage: toNullableBoolUpdate(inf.insuranceCoverage),
              medicalFacilityNearby: toNullableBoolUpdate(inf.medicalFacilityNearby),
              nearestHospitalDistanceKm: inf.nearestHospitalDistanceKm !== undefined ? toNullableFloat(inf.nearestHospitalDistanceKm) : undefined,
              nearestMedicalFacilityName: inf.nearestMedicalFacilityName !== undefined ? (inf.nearestMedicalFacilityName || null) : undefined,
              doctorOnCall: Boolean(inf.doctorOnCall),
              ambulanceContactNumber: inf.ambulanceContactNumber !== undefined ? (inf.ambulanceContactNumber || null) : undefined,
            },
          });
        }

        // 5. Bank Account Details
        if (data.bankAccount) {
          const b = data.bankAccount;
          if (b.confirmAccountNumber && b.accountNumber && b.confirmAccountNumber !== b.accountNumber) {
            throw new Error('Step 7: Account Number and Confirm Account Number must match exactly.');
          }
          if (b.accountName || b.accountNumber) {
            const existingBank = await tx.centreBankAccount.findUnique({ where: { centreId } });
            const isMaterialChange =
              existingBank &&
              ((b.accountNumber && !b.accountNumber.includes('X') && b.accountNumber !== existingBank.accountNumber) ||
                (b.ifscCode && existingBank.ifscCode !== b.ifscCode.toUpperCase()) ||
                (b.accountName && existingBank.accountName !== b.accountName));

            await tx.centreBankAccount.upsert({
              where: { centreId },
              create: {
                centreId,
                accountName: b.accountName || '',
                bankName: b.bankName || '',
                branchName: b.branchName || '',
                accountNumber: b.accountNumber || '',
                ifscCode: (b.ifscCode || '').trim().toUpperCase(),
                accountType: b.accountType || 'Current Account',
                cancelledChequeUrl: b.cancelledChequeUrl || null,
                passbookUrl: b.passbookUrl || null,
                verificationStatus: 'Submitted',
                isPaymentEligible: false,
              },
              update: {
                accountName: b.accountName ?? undefined,
                bankName: b.bankName ?? undefined,
                branchName: b.branchName ?? undefined,
                accountNumber:
                  b.accountNumber && !b.accountNumber.includes('X')
                    ? b.accountNumber
                    : existingBank?.accountNumber,
                ifscCode: b.ifscCode ? b.ifscCode.trim().toUpperCase() : undefined,
                accountType: b.accountType ?? undefined,
                cancelledChequeUrl: b.cancelledChequeUrl ?? undefined,
                passbookUrl: b.passbookUrl ?? undefined,
                verificationStatus: isMaterialChange ? 'Re-verification Required' : undefined,
                isPaymentEligible: isMaterialChange ? false : undefined,
              },
            });
          }
        }

        // 6. Nested Building -> Floor -> Lab Persistence
        if (data.buildings && Array.isArray(data.buildings)) {
          for (let bIdx = 0; bIdx < data.buildings.length; bIdx++) {
            const b = data.buildings[bIdx];
            const buildingOrder = b.buildingOrder ?? bIdx + 1;
            const buildingName = b.buildingName ?? '';

            // Upsert building
            let buildingRec = b.id
              ? await tx.centreBuilding.findFirst({ where: { id: b.id, centreId } })
              : await tx.centreBuilding.findFirst({ where: { centreId, buildingOrder } });

            const buildingData = {
              buildingName,
              buildingOrder,
              noOfFloors: toNullableInt(b.noOfFloors),
              entryGateCount: toNullableInt(b.entryGateCount),
              exitGateCount: toNullableInt(b.exitGateCount),
              receptionPresent: toNullableBool(b.receptionPresent),
              waitingAreaPresent: toNullableBool(b.waitingAreaPresent),
              drinkingWaterAvailable: toNullableBool(b.drinkingWaterAvailable),
              liftAvailable: toNullableBool(b.liftAvailable),
              noOfLifts: toNullableInt(b.noOfLifts),
            };

            if (buildingRec) {
              buildingRec = await tx.centreBuilding.update({
                where: { id: buildingRec.id },
                data: buildingData,
              });
            } else {
              buildingRec = await tx.centreBuilding.create({
                data: {
                  centreId,
                  ...buildingData,
                },
              });
            }

            // Sync Floors
            if (b.floors && Array.isArray(b.floors)) {
              for (let fIdx = 0; fIdx < b.floors.length; fIdx++) {
                const f = b.floors[fIdx];
                const floorOrder = f.floorOrder ?? fIdx + 1;
                const floorName = f.floorName ?? '';

                let floorRec = f.id
                  ? await tx.centreFloor.findFirst({ where: { id: f.id, buildingId: buildingRec.id } })
                  : await tx.centreFloor.findFirst({ where: { buildingId: buildingRec.id, floorOrder } });

                const floorData = {
                  floorName,
                  floorOrder,
                  noOfLabs: toNullableInt(f.noOfLabs),
                  washroomsAvailable: toNullableBool(f.washroomsAvailable),
                  totalWashrooms: toNullableInt(f.totalWashrooms),
                  maleWashrooms: toNullableInt(f.maleWashrooms),
                  femaleWashrooms: toNullableInt(f.femaleWashrooms),
                  drinkingWaterAvailable: toNullableBool(f.drinkingWaterAvailable),
                  acAvailable: toNullableBool(f.acAvailable),
                  sufficientFans: toNullableBool(f.sufficientFans),
                  fireExtinguisherAvailable: toNullableBool(f.fireExtinguisherAvailable),
                  cctvCoverage: toNullableBool(f.cctvCoverage),
                  pwdAccessible: toNullableBool(f.pwdAccessible),
                  rampOrLiftAccess: toNullableBool(f.rampOrLiftAccess),
                  pwdWashroomAvailable: toNullableBool(f.pwdWashroomAvailable),
                };

                if (floorRec) {
                  floorRec = await tx.centreFloor.update({
                    where: { id: floorRec.id },
                    data: floorData,
                  });
                } else {
                  floorRec = await tx.centreFloor.create({
                    data: {
                      buildingId: buildingRec.id,
                      centreId,
                      ...floorData,
                    },
                  });
                }

                // Sync Labs
                if (f.labs && Array.isArray(f.labs)) {
                  for (let lIdx = 0; lIdx < f.labs.length; lIdx++) {
                    const l = f.labs[lIdx];
                    const labOrder = l.labOrder ?? lIdx + 1;
                    const labName = l.labName ?? '';

                    let labRec = l.id
                      ? await tx.centreLab.findFirst({ where: { id: l.id, floorId: floorRec.id } })
                      : await tx.centreLab.findFirst({ where: { floorId: floorRec.id, labOrder } });

                    const labData = {
                      labName,
                      labOrder,
                      labType: l.labType || null,
                      customLabType: l.customLabType || null,
                      totalNodes: toNullableInt(l.totalNodes),
                      examNodes: toNullableInt(l.examNodes),
                      workingNodes: toNullableInt(l.workingNodes),
                      pwdSuitable: toNullableBool(l.pwdSuitable),
                      adjacentComputerDistanceFt: toNullableFloat(l.adjacentComputerDistanceFt),
                      partitionAvailable: toNullableBool(l.partitionAvailable),
                      partitionType: l.partitionType || null,
                      systemOwnership: l.systemOwnership || null,
                      systemOwnershipRemarks: l.systemOwnershipRemarks || null,
                      renovationPlanned: toNullableBool(l.renovationPlanned),
                      renovationStartDate: l.renovationStartDate ? new Date(l.renovationStartDate) : null,
                      renovationEndDate: l.renovationEndDate ? new Date(l.renovationEndDate) : null,
                      renovationRemarks: l.renovationRemarks || null,
                      canFormatSystems: toNullableBool(l.canFormatSystems),
                      canChangeIp: toNullableBool(l.canChangeIp),
                      canChangeSystemNames: toNullableBool(l.canChangeSystemNames),
                      internetAvailable: toNullableBool(l.internetAvailable),
                      upsAvailable: toNullableBool(l.upsAvailable),
                      upsCapacityKva: toNullableFloat(l.upsCapacityKva),
                      printerAvailable: toNullableBool(l.printerAvailable),
                      biometricAvailable: toNullableBool(l.biometricAvailable),
                      cctvAvailable: toNullableBool(l.cctvAvailable),
                      cctvCount: toNullableInt(l.cctvCount),
                      jammerInstallable: toNullableBool(l.jammerInstallable),
                      seatingType: l.seatingType || null,
                      candidateDeskAvailable: toNullableBool(l.candidateDeskAvailable),
                      candidateChairAvailable: toNullableBool(l.candidateChairAvailable),
                      invigilatorSeatAvailable: toNullableBool(l.invigilatorSeatAvailable),
                      whiteboardAvailable: toNullableBool(l.whiteboardAvailable),
                      fireExtinguisherAvailable: toNullableBool(l.fireExtinguisherAvailable),
                      emergencyExitAvailable: toNullableBool(l.emergencyExitAvailable),
                      emergencySignageAvailable: toNullableBool(l.emergencySignageAvailable),
                      firstAidAvailable: toNullableBool(l.firstAidAvailable),
                    };

                    if (labRec) {
                      await tx.centreLab.update({
                        where: { id: labRec.id },
                        data: labData,
                      });
                    } else {
                      await tx.centreLab.create({
                        data: {
                          floorId: floorRec.id,
                          buildingId: buildingRec.id,
                          centreId,
                          ...labData,
                        },
                      });
                    }
                  }
                }
              }
            }
          }
        }

        // Compute & persist draft submodule statuses (never overwriting terminal/review statuses)
        const hasVal = (v: any) => v !== undefined && v !== null && String(v).trim() !== '';
        const hasAny = (obj: any, keys: string[], allowFalse = false) =>
          !!obj &&
          keys.some((k) => {
            const v = obj[k];
            if (typeof v === 'boolean') return allowFalse ? true : v === true;
            return hasVal(v);
          });

        const basicKeys = [
          'centreName', 'centreCategory', 'organizationType', 'centreType', 'regionId',
          'centreAddress', 'stateName', 'cityName', 'taluka', 'district', 'pincode',
          'eduCode', 'tcCode', 'venueStatus', 'googleMapLink', 'officialEmail',
          'centreOfficialEmail', 'officialMobile', 'alternateMobile', 'actualNodes',
          'examNodes', 'totalNodes', 'previousEduExam', 'busStandDistanceKm',
          'busStandName', 'railwayStationDistanceKm', 'railwayStationName',
          'mainRoadDistanceKm', 'canteenRemarks',
        ];
        const basicTriBoolKeys = ['previousExamConducted', 'signBoardsAvailable', 'canteenArrangement'];
        const basicHasAny =
          hasAny(data, basicKeys) ||
          basicTriBoolKeys.some((k) => typeof data?.[k] === 'boolean');
        const basicComplete =
          hasVal(data?.centreName) &&
          hasVal(data?.centreCategory) &&
          (hasVal(data?.centreType) || hasVal(data?.organizationType)) &&
          hasVal(data?.centreAddress) &&
          hasVal(data?.stateName) &&
          hasVal(data?.cityName) &&
          hasVal(data?.pincode) &&
          (hasVal(data?.officialEmail) || hasVal(data?.centreOfficialEmail)) &&
          hasVal(data?.officialMobile) &&
          hasVal(data?.actualNodes) &&
          hasVal(data?.examNodes);

        await CentreService.upsertDraftSubmoduleStatus(
          tx,
          centreId,
          'BASIC_INFO',
          basicComplete ? 'COMPLETED' : basicHasAny ? 'IN_PROGRESS' : 'NOT_STARTED'
        );

        const contactsArr = Array.isArray(data.contacts) ? data.contacts : [];
        const personnelHasAny = contactsArr.some((c: any) =>
          hasAny(c, [
            'fullName', 'designation', 'contactNumber', 'email', 'aadhaarNumber',
            'fatherName', 'motherName', 'permanentAddress', 'currentAddress',
            'photoUrl', 'idProofUrl', 'policeVerificationUrl', 'tcaLetterUrl',
          ])
        );
        const ownerContact = contactsArr.find((c: any) => c.personType === 'Owner');
        const personnelComplete =
          !!ownerContact &&
          hasVal(ownerContact.fullName) &&
          hasVal(ownerContact.contactNumber) &&
          String(ownerContact.contactNumber).trim().length === 10;
        await CentreService.upsertDraftSubmoduleStatus(
          tx,
          centreId,
          'PERSONNEL',
          personnelComplete ? 'COMPLETED' : personnelHasAny ? 'IN_PROGRESS' : 'NOT_STARTED'
        );

        const infData = data.infrastructure || {};
        const buildingTriKeys = [
          'elevatorAvailable', 'wheelchairAvailable', 'suitablePwd', 'rampFacility',
          'railingSupport', 'serverRoomAvailable', 'acInServerRoom', 'serverRoomUpsNetwork',
          'dedicatedServerRoom', 'serverRoomCctvAvailable',
        ];
        const buildingKeys = [
          'buildingType', 'specifiedBuildingType', 'noOfFloors', 'noOfLifts',
          'noOfEntryGates', 'noOfExitGates', 'buildingNameWing', 'floorBuildingDetails',
          'washroomsEachFloor', 'maleWashroomsEachFloor', 'femaleWashroomsEachFloor',
          'noOfCctvCameras', 'cctvAreas', 'drinkingWaterArea', 'serverRoomCctvCount',
          'parkingAvailable', 'candidateParkingInside', 'receptionArea', 'waitingArea',
          'maleWashroom', 'femaleWashroom', 'separateWashrooms', 'drinkingWater',
          'acAvailable', 'lockerFacility', 'separateEntryExit', 'cctvLobby',
          'printerAvailable', 'jammerAvailable', 'phFriendly',
        ];
        const buildingHasAny =
          (Array.isArray(data.buildings) && data.buildings.length > 0) ||
          hasAny(infData, buildingKeys) ||
          buildingTriKeys.some((k) => typeof infData[k] === 'boolean');
        await CentreService.upsertDraftSubmoduleStatus(
          tx,
          centreId,
          'BUILDING_INFRA',
          buildingHasAny ? 'IN_PROGRESS' : 'NOT_STARTED'
        );

        const powerTriKeys = [
          'electricityConnectionAvailable', 'electricityBillAvailable', 'upsAvailable',
          'gensetAvailable', 'fireExtinguisherAvailable', 'fireNocAvailable',
          'emergencyExitAvailable', 'firstAidAvailable', 'medicalFacilityNearby',
        ];
        const powerKeys = [
          'electricityProvider', 'connectionType', 'specifiedConnectionType',
          'sanctionedLoadKw', 'avgMonthlyKwh', 'upsCapacityKva', 'upsModel',
          'upsBackupDurationMins', 'gensetCapacityKva', 'generatorFuelType',
          'generatorModel', 'ispName', 'bandwidthMbps', 'primaryIsp',
          'primaryBandwidthMbps', 'secondaryIsp', 'secondaryBandwidthMbps',
          'lanSpeed', 'fireExtinguishersCount', 'nearestHospitalDistanceKm',
          'nearestMedicalFacilityName', 'ambulanceContactNumber',
          'dhcpAvailable', 'doctorOnCall',
        ];
        const powerHasAny =
          hasAny(infData, powerKeys) ||
          powerTriKeys.some((k) => typeof infData[k] === 'boolean');
        await CentreService.upsertDraftSubmoduleStatus(
          tx,
          centreId,
          'POWER_NETWORK',
          powerHasAny ? 'IN_PROGRESS' : 'NOT_STARTED'
        );

        const bankData = data.bankAccount || {};
        const bankHasAny = hasAny(bankData, [
          'accountName', 'bankName', 'branchName', 'accountNumber',
          'ifscCode', 'accountType', 'cancelledChequeUrl', 'proofFileName',
        ]);
        const bankComplete =
          hasVal(bankData.accountName) &&
          hasVal(bankData.bankName) &&
          hasVal(bankData.accountNumber) &&
          hasVal(bankData.ifscCode) &&
          String(bankData.ifscCode).trim().length === 11 &&
          hasVal(bankData.accountType);
        await CentreService.upsertDraftSubmoduleStatus(
          tx,
          centreId,
          'BANK_DETAILS',
          bankComplete ? 'COMPLETED' : bankHasAny ? 'IN_PROGRESS' : 'NOT_STARTED'
        );

        const docsCount = await tx.centreDocument.count({ where: { centreId } });
        if (docsCount > 0) {
          await CentreService.upsertDraftSubmoduleStatus(tx, centreId, 'DOCUMENTS', 'IN_PROGRESS');
        }

        // Log Draft Save Audit
        await tx.auditLog.create({
          data: {
            userId,
            userEmail,
            action: isNew ? 'CENTRE_DRAFT_CREATED' : 'CENTRE_DRAFT_UPDATED',
            entity: 'Centre',
            entityId: centreId,
            details: { centreCode, status: savedCentre.centreStatus },
          },
        });

        const submoduleReviews = await tx.centreSubmoduleReview.findMany({
          where: { centreId },
          orderBy: { submoduleKey: 'asc' },
        });

        return { ...savedCentre, submoduleReviews };
      },
      {
        timeout: 30000,
        maxWait: 15000,
      }
    );
      } catch (err: any) {
        if (err?.code === 'P2002' && attempts < 4) {
          attempts++;
          await new Promise((r) => setTimeout(r, 60 * attempts + Math.floor(Math.random() * 40)));
          continue;
        }
        throw err;
      }
    }
    throw new Error('Failed to save draft. Please try again.');
  }

  /**
   * Updates or creates a draft submodule status row without overwriting terminal/review statuses.
   */
  private static async upsertDraftSubmoduleStatus(
    tx: any,
    centreId: string,
    submoduleKey: string,
    targetStatus: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED'
  ) {
    const PROTECTED = new Set([
      'VERIFIED',
      'REWORK_REQUIRED',
      'SUBMITTED',
      'UNDER_AUDIT',
      'PM_REVIEW',
    ]);
    const existing = await tx.centreSubmoduleReview.findUnique({
      where: {
        centreId_submoduleKey_sectionKey: {
          centreId,
          submoduleKey,
          sectionKey: '',
        },
      },
    });
    if (existing && PROTECTED.has(existing.status)) {
      return;
    }
    if (existing) {
      if (existing.status !== targetStatus) {
        await tx.centreSubmoduleReview.update({
          where: { id: existing.id },
          data: { status: targetStatus },
        });
      }
    } else if (targetStatus !== 'NOT_STARTED') {
      await tx.centreSubmoduleReview.create({
        data: {
          centreId,
          submoduleKey,
          sectionKey: '',
          status: targetStatus,
        },
      });
    }
  }

  /**
   * Stores a single upload chunk in MySQL for Vercel-safe (>4.5MB) uploads
   */
  static async saveUploadChunk(
    userId: string,
    payload: {
      sessionId: string;
      chunkIndex: number;
      totalChunks: number;
      data: string;
    }
  ) {
    const scopedSessionId = `${userId}:${payload.sessionId}`;
    await prisma.centreUploadChunk.upsert({
      where: {
        sessionId_chunkIndex: {
          sessionId: scopedSessionId,
          chunkIndex: payload.chunkIndex,
        },
      },
      create: {
        sessionId: scopedSessionId,
        chunkIndex: payload.chunkIndex,
        data: payload.data,
      },
      update: {
        data: payload.data,
      },
    });
    return {
      sessionId: payload.sessionId,
      chunkIndex: payload.chunkIndex,
      totalChunks: payload.totalChunks,
      received: true,
    };
  }

  /**
   * Assembles ordered chunks from MySQL (scoped to caller userId) and cleans up temporary chunk rows
   */
  static async assembleUploadChunks(userId: string, sessionId: string): Promise<string> {
    const scopedSessionId = `${userId}:${sessionId}`;
    const chunks = await prisma.centreUploadChunk.findMany({
      where: { sessionId: scopedSessionId },
      orderBy: { chunkIndex: 'asc' },
    });
    if (!chunks || chunks.length === 0) {
      throw new Error('Upload session chunks not found or expired. Please retry upload.');
    }
    const assembled = chunks.map((c) => c.data).join('');
    await prisma.centreUploadChunk.deleteMany({ where: { sessionId: scopedSessionId } });
    return assembled;
  }

  /**
   * Uploads or replaces a supporting compliance document
   */
  static async uploadDocument(
    userId: string,
    userEmail: string,
    payload: {
      documentType: string;
      documentName?: string;
      fileName: string;
      fileUrl?: string;
      uploadSessionId?: string;
      fileSize?: number;
      mimeType?: string;
      centreType?: string;
      centre_type?: string;
    }
  ) {
    const centre = await this.resolveCentreForUser(userId);
    if (!centre) {
      throw new Error('Please start your centre registration draft first.');
    }

    const resolvedFileUrl = payload.uploadSessionId
      ? await this.assembleUploadChunks(userId, payload.uploadSessionId)
      : payload.fileUrl || '';

    if (!resolvedFileUrl) {
      throw new Error('File URL or content is required.');
    }

    const maxSize = 10 * 1024 * 1024;
    if (payload.fileSize && payload.fileSize > maxSize) {
      throw new Error('File size exceeds the 10 MB limit.');
    }

    const allowedMime = ['application/pdf', 'image/jpeg', 'image/png', 'image/jpg'];
    const declaredMime = payload.mimeType || 'application/pdf';
    if (payload.mimeType && !allowedMime.includes(payload.mimeType)) {
      throw new Error('Unsupported file format. Please upload PDF.');
    }

    if (resolvedFileUrl.startsWith('data:')) {
      const commaIdx = resolvedFileUrl.indexOf(',');
      const base64Body = commaIdx >= 0 ? resolvedFileUrl.slice(commaIdx + 1) : '';
      const decodedBuf = Buffer.from(base64Body, 'base64');
      if (decodedBuf.length > maxSize) {
        throw new Error('File size exceeds the 10 MB limit.');
      }
      if (!hasValidMagicBytes(decodedBuf, declaredMime)) {
        throw new Error('File content does not match the declared file format.');
      }
    }

    const doc = await this.runSerializedForCentre(centre.id, () =>
      this.withDeadlockRetry(async () => {
        const existingDoc = await prisma.centreDocument.findFirst({
          where: { centreId: centre.id, documentType: payload.documentType },
        });

        const version = existingDoc ? existingDoc.version + 1 : 1;

        return prisma.$transaction(
          async (tx) => {
            let savedDoc;
            if (existingDoc) {
              savedDoc = await tx.centreDocument.update({
                where: { id: existingDoc.id },
                data: {
                  fileName: payload.fileName,
                  fileUrl: resolvedFileUrl,
                  fileSize: payload.fileSize || 0,
                  mimeType: payload.mimeType || 'application/pdf',
                  status: 'Pending',
                  rejectionReason: null,
                  remarks: null,
                  version,
                  verifiedAt: null,
                  verifiedBy: null,
                },
              });
            } else {
              savedDoc = await tx.centreDocument.create({
                data: {
                  centreId: centre.id,
                  documentType: payload.documentType,
                  documentName: payload.documentName || payload.documentType,
                  fileName: payload.fileName,
                  fileUrl: resolvedFileUrl,
                  fileSize: payload.fileSize || 0,
                  mimeType: payload.mimeType || 'application/pdf',
                  status: 'Pending',
                  version: 1,
                },
              });
            }

            const passedType = payload.centreType || payload.centre_type;
            if (passedType) {
              const orgVal = (
                passedType === 'PARTNERSHIP_FIRM' ? 'Partnership' :
                passedType === 'PROPRIETORSHIP' ? 'Proprietorship' :
                passedType === 'TRUST_SOCIETY' ? 'Trust/Society' :
                passedType
              );
              if (orgVal !== centre.organizationType) {
                await tx.centre.update({
                  where: { id: centre.id },
                  data: { organizationType: orgVal },
                });
              }
            }

            await CentreService.upsertDraftSubmoduleStatus(tx, centre.id, 'DOCUMENTS', 'IN_PROGRESS');
            if (
              payload.documentType === 'cancelled_cheque' ||
              payload.documentType === 'bank_passbook'
            ) {
              await CentreService.upsertDraftSubmoduleStatus(tx, centre.id, 'BANK_DETAILS', 'IN_PROGRESS');
            }

            await tx.auditLog.create({
              data: {
                userId,
                userEmail,
                action: 'DOCUMENT_UPLOADED',
                entity: 'CentreDocument',
                entityId: savedDoc.id,
                details: {
                  centreId: centre.id,
                  documentType: payload.documentType,
                  fileName: payload.fileName,
                  version,
                },
              },
            });

            return savedDoc;
          },
          {
            timeout: 30000,
            maxWait: 15000,
          }
        );
      })
    );

    return doc;
  }

  /**
   * Uploads and validates media asset (photo or document) with version replacement tracking
   */
  static async uploadMediaAsset(
    userId: string,
    userEmail: string,
    callerRole: string,
    payload: UploadMediaAssetInput
  ) {
    let centreId = payload.centreId;
    if (callerRole === 'CENTRE' || !centreId) {
      const centre = await this.resolveCentreForUser(userId);
      if (!centre) {
        throw new Error('Centre profile not found. Please initialize your centre registration.');
      }
      centreId = centre.id;
    }

    if (!centreId) {
      throw new Error('Target centre ID could not be resolved');
    }

    const resolvedCentreId: string = centreId;

    const rawFileUrl = payload.uploadSessionId
      ? await this.assembleUploadChunks(userId, payload.uploadSessionId)
      : payload.fileUrl || '';

    if (!rawFileUrl) {
      throw new Error('fileUrl or uploadSessionId is required');
    }

    // Determine category
    const isDoc = payload.assetCategory === 'DOCUMENT' || payload.mimeType === 'application/pdf';
    const isPhoto = payload.assetCategory === 'PHOTO' || !isDoc;

    // Buffer conversion if Base64
    let fileBuffer: Buffer;
    if (rawFileUrl.startsWith('data:')) {
      const base64Data = rawFileUrl.split(',')[1] || '';
      fileBuffer = Buffer.from(base64Data, 'base64');
    } else {
      fileBuffer = Buffer.from(rawFileUrl, 'utf-8');
    }

    // Server-side strict size & mime validation
    if (isPhoto) {
      const v = StorageService.validatePhoto(fileBuffer, payload.mimeType);
      if (!v.valid) {
        throw new Error(v.error);
      }
    } else {
      const v = StorageService.validateDocument(fileBuffer, payload.mimeType);
      if (!v.valid) {
        throw new Error(v.error);
      }
    }

    // Storage persistence via StorageService
    const uploadRes = await StorageService.upload(fileBuffer, {
      centreId: resolvedCentreId,
      entityType: payload.entityType,
      entityId: payload.entityId,
      fieldKey: payload.fieldKey,
      fileName: payload.fileName,
      mimeType: payload.mimeType,
      assetCategory: payload.assetCategory,
      uploadedById: userId,
    });

    return prisma.$transaction(async (tx) => {
      // Find existing active asset to replace (only when allowMultiple is false)
      const existingAsset = payload.allowMultiple
        ? null
        : await tx.centreMediaAsset.findFirst({
            where: {
              centreId: resolvedCentreId,
              entityType: payload.entityType,
              entityId: payload.entityId,
              fieldKey: payload.fieldKey,
              isActive: true,
            },
          });

      const nextVersion = existingAsset ? existingAsset.version + 1 : 1;

      if (existingAsset) {
        await tx.centreMediaAsset.update({
          where: { id: existingAsset.id },
          data: { isActive: false },
        });
      }

      const newAsset = await tx.centreMediaAsset.create({
        data: {
          centreId: resolvedCentreId,
          entityType: payload.entityType,
          entityId: payload.entityId,
          fieldKey: payload.fieldKey,
          assetCategory: payload.assetCategory,
          fileName: payload.fileName,
          fileUrl:
            process.env.VERCEL && uploadRes.storageProvider === 'local'
              ? rawFileUrl
              : uploadRes.fileUrl,
          storageProvider: uploadRes.storageProvider,
          storageKey: uploadRes.storageKey,
          mimeType: payload.mimeType,
          originalSizeBytes: uploadRes.originalSizeBytes,
          finalSizeBytes: uploadRes.finalSizeBytes,
          isCompressed: uploadRes.isCompressed,
          version: nextVersion,
          isActive: true,
          replacedById: existingAsset ? existingAsset.id : null,
          uploadedById: userId,
        },
      });

      if (existingAsset) {
        await tx.centreMediaAsset.update({
          where: { id: existingAsset.id },
          data: { replacedById: newAsset.id },
        });
      }

      const fieldLower = String(payload.fieldKey || '').toLowerCase();
      const entityUpper = String(payload.entityType || '').toUpperCase();
      let mediaSubmodule = 'BUILDING_INFRA';
      if (
        entityUpper.includes('CONTACT') ||
        entityUpper.includes('PERSONNEL') ||
        fieldLower.includes('owner') ||
        fieldLower.includes('electrician') ||
        fieldLower.includes('cs_') ||
        fieldLower.includes('it_')
      ) {
        mediaSubmodule = 'PERSONNEL';
      } else if (
        fieldLower.includes('ups') ||
        fieldLower.includes('generator') ||
        fieldLower.includes('genset') ||
        fieldLower.includes('isp') ||
        fieldLower.includes('network') ||
        fieldLower.includes('electricity') ||
        fieldLower.includes('fire')
      ) {
        mediaSubmodule = 'POWER_NETWORK';
      } else if (fieldLower.includes('cheque') || fieldLower.includes('bank')) {
        mediaSubmodule = 'BANK_DETAILS';
      }
      await CentreService.upsertDraftSubmoduleStatus(
        tx,
        resolvedCentreId,
        mediaSubmodule,
        'IN_PROGRESS'
      );

      await tx.auditLog.create({
        data: {
          userId,
          userEmail,
          action: existingAsset ? 'MEDIA_ASSET_REPLACED' : 'MEDIA_ASSET_UPLOADED',
          entity: 'CentreMediaAsset',
          entityId: newAsset.id,
          details: {
            centreId: resolvedCentreId,
            entityType: payload.entityType,
            entityId: payload.entityId,
            fieldKey: payload.fieldKey,
            version: nextVersion,
          },
        },
      });

      return newAsset;
    }, { maxWait: 15000, timeout: 30000 });
  }

  /**
   * Soft-deletes a CentreMediaAsset (enforcing tenant ownership and non-verified status)
   */
  static async deleteMediaAsset(userId: string, callerRole: string, assetId: string) {
    const asset = await prisma.centreMediaAsset.findUnique({
      where: { id: assetId },
    });

    if (!asset) {
      throw new Error('Media asset not found.');
    }

    if (callerRole === 'CENTRE') {
      const centre = await this.resolveCentreForUser(userId);
      if (!centre || centre.id !== asset.centreId) {
        throw new Error('Unauthorized: You can only delete media belonging to your own centre.');
      }
      if (asset.status === 'Verified') {
        throw new Error('Verified media assets cannot be deleted.');
      }
    }

    await prisma.centreMediaAsset.update({
      where: { id: assetId },
      data: { isActive: false },
    });

    return { deleted: true, id: assetId };
  }

  /**
   * Dedicated secure download endpoint for CentreMediaAsset (enforcing tenant ownership)
   */
  static async getMediaAssetDownload(userId: string, callerRole: string, assetId: string, callerEmail?: string) {
    const asset = await prisma.centreMediaAsset.findUnique({
      where: { id: assetId },
    });

    if (!asset) {
      throw new Error('Media asset not found');
    }

    if (callerRole === 'CENTRE') {
      const centre = await this.resolveCentreForUser(userId);
      if (!centre || centre.id !== asset.centreId) {
        throw new Error('Access denied: You do not have permission to view this media asset');
      }
    }

    let downloadUrl = asset.fileUrl;
    if (asset.storageKey) {
      if (asset.storageProvider === 'local') {
        const dataUrl = await StorageService.readLocalFileDataUrl(
          asset.storageKey,
          asset.mimeType || 'application/octet-stream'
        );
        if (dataUrl) {
          downloadUrl = dataUrl;
        }
      } else {
        downloadUrl = await StorageService.getSignedUrl(asset.storageKey);
      }
    }

    if (callerRole !== 'CENTRE') {
      try {
        await prisma.auditLog.create({
          data: {
            userId,
            userEmail: callerEmail || null,
            action: 'ATTACHMENT_VIEWED',
            entity: 'Centre',
            entityId: asset.centreId,
            details: {
              assetId: asset.id,
              fieldKey: asset.fieldKey,
              fileName: asset.fileName,
              viewerRole: callerRole,
            },
          },
        });
      } catch {
        // Non-blocking audit log
      }
    }

    return {
      id: asset.id,
      fileName: asset.fileName,
      mimeType: asset.mimeType,
      downloadUrl,
      storageProvider: asset.storageProvider,
    };
  }

  /**
   * Dedicated secure download endpoint for CentreDocument (enforcing tenant ownership)
   */
  static async getDocumentDownload(userId: string, callerRole: string, docId: string, callerEmail?: string) {
    const doc = await prisma.centreDocument.findUnique({
      where: { id: docId },
    });

    if (!doc) {
      throw new Error('Document not found');
    }

    if (callerRole === 'CENTRE') {
      const centre = await this.resolveCentreForUser(userId);
      if (!centre || centre.id !== doc.centreId) {
        throw new Error('Access denied: You do not have permission to download this document');
      }
    }

    if (callerRole !== 'CENTRE') {
      try {
        await prisma.auditLog.create({
          data: {
            userId,
            userEmail: callerEmail || null,
            action: 'ATTACHMENT_DOWNLOADED',
            entity: 'Centre',
            entityId: doc.centreId,
            details: {
              documentId: doc.id,
              documentType: doc.documentType,
              fileName: doc.fileName,
              viewerRole: callerRole,
            },
          },
        });
      } catch {
        // Non-blocking audit log
      }
    }

    return {
      id: doc.id,
      fileName: doc.fileName,
      mimeType: doc.mimeType,
      fileUrl: doc.fileUrl,
      documentType: doc.documentType,
    };
  }

  /**
   * Deletes a supporting compliance document (enforcing tenant ownership)
   */
  static async deleteDocument(userId: string, callerRole: string, userEmail: string, docId: string) {
    const doc = await prisma.centreDocument.findUnique({
      where: { id: docId },
    });

    if (!doc) {
      throw new Error('Document not found');
    }

    if (callerRole === 'CENTRE') {
      const centre = await this.resolveCentreForUser(userId);
      if (!centre || centre.id !== doc.centreId) {
        throw new Error('Access denied: You do not have permission to delete this document');
      }
    }

    await prisma.centreDocument.delete({
      where: { id: docId },
    });

    await prisma.auditLog.create({
      data: {
        userId,
        userEmail,
        action: 'DOCUMENT_DELETED',
        entity: 'CentreDocument',
        entityId: docId,
        details: {
          documentType: doc.documentType,
          fileName: doc.fileName,
        },
      },
    });

    return { id: docId, deleted: true };
  }

  /**
   * Submodule & Section Review State Machine
   * Allowed statuses: NOT_STARTED, DRAFT, SUBMITTED, UNDER_AUDIT, PM_REVIEW, REWORK_REQUIRED, VERIFIED
   * Rule: VERIFIED can ONLY be set by PM or ADMIN during final approval.
   */
  static async updateSubmoduleReview(
    callerUserId: string,
    callerRole: string,
    callerEmail: string,
    input: ReviewSubmoduleInput
  ) {
    let centreId = input.centreId;
    if (!centreId) {
      const centre = await this.resolveCentreForUser(callerUserId);
      if (!centre) {
        throw new Error('Centre profile not found.');
      }
      centreId = centre.id;
    }

    // Role Guard: Only PM or ADMIN can mark VERIFIED
    if (input.status === 'VERIFIED') {
      if (callerRole !== Role.PM && callerRole !== Role.ADMIN) {
        throw new Error('Only Project Managers or Administrators can verify submodules for final approval.');
      }
    }

    // Reason Guard: REWORK_REQUIRED must have a reason
    if (input.status === 'REWORK_REQUIRED') {
      if (!input.reworkReason || !input.reworkReason.trim()) {
        throw new Error('A detailed rework reason is required when flagging a section for rework.');
      }
    }

    const sectionKey = input.sectionKey || '';

    const updatedReview = await prisma.$transaction(async (tx) => {
      const existing = await tx.centreSubmoduleReview.findUnique({
        where: {
          centreId_submoduleKey_sectionKey: {
            centreId: centreId!,
            submoduleKey: input.submoduleKey,
            sectionKey,
          },
        },
      });

      let updatedReview: any;
      const now = new Date();

      if (existing) {
        updatedReview = await tx.centreSubmoduleReview.update({
          where: { id: existing.id },
          data: {
            status: input.status,
            reworkReason: input.status === 'REWORK_REQUIRED' ? input.reworkReason : null,
            reviewedById: callerUserId,
            reviewedAt: now,
            pmApprovedById: input.status === 'VERIFIED' ? callerUserId : undefined,
            pmApprovedAt: input.status === 'VERIFIED' ? now : undefined,
          },
        });
      } else {
        updatedReview = await tx.centreSubmoduleReview.create({
          data: {
            centreId: centreId!,
            submoduleKey: input.submoduleKey,
            sectionKey,
            status: input.status,
            reworkReason: input.status === 'REWORK_REQUIRED' ? input.reworkReason : null,
            reviewedById: callerUserId,
            reviewedAt: now,
            pmApprovedById: input.status === 'VERIFIED' ? callerUserId : null,
            pmApprovedAt: input.status === 'VERIFIED' ? now : null,
          },
        });
      }

      // If rework required, update Centre status to Rework Required
      if (input.status === 'REWORK_REQUIRED') {
        await tx.centre.update({
          where: { id: centreId },
          data: {
            centreStatus: 'Rework Required',
            rejectionReason: `[${input.submoduleKey}${sectionKey ? `:${sectionKey}` : ''}] ${input.reworkReason}`,
          },
        });
      }

      // Audit Trail
      await tx.auditLog.create({
        data: {
          userId: callerUserId,
          userEmail: callerEmail,
          action: 'SUBMODULE_REVIEW_UPDATED',
          entity: 'CentreSubmoduleReview',
          entityId: updatedReview.id,
          details: {
            centreId,
            submoduleKey: input.submoduleKey,
            sectionKey,
            status: input.status,
            reworkReason: input.reworkReason || null,
          },
        },
      });

      return updatedReview;
    });

    if (input.status === 'REWORK_REQUIRED' || input.status === 'VERIFIED') {
      await NotificationService.notifyCentreUsers({
        centreId: centreId!,
        category: 'ONBOARDING',
        title:
          input.status === 'REWORK_REQUIRED'
            ? `Clarification / Rework Requested (${input.submoduleKey})`
            : `Section Verified (${input.submoduleKey})`,
        message:
          input.status === 'REWORK_REQUIRED'
            ? `Rework requested on ${input.submoduleKey}: ${input.reworkReason}`
            : `Your ${input.submoduleKey} section has been verified.`,
        actionUrl: '/centre/profile',
        entityId: centreId,
      });
    }

    return updatedReview;
  }

  /**
   * Retrieves all submodule & section review states for a centre
   */
  static async getSubmoduleReviews(callerUserId: string, callerRole: string, targetCentreId?: string) {
    let centreId = targetCentreId;
    if (!centreId || callerRole === 'CENTRE') {
      const centre = await this.resolveCentreForUser(callerUserId);
      if (!centre) return [];
      centreId = centre.id;
    }

    return prisma.centreSubmoduleReview.findMany({
      where: { centreId },
      orderBy: [{ submoduleKey: 'asc' }, { sectionKey: 'asc' }],
    });
  }

  /**
   * Final submission of Centre Registration Application
   * Performs full business rule, bank duplicate check, and transitions status
   */
  static async submitRegistration(userId: string, userEmail: string) {
    const centre = await this.resolveCentreForUser(userId);
    if (!centre) {
      throw new Error('Registration record not found.');
    }

    const fullCentre = await prisma.centre.findUnique({
      where: { id: centre.id },
      include: {
        contacts: true,
        capacity: true,
        documents: true,
        infrastructure: true,
        bankAccount: true,
      },
    });

    if (!fullCentre) {
      throw new Error('Registration record not found.');
    }

    if (fullCentre.centreStatus === 'Ready to Book' || fullCentre.centreStatus === 'Approved') {
      throw new Error('This centre application is already approved and active.');
    }

    // 0. Bank Account Duplicate Check (Section 14.9)
    if (fullCentre.bankAccount?.accountNumber) {
      const duplicateBank = await prisma.centreBankAccount.findFirst({
        where: {
          accountNumber: fullCentre.bankAccount.accountNumber,
          centreId: { not: fullCentre.id },
        },
        include: { centre: { select: { centreName: true, centreCode: true } } },
      });

      if (duplicateBank) {
        throw new Error(
          `This bank account is already associated with another centre (${duplicateBank.centre.centreName} - ${duplicateBank.centre.centreCode}). Please contact the OEMP support team.`
        );
      }
    }

    // 1. Step 1 Validation: Basic Information
    if (!fullCentre.centreName?.trim()) {
      throw new Error('Step 1: Centre Name (As per Document) is required.');
    }
    if (!fullCentre.centreCategory) {
      throw new Error('Step 1: Centre Category is required.');
    }
    if (!fullCentre.centreAddress?.trim()) {
      throw new Error('Step 1: Centre Address is required.');
    }
    if (!fullCentre.stateName || !fullCentre.cityName) {
      throw new Error('Step 1: State and City are required.');
    }
    if (!fullCentre.pincode || !/^\d{6}$/.test(fullCentre.pincode.trim())) {
      throw new Error('Step 1: A valid 6-digit PIN code is required.');
    }
    if (!fullCentre.capacity || fullCentre.capacity.examNodes <= 0) {
      throw new Error('Step 1: Declared Total Nodes (capacity) is required.');
    }
    if (
      fullCentre.previousExamConducted &&
      !fullCentre.previousEduExam?.trim() &&
      !(fullCentre as any).previousExamName?.trim()
    ) {
      throw new Error('Step 1: Previous Examination details are required when Previous Exam Conducted is Yes.');
    }

    // 2. Step 2 Validation: Personnel Details
    const owner = fullCentre.contacts.find((c) => c.personType === 'Owner' || c.personType === 'OWNER');
    if (!owner || !owner.fullName?.trim() || !owner.contactNumber?.trim()) {
      throw new Error('Step 2: Owner Name and Contact Number are required.');
    }

    // 3. Step 3 Validation: Mandatory Documents
    const uploadedDocTypes = new Set(fullCentre.documents.map((d) => d.documentType.toLowerCase()));
    const missingDocs: string[] = [];
    const entityType = normalizeCentreType(fullCentre.organizationType);

    // Common Legal Documents (all 3 entity types, PDF)
    if (!uploadedDocTypes.has('mou')) {
      missingDocs.push('MOU - Rs 500 stamp');
    }
    if (!uploadedDocTypes.has('nda')) {
      missingDocs.push('NDA - Rs 100 stamp');
    }
    if (
      !uploadedDocTypes.has('registration_certificate') &&
      !uploadedDocTypes.has('shop_act') &&
      !uploadedDocTypes.has('msme_certificate') &&
      !uploadedDocTypes.has('establishment_documents') &&
      !uploadedDocTypes.has('gst_document') &&
      !uploadedDocTypes.has('gst_certificate')
    ) {
      missingDocs.push('Centre Registration Certificate / Establishment Documents / Shop Act / MSME Certificate');
    }
    if (!uploadedDocTypes.has('current_electricity_bill') && !uploadedDocTypes.has('electricity_bill')) {
      missingDocs.push('Current Electricity Bill');
    }
    if (!uploadedDocTypes.has('notarized_affidavit')) {
      missingDocs.push('Notarized Affidavit');
    }
    if (!uploadedDocTypes.has('willingness_letter')) {
      missingDocs.push('Willingness Letter');
    }
    if (!uploadedDocTypes.has('signature_authorization')) {
      missingDocs.push('Signature Authorization');
    }

    // Entity-Specific Documents (PDF)
    if (entityType === 'TRUST_SOCIETY') {
      if (
        !uploadedDocTypes.has('trust_deed_society_certificate') &&
        !uploadedDocTypes.has('trust_deed') &&
        !uploadedDocTypes.has('society_certificate') &&
        !uploadedDocTypes.has('trust_society_certificate')
      ) {
        missingDocs.push('Trust Deed / Society Certificate');
      }
      if (!uploadedDocTypes.has('affiliation_letter')) {
        missingDocs.push('Affiliation Letter');
      }
      if (!uploadedDocTypes.has('members_list') && !uploadedDocTypes.has('trustee_list')) {
        missingDocs.push('List of Trustees / Members');
      }
      if (!uploadedDocTypes.has('member_kyc')) {
        missingDocs.push('Member KYC / ID Proof');
      }
      if (!uploadedDocTypes.has('pan_card') && !uploadedDocTypes.has('centre_pan')) {
        missingDocs.push('PAN Card of Trust / Society');
      }
    } else if (entityType === 'PARTNERSHIP_FIRM') {
      if (!uploadedDocTypes.has('partnership_deed')) {
        missingDocs.push('Registered Partnership Deed');
      }
      if (!uploadedDocTypes.has('partner_kyc')) {
        missingDocs.push('Partner KYC / ID Proofs');
      }
      if (!uploadedDocTypes.has('affiliation_letter')) {
        missingDocs.push('Affiliation Letter');
      }
      if (!uploadedDocTypes.has('pan_card') && !uploadedDocTypes.has('centre_pan')) {
        missingDocs.push('PAN Card of the Partnership Firm');
      }
    } else if (entityType === 'PROPRIETORSHIP') {
      if (!uploadedDocTypes.has('pan_card') && !uploadedDocTypes.has('proprietor_pan') && !uploadedDocTypes.has('centre_pan')) {
        missingDocs.push('PAN Card of the Owner');
      }
    }

    if (missingDocs.length > 0) {
      throw new Error(`Step 3: Missing required document(s): ${missingDocs.join(', ')}.`);
    }

    // 4. Step 7 Validation: Bank Account Details
    const bank = fullCentre.bankAccount;
    if (!bank) {
      throw new Error('Step 7: Bank Account details must be entered before submitting.');
    }
    if (!bank.accountName?.trim()) {
      throw new Error('Step 7: Bank Account Holder Name is required.');
    }
    if (!bank.bankName?.trim()) {
      throw new Error('Step 7: Bank Name is required.');
    }
    if (!bank.branchName?.trim()) {
      throw new Error('Step 7: Bank Branch Name is required.');
    }
    if (!bank.accountNumber || !/^\d{6,20}$/.test(bank.accountNumber.trim())) {
      throw new Error('Step 7: A valid Bank Account Number (digits only) is required.');
    }
    if (!bank.ifscCode || !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(bank.ifscCode.trim().toUpperCase())) {
      throw new Error('Step 7: A valid 11-character uppercase IFSC code is required (e.g. SBIN0001234).');
    }

    const hasBankProof =
      Boolean(bank.cancelledChequeUrl) ||
      Boolean(bank.passbookUrl) ||
      uploadedDocTypes.has('cancelled_cheque') ||
      uploadedDocTypes.has('bank_passbook');

    if (!hasBankProof) {
      throw new Error('Step 7: At least one bank proof must be uploaded (Cancelled Cheque or Bank Passbook).');
    }

    const benName = bank.accountName.toLowerCase().trim();
    const cName = fullCentre.centreName.toLowerCase().trim();
    const oName = (owner?.fullName || '').toLowerCase().trim();
    const isMatch = Boolean(
      benName.includes(cName) ||
        cName.includes(benName) ||
        (oName && (benName.includes(oName) || oName.includes(benName)))
    );

    // 5. Transition Status in Transaction
    const result = await prisma.$transaction(
      async (tx) => {
        const updatedCentre = await tx.centre.update({
          where: { id: fullCentre.id },
          data: {
            centreStatus: 'Registered',
            rejectionReason: null,
          },
        });

        await tx.centreBankAccount.update({
          where: { centreId: fullCentre.id },
          data: {
            verificationStatus: 'Pending Verification',
            beneficiaryMatched: isMatch,
          },
        });

        // Set submodules to SUBMITTED if currently NOT_STARTED, DRAFT, or REWORK_REQUIRED
        const submodules = ['BASIC_INFO', 'PERSONNEL', 'DOCUMENTS', 'BUILDING_INFRA', 'POWER_NETWORK', 'BANK_DETAILS'];
        for (const sm of submodules) {
          const rev = await tx.centreSubmoduleReview.findUnique({
            where: {
              centreId_submoduleKey_sectionKey: {
                centreId: fullCentre.id,
                submoduleKey: sm,
                sectionKey: '',
              },
            },
          });

          if (!rev || rev.status !== 'VERIFIED') {
            await tx.centreSubmoduleReview.upsert({
              where: {
                centreId_submoduleKey_sectionKey: {
                  centreId: fullCentre.id,
                  submoduleKey: sm,
                  sectionKey: '',
                },
              },
              create: {
                centreId: fullCentre.id,
                submoduleKey: sm,
                sectionKey: '',
                status: 'SUBMITTED',
              },
              update: {
                status: 'SUBMITTED',
                reworkReason: null,
              },
            });
          }
        }

        await tx.auditLog.create({
          data: {
            userId,
            userEmail,
            action: 'CENTRE_APPLICATION_SUBMITTED',
            entity: 'Centre',
            entityId: fullCentre.id,
            details: {
              centreCode: fullCentre.centreCode,
              status: 'Registered',
              totalNodes: fullCentre.capacity?.examNodes,
              beneficiaryMatched: isMatch,
            },
          },
        });

        return {
          success: true,
          message: 'Your Centre Registration application has been submitted successfully for verification.',
          centre: updatedCentre,
        };
      },
      {
        maxWait: 15000,
        timeout: 30000,
      }
    );

    await NotificationService.notifyRole({
      roles: [Role.PM, Role.OPERATIONS, Role.ADMIN],
      category: 'ONBOARDING',
      title: 'Centre Profile Submitted',
      message: `${fullCentre.centreName} (${fullCentre.centreCode}) has submitted its onboarding application for review.`,
      actionUrl: '/admin/centres',
      entityId: fullCentre.id,
    });

    return result;
  }

  /**
   * Tracks application status and review milestones with lean document queries
   */
  static async getApplicationStatus(userId: string) {
    const centre = await this.resolveCentreForUser(userId);
    if (!centre) {
      return { hasApplied: false, status: 'Not Started' };
    }

    const [documents, bankAccount, audits, submoduleReviews] = await Promise.all([
      prisma.centreDocument.findMany({
        where: { centreId: centre.id },
        select: {
          documentType: true,
          documentName: true,
          status: true,
          rejectionReason: true,
        },
      }),
      prisma.centreBankAccount.findUnique({
        where: { centreId: centre.id },
        select: {
          verificationStatus: true,
          isPaymentEligible: true,
          rejectionReason: true,
        },
      }),
      prisma.auditAssignment.findMany({
        where: { centreId: centre.id },
        select: {
          assignmentCode: true,
          status: true,
          auditDate: true,
        },
        take: 1,
      }),
      prisma.centreSubmoduleReview.findMany({
        where: { centreId: centre.id },
        select: {
          submoduleKey: true,
          sectionKey: true,
          status: true,
          reworkReason: true,
        },
      }),
    ]);

    const totalDocs = documents.length;
    const verifiedDocs = documents.filter((d) => d.status === 'Verified').length;
    const rejectedDocs = documents.filter((d) => d.status === 'Rejected');

    const totalSubmodules = 6;
    const verifiedSubmodules = submoduleReviews.filter((r) => r.status === 'VERIFIED').length;
    const reworkSubmodules = submoduleReviews.filter((r) => r.status === 'REWORK_REQUIRED');

    return {
      hasApplied: true,
      centreId: centre.id,
      centreCode: centre.centreCode,
      centreName: centre.centreName,
      status: centre.centreStatus,
      rejectionReason: centre.rejectionReason,
      documents: {
        total: totalDocs,
        verified: verifiedDocs,
        rejected: rejectedDocs.length,
        rejectedItems: rejectedDocs,
      },
      bankAccount: {
        status: bankAccount?.verificationStatus || 'Not Submitted',
        isPaymentEligible: Boolean(bankAccount?.isPaymentEligible),
        rejectionReason: bankAccount?.rejectionReason || null,
      },
      submodules: {
        total: totalSubmodules,
        verified: verifiedSubmodules,
        reworkRequired: reworkSubmodules.length,
        reworkItems: reworkSubmodules,
      },
      audit: audits[0] || null,
    };
  }
}
