import { useCallback, useEffect, useState } from 'react';
import {
  History, Search, RefreshCw, Eye, Download, CheckCircle2,
  AlertTriangle, Clock, Building2, Loader2, AlertCircle, X
} from 'lucide-react';
import { apiClient } from '@/services/apiClient';
import { ENDPOINTS } from '@/services/endpoints';
import { KpiCard } from '@/components/common';
import CentreProfileModal from '@/features/centres/components/CentreProfileModal';
import { DocPreviewModal } from '@/features/centres/components/profile-dialogs/DocPreviewModal';
import { resolvePreviewResource } from '@/utils/documentPreview';

const MODULE_OPTIONS = [
  { value: 'All', label: 'All Modules' },
  { value: 'BASIC_INFO', label: 'Basic Info' },
  { value: 'PERSONNEL', label: 'Personnel' },
  { value: 'DOCUMENTS', label: 'Documents' },
  { value: 'BUILDING_INFRA', label: 'Building & Labs' },
  { value: 'POWER_NETWORK', label: 'Power & Network' },
  { value: 'BANK_DETAILS', label: 'Bank Details' },
];

const STATUS_OPTIONS = [
  'All',
  'Pending Centre Action',
  'Resubmitted',
  'Verified',
  'Further Rework',
];

function StatusPill({ status }) {
  const map = {
    'Pending Centre Action': { bg: '#fef3c7', color: '#92400e', label: 'Not Yet Reworked' },
    Resubmitted: { bg: '#dbeafe', color: '#1e40af', label: 'Resubmitted' },
    Verified: { bg: '#dcfce7', color: '#166534', label: 'Verified' },
    'Further Rework': { bg: '#fee2e2', color: '#991b1b', label: 'Further Rework' },
  };
  const cfg = map[status] || { bg: '#f1f5f9', color: '#475569', label: status };
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        padding: '3px 10px',
        borderRadius: 9999,
        fontSize: '0.75rem',
        fontWeight: 600,
        background: cfg.bg,
        color: cfg.color,
        whiteSpace: 'nowrap',
      }}
    >
      {cfg.label}
    </span>
  );
}

export default function CentreReworkHistoryPage() {
  const [items, setItems] = useState([]);
  const [summary, setSummary] = useState({ total: 0, awaitingCentre: 0, resubmitted: 0, verified: 0 });
  const [assignedCentres, setAssignedCentres] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Filters
  const [centreFilter, setCentreFilter] = useState('All');
  const [moduleFilter, setModuleFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [search, setSearch] = useState('');

  // Modals & Feedback
  const [previewDoc, setPreviewDoc] = useState(null);
  const [centreProfile, setCentreProfile] = useState(null);
  const [loadingCentre, setLoadingCentre] = useState(false);
  const [reworkModalItem, setReworkModalItem] = useState(null);
  const [reworkReasonInput, setReworkReasonInput] = useState('');
  const [submittingActionId, setSubmittingActionId] = useState(null);
  const [toast, setToast] = useState(null);

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  };

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiClient.get(ENDPOINTS.AUDITS.REWORK_HISTORY, {
        params: {
          centreId: centreFilter !== 'All' ? centreFilter : undefined,
          submoduleKey: moduleFilter !== 'All' ? moduleFilter : undefined,
          reworkStatus: statusFilter !== 'All' ? statusFilter : undefined,
          search: search.trim() || undefined,
        },
      });
      if (res?.success && res.data) {
        setItems(Array.isArray(res.data.items) ? res.data.items : []);
        setSummary(res.data.summary || { total: 0, awaitingCentre: 0, resubmitted: 0, verified: 0 });
        setAssignedCentres(Array.isArray(res.data.assignedCentres) ? res.data.assignedCentres : []);
      }
    } catch (err) {
      setError(err?.message || 'Failed to load centre rework history.');
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [centreFilter, moduleFilter, statusFilter, search]);

  useEffect(() => {
    const t = setTimeout(() => {
      loadHistory();
    }, 200);
    return () => clearTimeout(t);
  }, [loadHistory]);

  const handleOpenAttachment = (att, title) => {
    if (!att) return;
    setPreviewDoc({
      docId: att.kind === 'document' ? att.id : undefined,
      assetId: att.kind === 'media' ? att.id : undefined,
      fileUrl: att.fileUrl,
      fileName: att.fileName,
      mimeType: att.mimeType,
      title: `${title} (v${att.version || 1})`,
    });
  };

  const handleDownloadAttachment = async (att) => {
    if (!att) return;
    try {
      let rawUrl = att.fileUrl;
      if (att.kind === 'document') {
        const res = await apiClient.get(ENDPOINTS.CENTRE_PORTAL.DOC_DOWNLOAD(att.id));
        if (res?.success && res.data?.fileUrl) rawUrl = res.data.fileUrl;
      } else if (att.kind === 'media') {
        const res = await apiClient.get(ENDPOINTS.CENTRE_PORTAL.MEDIA_DOWNLOAD(att.id));
        if (res?.success && res.data?.downloadUrl) rawUrl = res.data.downloadUrl;
      }
      const out = await resolvePreviewResource({
        fileUrl: rawUrl,
        fileName: att.fileName,
        mimeType: att.mimeType,
      });
      if (!out?.url) throw new Error('File source unavailable');
      const a = document.createElement('a');
      a.href = out.url;
      a.download = att.fileName || 'attachment';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      if (out.isBlob) setTimeout(() => URL.revokeObjectURL(out.url), 1000);
    } catch (err) {
      showToast(err?.message || 'Failed to download attachment.', 'error');
    }
  };

  const handleOpenCentreAudit = async (centreId) => {
    if (!centreId) return;
    setLoadingCentre(true);
    try {
      const res = await apiClient.get(ENDPOINTS.ADMIN.CENTRE_PROFILE(centreId));
      if (res?.success && res.data) {
        setCentreProfile(res.data);
      } else {
        showToast('Unable to load centre details.', 'error');
      }
    } catch (err) {
      showToast(err?.message || 'Failed to open centre audit view.', 'error');
    } finally {
      setLoadingCentre(false);
    }
  };

  const handleMarkChecked = async (item) => {
    setSubmittingActionId(item.id);
    try {
      const res = await apiClient.post(ENDPOINTS.AUDITS.REVIEW_REWORK(item.centreId), {
        submoduleKey: item.submoduleKey,
        sectionKey: item.fieldKey === item.submoduleKey ? '' : item.fieldKey,
        action: 'MARK_CHECKED',
      });
      if (res?.success) {
        showToast(`Marked ${item.moduleLabel} rework as checked.`);
        loadHistory();
      }
    } catch (err) {
      showToast(err?.message || 'Failed to mark rework as checked.', 'error');
    } finally {
      setSubmittingActionId(null);
    }
  };

  const handleRaiseFurtherRework = async (e) => {
    e.preventDefault();
    if (!reworkModalItem || !reworkReasonInput.trim()) {
      showToast('Please enter a rework reason.', 'error');
      return;
    }
    setSubmittingActionId(reworkModalItem.id);
    try {
      const res = await apiClient.post(ENDPOINTS.AUDITS.REVIEW_REWORK(reworkModalItem.centreId), {
        submoduleKey: reworkModalItem.submoduleKey,
        sectionKey: reworkModalItem.fieldKey === reworkModalItem.submoduleKey ? '' : reworkModalItem.fieldKey,
        action: 'RAISE_REWORK',
        reworkReason: reworkReasonInput.trim(),
      });
      if (res?.success) {
        showToast('Further rework request sent to centre.');
        setReworkModalItem(null);
        setReworkReasonInput('');
        loadHistory();
      }
    } catch (err) {
      showToast(err?.message || 'Failed to raise rework.', 'error');
    } finally {
      setSubmittingActionId(null);
    }
  };

  const renderValueCell = (val, label) => {
    if (!val) {
      return <span style={{ color: '#94a3b8', fontStyle: 'italic', fontSize: '0.8rem' }}>Not yet updated</span>;
    }
    if (typeof val === 'object' && val.fileName) {
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ fontSize: '0.8rem', fontWeight: 600, color: '#0f172a', wordBreak: 'break-word' }}>
            {val.fileName}{' '}
            <span style={{ fontSize: '0.7rem', color: '#1e40af', background: '#eff6ff', padding: '1px 5px', borderRadius: 4 }}>
              v{val.version || 1}
            </span>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-xs btn-secondary"
              onClick={() => handleOpenAttachment(val, label)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
            >
              <Eye size={11} /> View
            </button>
            <button
              type="button"
              className="btn btn-xs btn-secondary"
              onClick={() => handleDownloadAttachment(val)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
            >
              <Download size={11} /> Download
            </button>
          </div>
        </div>
      );
    }
    return <div style={{ fontSize: '0.8125rem', color: '#334155', wordBreak: 'break-word' }}>{String(val)}</div>;
  };

  return (
    <div>
      <div className="page-header" style={{ marginBottom: 20 }}>
        <div className="page-header__top">
          <div>
            <h1 className="page-header__title">Centre Rework History</h1>
            <p className="page-header__subtitle">
              Track requested clarifications, compare before vs. after field/document versions, and verify centre resubmissions.
            </p>
          </div>
          <div className="page-header__actions">
            <button className="btn btn-secondary btn-sm" onClick={loadHistory} disabled={loading}>
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> Refresh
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
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: '0.875rem',
            fontWeight: 600,
          }}
        >
          {toast.type === 'error' ? <AlertCircle size={16} /> : <CheckCircle2 size={16} />}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Top Summary Cards */}
      <div className="kpi-grid" style={{ marginBottom: 20 }}>
        <KpiCard
          label="Total Rework Items"
          value={loading ? '...' : summary.total}
          sub="Across assigned centres"
          icon="History"
          iconBg="#eff6ff"
          iconColor="#1e40af"
        />
        <KpiCard
          label="Awaiting Centre Rework"
          value={loading ? '...' : summary.awaitingCentre}
          sub="Pending centre action"
          icon="Clock"
          iconBg="#fef3c7"
          iconColor="#b45309"
        />
        <KpiCard
          label="Resubmitted (Needs Review)"
          value={loading ? '...' : summary.resubmitted}
          sub="Ready for auditor check"
          icon="AlertTriangle"
          iconBg="#dbeafe"
          iconColor="#1d4ed8"
        />
        <KpiCard
          label="Verified / Closed"
          value={loading ? '...' : summary.verified}
          sub="Checked & resolved"
          icon="CheckCircle2"
          iconBg="#f0fdf4"
          iconColor="#16a34a"
        />
      </div>

      {error && (
        <div
          style={{
            background: '#fef2f2',
            border: '1px solid #fecaca',
            borderRadius: 8,
            padding: '12px 16px',
            marginBottom: 16,
            color: '#991b1b',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      {/* Search & Filters + Rework Table */}
      <div className="card" style={{ overflow: 'hidden' }}>
        <div style={{ padding: '16px 20px', borderBottom: '1px solid #e2e8f0', display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
          <div style={{ flex: '1 1 220px', position: 'relative' }}>
            <Search size={14} style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
            <input
              type="text"
              className="form-control"
              style={{ paddingLeft: 34, height: 36 }}
              placeholder="Search centre, field, or rework remark..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <select
            className="form-control"
            style={{ width: 200, height: 36 }}
            value={centreFilter}
            onChange={(e) => setCentreFilter(e.target.value)}
          >
            <option value="All">All Assigned Centres</option>
            {assignedCentres.map((c) => (
              <option key={c.id} value={c.id}>
                {c.centreCode} — {c.centreName}
              </option>
            ))}
          </select>

          <select
            className="form-control"
            style={{ width: 160, height: 36 }}
            value={moduleFilter}
            onChange={(e) => setModuleFilter(e.target.value)}
          >
            {MODULE_OPTIONS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>

          <select
            className="form-control"
            style={{ width: 185, height: 36 }}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            {STATUS_OPTIONS.map((s) => (
              <option key={s} value={s}>
                {s === 'All' ? 'All Rework Statuses' : s}
              </option>
            ))}
          </select>
        </div>

        <div className="table-responsive">
          <table className="table" style={{ marginBottom: 0 }}>
            <thead>
              <tr>
                <th>Centre</th>
                <th>Module &amp; Field / Document</th>
                <th>Before (Original Value / Old File)</th>
                <th>After (Centre Updated / New File)</th>
                <th>Rework Remark &amp; Raised Date</th>
                <th>Status</th>
                <th style={{ textAlign: 'right', minWidth: 210 }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: '40px 0', color: '#64748b' }}>
                    <Loader2 className="animate-spin" size={24} style={{ margin: '0 auto 8px', display: 'block' }} />
                    Loading rework history...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: '48px 0', color: '#64748b' }}>
                    <History size={34} style={{ margin: '0 auto 10px', opacity: 0.4, display: 'block' }} />
                    <div style={{ fontWeight: 600, fontSize: '0.95rem', color: '#334155' }}>No Rework Items Found</div>
                    <div style={{ fontSize: '0.82rem', marginTop: 4 }}>
                      Rework requests and document replacements for your assigned centres will appear here.
                    </div>
                  </td>
                </tr>
              ) : (
                items.map((item) => (
                  <tr key={item.id}>
                    <td style={{ verticalAlign: 'top' }}>
                      <div style={{ fontFamily: 'monospace', fontWeight: 700, fontSize: '0.78rem', color: '#1e40af' }}>
                        {item.centreCode}
                      </div>
                      <div style={{ fontWeight: 600, fontSize: '0.85rem', color: '#0f172a' }}>{item.centreName}</div>
                    </td>
                    <td style={{ verticalAlign: 'top' }}>
                      <span className="badge badge-subtle" style={{ marginBottom: 4, display: 'inline-block' }}>
                        {item.moduleLabel}
                      </span>
                      <div style={{ fontWeight: 600, fontSize: '0.84rem', color: '#0f172a' }}>{item.fieldLabel}</div>
                    </td>
                    <td style={{ verticalAlign: 'top', maxWidth: 220 }}>
                      {renderValueCell(item.originalValue, `${item.fieldLabel} — Original`)}
                    </td>
                    <td style={{ verticalAlign: 'top', maxWidth: 220 }}>
                      {renderValueCell(item.updatedValue, `${item.fieldLabel} — Updated`)}
                      {item.resubmittedAt && (
                        <div style={{ fontSize: '0.72rem', color: '#1e40af', marginTop: 4 }}>
                          Resubmitted: {new Date(item.resubmittedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                        </div>
                      )}
                    </td>
                    <td style={{ verticalAlign: 'top', maxWidth: 240 }}>
                      <div style={{ fontSize: '0.82rem', color: '#991b1b', fontWeight: 500 }}>{item.reworkRemark}</div>
                      <div style={{ fontSize: '0.74rem', color: '#64748b', marginTop: 4 }}>
                        By <strong>{item.raisedByAuditorName}</strong> •{' '}
                        {new Date(item.raisedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                      </div>
                    </td>
                    <td style={{ verticalAlign: 'top' }}>
                      <StatusPill status={item.reworkStatus} />
                      {item.verifiedAt && (
                        <div style={{ fontSize: '0.72rem', color: '#166534', marginTop: 4 }}>
                          {new Date(item.verifiedAt).toLocaleDateString('en-IN')}
                        </div>
                      )}
                    </td>
                    <td style={{ verticalAlign: 'top', textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                        <button
                          type="button"
                          className="btn btn-xs btn-secondary"
                          onClick={() => handleOpenCentreAudit(item.centreId)}
                          disabled={loadingCentre}
                          title="Open Centre Audit"
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                        >
                          <Building2 size={12} /> Open Centre Audit
                        </button>
                        {item.reworkStatus !== 'Verified' && (
                          <button
                            type="button"
                            className="btn btn-xs btn-primary"
                            onClick={() => handleMarkChecked(item)}
                            disabled={submittingActionId === item.id}
                            style={{ background: '#16a34a', borderColor: '#16a34a', color: '#fff', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                          >
                            <CheckCircle2 size={12} /> Mark Checked
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-xs btn-secondary"
                          onClick={() => {
                            setReworkModalItem(item);
                            setReworkReasonInput('');
                          }}
                          style={{ color: '#dc2626', borderColor: '#fca5a5', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                        >
                          <AlertTriangle size={12} /> Raise Rework
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Further Rework Modal */}
      {reworkModalItem && (
        <div className="modal-backdrop" style={{ zIndex: 1250 }} onClick={() => setReworkModalItem(null)}>
          <div className="modal" style={{ maxWidth: 460, background: '#ffffff' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title" style={{ color: '#dc2626' }}>Raise Further Rework</h3>
              <button type="button" className="btn-ghost" onClick={() => setReworkModalItem(null)}><X size={16} /></button>
            </div>
            <form onSubmit={handleRaiseFurtherRework}>
              <div className="modal-body">
                <p style={{ fontSize: '0.84rem', color: '#475569', marginTop: 0 }}>
                  Centre: <strong>{reworkModalItem.centreName}</strong> ({reworkModalItem.moduleLabel} — {reworkModalItem.fieldLabel})
                </p>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600 }}>Rework Reason *</label>
                  <textarea
                    className="form-control"
                    rows={3}
                    value={reworkReasonInput}
                    onChange={(e) => setReworkReasonInput(e.target.value)}
                    placeholder="Specify what still needs correction..."
                    required
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setReworkModalItem(null)}>Cancel</button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={submittingActionId === reworkModalItem.id}
                  style={{ background: '#dc2626', borderColor: '#dc2626', color: '#fff' }}
                >
                  {submittingActionId === reworkModalItem.id ? 'Submitting...' : 'Submit Rework Request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Centre Profile Read-Only View */}
      {centreProfile && (
        <CentreProfileModal
          centre={centreProfile}
          initialEditMode={false}
          currentUserRole="AUDITOR"
          onClose={() => setCentreProfile(null)}
          onRefresh={() => {
            loadHistory();
            handleOpenCentreAudit(centreProfile.id);
          }}
        />
      )}

      {/* Attachment Preview + Download Modal */}
      <DocPreviewModal previewUrl={previewDoc} onClose={() => setPreviewDoc(null)} />
    </div>
  );
}
