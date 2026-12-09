import React, { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react';
import { useNavigate } from 'react-router-dom';
import { ROUTES } from '@/constants/routes';
import {
  Building2, Users, FileText, LayoutGrid, Zap, CreditCard,
  CheckCircle2, AlertCircle, AlertTriangle, ArrowLeft, ArrowRight,
  Save, Send, Edit, RefreshCw, Eye, X, Loader2, ShieldCheck, Download
} from 'lucide-react';
import { apiClient } from '@/services/apiClient';
import { ENDPOINTS } from '@/services/endpoints';
import { resolvePreviewResource } from '@/utils/documentPreview';
import { StatusBadge, LastUpdated } from '@/components/common';
import { SkeletonRows } from '@/components/feedback/SkeletonRows';
import { Submodule1BasicInfo } from './components/profile-submodules/Submodule1BasicInfo';
import { SUBMODULE_KEYS, normalizeCentreType } from './components/profile-submodules/constants';
import { evaluateSubmoduleCompleteness } from './components/profile-submodules/completeness';

const Submodule2Personnel = lazy(() =>
  import('./components/profile-submodules/Submodule2Personnel').then((m) => ({
    default: m.Submodule2Personnel || m.default,
  }))
);
const Submodule3Documents = lazy(() =>
  import('./components/profile-submodules/Submodule3Documents').then((m) => ({
    default: m.Submodule3Documents || m.default,
  }))
);
const Submodule4BuildingInfra = lazy(() =>
  import('./components/profile-submodules/Submodule4BuildingInfra').then((m) => ({
    default: m.Submodule4BuildingInfra || m.default,
  }))
);
const Submodule5PowerNetwork = lazy(() =>
  import('./components/profile-submodules/Submodule5PowerNetwork').then((m) => ({
    default: m.Submodule5PowerNetwork || m.default,
  }))
);
const Submodule6BankDetails = lazy(() =>
  import('./components/profile-submodules/Submodule6BankDetails').then((m) => ({
    default: m.Submodule6BankDetails || m.default,
  }))
);
const ApplicationPreviewModal = lazy(() =>
  import('./components/profile-submodules/ApplicationPreviewModal').then((m) => ({
    default: m.ApplicationPreviewModal || m.default,
  }))
);

const SUBMODULE_CONFIG = [
  { id: 1, key: SUBMODULE_KEYS.BASIC_INFO, label: 'Basic Info', icon: Building2 },
  { id: 2, key: SUBMODULE_KEYS.PERSONNEL, label: 'Personnel', icon: Users },
  { id: 3, key: SUBMODULE_KEYS.DOCUMENTS, label: 'Documents', icon: FileText },
  { id: 4, key: SUBMODULE_KEYS.BUILDING_INFRA, label: 'Building & Labs', icon: LayoutGrid },
  { id: 5, key: SUBMODULE_KEYS.POWER_NETWORK, label: 'Power & Network', icon: Zap },
  { id: 6, key: SUBMODULE_KEYS.BANK_DETAILS, label: 'Bank Details', icon: CreditCard },
];

export default function MyCentreProfilePage() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState(1);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [toast, setToast] = useState(null);
  const [isReadOnly, setIsReadOnly] = useState(false);
  const [existingCentre, setExistingCentre] = useState(null);
  const [submoduleReviews, setSubmoduleReviews] = useState([]);
  const [mediaAssets, setMediaAssets] = useState([]);

  // Modals
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const [submissionSuccessBanner, setSubmissionSuccessBanner] = useState(null);
  const [previewDoc, setPreviewDoc] = useState(null);
  const [uploadingDocTypes, setUploadingDocTypes] = useState([]);
  const [uploadingBankProof, setUploadingBankProof] = useState(false);
  const [validationErrors, setValidationErrors] = useState({});
  const toastTimerRef = useRef(null);
  const docUploadQueueRef = useRef(Promise.resolve());
  const pageRootRef = useRef(null);

  // Always scroll to top when switching between the 6 onboarding tabs / steps
  useEffect(() => {
    if (document.activeElement instanceof HTMLButtonElement && pageRootRef.current?.contains(document.activeElement)) {
      document.activeElement.blur();
    }

    const resetAllScrollPositions = () => {
      try {
        window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
      } catch {
        window.scrollTo(0, 0);
      }
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;

      // Reset every scrollable ancestor (e.g., .page-body in Dashboard layout)
      let parent = pageRootRef.current;
      while (parent) {
        if (parent.scrollTop > 0) {
          parent.scrollTop = 0;
        }
        parent = parent.parentElement;
      }

      // Reset named layout containers and any scrollable inner container
      const scrollContainers = document.querySelectorAll(
        '.page-body, .main-content, .app-content, .dashboard-content, .page-wrapper, .centre-profile-page'
      );
      scrollContainers.forEach((el) => {
        el.scrollTop = 0;
      });

      if (pageRootRef.current) {
        pageRootRef.current.querySelectorAll('*').forEach((el) => {
          if (el.scrollTop > 0) {
            el.scrollTop = 0;
          }
        });
      }
    };

    resetAllScrollPositions();
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      resetAllScrollPositions();
      raf2 = requestAnimationFrame(resetAllScrollPositions);
    });

    return () => {
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
    };
  }, [activeTab]);

  // ── Submodule 1: Basic Information (Zero pre-filled dummy data) ───────────
  const [basicInfo, setBasicInfo] = useState({
    centreName: '',
    centreCategory: '',
    customCentreCategory: '',
    organizationType: '',
    centreType: '',
    regionId: '',
    centreAddress: '',
    stateName: '',
    cityName: '',
    taluka: '',
    district: '',
    pincode: '',
    eduCode: '',
    tcCode: '',
    venueStatus: '',
    googleMapLink: '',
    officialEmail: '',
    centreOfficialEmail: '',
    officialMobile: '',
    alternateMobile: '',
    actualNodes: '',
    examNodes: '',
    totalNodes: '',
    previousExamConducted: null,
    previousEduExam: '',
    busStandDistanceKm: '',
    busStandName: '',
    railwayStationDistanceKm: '',
    railwayStationName: '',
    mainRoadDistanceKm: '',
    signBoardsAvailable: null,
    canteenArrangement: null,
    canteenRemarks: '',
  });

  // ── Submodule 2: Key Personnel ─────────────────────────────────────────────
  const [personnel, setPersonnel] = useState({
    owner: { fullName: '', designation: '', contactNumber: '', email: '', aadhaarNumber: '', fatherName: '', motherName: '', permanentAddress: '', currentAddress: '', photoUrl: '', idProofUrl: '', policeVerificationUrl: '' },
    cs: { fullName: '', contactNumber: '', email: '', aadhaarNumber: '', fatherName: '', motherName: '', permanentAddress: '', currentAddress: '', photoUrl: '', idProofUrl: '', policeVerificationUrl: '', tcaLetterUrl: '' },
    it: { fullName: '', contactNumber: '', email: '', aadhaarNumber: '', fatherName: '', motherName: '', permanentAddress: '', currentAddress: '', photoUrl: '', idProofUrl: '', policeVerificationUrl: '' },
    electrician: { fullName: '', contactNumber: '', aadhaarNumber: '', photoUrl: '', idProofUrl: '', policeVerificationUrl: '' },
  });

  // ── Submodule 3: Documents ─────────────────────────────────────────────────
  const [documents, setDocuments] = useState([]);

  // ── Submodule 4: Building & Infrastructure (Zero pre-filled dummy data) ─────
  const [infrastructure, setInfrastructure] = useState({});

  const [buildings, setBuildings] = useState([]);

  // ── Submodule 5: Power Resilience & Network (Zero pre-filled dummy data) ──
  const [powerNetwork, setPowerNetwork] = useState({});

  // ── Submodule 6: Bank & Commercial Details (Zero pre-filled dummy data) ────
  const [bank, setBank] = useState({
    accountName: '',
    bankName: '',
    branchName: '',
    accountNumber: '',
    confirmAccountNumber: '',
    ifscCode: '',
    accountType: '',
    cancelledChequeUrl: '',
    proofFileName: '',
  });

  const showNotification = (message, type = 'success', durationMs = 4500) => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setToast({ message, type });
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, durationMs);
  };

  // ── Load Centre Profile from Server ─────────────────────────────────────────
  const loadProfile = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setLoading(true);
    }
    setError(null);
    try {
      const res = await apiClient.get(ENDPOINTS.CENTRE_PORTAL.MY_CENTRE);
      if (res && res.success && res.data) {
        const c = res.data;
        setExistingCentre(c);

        if (c.centreStatus === 'Approved' || c.centreStatus === 'Ready to Book') {
          setIsReadOnly(true);
        }

        // Submodule reviews
        if (c.submoduleReviews && Array.isArray(c.submoduleReviews)) {
          setSubmoduleReviews(c.submoduleReviews);
        }

        // Media assets
        if (c.mediaAssets && Array.isArray(c.mediaAssets)) {
          setMediaAssets(c.mediaAssets);
        }

        // 1. Basic Info
        const rawOrgOrType = c.centreType || c.centre_type || c.organizationType;
        const resolvedCentreType = rawOrgOrType ? normalizeCentreType(rawOrgOrType) : '';
        setBasicInfo((prev) => ({
          ...prev,
          centreName: c.centreName || '',
          centreCategory: c.centreCategory || '',
          customCentreCategory: c.customCentreCategory || '',
          organizationType:
            c.organizationType ||
            (resolvedCentreType === 'PARTNERSHIP_FIRM'
              ? 'Partnership Firm'
              : resolvedCentreType === 'PROPRIETORSHIP'
                ? 'Proprietorship'
                : resolvedCentreType === 'TRUST_SOCIETY'
                  ? 'Trust/Society'
                  : ''),
          centreType: resolvedCentreType,
          centre_type: resolvedCentreType,
          regionId: c.regionId || '',
          centreAddress: c.centreAddress || '',
          stateName: c.stateName || '',
          cityName: c.cityName || '',
          district: c.district || '',
          taluka: c.taluka || '',
          pincode: c.pincode || '',
          eduCode: c.eduCode || '',
          tcCode: c.tcCode || '',
          venueStatus: c.venueStatus || '',
          googleMapLink: c.googleMapLink || '',
          officialEmail: c.centreOfficialEmail || c.officialEmail || '',
          centreOfficialEmail: c.centreOfficialEmail || c.officialEmail || '',
          alternativeEmail: c.centreAlternateEmail || c.alternativeEmail || '',
          centreAlternateEmail: c.centreAlternateEmail || c.alternativeEmail || '',
          officialMobile: c.centreOfficialMobile || c.officialMobile || '',
          centreOfficialMobile: c.centreOfficialMobile || c.officialMobile || '',
          whatsappMobile: c.centreWhatsappMobile || c.whatsappMobile || '',
          centreWhatsappMobile: c.centreWhatsappMobile || c.whatsappMobile || '',
          alternateMobile: c.centreAlternateMobile || c.alternateMobile || '',
          centreAlternateMobile: c.centreAlternateMobile || c.alternateMobile || '',
          phoneStd: c.centrePhoneNumberWithStdCode || c.phoneStd || '',
          centrePhoneNumberWithStdCode: c.centrePhoneNumberWithStdCode || c.phoneStd || c.landlineStd || '',
          landlineStd: c.landlineStd || '',
          actualNodes: c.capacity?.totalSystems ?? c.capacity?.actualNodes ?? c.actualNodes ?? '',
          examNodes: c.capacity?.examNodes ?? c.examNodes ?? '',
          totalNodes: c.capacity?.totalSystems ?? c.totalNodes ?? '',
          previousExamConducted: c.previousExamConducted ?? null,
          previousEduExam: c.previousEduExam || '',
          previousExamName: c.previousExamName || '',
          previousExamDate: c.previousExamDate ? String(c.previousExamDate).split('T')[0] : '',
          busStandDistanceKm: c.busStandDistanceKm ?? '',
          busStandName: c.busStandName || '',
          railwayStationDistanceKm: c.railwayStationDistanceKm ?? '',
          railwayStationName: c.railwayStationName || '',
          mainRoadDistanceKm: c.mainRoadDistanceKm ?? '',
          signBoardsAvailable: c.signBoardsAvailable ?? null,
          hotelsNearby: c.hotelsNearby ?? null,
          nearestHotelDistanceKm: c.nearestHotelDistanceKm ?? '',
          canteenAvailable: c.canteenAvailable ?? null,
          canteenFoodForStaff: c.canteenFoodForStaff ?? null,
          foodForTestingDays: c.foodForTestingDays ?? null,
          foodForMockDays: c.foodForMockDays ?? null,
          outsideFoodPossible: c.outsideFoodPossible ?? null,
          outsideFoodDetails: c.outsideFoodDetails || '',
        }));

        // 2. Personnel
        if (c.contacts && Array.isArray(c.contacts)) {
          const normType = (pt) => String(pt || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
          const ownerContact = c.contacts.find((x) => normType(x.personType) === 'OWNER') || {};
          const csContact =
            c.contacts.find((x) =>
              ['CENTRECS', 'TCA', 'TCACS', 'CS', 'CSTCA', 'CENTREHEADVENUECS', 'CENTRESUPERINTENDENT', 'SUPERINTENDENT'].includes(
                normType(x.personType)
              )
            ) || {};
          const itContact =
            c.contacts.find((x) => ['ITPERSON', 'ITLEAD', 'ITADMIN'].includes(normType(x.personType))) || {};
          const elecContact = c.contacts.find((x) => normType(x.personType) === 'ELECTRICIAN') || {};

          setPersonnel({
            owner: { ...ownerContact },
            cs: { ...csContact },
            it: { ...itContact },
            electrician: { ...elecContact },
          });
        }

        // 3. Documents
        if (c.documents && Array.isArray(c.documents)) {
          setDocuments(c.documents);
        }

        // 4 & 5. Partition Infrastructure (Building/PWD/Server/Safety) vs Power & Network
        // Prevents stale powerNetwork state from overwriting Submodule 4 fields on saveDraft
        if (c.infrastructure) {
          const POWER_KEYS = new Set([
            'electricityConnectionAvailable', 'electricityProvider', 'connectionType',
            'specifiedConnectionType', 'sanctionedLoadKw', 'avgMonthlyKwh',
            'electricityBillAvailable', 'upsAvailable', 'upsCapacityKva', 'upsModel',
            'upsBackupDurationMins', 'gensetAvailable', 'gensetCapacityKva',
            'generatorFuelType', 'generatorModel', 'backupGensetAvailable',
            'backupGensetCapacityKva', 'powerBackupSufficient', 'electricianAvailableOnsite',
            'networkAdminsCount', 'networkAdminsDetails', 'networkAdmins',
            'coreSwitch1Gbps', 'primaryInternet', 'primaryIspName', 'primaryBandwidthLabel',
            'backupInternet', 'secondaryIspName', 'secondaryBandwidthLabel',
            'backupDonglesAvailable', 'extraHardwareAvailable', 'spareHardwareItems',
            'extraHardwareItems', 'ipScanningAvailable', 'networkDiagramAvailable',
            'lanType', 'lanSpeed', 'dhcpAvailable', 'dedicatedInternetLine',
            'secondaryIspAvailable', 'secondaryBandwidthMbps', 'primaryBandwidthMbps',
            'lanStructured', 'switchType', 'generatorAvailable', 'generatorCapacityKva',
            'dgFuelArrangement', 'autoSwitchover',
          ]);

          const buildingPart = {};
          const powerPart = {};
          for (const [k, v] of Object.entries(c.infrastructure)) {
            if (POWER_KEYS.has(k)) {
              powerPart[k] = v;
            } else {
              buildingPart[k] = v;
            }
          }
          setInfrastructure((prev) => ({ ...prev, ...buildingPart }));
          setPowerNetwork((prev) => ({ ...prev, ...powerPart }));
        }

        if (c.buildings && Array.isArray(c.buildings) && c.buildings.length > 0) {
          setBuildings(c.buildings);
        }

        // 6. Bank Account
        if (c.bankAccount) {
          const b = c.bankAccount;
          const chequeDoc = (c.documents || []).find(
            (d) => String(d.documentType || '').toLowerCase() === 'cancelled_cheque'
          );
          const passbookDoc = (c.documents || []).find(
            (d) => String(d.documentType || '').toLowerCase() === 'bank_passbook'
          );
          setBank({
            accountName: b.accountName || '',
            bankName: b.bankName || '',
            branchName: b.branchName || '',
            accountNumber: b.accountNumber || '',
            confirmAccountNumber: b.accountNumber || '',
            ifscCode: b.ifscCode || '',
            accountType: b.accountType
              ? b.accountType.includes('Savings')
                ? 'Savings'
                : 'Current'
              : '',
            cancelledChequeUrl: b.cancelledChequeUrl || chequeDoc?.fileUrl || '',
            proofFileName: b.proofFileName || chequeDoc?.fileName || '',
            passbookUrl: b.passbookUrl || b.bankPassbookUrl || passbookDoc?.fileUrl || '',
            bankPassbookUrl: b.passbookUrl || b.bankPassbookUrl || passbookDoc?.fileUrl || '',
            passbookFileName: b.passbookFileName || passbookDoc?.fileName || '',
          });
        }
      }
    } catch (err) {
      console.warn('Could not load centre profile:', err);
      setError(err.message || 'Failed to load centre profile from server.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  // ── Helper: Dynamic & Persisted Submodule Review Status ──────────────────
  const PROTECTED_REVIEW_STATUSES = new Set([
    'REWORK_REQUIRED',
    'VERIFIED',
    'SUBMITTED',
    'UNDER_AUDIT',
    'PM_REVIEW',
  ]);

  const completenessMap = evaluateSubmoduleCompleteness({
    basicInfo,
    personnel,
    documents,
    infrastructure,
    buildings,
    powerNetwork,
    bank,
    mediaAssets,
  });

  const getSubmoduleReview = (submoduleKey) => {
    const rawReview = submoduleReviews.find((r) => r.submoduleKey === submoduleKey);
    if (rawReview && PROTECTED_REVIEW_STATUSES.has(rawReview.status)) {
      return rawReview;
    }
    const derivedStatus = completenessMap[submoduleKey]?.status || 'NOT_STARTED';
    const persistedStatus = rawReview?.status;
    const finalStatus =
      derivedStatus !== 'NOT_STARTED'
        ? derivedStatus
        : persistedStatus && persistedStatus !== 'NOT_STARTED'
          ? persistedStatus
          : 'NOT_STARTED';
    return {
      ...(rawReview || {}),
      submoduleKey,
      status: finalStatus,
      reworkReason: rawReview?.reworkReason || null,
    };
  };

  const reworkRequiredSubmodules = submoduleReviews.filter((r) => r.status === 'REWORK_REQUIRED');

  const stripLargeDataUrls = (obj) => {
    if (!obj || typeof obj !== 'object') return obj;
    const copy = { ...obj };
    for (const k of Object.keys(copy)) {
      if (typeof copy[k] === 'string' && copy[k].startsWith('data:') && copy[k].length > 200000) {
        delete copy[k];
      }
    }
    return copy;
  };

  // ── Save Draft Operation ──────────────────────────────────────────────────
  const handleSaveDraft = async ({ silent = false } = {}) => {
    setSaving(true);
    setValidationErrors({});

    try {
      const payload = {
        ...basicInfo,
        contacts: [
          stripLargeDataUrls({ personType: 'Owner', ...personnel.owner }),
          stripLargeDataUrls({ personType: 'Centre CS', ...personnel.cs }),
          stripLargeDataUrls({ personType: 'IT Person', ...personnel.it }),
          stripLargeDataUrls({ personType: 'Electrician', ...personnel.electrician }),
        ],
        infrastructure: {
          ...basicInfo,
          ...infrastructure,
          ...powerNetwork,
        },
        bankAccount: stripLargeDataUrls({ ...bank }),
        buildings,
      };

      const res = await apiClient.post(ENDPOINTS.CENTRE_PORTAL.DRAFT, payload);
      if (res && res.success) {
        if (!silent) {
          showNotification('Centre profile draft saved to database successfully.');
        }
        setExistingCentre(res.data);
        if (res.data?.buildings && Array.isArray(res.data.buildings)) {
          setBuildings(res.data.buildings);
        }
        if (res.data?.submoduleReviews && Array.isArray(res.data.submoduleReviews)) {
          setSubmoduleReviews(res.data.submoduleReviews);
        }
        return true;
      }
      return false;
    } catch (err) {
      if (!silent) {
        showNotification(err.message || 'Failed to save centre draft.', 'error');
      }
      return false;
    } finally {
      setSaving(false);
    }
  };

  // Vercel Serverless has a 4.5 MB request body limit. Chunk >2 MB Base64 payloads safely.
  const postWithChunkFallback = async (endpoint, payload) => {
    const CHUNK_THRESHOLD = 2 * 1024 * 1024;
    const CHUNK_SIZE = 1.5 * 1024 * 1024;
    const rawUrl = payload?.fileUrl || '';

    if (rawUrl.length <= CHUNK_THRESHOLD) {
      return apiClient.post(endpoint, payload);
    }

    const sessionId = `upl_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const totalChunks = Math.ceil(rawUrl.length / CHUNK_SIZE);

    for (let i = 0; i < totalChunks; i++) {
      const chunkData = rawUrl.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
      await apiClient.post(ENDPOINTS.CENTRE_PORTAL.UPLOAD_CHUNK, {
        sessionId,
        chunkIndex: i,
        totalChunks,
        data: chunkData,
      });
    }

    const { fileUrl: _omit, ...restPayload } = payload;
    return apiClient.post(endpoint, {
      ...restPayload,
      uploadSessionId: sessionId,
    });
  };

  // ── Document Upload (Serialized queue prevents concurrent MySQL write conflicts) ──
  const handleUploadDocument = (docData) => {
    setUploadingDocTypes((prev) =>
      prev.includes(docData.documentType) ? prev : [...prev, docData.documentType]
    );

    const runUpload = async () => {
      try {
        if (!existingCentre?.id) {
          await handleSaveDraft({ silent: true });
        }

        const res = await postWithChunkFallback(ENDPOINTS.CENTRE_PORTAL.UPLOAD_DOC, docData);
        if (res && res.success) {
          showNotification(`${docData.documentName} uploaded successfully.`);
          setDocuments((prev) => {
            const filtered = prev.filter((d) => d.documentType !== docData.documentType);
            return [res.data, ...filtered];
          });

          if (docData.documentType === 'cancelled_cheque') {
            setBank((prev) => ({
              ...prev,
              cancelledChequeUrl: docData.fileUrl,
              proofFileName: docData.fileName,
            }));
          } else if (docData.documentType === 'bank_passbook') {
            setBank((prev) => ({
              ...prev,
              passbookUrl: docData.fileUrl,
              bankPassbookUrl: docData.fileUrl,
              passbookFileName: docData.fileName,
            }));
          }
        }
      } catch (err) {
        showNotification(err.message || 'Failed to upload document.', 'error');
        throw err;
      } finally {
        setUploadingDocTypes((prev) => prev.filter((t) => t !== docData.documentType));
      }
    };

    const queued = docUploadQueueRef.current.catch(() => undefined).then(runUpload);
    docUploadQueueRef.current = queued.catch(() => undefined);
    return queued;
  };

  // ── Media Photo Upload & Delete ───────────────────────────────────────────
  const handleUploadMedia = async (mediaData) => {
    try {
      if (!existingCentre?.id) {
        await handleSaveDraft();
      }
      const res = await postWithChunkFallback(ENDPOINTS.CENTRE_PORTAL.UPLOAD_MEDIA, mediaData);
      if (res && res.success) {
        showNotification(`Media uploaded successfully.`);
        setMediaAssets((prev) => {
          if (mediaData.allowMultiple) {
            return [res.data, ...prev];
          }
          const filtered = prev.filter(
            (m) =>
              !(
                m.entityType === mediaData.entityType &&
                m.entityId === mediaData.entityId &&
                m.fieldKey === mediaData.fieldKey
              )
          );
          return [res.data, ...filtered];
        });
        return res.data;
      }
    } catch (err) {
      showNotification(err.message || 'Failed to upload media.', 'error');
      throw err;
    }
  };

  const handleDeleteMedia = async (assetId) => {
    try {
      const res = await apiClient.delete(ENDPOINTS.CENTRE_PORTAL.DELETE_MEDIA(assetId));
      if (res && res.success) {
        showNotification('Photo removed successfully.');
        setMediaAssets((prev) => prev.filter((m) => m.id !== assetId));
      }
    } catch (err) {
      showNotification(err.message || 'Failed to remove photo.', 'error');
    }
  };

  // ── View Document Download / In-App Modal ──────────────────────────────────
  const closePreviewDoc = () => {
    if (previewDoc?.isBlob && previewDoc?.fileUrl) {
      URL.revokeObjectURL(previewDoc.fileUrl);
    }
    setPreviewDoc(null);
  };

  const handleViewDocument = async (doc) => {
    if (!doc) return;
    try {
      let candidateUrl = doc.fileUrl || doc.downloadUrl || '';
      let mimeType = doc.mimeType;

      // If this is a CentreDocument record (has id and no entityType), fetch full payload if needed
      if (doc.id && !doc.entityType && (!candidateUrl || candidateUrl.startsWith('/api/v1/'))) {
        const res = await apiClient.get(ENDPOINTS.CENTRE_PORTAL.DOC_DOWNLOAD(doc.id));
        if (res && res.success && res.data?.fileUrl) {
          candidateUrl = res.data.fileUrl;
          mimeType = res.data.mimeType || mimeType;
        }
      }

      const resolved = await resolvePreviewResource({
        ...doc,
        fileUrl: candidateUrl,
        mimeType,
      });

      if (!resolved?.url) {
        showNotification('Unable to generate preview: no valid file source found.', 'error');
        return;
      }

      if (previewDoc?.isBlob && previewDoc?.fileUrl) {
        URL.revokeObjectURL(previewDoc.fileUrl);
      }

      setPreviewDoc({
        ...doc,
        fileUrl: resolved.url,
        mimeType: resolved.mimeType || mimeType,
        isBlob: resolved.isBlob,
      });
    } catch (err) {
      showNotification(err.message || 'Failed to load document preview.', 'error');
    }
  };

  // ── Delete Document ────────────────────────────────────────────────────────
  const handleDeleteDocument = async (docId) => {
    try {
      const res = await apiClient.delete(ENDPOINTS.CENTRE_PORTAL.DELETE_DOC(docId));
      if (res && res.success) {
        showNotification('Document deleted successfully.');
        setDocuments((prev) => prev.filter((d) => d.id !== docId));
      }
    } catch (err) {
      showNotification(err.message || 'Failed to delete document.', 'error');
    }
  };

  // ── Final Submission ──────────────────────────────────────────────────────
  const handleFinalSubmit = async () => {
    // 1. Mandatory validation checks
    const errors = {};
    if (!basicInfo.centreName?.trim()) errors.centreName = 'Centre Name is required.';
    if (!basicInfo.centreAddress?.trim()) errors.centreAddress = 'Centre Address is required.';
    if (!basicInfo.pincode?.trim() || basicInfo.pincode.length !== 6) errors.pincode = 'Valid 6-digit PIN code required.';
    if (!personnel.owner?.fullName?.trim()) errors.ownerName = 'Owner full name is required.';
    if (!personnel.owner?.contactNumber || personnel.owner.contactNumber.length !== 10) errors.ownerMobile = 'Owner 10-digit mobile required.';
    if (!bank.accountNumber?.trim()) errors.accountNumber = 'Bank account number required.';
    if (!bank.ifscCode?.trim() || bank.ifscCode.length !== 11) errors.ifscCode = 'Valid 11-char IFSC required.';
    if (Number(basicInfo.examNodes || 0) > Number(basicInfo.actualNodes || basicInfo.totalNodes || 0)) {
      errors.examNodes = 'Exam Nodes cannot exceed Actual Nodes.';
    }
    if (
      basicInfo.previousExamConducted === true &&
      !basicInfo.previousExamName?.trim() &&
      !basicInfo.previousEduExam?.trim()
    ) {
      errors.previousExamName = 'Previous Conducted Exam Name is required when Previous Exam Conducted is Yes.';
    }

    if (Object.keys(errors).length > 0) {
      setValidationErrors(errors);
      setShowSubmitModal(false);
      showNotification('Please correct highlighted missing mandatory fields before submitting.', 'error');
      setActiveTab(1);
      return;
    }

    // 2. Mandatory compliance documents check
    const uploadedTypes = new Set(documents.map((d) => d.documentType?.toLowerCase()));
    const missingDocs = [];
    const currentCentreType = normalizeCentreType(
      basicInfo.centreType || basicInfo.organizationType
    );

    // Common mandatory documents
    if (!uploadedTypes.has('mou')) missingDocs.push('MOU (Rs 500 stamp)');
    if (!uploadedTypes.has('nda')) missingDocs.push('NDA (Rs 100 stamp)');
    if (
      !uploadedTypes.has('registration_certificate') &&
      !uploadedTypes.has('shop_act') &&
      !uploadedTypes.has('msme_certificate') &&
      !uploadedTypes.has('establishment_documents')
    ) {
      missingDocs.push('Centre Registration Certificate');
    }
    if (!uploadedTypes.has('current_electricity_bill') && !uploadedTypes.has('electricity_bill')) {
      missingDocs.push('Current Electricity Bill');
    }
    if (!uploadedTypes.has('notarized_affidavit')) missingDocs.push('Notarized Affidavit');
    if (!uploadedTypes.has('willingness_letter')) missingDocs.push('Willingness Letter');
    if (!uploadedTypes.has('signature_authorization')) missingDocs.push('Signature Authorization');

    // Entity-Specific mandatory documents
    if (currentCentreType === 'TRUST_SOCIETY') {
      if (
        !uploadedTypes.has('trust_deed_society_certificate') &&
        !uploadedTypes.has('trust_deed') &&
        !uploadedTypes.has('society_certificate') &&
        !uploadedTypes.has('trust_society_certificate')
      ) {
        missingDocs.push('Trust Deed / Society Certificate');
      }
      if (!uploadedTypes.has('affiliation_letter')) missingDocs.push('Affiliation Letter');
      if (!uploadedTypes.has('members_list') && !uploadedTypes.has('trustee_list')) {
        missingDocs.push('List of Trustees / Members');
      }
      if (!uploadedTypes.has('member_kyc')) missingDocs.push('Member KYC / ID Proof');
      if (!uploadedTypes.has('pan_card') && !uploadedTypes.has('centre_pan')) {
        missingDocs.push('PAN Card of Trust / Society');
      }
    } else if (currentCentreType === 'PARTNERSHIP_FIRM') {
      if (!uploadedTypes.has('partnership_deed')) missingDocs.push('Registered Partnership Deed');
      if (!uploadedTypes.has('partner_kyc')) missingDocs.push('Partner KYC / ID Proofs');
      if (!uploadedTypes.has('affiliation_letter')) missingDocs.push('Affiliation Letter');
      if (!uploadedTypes.has('pan_card') && !uploadedTypes.has('centre_pan')) {
        missingDocs.push('PAN Card of the Partnership Firm');
      }
    } else if (currentCentreType === 'PROPRIETORSHIP') {
      if (!uploadedTypes.has('pan_card') && !uploadedTypes.has('proprietor_pan') && !uploadedTypes.has('centre_pan')) {
        missingDocs.push('PAN Card of the Owner');
      }
    }

    if (missingDocs.length > 0) {
      showNotification(`Missing mandatory document(s): ${missingDocs.join(', ')}. Please upload them in the Documents tab before submitting.`, 'error');
      setShowSubmitModal(false);
      setActiveTab(3);
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      // 1. Save latest draft
      const savedOk = await handleSaveDraft({ silent: true });
      if (!savedOk) {
        const msg = 'Could not save your latest draft changes before submitting. Please try again.';
        setSubmitError(msg);
        showNotification(msg, 'error');
        return;
      }

      // 2. Submit application
      const res = await apiClient.post(ENDPOINTS.CENTRE_PORTAL.SUBMIT);
      if (res && res.success) {
        const confirmMsg =
          res.data?.message ||
          'Centre application submitted successfully for PM & Operations review!';
        setShowSubmitModal(false);
        setSubmitError(null);
        setExistingCentre((prev) => ({
          ...(prev || {}),
          ...(res.data?.centre || {}),
          centreStatus: res.data?.centre?.centreStatus || 'Registered',
        }));
        setSubmoduleReviews((prev) =>
          SUBMODULE_CONFIG.map((s) => {
            const existing = prev.find((r) => r.submoduleKey === s.key);
            if (existing?.status === 'VERIFIED') return existing;
            return { ...(existing || {}), submoduleKey: s.key, status: 'SUBMITTED', reworkReason: null };
          })
        );
        setSubmissionSuccessBanner(confirmMsg);
        showNotification(confirmMsg, 'success', 7000);
        setTimeout(() => {
          navigate(ROUTES.CENTRE.DASHBOARD, {
            replace: true,
            state: { submissionSuccess: confirmMsg },
          });
        }, 1200);
      } else {
        const errMsg = res?.error?.message || res?.message || 'Failed to submit centre application.';
        setSubmitError(errMsg);
        showNotification(errMsg, 'error');
      }
    } catch (err) {
      const errMsg = err.message || 'Failed to submit centre application.';
      setSubmitError(errMsg);
      showNotification(errMsg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  // ── Navigation Controls ──
  const handleNextTab = () => {
    if (activeTab < 6) setActiveTab((prev) => prev + 1);
  };

  const handlePrevTab = () => {
    if (activeTab > 1) setActiveTab((prev) => prev - 1);
  };

  if (loading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: 400, gap: 14 }}>
        <Loader2 size={36} className="animate-spin" color="var(--color-primary, #2563eb)" />
        <div style={{ fontSize: '0.9375rem', fontWeight: 600, color: 'var(--text-secondary, #64748b)' }}>
          Loading Centre Profile dossier...
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="card" style={{ padding: 32, textAlign: 'center', maxWidth: 600, margin: '40px auto' }}>
        <AlertCircle size={42} color="var(--color-danger, #dc2626)" style={{ marginBottom: 12 }} />
        <h3 style={{ margin: '0 0 8px', fontSize: '1.2rem', color: 'var(--text-primary)' }}>Failed to Load Centre Profile</h3>
        <p style={{ margin: '0 0 20px', fontSize: '0.875rem', color: 'var(--text-secondary)' }}>{error}</p>
        <button className="btn btn-primary" onClick={loadProfile} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <RefreshCw size={14} /> Retry Loading
        </button>
      </div>
    );
  }

  const currentSubmoduleKey = SUBMODULE_CONFIG.find((s) => s.id === activeTab)?.key;
  const currentReview = getSubmoduleReview(currentSubmoduleKey);

  return (
    <div ref={pageRootRef} className="centre-profile-page" style={{ display: 'flex', flexDirection: 'column', gap: 20, paddingBottom: 60 }}>
      {/* ── Toast Feedback ── */}
      {toast && (
        <div
          style={{
            position: 'fixed',
            top: 24,
            right: 24,
            zIndex: 100000,
            padding: '12px 20px',
            borderRadius: 'var(--radius-md, 8px)',
            background: toast.type === 'error' ? 'var(--color-danger, #dc2626)' : 'var(--color-success, #16a34a)',
            color: '#ffffff',
            boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.15)',
            fontWeight: 600,
            fontSize: '0.875rem',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          {toast.type === 'error' ? <AlertCircle size={18} /> : <CheckCircle2 size={18} />}
          {toast.message}
        </div>
      )}

      {/* ── Final Submission Confirmation Banner ── */}
      {submissionSuccessBanner && (
        <div
          role="status"
          style={{
            padding: '14px 18px',
            borderRadius: 10,
            background: '#ecfdf5',
            border: '1px solid #86efac',
            color: '#166534',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontWeight: 600, fontSize: '0.9rem' }}>
            <CheckCircle2 size={18} color="#16a34a" />
            <span>{submissionSuccessBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setSubmissionSuccessBanner(null)}
            style={{ background: 'transparent', border: 'none', color: '#166534', cursor: 'pointer', padding: 4 }}
            aria-label="Dismiss confirmation"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* ── Top Header Bar ── */}
      <div className="page-header" style={{ marginBottom: 0 }}>
        <div className="page-header__top" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 16 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <h1 className="page-header__title" style={{ margin: 0, fontSize: '1.45rem', fontWeight: 800 }}>
                {basicInfo.centreName || 'My Centre Profile'}
              </h1>
              <span
                className="badge badge-primary"
                style={{ fontFamily: 'monospace', fontSize: '0.8125rem', letterSpacing: '0.04em' }}
              >
                {existingCentre?.centreCode || 'CTR-DRAFT'}
              </span>
              <StatusBadge status={existingCentre?.centreStatus || 'Draft'} />
            </div>
            <p className="page-header__subtitle" style={{ margin: '6px 0 0', fontSize: '0.84rem' }}>
              Operations & Examination Management Dossier • {basicInfo.organizationType || 'Legal Entity Pending'} • {basicInfo.cityName || 'City'}, {basicInfo.stateName || 'State'}
            </p>
          </div>

          {/* Header Refresh & Timestamp */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-sm btn-subtle"
              onClick={loadProfile}
              title="Refresh Profile"
            >
              <RefreshCw size={14} />
            </button>

            <LastUpdated />
          </div>
        </div>
      </div>

      {/* ── Global Rework Warning Alert (if any submodule requires rework) ── */}
      {reworkRequiredSubmodules.length > 0 && (
        <div
          style={{
            padding: '16px 20px',
            borderRadius: 'var(--radius-md, 8px)',
            background: 'var(--color-danger-bg, #fef2f2)',
            border: '1px solid var(--color-danger-border, #fca5a5)',
            color: 'var(--color-danger, #b91c1c)',
            display: 'flex',
            alignItems: 'flex-start',
            gap: 14,
          }}
        >
          <AlertCircle size={22} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <div style={{ fontWeight: 700, fontSize: '0.95rem', marginBottom: 4 }}>
              Action Required: {reworkRequiredSubmodules.length} Section(s) Marked for Rework
            </div>
            <div style={{ fontSize: '0.84rem', lineHeight: 1.5 }}>
              Project Management or Operations has returned sections of your centre profile for correction.
              Check tabs highlighted with an exclamation badge (<strong>!</strong>) and update the corresponding fields.
            </div>
          </div>
        </div>
      )}

      {/* ── 6 Submodule Navigation Tabs with Status & Rework Badges ── */}
      <div
        className="profile-submodule-tabs"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
          gap: 8,
          background: 'var(--bg-surface, #ffffff)',
          padding: 8,
          borderRadius: 'var(--radius-lg, 12px)',
          border: '1px solid var(--border-color, #e2e8f0)',
        }}
      >
        {SUBMODULE_CONFIG.map((sub) => {
          const rev = getSubmoduleReview(sub.key);
          const isRevRework = rev.status === 'REWORK_REQUIRED';
          const isRevVerified = rev.status === 'VERIFIED';
          const isActive = activeTab === sub.id;
          const SubIcon = sub.icon;

          return (
            <button
              key={sub.id}
              type="button"
              onClick={() => setActiveTab(sub.id)}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '12px 10px',
                borderRadius: 'var(--radius-md, 8px)',
                border: isRevRework
                  ? '2px solid var(--color-danger, #dc2626)'
                  : isActive
                    ? '2px solid var(--color-primary, #2563eb)'
                    : '1px solid transparent',
                background: isActive
                  ? 'var(--color-primary-bg, #eff6ff)'
                  : isRevRework
                    ? 'var(--color-danger-bg, #fef2f2)'
                    : 'transparent',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
                position: 'relative',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                <SubIcon
                  size={16}
                  color={
                    isRevRework
                      ? 'var(--color-danger, #dc2626)'
                      : isActive
                        ? 'var(--color-primary, #2563eb)'
                        : 'var(--text-secondary, #64748b)'
                  }
                />
                <span
                  style={{
                    fontWeight: isActive ? 700 : 600,
                    fontSize: '0.8125rem',
                    color: isRevRework
                      ? 'var(--color-danger, #dc2626)'
                      : isActive
                        ? 'var(--color-primary, #2563eb)'
                        : 'var(--text-primary, #1e293b)',
                  }}
                >
                  {sub.label}
                </span>
              </div>

              {/* Status Badge */}
              <div style={{ marginTop: 2 }}>
                {isRevRework ? (
                  <span
                    className="badge badge-danger"
                    style={{
                      fontSize: '0.68rem',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 3,
                    }}
                  >
                    <AlertCircle size={10} /> Rework !
                  </span>
                ) : isRevVerified ? (
                  <span
                    className="badge badge-success"
                    style={{
                      fontSize: '0.68rem',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 3,
                    }}
                  >
                    <CheckCircle2 size={10} /> Verified
                  </span>
                ) : rev.status === 'COMPLETED' ? (
                  <span
                    className="badge badge-success"
                    style={{
                      fontSize: '0.68rem',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 3,
                    }}
                  >
                    <CheckCircle2 size={10} /> COMPLETED
                  </span>
                ) : rev.status === 'SUBMITTED' ? (
                  <span
                    className="badge"
                    style={{
                      fontSize: '0.68rem',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      padding: '2px 8px',
                      borderRadius: 9999,
                      background: '#dbeafe',
                      color: '#1e40af',
                      border: '1px solid #bfdbfe',
                      fontWeight: 700,
                    }}
                  >
                    <Send size={10} /> SUBMITTED
                  </span>
                ) : rev.status === 'IN_PROGRESS' ? (
                  <span
                    className="badge badge-warning"
                    style={{
                      fontSize: '0.68rem',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 3,
                    }}
                  >
                    IN_PROGRESS
                  </span>
                ) : (
                  <span className="badge badge-subtle" style={{ fontSize: '0.68rem' }}>
                    {rev.status || 'NOT_STARTED'}
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* ── Active Submodule Content ── */}
      <div className="submodule-viewport">
        {activeTab === 1 && (
          <Submodule1BasicInfo
            basicInfo={basicInfo}
            setBasicInfo={setBasicInfo}
            isReadOnly={isReadOnly}
            reviewStatus={currentReview.status}
            reworkReason={currentReview.reworkReason}
            validationErrors={validationErrors}
          />
        )}

        {activeTab === 2 && (
          <Suspense fallback={<SkeletonRows rows={6} cols={2} />}>
            <Submodule2Personnel
              personnel={personnel}
              setPersonnel={setPersonnel}
              isReadOnly={isReadOnly}
              reviewStatus={currentReview.status}
              reworkReason={currentReview.reworkReason}
              mediaAssets={mediaAssets}
              onUploadMedia={handleUploadMedia}
              onViewDocument={handleViewDocument}
              validationErrors={validationErrors}
            />
          </Suspense>
        )}

        {activeTab === 3 && (
          <Suspense fallback={<SkeletonRows rows={6} cols={2} />}>
            <Submodule3Documents
              documents={documents}
              centreType={basicInfo.centreType}
              organizationType={basicInfo.organizationType}
              isReadOnly={isReadOnly}
              reviewStatus={currentReview.status}
              reworkReason={currentReview.reworkReason}
              onUploadDocument={handleUploadDocument}
              onDeleteDocument={handleDeleteDocument}
              onViewDocument={handleViewDocument}
              uploadingDocType={uploadingDocTypes[0] || null}
              uploadingDocTypes={uploadingDocTypes}
            />
          </Suspense>
        )}

        {activeTab === 4 && (
          <Suspense fallback={<SkeletonRows rows={6} cols={2} />}>
            <Submodule4BuildingInfra
              infrastructure={infrastructure}
              setInfrastructure={setInfrastructure}
              buildings={buildings}
              setBuildings={setBuildings}
              isReadOnly={isReadOnly}
              reviewStatus={currentReview.status}
              reworkReason={currentReview.reworkReason}
              onUploadDocument={handleUploadDocument}
              onDeleteDocument={handleDeleteDocument}
              onViewDocument={handleViewDocument}
              onUploadMedia={handleUploadMedia}
              onDeleteMedia={handleDeleteMedia}
              documents={documents}
              mediaAssets={mediaAssets}
            />
          </Suspense>
        )}

        {activeTab === 5 && (
          <Suspense fallback={<SkeletonRows rows={6} cols={2} />}>
            <Submodule5PowerNetwork
              powerNetwork={powerNetwork}
              setPowerNetwork={setPowerNetwork}
              isReadOnly={isReadOnly}
              reviewStatus={currentReview.status}
              reworkReason={currentReview.reworkReason}
              onUploadDocument={handleUploadDocument}
              onDeleteDocument={handleDeleteDocument}
              onViewDocument={handleViewDocument}
              onUploadMedia={handleUploadMedia}
              onDeleteMedia={handleDeleteMedia}
              documents={documents}
              mediaAssets={mediaAssets}
            />
          </Suspense>
        )}

        {activeTab === 6 && (
          <Suspense fallback={<SkeletonRows rows={6} cols={2} />}>
            <Submodule6BankDetails
              bank={bank}
              setBank={setBank}
              isReadOnly={isReadOnly}
              reviewStatus={currentReview.status}
              reworkReason={currentReview.reworkReason}
              onUploadProof={handleUploadDocument}
              onViewDocument={handleViewDocument}
              uploadingProof={uploadingBankProof}
              validationErrors={validationErrors}
            />
          </Suspense>
        )}
      </div>

      {/* ── Bottom Step Navigation & Action Bar (FRD Sec. 11) ── */}
      <div
        className="card"
        style={{
          padding: '16px 24px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <button
          type="button"
          className="btn btn-secondary"
          onClick={handlePrevTab}
          disabled={activeTab === 1}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
        >
          <ArrowLeft size={14} /> Back
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {isReadOnly && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setIsReadOnly(false)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              <Edit size={14} /> Edit Profile
            </button>
          )}

          {!isReadOnly && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleSaveDraft}
              disabled={saving}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              <Save size={14} className={saving ? 'animate-spin' : ''} />
              {saving ? 'Saving...' : 'Save Draft'}
            </button>
          )}

          {activeTab < 6 ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleNextTab}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              Next <ArrowRight size={14} />
            </button>
          ) : (
            !isReadOnly && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setSubmitError(null);
                  setShowSubmitModal(true);
                }}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                <Send size={14} /> Final Submit Application
              </button>
            )
          )}
        </div>
      </div>

      {/* ── Document Preview Modal ── */}
      {previewDoc && (
        <div
          className="modal-backdrop"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.75)',
            zIndex: 99999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
          }}
          onClick={closePreviewDoc}
        >
          <div
            className="modal"
            style={{
              background: '#ffffff',
              borderRadius: 'var(--radius-lg, 12px)',
              width: '100%',
              maxWidth: 850,
              maxHeight: '90vh',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                padding: '16px 20px',
                borderBottom: '1px solid var(--border-color, #e2e8f0)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <FileText size={18} color="var(--color-primary)" />
                <h4 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>
                  {previewDoc.documentName || previewDoc.fileName}
                </h4>
              </div>
              <button
                type="button"
                className="btn btn-subtle btn-xs"
                onClick={closePreviewDoc}
              >
                <X size={16} />
              </button>
            </div>

            <div style={{ flex: 1, padding: 16, overflowY: 'auto', background: '#f8fafc', minHeight: 400 }}>
              {previewDoc.mimeType?.startsWith('image/') || previewDoc.fileUrl?.startsWith('data:image') ? (
                <img
                  src={previewDoc.fileUrl}
                  alt={previewDoc.documentName || previewDoc.fileName}
                  style={{ maxWidth: '100%', height: 'auto', margin: '0 auto', display: 'block', borderRadius: 8 }}
                />
              ) : previewDoc.mimeType === 'application/pdf' || previewDoc.fileUrl?.startsWith('data:application/pdf') || previewDoc.fileUrl?.startsWith('blob:') ? (
                <iframe
                  src={previewDoc.fileUrl}
                  title={previewDoc.documentName || previewDoc.fileName}
                  style={{ width: '100%', height: '70vh', border: 'none', borderRadius: 8, background: '#ffffff' }}
                />
              ) : (
                <div style={{ textAlign: 'center', padding: 40 }}>
                  <FileText size={48} color="var(--text-muted)" style={{ marginBottom: 12 }} />
                  <p>Preview not directly supported in this browser frame.</p>
                  <a
                    href={previewDoc.fileUrl}
                    download={previewDoc.fileName}
                    className="btn btn-primary"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                  >
                    <Download size={14} /> Download File
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Complete Application Preview & Final Submit Modal ── */}
      {showSubmitModal && (
        <Suspense fallback={null}>
          <ApplicationPreviewModal
            isOpen={showSubmitModal}
            onClose={() => {
              if (!submitting) {
                setSubmitError(null);
                setShowSubmitModal(false);
              }
            }}
            onConfirmSubmit={handleFinalSubmit}
            submitting={submitting}
            submitError={submitError}
            basicInfo={basicInfo}
            personnel={personnel}
            documents={documents}
            infrastructure={infrastructure}
            buildings={buildings}
            powerNetwork={powerNetwork}
            bank={bank}
            mediaAssets={mediaAssets}
          />
        </Suspense>
      )}
    </div>
  );
}
