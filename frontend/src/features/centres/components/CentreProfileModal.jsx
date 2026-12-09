import { useState, useMemo, lazy, Suspense } from 'react';
import {
  X, CheckCircle, AlertTriangle, FileText, Building2,
  Zap, Lock, CreditCard, History, UserCheck, Check,
  AlertCircle, Edit
} from 'lucide-react';
import { StatusBadge } from '@/components/common';
import { SkeletonRows } from '@/components/feedback/SkeletonRows';
import { apiClient } from '@/services/apiClient';
import { ENDPOINTS } from '@/services/endpoints';
import { BasicTab } from './profile-tabs/BasicTab';

const PersonnelTab = lazy(() => import('./profile-tabs/PersonnelTab').then((m) => ({ default: m.PersonnelTab || m.default })));
const DocsTab = lazy(() => import('./profile-tabs/DocsTab').then((m) => ({ default: m.DocsTab || m.default })));
const BuildingTab = lazy(() => import('./profile-tabs/BuildingTab').then((m) => ({ default: m.BuildingTab || m.default })));
const PowerTab = lazy(() => import('./profile-tabs/PowerTab').then((m) => ({ default: m.PowerTab || m.default })));
const SafetyTab = lazy(() => import('./profile-tabs/SafetyTab').then((m) => ({ default: m.SafetyTab || m.default })));
const BankTab = lazy(() => import('./profile-tabs/BankTab').then((m) => ({ default: m.BankTab || m.default })));
const HistoryTab = lazy(() => import('./profile-tabs/HistoryTab').then((m) => ({ default: m.HistoryTab || m.default })));

const ApproveModal = lazy(() => import('./profile-dialogs/ApproveModal').then((m) => ({ default: m.ApproveModal || m.default })));
const RejectModal = lazy(() => import('./profile-dialogs/RejectModal').then((m) => ({ default: m.RejectModal || m.default })));
const AuditorModal = lazy(() => import('./profile-dialogs/AuditorModal').then((m) => ({ default: m.AuditorModal || m.default })));
const DocActionModal = lazy(() => import('./profile-dialogs/DocActionModal').then((m) => ({ default: m.DocActionModal || m.default })));
const BankActionModal = lazy(() => import('./profile-dialogs/BankActionModal').then((m) => ({ default: m.BankActionModal || m.default })));
const DocPreviewModal = lazy(() => import('./profile-dialogs/DocPreviewModal').then((m) => ({ default: m.DocPreviewModal || m.default })));

export default function CentreProfileModal({
  centre,
  onClose,
  onRefresh,
  currentUserRole = 'ADMIN',
  initialEditMode = false,
}) {
  const roleUpper = (currentUserRole || 'ADMIN').toUpperCase();
  const isPrivileged = roleUpper === 'ADMIN' || roleUpper === 'OPERATIONS' || currentUserRole === 'admin' || currentUserRole === 'operations_executive';
  const isAdmin = roleUpper === 'ADMIN' || currentUserRole === 'admin';
  const isPm = roleUpper === 'PM' || currentUserRole === 'pm' || currentUserRole === 'project_manager';
  const canAssignAuditor = isPrivileged || isPm;

  const [activeTab, setActiveTab] = useState('basic'); // basic | personnel | docs | building | power | safety | bank | history
  const [isEditing, setIsEditing] = useState(initialEditMode);
  const [savingEdit, setSavingEdit] = useState(false);
  const [showFullAccount, setShowFullAccount] = useState(false);
  const [loadingAction, setLoadingAction] = useState(false);
  const [toast, setToast] = useState(null);

  // Edit form state
  const [editForm, setEditForm] = useState({
    centreName: centre?.centreName || '',
    centreCategory: centre?.centreCategory || 'College',
    centreAddress: centre?.centreAddress || '',
    stateName: centre?.stateName || '',
    cityName: centre?.cityName || '',
    pincode: centre?.pincode || '',
    organizationType: centre?.organizationType || 'Trust',
  });

  // Modals for admin actions
  const [showApproveModal, setShowApproveModal] = useState(false);
  const [approveRemarks, setApproveRemarks] = useState('');

  const [showRejectModal, setShowRejectModal] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  const [showAuditorModal, setShowAuditorModal] = useState(false);
  const [showPmReviewModal, setShowPmReviewModal] = useState(false);
  const [pmReviewRemarks, setPmReviewRemarks] = useState('');

  const [showDocActionModal, setShowDocActionModal] = useState(null); // { doc, action: 'verify' | 'reject' }
  const [docRemarks, setDocRemarks] = useState('');
  const [docRejectionReason, setDocRejectionReason] = useState('');

  const [showBankActionModal, setShowBankActionModal] = useState(null); // 'verify' | 'reject'
  const [bankRemarks, setBankRemarks] = useState('');
  const [bankRejectionReason, setBankRejectionReason] = useState('');

  const [previewDocUrl, setPreviewDocUrl] = useState(null);

  const showNotification = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
  };

  if (!centre) return null;

  const inf = centre.infrastructure || {};
  const bank = centre.bankAccount || {};
  const contacts = centre.contacts || [];
  const docs = centre.documents || [];
  const buildings = centre.buildings || [];
  const mediaAssets = centre.mediaAssets || [];
  const capacity = centre.capacity || {};
  const history = centre.activityHistory || [];

  // Categorize personnel contacts (supporting all CS / TCA / Superintendent variants)
  const { owner, cs, it, electrician } = useMemo(() => {
    const normRole = (pt) => String(pt || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    return {
      owner: contacts.find((c) => normRole(c.personType) === 'OWNER') || {},
      cs:
        contacts.find((c) =>
          [
            'CENTRECS',
            'TCA',
            'TCACS',
            'CS',
            'CSTCA',
            'CENTREHEADVENUECS',
            'CENTRESUPERINTENDENT',
            'SUPERINTENDENT',
          ].includes(normRole(c.personType))
        ) || {},
      it:
        contacts.find((c) => ['ITPERSON', 'ITLEAD', 'ITADMIN'].includes(normRole(c.personType))) || {},
      electrician: contacts.find((c) => normRole(c.personType) === 'ELECTRICIAN') || {},
    };
  }, [contacts]);

  const latestOnlineAudit = (centre.audits || []).find(
    (a) => a.auditType === 'ONLINE' && (a.status === 'ONLINE_VERIFICATION_COMPLETE' || centre.centreStatus === 'Online Verification Complete')
  );

  const handlePmReviewDecision = async (decision) => {
    if (!latestOnlineAudit) return;
    if (decision === 'REQUEST_RE_AUDIT' && !pmReviewRemarks.trim()) {
      showNotification('Remarks are mandatory when requesting re-audit.', 'error');
      return;
    }
    try {
      setLoadingAction(true);
      await apiClient.post(ENDPOINTS.AUDITS.PM_REVIEW(latestOnlineAudit.id), {
        decision,
        remarks: pmReviewRemarks.trim() || undefined,
      });
      showNotification(
        decision === 'APPROVE_FOR_PHYSICAL'
          ? 'Online verification approved! You can now assign Physical Audit.'
          : 'Re-audit requested from auditor.'
      );
      setShowPmReviewModal(false);
      setPmReviewRemarks('');
      onRefresh?.();
    } catch (err) {
      showNotification(err?.message || 'Failed to submit PM review.', 'error');
    } finally {
      setLoadingAction(false);
    }
  };

  // Handlers for Admin Operations
  const handleApprove = async () => {
    try {
      setLoadingAction(true);
      await apiClient.post(ENDPOINTS.ADMIN.CENTRE_APPROVE(centre.id), { remarks: approveRemarks });
      showNotification('Centre Application Approved successfully!');
      setShowApproveModal(false);
      onRefresh?.();
    } catch (err) {
      showNotification(err.message || 'Failed to approve application', 'error');
    } finally {
      setLoadingAction(false);
    }
  };

  const handleReject = async () => {
    if (!rejectReason.trim()) {
      showNotification('Rejection reason is mandatory.', 'error');
      return;
    }
    try {
      setLoadingAction(true);
      await apiClient.post(ENDPOINTS.ADMIN.CENTRE_REJECT(centre.id), { reason: rejectReason.trim() });
      showNotification('Centre Application has been rejected.', 'success');
      setShowRejectModal(false);
      onRefresh?.();
    } catch (err) {
      showNotification(err.message || 'Failed to reject application', 'error');
    } finally {
      setLoadingAction(false);
    }
  };

  const handleDocAction = async () => {
    if (!showDocActionModal) return;
    const { doc, action } = showDocActionModal;
    if (action === 'reject' && !docRejectionReason.trim()) {
      showNotification('Rejection reason is mandatory when rejecting a document.', 'error');
      return;
    }

    try {
      setLoadingAction(true);
      await apiClient.post(ENDPOINTS.ADMIN.CENTRE_VERIFY_DOC(centre.id), {
        documentId: doc.id,
        status: action === 'verify' ? 'Verified' : 'Rejected',
        remarks: docRemarks.trim() || undefined,
        rejectionReason: action === 'reject' ? docRejectionReason.trim() : undefined,
      });
      showNotification(`Document ${action === 'verify' ? 'verified' : 'rejected'} successfully!`);
      setShowDocActionModal(null);
      onRefresh?.();
    } catch (err) {
      showNotification(err.message || 'Failed to update document status', 'error');
    } finally {
      setLoadingAction(false);
    }
  };

  const handleBankAction = async () => {
    if (!showBankActionModal) return;
    const isReject = (typeof showBankActionModal === 'object' && showBankActionModal.action === 'reject') || showBankActionModal === 'reject';
    if (isReject && !bankRejectionReason.trim()) {
      showNotification('Rejection reason is mandatory when rejecting bank details.', 'error');
      return;
    }

    try {
      setLoadingAction(true);
      await apiClient.post(ENDPOINTS.ADMIN.CENTRE_VERIFY_BANK(centre.id), {
        status: !isReject ? 'Verified' : 'Rejected',
        remarks: bankRemarks.trim() || undefined,
        rejectionReason: isReject ? bankRejectionReason.trim() : undefined,
      });
      showNotification(`Bank details ${!isReject ? 'approved & verified' : 'rejected'} successfully!`);
      setShowBankActionModal(null);
      onRefresh?.();
    } catch (err) {
      showNotification(err.message || 'Failed to update bank status', 'error');
    } finally {
      setLoadingAction(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!editForm.centreName.trim()) {
      showNotification('Centre Name is required.', 'error');
      return;
    }
    try {
      setSavingEdit(true);
      await apiClient.put(ENDPOINTS.ADMIN.CENTRE_DETAIL(centre.id), {
        centreName: editForm.centreName.trim(),
        centreCategory: editForm.centreCategory,
        centreAddress: editForm.centreAddress.trim(),
        stateName: editForm.stateName.trim(),
        cityName: editForm.cityName.trim(),
        pincode: editForm.pincode.trim(),
        organizationType: editForm.organizationType,
      });
      showNotification('Centre details updated successfully!');
      setIsEditing(false);
      onRefresh?.();
    } catch (err) {
      showNotification(err.message || 'Failed to update centre details', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const tabs = [
    { id: 'basic', label: 'Basic Info', icon: Building2 },
    { id: 'personnel', label: 'Key Personnel', icon: UserCheck },
    { id: 'docs', label: `Documents (${docs.length})`, icon: FileText },
    { id: 'building', label: 'Building & Labs', icon: Building2 },
    { id: 'power', label: 'Power & Network', icon: Zap },
    { id: 'safety', label: 'Safety & Perimeter', icon: Lock },
    { id: 'bank', label: 'Bank & Commercials', icon: CreditCard },
    { id: 'history', label: 'Audit Trail', icon: History },
  ];

  return (
    <div className="modal-backdrop" style={{ zIndex: 1100 }} onClick={onClose}>
      <div
        className="modal modal-xl"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 1100,
          maxHeight: '92vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          padding: 0,
          background: '#ffffff',
        }}
      >
        {/* Modal Header */}
        <div
          style={{
            padding: '20px 24px',
            borderBottom: '1px solid var(--border-color, #e2e8f0)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'var(--color-bg-subtle, #f8fafc)',
            gap: 16,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
            {canAssignAuditor && (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => setShowAuditorModal(true)}
                style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}
                title="Assign Verification Auditor"
              >
                <UserCheck size={14} /> Assign Auditor
              </button>
            )}
            {canAssignAuditor && latestOnlineAudit && (
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={() => setShowPmReviewModal(true)}
                style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0, borderColor: '#93c5fd', color: '#1e40af' }}
              >
                <CheckCircle size={14} /> PM Reviews Auditor&apos;s Work
              </button>
            )}
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: 8,
                background: '#1e40af',
                color: '#fff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 700,
                fontSize: '1.1rem',
                flexShrink: 0,
              }}
            >
              {centre.centreName?.charAt(0) || 'C'}
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 800, color: 'var(--text-primary, #0f172a)' }}>
                  {centre.centreName}
                </h3>
                <span
                  style={{
                    fontFamily: 'monospace',
                    fontSize: '0.8125rem',
                    fontWeight: 700,
                    background: '#e0e7ff',
                    color: '#3730a3',
                    padding: '2px 8px',
                    borderRadius: 4,
                  }}
                >
                  {centre.centreCode || centre.id}
                </span>
                <StatusBadge status={centre.centreStatus} />
              </div>
              <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted, #64748b)', marginTop: 3 }}>
                {centre.cityName ? `${centre.cityName}, ${centre.stateName || ''}` : 'Location unassigned'} • Declared Capacity: <strong>{capacity.examNodes || centre.totalNodes || 0} nodes</strong>
                {centre.updatedAt && (
                  <>
                    {' '}• Last Updated:{' '}
                    <strong>
                      {new Date(centre.updatedAt).toLocaleString('en-IN', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </strong>
                  </>
                )}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {/* Quick Admin Actions */}
            {isPrivileged && (
              <button
                className="btn btn-sm btn-secondary"
                onClick={() => {
                  if (!isEditing) setActiveTab('basic');
                  setIsEditing(!isEditing);
                }}
                style={{ display: 'flex', alignItems: 'center', gap: 6, color: isEditing ? '#dc2626' : '#2563eb' }}
                title="Edit Centre Details"
              >
                {isEditing ? <X size={14} /> : <Edit size={14} />} {isEditing ? 'Cancel Edit' : 'Edit Details'}
              </button>
            )}

            {isAdmin && centre.centreStatus !== 'Ready to Book' && centre.centreStatus !== 'Approved' && (
              <button
                className="btn btn-sm btn-primary"
                onClick={() => setShowApproveModal(true)}
                style={{ background: '#16a34a', borderColor: '#16a34a', color: '#fff', display: 'flex', alignItems: 'center', gap: 6 }}
              >
                <Check size={14} /> Approve Application
              </button>
            )}

            {isAdmin && centre.centreStatus !== 'Rejected' && (
              <button
                className="btn btn-sm btn-secondary"
                onClick={() => setShowRejectModal(true)}
                style={{ borderColor: '#fca5a5', color: '#dc2626', display: 'flex', alignItems: 'center', gap: 6 }}
              >
                <AlertTriangle size={14} /> Reject
              </button>
            )}

            <button
              className="btn-ghost"
              onClick={onClose}
              style={{ padding: 6, borderRadius: 6, color: '#64748b', cursor: 'pointer' }}
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Toast Alert */}
        {toast && (
          <div
            style={{
              padding: '10px 24px',
              background: toast.type === 'error' ? '#fef2f2' : '#f0fdf4',
              color: toast.type === 'error' ? '#991b1b' : '#166534',
              fontSize: '0.875rem',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              borderBottom: `1px solid ${toast.type === 'error' ? '#fecaca' : '#bbf7d0'}`,
            }}
          >
            {toast.type === 'error' ? <AlertCircle size={16} /> : <CheckCircle size={16} />}
            {toast.message}
          </div>
        )}

        {/* Tab Navigation */}
        <div
          style={{
            display: 'flex',
            flexShrink: 0,
            minWidth: 0,
            maxWidth: '100%',
            borderBottom: '1px solid var(--border-color, #e2e8f0)',
            background: '#ffffff',
            padding: '0 24px',
            overflowX: 'auto',
            overflowY: 'hidden',
            gap: 6,
          }}
        >
          {tabs.map((t) => {
            const Icon = t.icon;
            const isSelected = activeTab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setActiveTab(t.id)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '14px 16px',
                  border: 'none',
                  background: 'none',
                  fontSize: '0.875rem',
                  fontWeight: isSelected ? 600 : 500,
                  color: isSelected ? '#1e40af' : '#64748b',
                  borderBottom: isSelected ? '2px solid #1e40af' : '2px solid transparent',
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  transition: 'all 0.15s ease',
                }}
              >
                <Icon size={16} />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Tab Contents */}
        <div
          style={{
            flex: 1,
            minHeight: 0,
            minWidth: 0,
            maxWidth: '100%',
            overflowY: 'auto',
            overflowX: 'hidden',
            padding: '24px',
            background: '#ffffff',
          }}
        >
          {activeTab === 'basic' && (
            <BasicTab
              centre={centre}
              capacity={capacity}
              inf={inf}
              isEditing={isEditing}
              setIsEditing={setIsEditing}
              editForm={editForm}
              setEditForm={setEditForm}
              handleSaveEdit={handleSaveEdit}
              savingEdit={savingEdit}
            />
          )}

          {activeTab === 'personnel' && (
            <Suspense fallback={<SkeletonRows rows={4} cols={3} />}>
              <PersonnelTab
                owner={owner}
                cs={cs}
                it={it}
                electrician={electrician}
                setPreviewDocUrl={setPreviewDocUrl}
              />
            </Suspense>
          )}

          {activeTab === 'docs' && (
            <Suspense fallback={<SkeletonRows rows={4} cols={3} />}>
              <DocsTab
                docs={docs}
                canVerify={isPrivileged}
                setPreviewDocUrl={setPreviewDocUrl}
                setShowDocActionModal={setShowDocActionModal}
                setDocRemarks={setDocRemarks}
                setDocRejectionReason={setDocRejectionReason}
              />
            </Suspense>
          )}

          {activeTab === 'building' && (
            <Suspense fallback={<SkeletonRows rows={4} cols={3} />}>
              <BuildingTab
                inf={inf}
                buildings={buildings}
                mediaAssets={mediaAssets}
                setPreviewDocUrl={setPreviewDocUrl}
              />
            </Suspense>
          )}

          {activeTab === 'power' && (
            <Suspense fallback={<SkeletonRows rows={4} cols={3} />}>
              <PowerTab
                inf={inf}
                capacity={capacity}
                docs={docs}
                mediaAssets={mediaAssets}
                setPreviewDocUrl={setPreviewDocUrl}
              />
            </Suspense>
          )}

          {activeTab === 'safety' && (
            <Suspense fallback={<SkeletonRows rows={4} cols={3} />}>
              <SafetyTab
                inf={inf}
                docs={docs}
                mediaAssets={mediaAssets}
                setPreviewDocUrl={setPreviewDocUrl}
              />
            </Suspense>
          )}

          {activeTab === 'bank' && (
            <Suspense fallback={<SkeletonRows rows={4} cols={3} />}>
              <BankTab
                bank={bank}
                canVerify={isPrivileged}
                showFullAccount={showFullAccount}
                setShowFullAccount={setShowFullAccount}
                setPreviewDocUrl={setPreviewDocUrl}
                setShowBankActionModal={setShowBankActionModal}
                setBankRemarks={setBankRemarks}
                setBankRejectionReason={setBankRejectionReason}
              />
            </Suspense>
          )}

          {activeTab === 'history' && (
            <Suspense fallback={<SkeletonRows rows={4} cols={3} />}>
              <HistoryTab history={history} />
            </Suspense>
          )}
        </div>

        {/* Modal Footer */}
        <div
          style={{
            padding: '14px 24px',
            borderTop: '1px solid var(--border-color, #e2e8f0)',
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 12,
            background: 'var(--color-bg-subtle, #f8fafc)',
          }}
        >
          <button className="btn btn-secondary" onClick={onClose}>
            Close Profile
          </button>
        </div>
      </div>

      {/* ── Dialog Modals for Admin Actions ── */}
      {showApproveModal && (
        <Suspense fallback={null}>
          <ApproveModal
            isOpen={showApproveModal}
            onClose={() => setShowApproveModal(false)}
            centreName={centre.centreName}
            remarks={approveRemarks}
            setRemarks={setApproveRemarks}
            onConfirm={handleApprove}
            loading={loadingAction}
          />
        </Suspense>
      )}

      {showRejectModal && (
        <Suspense fallback={null}>
          <RejectModal
            isOpen={showRejectModal}
            onClose={() => setShowRejectModal(false)}
            reason={rejectReason}
            setReason={setRejectReason}
            onConfirm={handleReject}
            loading={loadingAction}
          />
        </Suspense>
      )}

      {showAuditorModal && (
        <Suspense fallback={null}>
          <AuditorModal
            isOpen={showAuditorModal}
            onClose={() => setShowAuditorModal(false)}
            centre={centre}
            currentUserRole={currentUserRole}
            onSuccess={(_data, auditor) => {
              showNotification(`Verification Auditor ${auditor?.name || ''} assigned successfully!`);
              onRefresh?.();
            }}
          />
        </Suspense>
      )}

      {showDocActionModal && (
        <Suspense fallback={null}>
          <DocActionModal
            modalState={showDocActionModal}
            onClose={() => setShowDocActionModal(null)}
            remarks={docRemarks}
            setRemarks={setDocRemarks}
            rejectionReason={docRejectionReason}
            setRejectionReason={setDocRejectionReason}
            onConfirm={handleDocAction}
            loading={loadingAction}
          />
        </Suspense>
      )}

      {showBankActionModal && (
        <Suspense fallback={null}>
          <BankActionModal
            modalState={showBankActionModal}
            onClose={() => setShowBankActionModal(null)}
            remarks={bankRemarks}
            setRemarks={setBankRemarks}
            rejectionReason={bankRejectionReason}
            setRejectionReason={setBankRejectionReason}
            onConfirm={handleBankAction}
            loading={loadingAction}
          />
        </Suspense>
      )}

      {previewDocUrl && (
        <Suspense fallback={null}>
          <DocPreviewModal
            previewUrl={previewDocUrl}
            onClose={() => setPreviewDocUrl(null)}
          />
        </Suspense>
      )}

      {showPmReviewModal && latestOnlineAudit && (
        <div className="modal-backdrop" style={{ zIndex: 1250 }} onClick={() => setShowPmReviewModal(false)}>
          <div className="modal" style={{ maxWidth: 480, background: '#ffffff' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title">PM Reviews Auditor&apos;s Work</h3>
              <button type="button" className="btn-ghost" onClick={() => setShowPmReviewModal(false)}><X size={16} /></button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ fontSize: '0.84rem', color: '#334155', background: '#f8fafc', padding: 12, borderRadius: 8, border: '1px solid #e2e8f0' }}>
                <div><strong>Assignment:</strong> {latestOnlineAudit.assignmentCode} ({latestOnlineAudit.auditType})</div>
                <div><strong>Auditor:</strong> {latestOnlineAudit.auditor?.name || 'Assigned Auditor'}</div>
                <div><strong>Status:</strong> {latestOnlineAudit.status}</div>
                {latestOnlineAudit.findingsSummary && (
                  <div style={{ marginTop: 4 }}><strong>Summary:</strong> {latestOnlineAudit.findingsSummary}</div>
                )}
              </div>
              <div className="form-group">
                <label className="form-label" style={{ fontWeight: 600 }}>PM Review Remarks</label>
                <textarea
                  className="form-control"
                  rows={3}
                  value={pmReviewRemarks}
                  onChange={(e) => setPmReviewRemarks(e.target.value)}
                  placeholder="Enter approval notes or re-audit instructions..."
                />
              </div>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={loadingAction}
                onClick={() => handlePmReviewDecision('REQUEST_RE_AUDIT')}
                style={{ color: '#dc2626', borderColor: '#fca5a5' }}
              >
                Request Re-Audit
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={loadingAction}
                onClick={() => handlePmReviewDecision('APPROVE_FOR_PHYSICAL')}
                style={{ background: '#16a34a', borderColor: '#16a34a', color: '#fff' }}
              >
                Approve &amp; Proceed to Physical Audit
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
