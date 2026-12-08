import React, { useEffect, useMemo, useState } from 'react';
import { X, Search, UserCheck, AlertCircle, Loader2 } from 'lucide-react';
import { apiClient } from '@/services/apiClient';
import { ENDPOINTS } from '@/services/endpoints';

const PRIORITY_OPTIONS = ['Low', 'Medium', 'High', 'Critical'];

export function AuditorModal({
  isOpen,
  onClose,
  centre,
  currentUserRole = 'PM',
  onSuccess,
}) {
  const [auditors, setAuditors] = useState([]);
  const [loadingAuditors, setLoadingAuditors] = useState(false);
  const [auditorSearch, setAuditorSearch] = useState('');
  const [selectedAuditorId, setSelectedAuditorId] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const [auditType, setAuditType] = useState('ONLINE');
  const [priority, setPriority] = useState('Medium');
  const [auditDate, setAuditDate] = useState('');
  const [remarks, setRemarks] = useState('');
  const [notifyAuditor, setNotifyAuditor] = useState(true);

  const [confirmStep, setConfirmStep] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    setAuditorSearch('');
    setSelectedAuditorId('');
    setDropdownOpen(false);
    setAuditType('ONLINE');
    setPriority('Medium');
    setAuditDate('');
    setRemarks('');
    setNotifyAuditor(true);
    setConfirmStep(false);
    setError('');

    const fetchAuditors = async () => {
      setLoadingAuditors(true);
      try {
        const isAdmin = String(currentUserRole).toUpperCase() === 'ADMIN';
        const endpoint = isAdmin ? ENDPOINTS.ADMIN.CENTRES_AUDITORS : ENDPOINTS.CENTRE_PORTAL.AUDITORS;
        const res = await apiClient.get(endpoint);
        if (!cancelled) {
          setAuditors(res?.success && Array.isArray(res.data) ? res.data : []);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err?.message || 'Failed to load active auditors list.');
          setAuditors([]);
        }
      } finally {
        if (!cancelled) setLoadingAuditors(false);
      }
    };

    fetchAuditors();
    return () => {
      cancelled = true;
    };
  }, [isOpen, currentUserRole]);

  const filteredAuditors = useMemo(() => {
    const q = auditorSearch.trim().toLowerCase();
    if (!q) return auditors;
    return auditors.filter(
      (a) =>
        String(a.name || '').toLowerCase().includes(q) ||
        String(a.email || '').toLowerCase().includes(q)
    );
  }, [auditors, auditorSearch]);

  const selectedAuditor = useMemo(
    () => auditors.find((a) => a.id === selectedAuditorId) || null,
    [auditors, selectedAuditorId]
  );

  if (!isOpen || !centre) return null;

  const handleProceedConfirm = (e) => {
    e.preventDefault();
    setError('');
    if (!selectedAuditorId) {
      setError('Please select an active Auditor from the list.');
      return;
    }
    setConfirmStep(true);
  };

  const handleConfirmAssign = async () => {
    if (!selectedAuditorId || !centre?.id) return;
    setSubmitting(true);
    setError('');
    try {
      const isAdmin = String(currentUserRole).toUpperCase() === 'ADMIN';
      const endpoint = isAdmin
        ? ENDPOINTS.ADMIN.ASSIGN_AUDITOR(centre.id)
        : ENDPOINTS.CENTRE_PORTAL.ASSIGN_AUDITOR(centre.id);
      const res = await apiClient.post(endpoint, {
        auditorId: selectedAuditorId,
        auditType,
        priority,
        auditDate: auditDate ? new Date(auditDate).toISOString() : undefined,
        remarks: remarks.trim() || undefined,
        notifyAuditor,
      });
      if (res?.success) {
        onSuccess?.(res.data, selectedAuditor);
        onClose();
      } else {
        setError(res?.error?.message || 'Failed to assign auditor.');
        setConfirmStep(false);
      }
    } catch (err) {
      setError(err?.data?.error?.message || err?.message || 'Failed to assign auditor.');
      setConfirmStep(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" style={{ zIndex: 1250 }} onClick={onClose}>
      <div
        className="modal"
        style={{ maxWidth: 520, width: '95%', borderRadius: 12, background: '#ffffff' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="modal-header"
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid var(--border-color, #e2e8f0)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 8,
                background: '#eff6ff',
                color: '#1e40af',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <UserCheck size={17} />
            </div>
            <h3 className="modal-title" style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>
              Assign Verification Auditor
            </h3>
          </div>
          <button type="button" className="btn-ghost" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        {confirmStep ? (
          <div className="modal-body" style={{ padding: '24px 20px' }}>
            <div
              style={{
                background: '#eff6ff',
                border: '1px solid #bfdbfe',
                borderRadius: 10,
                padding: '16px 18px',
                color: '#1e3a8a',
                fontSize: '0.92rem',
                lineHeight: 1.55,
              }}
            >
              Are you sure you want to assign{' '}
              <strong>{selectedAuditor?.name || 'selected auditor'}</strong> to conduct the audit for{' '}
              <strong>{centre.centreName}</strong>?
            </div>

            <div style={{ marginTop: 14, fontSize: '0.82rem', color: '#475569', display: 'grid', gap: 6 }}>
              <div>
                <span style={{ color: '#64748b' }}>Centre ID:</span>{' '}
                <strong style={{ fontFamily: 'monospace' }}>{centre.centreCode || centre.id}</strong>
              </div>
              <div>
                <span style={{ color: '#64748b' }}>Audit Type:</span>{' '}
                <strong>{auditType === 'PHYSICAL' ? 'Physical Audit' : 'Online Audit'}</strong>
              </div>
              <div>
                <span style={{ color: '#64748b' }}>Priority:</span> <strong>{priority}</strong>
              </div>
              {auditDate && (
                <div>
                  <span style={{ color: '#64748b' }}>Scheduled Date:</span> <strong>{auditDate}</strong>
                </div>
              )}
              <div>
                <span style={{ color: '#64748b' }}>Notify Auditor:</span>{' '}
                <strong>{notifyAuditor ? 'Yes (In-app notification)' : 'No'}</strong>
              </div>
              {remarks.trim() && (
                <div>
                  <span style={{ color: '#64748b' }}>Assignment Remarks:</span> {remarks.trim()}
                </div>
              )}
            </div>

            {error && (
              <div
                style={{
                  marginTop: 12,
                  padding: '10px 12px',
                  borderRadius: 6,
                  background: '#fef2f2',
                  border: '1px solid #fecaca',
                  color: '#991b1b',
                  fontSize: '0.8125rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <AlertCircle size={15} />
                <span>{error}</span>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 22 }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setConfirmStep(false)}
                disabled={submitting}
              >
                Back
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleConfirmAssign}
                disabled={submitting}
              >
                {submitting ? 'Assigning...' : 'Confirm Assignment'}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleProceedConfirm}>
            <div className="modal-body" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
              {error && (
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: 6,
                    background: '#fef2f2',
                    border: '1px solid #fecaca',
                    color: '#991b1b',
                    fontSize: '0.8125rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <AlertCircle size={15} />
                  <span>{error}</span>
                </div>
              )}

              {/* Read-only Centre ID & Centre Name */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.6fr', gap: 12 }}>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600 }}>Centre ID</label>
                  <input
                    type="text"
                    className="form-control"
                    value={centre.centreCode || centre.id || ''}
                    readOnly
                    disabled
                    style={{ fontFamily: 'monospace', background: '#f8fafc', fontWeight: 700 }}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600 }}>Centre Name</label>
                  <input
                    type="text"
                    className="form-control"
                    value={centre.centreName || ''}
                    readOnly
                    disabled
                    style={{ background: '#f8fafc', fontWeight: 600 }}
                  />
                </div>
              </div>

              {/* Searchable Active Auditor Dropdown */}
              <div className="form-group" style={{ position: 'relative' }}>
                <label className="form-label" style={{ fontWeight: 600 }}>
                  Select Active Auditor <span style={{ color: '#dc2626' }}>*</span>
                </label>
                <div style={{ position: 'relative' }}>
                  <Search
                    size={14}
                    color="#94a3b8"
                    style={{ position: 'absolute', left: 10, top: 11, pointerEvents: 'none' }}
                  />
                  <input
                    type="text"
                    className="form-control"
                    style={{ paddingLeft: 32 }}
                    placeholder={loadingAuditors ? 'Loading active auditors...' : 'Search active auditor by name or email...'}
                    value={
                      selectedAuditor && !dropdownOpen
                        ? `${selectedAuditor.name} (${selectedAuditor.email})`
                        : auditorSearch
                    }
                    onFocus={() => {
                      setDropdownOpen(true);
                      if (selectedAuditor) setAuditorSearch('');
                    }}
                    onChange={(e) => {
                      setAuditorSearch(e.target.value);
                      setDropdownOpen(true);
                    }}
                    disabled={loadingAuditors}
                  />
                </div>

                {dropdownOpen && (
                  <div
                    style={{
                      position: 'absolute',
                      top: '100%',
                      left: 0,
                      right: 0,
                      zIndex: 20,
                      marginTop: 4,
                      maxHeight: 180,
                      overflowY: 'auto',
                      background: '#ffffff',
                      border: '1px solid #cbd5e1',
                      borderRadius: 8,
                      boxShadow: '0 10px 20px rgba(15, 23, 42, 0.12)',
                    }}
                  >
                    {loadingAuditors ? (
                      <div style={{ padding: 12, textAlign: 'center', fontSize: '0.82rem', color: '#64748b' }}>
                        <Loader2 size={14} className="animate-spin" style={{ display: 'inline', marginRight: 6 }} />
                        Loading auditors...
                      </div>
                    ) : filteredAuditors.length === 0 ? (
                      <div style={{ padding: 12, textAlign: 'center', fontSize: '0.82rem', color: '#64748b' }}>
                        No active auditors match your search.
                      </div>
                    ) : (
                      filteredAuditors.map((aud) => {
                        const isSelected = aud.id === selectedAuditorId;
                        return (
                          <button
                            key={aud.id}
                            type="button"
                            onClick={() => {
                              setSelectedAuditorId(aud.id);
                              setAuditorSearch('');
                              setDropdownOpen(false);
                            }}
                            style={{
                              width: '100%',
                              textAlign: 'left',
                              padding: '8px 12px',
                              border: 'none',
                              borderBottom: '1px solid #f1f5f9',
                              background: isSelected ? '#eff6ff' : '#ffffff',
                              cursor: 'pointer',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 2,
                            }}
                          >
                            <span style={{ fontWeight: 600, fontSize: '0.85rem', color: '#0f172a' }}>
                              {aud.name}
                            </span>
                            <span style={{ fontSize: '0.75rem', color: '#64748b' }}>
                              {aud.email}{aud.phoneNumber ? ` • ${aud.phoneNumber}` : ''}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
              </div>

              {/* Audit Type, Priority & Scheduled Audit Date */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600 }}>
                    Audit Type <span style={{ color: '#dc2626' }}>*</span>
                  </label>
                  <select
                    className="form-control"
                    value={auditType}
                    onChange={(e) => setAuditType(e.target.value)}
                    required
                  >
                    <option value="ONLINE">Online Audit</option>
                    <option value="PHYSICAL">Physical Audit</option>
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600 }}>Priority</label>
                  <select
                    className="form-control"
                    value={priority}
                    onChange={(e) => setPriority(e.target.value)}
                  >
                    {PRIORITY_OPTIONS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600 }}>Scheduled Date</label>
                  <input
                    type="date"
                    className="form-control"
                    value={auditDate}
                    onChange={(e) => setAuditDate(e.target.value)}
                  />
                </div>
              </div>

              {auditType === 'PHYSICAL' && (
                <div
                  style={{
                    padding: '8px 12px',
                    borderRadius: 6,
                    fontSize: '0.78rem',
                    background: priority === 'Critical' ? '#f0fdf4' : '#fffbeb',
                    border: `1px solid ${priority === 'Critical' ? '#bbf7d0' : '#fde68a'}`,
                    color: priority === 'Critical' ? '#166534' : '#92400e',
                  }}
                >
                  {priority === 'Critical'
                    ? 'Critical Priority Override: Physical Audit will be unlocked immediately without the 1000m geofence check.'
                    : 'Physical Audit Lock Active: Auditor must be within 1000 meters (1 km) of the centre GPS coordinates to unlock.'}
                </div>
              )}

              {/* Assignment Remarks */}
              <div className="form-group">
                <label className="form-label" style={{ fontWeight: 600 }}>Assignment Remarks</label>
                <textarea
                  className="form-control"
                  rows={2}
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="e.g. Verify UPS backup, LAN isolation, and CCTV coverage."
                />
              </div>

              {/* Notify Auditor Checkbox */}
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: '0.85rem',
                  color: '#334155',
                  cursor: 'pointer',
                  userSelect: 'none',
                }}
              >
                <input
                  type="checkbox"
                  checked={notifyAuditor}
                  onChange={(e) => setNotifyAuditor(e.target.checked)}
                />
                <span>Notify Auditor immediately upon assignment</span>
              </label>
            </div>

            <div
              className="modal-footer"
              style={{
                padding: '14px 20px',
                borderTop: '1px solid var(--border-color, #e2e8f0)',
                display: 'flex',
                justifyContent: 'flex-end',
                gap: 8,
              }}
            >
              <button type="button" className="btn btn-secondary" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={loadingAuditors}>
                Assign Auditor
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

export default AuditorModal;
