import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ClipboardList, Save, Upload, Eye, RefreshCw, Loader2,
  AlertCircle, CheckCircle2, Lock, Unlock, MapPin
} from 'lucide-react';
import { apiClient } from '@/services/apiClient';
import { ENDPOINTS } from '@/services/endpoints';
import { DocPreviewModal } from '@/features/centres/components/profile-dialogs/DocPreviewModal';

export default function PhysicalAuditFormPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [assigned, setAssigned] = useState([]);
  const [selectedCentreId, setSelectedCentreId] = useState(searchParams.get('centreId') || '');
  const [centre, setCentre] = useState(null);
  const [assignment, setAssignment] = useState(null);
  const [centreCoordinates, setCentreCoordinates] = useState(null);
  const [physicalAssets, setPhysicalAssets] = useState([]);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingData, setLoadingData] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [unlockError, setUnlockError] = useState('');
  const [error, setError] = useState('');
  const [previewDoc, setPreviewDoc] = useState(null);
  const [toast, setToast] = useState(null);

  const [form, setForm] = useState({
    visitDate: new Date().toISOString().split('T')[0],
    seatingVerifiedCount: '',
    systemsWorkingCount: '',
    upsLoadTestOk: true,
    gensetTestOk: true,
    cctvRecordingOk: true,
    biometricSpaceOk: true,
    fireSafetyOk: true,
    complianceScore: '90',
    overallRecommendation: 'Recommended',
    auditorNotes: '',
  });

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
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
          if (!selectedCentreId) {
            const firstPhysical = list.find((a) => a.auditType === 'PHYSICAL') || list[0];
            if (firstPhysical?.centre?.id) {
              setSelectedCentreId(firstPhysical.centre.id);
            }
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

  const loadPhysicalAudit = useCallback(async (cid) => {
    if (!cid) return;
    setLoadingData(true);
    setError('');
    setUnlockError('');
    try {
      const res = await apiClient.get(ENDPOINTS.AUDITS.PHYSICAL_AUDIT(cid));
      if (res?.success && res.data) {
        setCentre(res.data.centre || null);
        setAssignment(res.data.assignment || null);
        setCentreCoordinates(res.data.centreCoordinates || null);
        setPhysicalAssets(Array.isArray(res.data.physicalAssets) ? res.data.physicalAssets : []);
        const latest = res.data.latestAudit?.details;
        if (latest) {
          setForm({
            visitDate: latest.visitDate || new Date().toISOString().split('T')[0],
            seatingVerifiedCount: latest.seatingVerifiedCount ?? '',
            systemsWorkingCount: latest.systemsWorkingCount ?? '',
            upsLoadTestOk: latest.upsLoadTestOk ?? true,
            gensetTestOk: latest.gensetTestOk ?? true,
            cctvRecordingOk: latest.cctvRecordingOk ?? true,
            biometricSpaceOk: latest.biometricSpaceOk ?? true,
            fireSafetyOk: latest.fireSafetyOk ?? true,
            complianceScore: latest.complianceScore ?? '90',
            overallRecommendation: latest.overallRecommendation || 'Recommended',
            auditorNotes: latest.auditorNotes || '',
          });
        }
      }
    } catch (err) {
      setError(err?.message || 'Failed to load physical audit form.');
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (selectedCentreId) loadPhysicalAudit(selectedCentreId);
  }, [selectedCentreId, loadPhysicalAudit]);

  const isCompletedLocked = assignment?.status === 'PHYSICAL_AUDIT_COMPLETE_LOCKED';
  const isCriticalOverride = assignment?.priority === 'Critical';
  const isGeofenceLocked = Boolean(
    assignment &&
    !isCompletedLocked &&
    !isCriticalOverride &&
    assignment.isPhysicalLocked
  );
  const noPhysicalAssignment = Boolean(centre && !assignment);
  const isFormDisabled = isCompletedLocked || isGeofenceLocked || noPhysicalAssignment;

  const handleCaptureGpsAndUnlock = () => {
    if (!selectedCentreId) return;
    if (!navigator.geolocation) {
      setUnlockError('Geolocation is not supported by your browser.');
      return;
    }
    setUnlocking(true);
    setUnlockError('');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const res = await apiClient.post(ENDPOINTS.AUDITS.PHYSICAL_UNLOCK(selectedCentreId), {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
          });
          if (res?.success) {
            showToast(
              res.data?.distanceMeters !== null && res.data?.distanceMeters !== undefined
                ? `Physical Audit unlocked! Verified distance: ${res.data.distanceMeters}m from centre.`
                : 'Physical Audit unlocked!'
            );
            loadPhysicalAudit(selectedCentreId);
          }
        } catch (err) {
          const msg = err?.data?.error?.message || err?.message || 'GPS unlock failed.';
          setUnlockError(msg);
          loadPhysicalAudit(selectedCentreId);
        } finally {
          setUnlocking(false);
        }
      },
      (geoErr) => {
        setUnlocking(false);
        setUnlockError(geoErr?.message || 'Unable to read GPS location. Please enable location permissions.');
      },
      { enableHighAccuracy: true, timeout: 15000 }
    );
  };

  const handleSave = async (isFinalSubmit = false) => {
    if (!selectedCentreId || isFormDisabled) return;
    setSaving(true);
    try {
      const res = await apiClient.post(ENDPOINTS.AUDITS.PHYSICAL_AUDIT(selectedCentreId), {
        ...form,
        isFinalSubmit,
      });
      if (res?.success) {
        showToast(
          isFinalSubmit
            ? 'Physical Audit submitted & locked (Read-only).'
            : 'Physical Audit draft saved.'
        );
        loadPhysicalAudit(selectedCentreId);
      }
    } catch (err) {
      showToast(err?.data?.error?.message || err?.message || 'Failed to save physical audit.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadAsset = async (e, fieldKey, assetCategory) => {
    const file = e.target.files?.[0];
    if (!file || !selectedCentreId || isFormDisabled) return;
    setUploading(true);
    try {
      const fileUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const res = await apiClient.post(ENDPOINTS.AUDITS.PHYSICAL_AUDIT_UPLOAD(selectedCentreId), {
        fieldKey,
        assetCategory,
        fileName: file.name,
        fileUrl,
        mimeType: file.type || (assetCategory === 'PHOTO' ? 'image/jpeg' : 'application/pdf'),
      });
      if (res?.success) {
        showToast(`${file.name} uploaded.`);
        loadPhysicalAudit(selectedCentreId);
      }
    } catch (err) {
      showToast(err?.data?.error?.message || err?.message || 'Failed to upload physical audit attachment.', 'error');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  return (
    <div>
      <div className="page-header" style={{ marginBottom: 20 }}>
        <div className="page-header__top">
          <div>
            <h1 className="page-header__title">Physical Audit — Physical Audit Form</h1>
            <p className="page-header__subtitle">
              Onsite physical verification with Critical Priority override or 1000m GPS geofence unlock.
            </p>
          </div>
          <div className="page-header__actions" style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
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
                  {a.centre?.centreCode} — {a.centre?.centreName} ({a.auditType || 'ONLINE'})
                </option>
              ))}
            </select>
            <button className="btn btn-secondary btn-sm" onClick={() => loadPhysicalAudit(selectedCentreId)} disabled={loadingData || !selectedCentreId}>
              <RefreshCw size={13} className={loadingData ? 'animate-spin' : ''} /> Refresh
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

      {loadingData ? (
        <div className="card" style={{ padding: 48, textAlign: 'center', color: '#64748b' }}>
          <Loader2 className="animate-spin" size={26} style={{ margin: '0 auto 8px', display: 'block' }} />
          Loading physical audit form...
        </div>
      ) : !centre ? (
        <div className="card" style={{ padding: 48, textAlign: 'center', color: '#64748b' }}>
          Select an assigned centre above to complete the Physical Audit Form.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {/* Physical Audit Lock / Unlock Banner */}
          {noPhysicalAssignment ? (
            <div style={{ padding: '14px 18px', borderRadius: 10, background: '#fef3c7', border: '1px solid #fde68a', color: '#92400e', display: 'flex', alignItems: 'center', gap: 10 }}>
              <Lock size={18} />
              <span>
                No <strong>Physical Audit</strong> assignment exists for this centre yet. Ask PM/Admin to assign a Physical Audit.
              </span>
            </div>
          ) : isCompletedLocked ? (
            <div style={{ padding: '14px 18px', borderRadius: 10, background: '#f0fdf4', border: '1px solid #86efac', color: '#166534', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Lock size={18} />
                <span>
                  <strong>Physical Audit Complete (Locked — Read-Only):</strong> Submitted on{' '}
                  {assignment.completedAt ? new Date(assignment.completedAt).toLocaleString('en-IN') : 'recorded'}. Further edits are locked.
                </span>
              </div>
              <span className="badge badge-success">PHYSICAL_AUDIT_COMPLETE_LOCKED</span>
            </div>
          ) : isGeofenceLocked ? (
            <div style={{ padding: '16px 20px', borderRadius: 10, background: '#fef2f2', border: '1px solid #fca5a5', color: '#991b1b', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Lock size={20} />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>
                      Physical Audit Locked (Priority: {assignment.priority || 'Medium'})
                    </div>
                    <div style={{ fontSize: '0.82rem', marginTop: 2 }}>
                      Verify your live GPS location within <strong>1000 meters (1 km)</strong> of the centre coordinates to unlock this Physical Audit.
                      {assignment.verifiedDistanceMeters !== null && assignment.verifiedDistanceMeters !== undefined && (
                        <> Last checked distance: <strong>{Math.round(assignment.verifiedDistanceMeters)} meters</strong>.</>
                      )}
                      {!centreCoordinates && ' (Note: Centre GPS coordinates are not yet configured.)'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={handleCaptureGpsAndUnlock}
                  disabled={unlocking}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                >
                  <MapPin size={14} /> {unlocking ? 'Checking GPS...' : 'Capture GPS & Unlock'}
                </button>
              </div>
              {unlockError && (
                <div style={{ fontSize: '0.82rem', fontWeight: 600, background: '#ffffff', padding: '8px 12px', borderRadius: 6, border: '1px solid #fecaca' }}>
                  {unlockError}
                </div>
              )}
            </div>
          ) : (
            <div style={{ padding: '12px 18px', borderRadius: 10, background: '#f0fdf4', border: '1px solid #bbf7d0', color: '#166534', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.86rem' }}>
                <Unlock size={17} />
                <span>
                  <strong>Physical Audit Unlocked</strong> —{' '}
                  {isCriticalOverride
                    ? 'Critical Priority Override (no 1000m geofence required).'
                    : `GPS verified within ${Math.round(assignment?.verifiedDistanceMeters ?? 0)}m of centre (≤ 1000m).`}
                </span>
              </div>
              <span className="badge badge-success">{assignment?.priority || 'Medium'} Priority</span>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 20, opacity: isGeofenceLocked || noPhysicalAssignment ? 0.6 : 1 }}>
            {/* Left: Submitted Centre Registration Summary */}
            <div className="card" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: '#1e40af' }}>
                Submitted Centre Registration Data
              </h3>
              <div style={{ fontSize: '0.84rem', display: 'grid', gap: 8, color: '#334155' }}>
                <div><strong>Centre:</strong> {centre.centreName} ({centre.centreCode})</div>
                <div><strong>Address:</strong> {centre.centreAddress}, {centre.cityName}, {centre.stateName}</div>
                <div><strong>Declared Nodes (Actual / Exam):</strong> {centre.capacity?.totalSystems ?? 0} / {centre.capacity?.examNodes ?? 0}</div>
                <div><strong>Buildings / CCTV / Extinguishers:</strong> {(centre.buildings || []).length} buildings / {centre.infrastructure?.noOfCctvCameras ?? '—'} CCTV / {centre.infrastructure?.noOfFireExtinguishers ?? '—'} extinguishers</div>
                <div><strong>UPS / DG Set:</strong> {centre.infrastructure?.upsAvailable ? `${centre.infrastructure?.upsCapacityKva || '—'} KVA` : 'No'} / {centre.infrastructure?.gensetAvailable ? `${centre.infrastructure?.gensetCapacityKva || '—'} KVA` : 'No'}</div>
              </div>

              <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: 12 }}>
                <div style={{ fontWeight: 700, fontSize: '0.88rem', marginBottom: 8 }}>
                  Physical Audit Photos &amp; Documents ({physicalAssets.length})
                </div>
                {!isFormDisabled && (
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
                    <label className="btn btn-xs btn-secondary" style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Upload size={12} /> {uploading ? 'Uploading...' : 'Upload Onsite Photo'}
                      <input type="file" accept="image/*" hidden onChange={(e) => handleUploadAsset(e, 'onsite_photo', 'PHOTO')} disabled={uploading} />
                    </label>
                    <label className="btn btn-xs btn-secondary" style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Upload size={12} /> {uploading ? 'Uploading...' : 'Upload Signed Audit Sheet'}
                      <input type="file" accept="application/pdf,image/*" hidden onChange={(e) => handleUploadAsset(e, 'signed_audit_sheet', 'DOCUMENT')} disabled={uploading} />
                    </label>
                  </div>
                )}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {physicalAssets.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      className="btn btn-xs btn-secondary"
                      onClick={() => setPreviewDoc({ assetId: a.id, fileUrl: a.fileUrl, fileName: a.fileName, mimeType: a.mimeType, title: `${a.fieldKey} (v${a.version})` })}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                    >
                      <Eye size={12} /> {a.fileName}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Right: Additional Physical Audit Fields */}
            <div className="card" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <ClipboardList size={18} color="#1e40af" />
                <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>Onsite Physical Verification</h3>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600 }}>Visit Date</label>
                  <input type="date" className="form-control" value={form.visitDate} disabled={isFormDisabled} onChange={(e) => setForm({ ...form, visitDate: e.target.value })} />
                </div>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600 }}>Compliance Score (0–100)</label>
                  <input type="number" min="0" max="100" className="form-control" value={form.complianceScore} disabled={isFormDisabled} onChange={(e) => setForm({ ...form, complianceScore: e.target.value })} />
                </div>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600 }}>Verified Seating Count</label>
                  <input type="number" className="form-control" value={form.seatingVerifiedCount} disabled={isFormDisabled} onChange={(e) => setForm({ ...form, seatingVerifiedCount: e.target.value })} placeholder="e.g. 250" />
                </div>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600 }}>Working Systems Count</label>
                  <input type="number" className="form-control" value={form.systemsWorkingCount} disabled={isFormDisabled} onChange={(e) => setForm({ ...form, systemsWorkingCount: e.target.value })} placeholder="e.g. 245" />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                {[
                  ['upsLoadTestOk', 'UPS Load Switchover OK'],
                  ['gensetTestOk', 'DG Set Backup Test OK'],
                  ['cctvRecordingOk', 'CCTV Recording & Retention OK'],
                  ['biometricSpaceOk', 'Biometric & Frisking Zone OK'],
                  ['fireSafetyOk', 'Fire Safety & Exits OK'],
                ].map(([k, lbl]) => (
                  <label key={k} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.83rem' }}>
                    <input type="checkbox" checked={Boolean(form[k])} disabled={isFormDisabled} onChange={(e) => setForm({ ...form, [k]: e.target.checked })} />
                    {lbl}
                  </label>
                ))}
              </div>

              <div className="form-group">
                <label className="form-label" style={{ fontWeight: 600 }}>Overall Recommendation</label>
                <select className="form-control" value={form.overallRecommendation} disabled={isFormDisabled} onChange={(e) => setForm({ ...form, overallRecommendation: e.target.value })}>
                  <option value="Recommended">Recommended</option>
                  <option value="Conditionally Recommended">Conditionally Recommended</option>
                  <option value="Rework Required">Rework Required</option>
                  <option value="Not Recommended">Not Recommended</option>
                </select>
              </div>

              <div className="form-group">
                <label className="form-label" style={{ fontWeight: 600 }}>Physical Audit Observations / Notes</label>
                <textarea className="form-control" rows={3} value={form.auditorNotes} disabled={isFormDisabled} onChange={(e) => setForm({ ...form, auditorNotes: e.target.value })} placeholder="Enter onsite verification findings..." />
              </div>

              {!isFormDisabled && (
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <button type="button" className="btn btn-secondary" disabled={saving} onClick={() => handleSave(false)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Save size={14} /> Save Draft
                  </button>
                  <button type="button" className="btn btn-primary" disabled={saving} onClick={() => handleSave(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <CheckCircle2 size={14} /> Submit &amp; Lock Physical Audit
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <DocPreviewModal previewUrl={previewDoc} onClose={() => setPreviewDoc(null)} />
    </div>
  );
}
