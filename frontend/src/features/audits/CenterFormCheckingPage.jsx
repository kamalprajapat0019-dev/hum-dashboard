import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  CheckCircle2, AlertTriangle, Eye, Loader2, RefreshCw,
  AlertCircle, Building2, Users, FileText, LayoutGrid, Zap, CreditCard, X
} from 'lucide-react';
import { apiClient } from '@/services/apiClient';
import { ENDPOINTS } from '@/services/endpoints';
import { DocPreviewModal } from '@/features/centres/components/profile-dialogs/DocPreviewModal';

const MODULES = [
  { key: 'BASIC_INFO', label: 'Basic Info', icon: Building2 },
  { key: 'PERSONNEL', label: 'Personnel', icon: Users },
  { key: 'DOCUMENTS', label: 'Documents', icon: FileText },
  { key: 'BUILDING_INFRA', label: 'Building & Labs', icon: LayoutGrid },
  { key: 'POWER_NETWORK', label: 'Power & Network', icon: Zap },
  { key: 'BANK_DETAILS', label: 'Bank Details', icon: CreditCard },
];

const formatVal = (v) => {
  if (v === true) return 'Yes';
  if (v === false) return 'No';
  if (v === null || v === undefined || v === '') return '—';
  if (Array.isArray(v)) return v.length ? v.join(', ') : '—';
  return String(v);
};

export default function CenterFormCheckingPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [assigned, setAssigned] = useState([]);
  const [selectedCentreId, setSelectedCentreId] = useState(searchParams.get('centreId') || '');
  const [centre, setCentre] = useState(null);
  const [activeTab, setActiveTab] = useState('BASIC_INFO');
  const [loadingList, setLoadingList] = useState(true);
  const [loadingForm, setLoadingForm] = useState(false);
  const [error, setError] = useState('');
  const [submittingKey, setSubmittingKey] = useState('');
  const [reworkTarget, setReworkTarget] = useState(null);
  const [reworkRemark, setReworkRemark] = useState('');
  const [onlineOutcomeModal, setOnlineOutcomeModal] = useState(false);
  const [onlineOutcomeRemarks, setOnlineOutcomeRemarks] = useState('');
  const [completingOnline, setCompletingOnline] = useState(false);
  const [previewDoc, setPreviewDoc] = useState(null);
  const [toast, setToast] = useState(null);

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
  };

  useEffect(() => {
    let cancelled = false;
    const loadAssigned = async () => {
      setLoadingList(true);
      try {
        const res = await apiClient.get(ENDPOINTS.AUDITS.ASSIGNED_CENTRES);
        const list = res?.success && Array.isArray(res.data) ? res.data : [];
        if (!cancelled) {
          setAssigned(list);
          if (!selectedCentreId && list[0]?.centre?.id) {
            setSelectedCentreId(list[0].centre.id);
          }
        }
      } catch (err) {
        if (!cancelled) setError(err?.message || 'Failed to load assigned centres.');
      } finally {
        if (!cancelled) setLoadingList(false);
      }
    };
    loadAssigned();
    return () => {
      cancelled = true;
    };
  }, []);

  const loadCentreForm = useCallback(async (cid) => {
    if (!cid) {
      setCentre(null);
      return;
    }
    setLoadingForm(true);
    setError('');
    try {
      const res = await apiClient.get(ENDPOINTS.AUDITS.FORM_CHECK(cid));
      if (res?.success && res.data) {
        setCentre(res.data);
      }
    } catch (err) {
      setError(err?.message || 'Failed to load centre registration form.');
      setCentre(null);
    } finally {
      setLoadingForm(false);
    }
  }, []);

  useEffect(() => {
    if (selectedCentreId) {
      loadCentreForm(selectedCentreId);
    }
  }, [selectedCentreId, loadCentreForm]);

  const reviewMap = useMemo(() => {
    const map = {};
    for (const r of centre?.submoduleReviews || []) {
      if (r.sectionKey) {
        map[`${r.submoduleKey}:${r.sectionKey}`] = r;
      }
    }
    return map;
  }, [centre]);

  const handleFieldAction = async (payload) => {
    if (!selectedCentreId) return;
    setSubmittingKey(payload.itemKey);
    try {
      const res = await apiClient.post(ENDPOINTS.AUDITS.FIELD_CHECK(selectedCentreId), payload);
      if (res?.success) {
        showToast(
          payload.action === 'VERIFY'
            ? `${payload.itemLabel} verified.`
            : `Rework requested for ${payload.itemLabel}.`
        );
        setReworkTarget(null);
        setReworkRemark('');
        loadCentreForm(selectedCentreId);
      }
    } catch (err) {
      showToast(err?.data?.error?.message || err?.message || 'Failed to save check status.', 'error');
    } finally {
      setSubmittingKey('');
    }
  };

  const handleCompleteOnline = async (outcome, remarks = '') => {
    if (!selectedCentreId) return;
    if (outcome === 'REWORK_REQUIRED' && !remarks.trim()) {
      showToast('Please enter remarks explaining the rework required.', 'error');
      return;
    }
    setCompletingOnline(true);
    try {
      const res = await apiClient.post(ENDPOINTS.AUDITS.ONLINE_COMPLETE(selectedCentreId), {
        outcome,
        remarks: remarks.trim() || undefined,
      });
      if (res?.success) {
        showToast(
          outcome === 'ONLINE_VERIFICATION_COMPLETE'
            ? 'Online Verification marked Complete! Ready for PM Review.'
            : 'Centre flagged as Rework Required.'
        );
        setOnlineOutcomeModal(false);
        setOnlineOutcomeRemarks('');
        loadCentreForm(selectedCentreId);
      }
    } catch (err) {
      showToast(err?.data?.error?.message || err?.message || 'Failed to update online audit status.', 'error');
    } finally {
      setCompletingOnline(false);
    }
  };

  const renderCheckRow = ({ submoduleKey, itemKey, itemLabel, value, itemType = 'FIELD', targetId, fileObj }) => {
    const rev = reviewMap[`${submoduleKey}:${itemKey}`];
    const status = rev?.status || (fileObj?.status === 'Verified' ? 'VERIFIED' : fileObj?.status === 'Rejected' || fileObj?.status === 'ReworkRequired' ? 'REWORK_REQUIRED' : 'PENDING');
    const remark = rev?.reworkReason || fileObj?.rejectionReason || fileObj?.reworkReason;
    const busy = submittingKey === itemKey;

    return (
      <div
        key={itemKey}
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
          padding: '10px 14px',
          borderBottom: '1px solid #f1f5f9',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ flex: '1 1 280px', minWidth: 200 }}>
          <div style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 600 }}>{itemLabel}</div>
          <div style={{ fontSize: '0.88rem', color: '#0f172a', fontWeight: 600, marginTop: 2, wordBreak: 'break-word' }}>
            {formatVal(value)}
          </div>
          {status === 'REWORK_REQUIRED' && remark && (
            <div style={{ fontSize: '0.76rem', color: '#b91c1c', marginTop: 4 }}>
              Rework Remark: <strong>{remark}</strong>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {status === 'VERIFIED' && (
            <span className="badge badge-success" style={{ fontSize: '0.72rem' }}>Verified</span>
          )}
          {status === 'REWORK_REQUIRED' && (
            <span className="badge badge-danger" style={{ fontSize: '0.72rem' }}>Rework</span>
          )}

          {fileObj?.fileUrl && (
            <button
              type="button"
              className="btn btn-xs btn-secondary"
              onClick={() =>
                setPreviewDoc({
                  docId: itemType === 'DOCUMENT' ? fileObj.id : undefined,
                  assetId: itemType === 'PHOTO' ? fileObj.id : undefined,
                  fileUrl: fileObj.fileUrl,
                  fileName: fileObj.fileName || itemLabel,
                  mimeType: fileObj.mimeType,
                  title: itemLabel,
                })
              }
              style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
            >
              <Eye size={12} /> View
            </button>
          )}

          <button
            type="button"
            className="btn btn-xs btn-primary"
            disabled={busy}
            onClick={() =>
              handleFieldAction({
                submoduleKey,
                itemKey,
                itemType,
                itemLabel,
                action: 'VERIFY',
                originalValue: formatVal(value),
                targetId,
              })
            }
            style={{ background: '#16a34a', borderColor: '#16a34a', color: '#fff', display: 'inline-flex', alignItems: 'center', gap: 4 }}
          >
            <CheckCircle2 size={12} /> Verify
          </button>

          <button
            type="button"
            className="btn btn-xs btn-secondary"
            disabled={busy}
            onClick={() => {
              setReworkTarget({
                submoduleKey,
                itemKey,
                itemType,
                itemLabel,
                originalValue: formatVal(value),
                targetId,
              });
              setReworkRemark('');
            }}
            style={{ color: '#dc2626', borderColor: '#fca5a5', display: 'inline-flex', alignItems: 'center', gap: 4 }}
          >
            <AlertTriangle size={12} /> Rework
          </button>
        </div>
      </div>
    );
  };

  const inf = centre?.infrastructure || {};
  const bank = centre?.bankAccount || {};
  const cap = centre?.capacity || {};

  return (
    <div>
      <div className="page-header" style={{ marginBottom: 20 }}>
        <div className="page-header__top">
          <div>
            <h1 className="page-header__title">Online Audit — Center form Checking</h1>
            <p className="page-header__subtitle">
              Verify or raise rework on every individual field, photo, and supporting document for your assigned centre.
            </p>
          </div>
          <div className="page-header__actions" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <select
              className="form-control"
              style={{ minWidth: 260, height: 36 }}
              value={selectedCentreId}
              onChange={(e) => {
                setSelectedCentreId(e.target.value);
                setSearchParams(e.target.value ? { centreId: e.target.value } : {});
              }}
              disabled={loadingList}
            >
              <option value="">Select Assigned Centre...</option>
              {assigned.map((a) => (
                <option key={a.id} value={a.centre?.id}>
                  {a.centre?.centreCode} — {a.centre?.centreName}
                </option>
              ))}
            </select>
            <button className="btn btn-secondary btn-sm" onClick={() => loadCentreForm(selectedCentreId)} disabled={loadingForm || !selectedCentreId}>
              <RefreshCw size={13} className={loadingForm ? 'animate-spin' : ''} /> Refresh
            </button>
          </div>
        </div>
      </div>

      {toast && (
        <div
          role="alert"
          style={{
            position: 'fixed',
            top: 24,
            right: 24,
            zIndex: 99999,
            padding: '12px 18px',
            borderRadius: 8,
            background: toast.type === 'error' ? '#dc2626' : '#16a34a',
            color: '#ffffff',
            boxShadow: '0 10px 24px rgba(0,0,0,0.18)',
            fontSize: '0.875rem',
            fontWeight: 600,
          }}
        >
          {toast.message}
        </div>
      )}

      {error && (
        <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, padding: '12px 16px', marginBottom: 16, color: '#991b1b', display: 'flex', alignItems: 'center', gap: 8 }}>
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      {loadingList || loadingForm ? (
        <div className="card" style={{ padding: 48, textAlign: 'center', color: '#64748b' }}>
          <Loader2 className="animate-spin" size={28} style={{ margin: '0 auto 10px', display: 'block' }} />
          Loading centre registration form...
        </div>
      ) : !centre ? (
        <div className="card" style={{ padding: 48, textAlign: 'center', color: '#64748b' }}>
          Select an assigned centre above to begin field-level verification.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div
            style={{
              padding: '12px 16px',
              borderRadius: 8,
              background: '#eff6ff',
              border: '1px solid #bfdbfe',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 12,
            }}
          >
            <div style={{ fontSize: '0.84rem', color: '#1e3a8a' }}>
              <strong>Online Audit (Unlocked):</strong> No geofence/location restriction applies. Verify fields/attachments below, then finalize Online Verification or flag Rework Required.
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                disabled={completingOnline}
                onClick={() => {
                  setOnlineOutcomeModal(true);
                  setOnlineOutcomeRemarks('');
                }}
                style={{ color: '#dc2626', borderColor: '#fca5a5' }}
              >
                <AlertTriangle size={13} /> Mistake Found (Rework Required)
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={completingOnline}
                onClick={() => handleCompleteOnline('ONLINE_VERIFICATION_COMPLETE')}
                style={{ background: '#16a34a', borderColor: '#16a34a', color: '#fff' }}
              >
                <CheckCircle2 size={13} /> Everything Right (Online Verification Complete)
              </button>
            </div>
          </div>

        <div className="card" style={{ overflow: 'hidden' }}>
          {/* Module Tabs */}
          <div style={{ display: 'flex', borderBottom: '1px solid #e2e8f0', overflowX: 'auto', padding: '0 16px', gap: 6, background: '#f8fafc' }}>
            {MODULES.map((m) => {
              const Icon = m.icon;
              const active = activeTab === m.key;
              return (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setActiveTab(m.key)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '12px 14px',
                    border: 'none',
                    borderBottom: active ? '2px solid #1e40af' : '2px solid transparent',
                    background: 'transparent',
                    color: active ? '#1e40af' : '#64748b',
                    fontWeight: active ? 700 : 500,
                    fontSize: '0.85rem',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <Icon size={15} /> {m.label}
                </button>
              );
            })}
          </div>

          {/* Tab Body */}
          <div style={{ padding: 16 }}>
            {activeTab === 'BASIC_INFO' && (
              <div>
                {[
                  ['centreName', 'Centre Name', centre.centreName],
                  ['centreCategory', 'Centre Category', centre.centreCategory],
                  ['organizationType', 'Legal Entity / Organization Type', centre.organizationType],
                  ['regionId', 'Region', centre.regionId],
                  ['centreAddress', 'Centre Address', centre.centreAddress],
                  ['stateName', 'State', centre.stateName],
                  ['cityName', 'City', centre.cityName],
                  ['pincode', 'PIN Code', centre.pincode],
                  ['officialEmail', 'Official Email', centre.centreOfficialEmail || centre.officialEmail],
                  ['officialMobile', 'Official Mobile', centre.officialMobile],
                  ['actualNodes', 'Actual Nodes', cap.totalSystems ?? centre.actualNodes],
                  ['examNodes', 'Exam Nodes', cap.examNodes ?? centre.examNodes],
                  ['googleMapLink', 'Google Map Link', centre.googleMapLink],
                ].map(([key, label, val]) =>
                  renderCheckRow({ submoduleKey: 'BASIC_INFO', itemKey: `basic:${key}`, itemLabel: label, value: val })
                )}
              </div>
            )}

            {activeTab === 'PERSONNEL' && (
              <div>
                {(centre.contacts || []).length === 0 ? (
                  <div style={{ padding: 24, textAlign: 'center', color: '#64748b' }}>No personnel records submitted.</div>
                ) : (
                  (centre.contacts || []).map((c, idx) => (
                    <div key={c.id || idx} style={{ marginBottom: 16, border: '1px solid #e2e8f0', borderRadius: 8, overflow: 'hidden' }}>
                      <div style={{ padding: '10px 14px', background: '#f8fafc', fontWeight: 700, fontSize: '0.88rem', color: '#1e40af' }}>
                        {c.personType} — {c.fullName}
                      </div>
                      {renderCheckRow({ submoduleKey: 'PERSONNEL', itemKey: `contact:${c.id}:fullName`, itemLabel: `${c.personType} Full Name`, value: c.fullName })}
                      {renderCheckRow({ submoduleKey: 'PERSONNEL', itemKey: `contact:${c.id}:contactNumber`, itemLabel: `${c.personType} Mobile`, value: c.contactNumber })}
                      {renderCheckRow({ submoduleKey: 'PERSONNEL', itemKey: `contact:${c.id}:email`, itemLabel: `${c.personType} Email`, value: c.email })}
                      {c.photoUrl && renderCheckRow({ submoduleKey: 'PERSONNEL', itemKey: `contact:${c.id}:photo`, itemLabel: `${c.personType} Photo`, value: 'Uploaded Photo', itemType: 'PHOTO', fileObj: { fileUrl: c.photoUrl, fileName: `${c.personType}_photo.jpg` } })}
                      {c.idProofUrl && renderCheckRow({ submoduleKey: 'PERSONNEL', itemKey: `contact:${c.id}:idProof`, itemLabel: `${c.personType} ID Proof`, value: 'Uploaded ID Proof', itemType: 'DOCUMENT', fileObj: { fileUrl: c.idProofUrl, fileName: `${c.personType}_id_proof.pdf` } })}
                    </div>
                  ))
                )}
              </div>
            )}

            {activeTab === 'DOCUMENTS' && (
              <div>
                {(centre.documents || []).length === 0 ? (
                  <div style={{ padding: 24, textAlign: 'center', color: '#64748b' }}>No documents uploaded.</div>
                ) : (
                  (centre.documents || []).map((d) =>
                    renderCheckRow({
                      submoduleKey: 'DOCUMENTS',
                      itemKey: `doc:${d.documentType}`,
                      itemLabel: `${d.documentName || d.documentType} (v${d.version || 1})`,
                      value: d.fileName,
                      itemType: 'DOCUMENT',
                      targetId: d.id,
                      fileObj: d,
                    })
                  )
                )}
              </div>
            )}

            {activeTab === 'BUILDING_INFRA' && (
              <div>
                {[
                  ['noOfFloors', 'Number of Floors', inf.noOfFloors],
                  ['buildingType', 'Building Structure', inf.buildingType],
                  ['noOfEntryGates', 'Entry Gates', inf.noOfEntryGates],
                  ['noOfExitGates', 'Exit Gates', inf.noOfExitGates],
                  ['suitablePwd', 'Suitable for PWD Candidates', inf.suitablePwd],
                  ['serverRoomAvailable', 'Server Room Available', inf.serverRoomAvailable],
                  ['noOfCctvCameras', 'CCTV Cameras Count', inf.noOfCctvCameras],
                  ['noOfFireExtinguishers', 'Fire Extinguishers Count', inf.noOfFireExtinguishers],
                  ['firstAidKit', 'First Aid Kit Available', inf.firstAidKit],
                  ['emergencyExitSignage', 'Emergency Exit Signage', inf.emergencyExitSignage],
                  ['medicalFacilityNearby', 'Medical Facility Within Campus', inf.medicalFacilityNearby],
                ].map(([key, label, val]) =>
                  renderCheckRow({ submoduleKey: 'BUILDING_INFRA', itemKey: `infra:${key}`, itemLabel: label, value: val })
                )}
                {(centre.mediaAssets || [])
                  .filter((a) => !['POWER_NETWORK', 'PHYSICAL_AUDIT'].includes(a.entityType))
                  .map((a) =>
                    renderCheckRow({
                      submoduleKey: 'BUILDING_INFRA',
                      itemKey: `media:${a.entityType}:${a.entityId}:${a.fieldKey}`,
                      itemLabel: `Photo: ${a.fieldKey} (v${a.version || 1})`,
                      value: a.fileName,
                      itemType: 'PHOTO',
                      targetId: a.id,
                      fileObj: a,
                    })
                  )}
              </div>
            )}

            {activeTab === 'POWER_NETWORK' && (
              <div>
                {[
                  ['electricityConnectionAvailable', 'Electricity Connection Available', inf.electricityConnectionAvailable],
                  ['sanctionedLoadKw', 'Sanctioned Load (KW)', inf.sanctionedLoadKw],
                  ['upsAvailable', 'Online UPS Available', inf.upsAvailable],
                  ['upsCapacityKva', 'UPS Capacity (KVA)', inf.upsCapacityKva],
                  ['gensetAvailable', 'Generator (DG Set) Available', inf.gensetAvailable],
                  ['gensetCapacityKva', 'DG Set Capacity (KVA)', inf.gensetCapacityKva],
                  ['coreSwitch1Gbps', '1 Gbps Core Switch Available', inf.coreSwitch1Gbps],
                  ['primaryInternet', 'Primary Internet Available', inf.primaryInternet],
                  ['primaryIspName', 'Primary ISP Name', inf.primaryIspName],
                  ['primaryBandwidthLabel', 'Primary Bandwidth', inf.primaryBandwidthLabel || inf.primaryIspBandwidthMbps],
                  ['ipScanningAvailable', 'IP Scanning Available', inf.ipScanningAvailable],
                ].map(([key, label, val]) =>
                  renderCheckRow({ submoduleKey: 'POWER_NETWORK', itemKey: `power:${key}`, itemLabel: label, value: val })
                )}
                {(centre.mediaAssets || [])
                  .filter((a) => a.entityType === 'POWER_NETWORK')
                  .map((a) =>
                    renderCheckRow({
                      submoduleKey: 'POWER_NETWORK',
                      itemKey: `media:${a.entityType}:${a.entityId}:${a.fieldKey}`,
                      itemLabel: `Attachment: ${a.fieldKey} (v${a.version || 1})`,
                      value: a.fileName,
                      itemType: 'PHOTO',
                      targetId: a.id,
                      fileObj: a,
                    })
                  )}
              </div>
            )}

            {activeTab === 'BANK_DETAILS' && (
              <div>
                {[
                  ['accountName', 'Account / Beneficiary Name', bank.accountName],
                  ['bankName', 'Bank Name', bank.bankName],
                  ['branchName', 'Branch Name', bank.branchName],
                  ['accountNumber', 'Account Number', bank.accountNumber],
                  ['ifscCode', 'IFSC Code', bank.ifscCode],
                  ['accountType', 'Account Type', bank.accountType],
                ].map(([key, label, val]) =>
                  renderCheckRow({ submoduleKey: 'BANK_DETAILS', itemKey: `bank:${key}`, itemLabel: label, value: val })
                )}
                {bank.cancelledChequeUrl &&
                  renderCheckRow({
                    submoduleKey: 'BANK_DETAILS',
                    itemKey: 'bank:cancelledCheque',
                    itemLabel: 'Cancelled Cheque Proof',
                    value: 'Cancelled Cheque',
                    itemType: 'DOCUMENT',
                    fileObj: { fileUrl: bank.cancelledChequeUrl, fileName: 'cancelled_cheque' },
                  })}
              </div>
            )}
          </div>
        </div>
        </div>
      )}

      {/* Rework Remark Modal */}
      {reworkTarget && (
        <div className="modal-backdrop" style={{ zIndex: 1250 }} onClick={() => setReworkTarget(null)}>
          <div className="modal" style={{ maxWidth: 460, background: '#ffffff' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title" style={{ color: '#dc2626' }}>Raise Rework — {reworkTarget.itemLabel}</h3>
              <button type="button" className="btn-ghost" onClick={() => setReworkTarget(null)}><X size={16} /></button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleFieldAction({
                  ...reworkTarget,
                  action: 'REWORK',
                  remark: reworkRemark,
                });
              }}
            >
              <div className="modal-body">
                <div style={{ fontSize: '0.82rem', color: '#475569', marginBottom: 10 }}>
                  Current Value: <strong>{reworkTarget.originalValue}</strong>
                </div>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600 }}>Mandatory Rework Remark *</label>
                  <textarea
                    className="form-control"
                    rows={3}
                    value={reworkRemark}
                    onChange={(e) => setReworkRemark(e.target.value)}
                    placeholder="Specify what needs to be corrected or re-uploaded..."
                    required
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setReworkTarget(null)}>Cancel</button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={Boolean(submittingKey)}
                  style={{ background: '#dc2626', borderColor: '#dc2626', color: '#fff' }}
                >
                  {submittingKey ? 'Saving...' : 'Submit Rework'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {onlineOutcomeModal && (
        <div className="modal-backdrop" style={{ zIndex: 1250 }} onClick={() => setOnlineOutcomeModal(false)}>
          <div className="modal" style={{ maxWidth: 460, background: '#ffffff' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title" style={{ color: '#dc2626' }}>Online Audit — Rework Required</h3>
              <button type="button" className="btn-ghost" onClick={() => setOnlineOutcomeModal(false)}><X size={16} /></button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleCompleteOnline('REWORK_REQUIRED', onlineOutcomeRemarks);
              }}
            >
              <div className="modal-body">
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600 }}>Rework Summary Remarks *</label>
                  <textarea
                    className="form-control"
                    rows={3}
                    value={onlineOutcomeRemarks}
                    onChange={(e) => setOnlineOutcomeRemarks(e.target.value)}
                    placeholder="Describe the mistakes found so the centre can fix and resubmit..."
                    required
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setOnlineOutcomeModal(false)}>Cancel</button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={completingOnline}
                  style={{ background: '#dc2626', borderColor: '#dc2626', color: '#fff' }}
                >
                  {completingOnline ? 'Submitting...' : 'Confirm Rework Required'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <DocPreviewModal previewUrl={previewDoc} onClose={() => setPreviewDoc(null)} />
    </div>
  );
}
