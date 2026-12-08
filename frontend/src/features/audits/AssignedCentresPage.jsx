import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, RefreshCw, FileCheck2, Wifi, ClipboardList, Loader2, AlertCircle, Calendar } from 'lucide-react';
import { apiClient } from '@/services/apiClient';
import { ENDPOINTS } from '@/services/endpoints';
import { ROUTES } from '@/constants/routes';
import { StatusBadge } from '@/components/common';

export default function AssignedCentresPage() {
  const navigate = useNavigate();
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadAssigned = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiClient.get(ENDPOINTS.AUDITS.ASSIGNED_CENTRES);
      setAssignments(res?.success && Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      setError(err?.message || 'Failed to load assigned centres.');
      setAssignments([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAssigned();
  }, [loadAssigned]);

  return (
    <div>
      <div className="page-header" style={{ marginBottom: 20 }}>
        <div className="page-header__top">
          <div>
            <h1 className="page-header__title">My Assigned Centre</h1>
            <p className="page-header__subtitle">
              Centres assigned to you for Online Audit, IP Scanning, and Physical Audit verification.
            </p>
          </div>
          <div className="page-header__actions">
            <button className="btn btn-secondary btn-sm" onClick={loadAssigned} disabled={loading}>
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> Refresh
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, padding: '12px 16px', marginBottom: 16, color: '#991b1b', display: 'flex', alignItems: 'center', gap: 8 }}>
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      <div className="card" style={{ overflow: 'hidden' }}>
        <div className="table-responsive">
          <table className="table" style={{ marginBottom: 0 }}>
            <thead>
              <tr>
                <th>Assignment</th>
                <th>Audit Type &amp; Priority</th>
                <th>Centre ID &amp; Name</th>
                <th>Location</th>
                <th>Nodes (Actual / Exam)</th>
                <th>Audit Date</th>
                <th>Centre Status</th>
                <th>Audit Status</th>
                <th style={{ textAlign: 'right' }}>Quick Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', padding: '40px 0', color: '#64748b' }}>
                    <Loader2 className="animate-spin" size={24} style={{ margin: '0 auto 8px', display: 'block' }} />
                    Loading assigned centres...
                  </td>
                </tr>
              ) : assignments.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', padding: '48px 0', color: '#64748b' }}>
                    <Building2 size={36} style={{ margin: '0 auto 10px', opacity: 0.4, display: 'block' }} />
                    <div style={{ fontWeight: 600, fontSize: '0.95rem', color: '#334155' }}>No Assigned Centres Yet</div>
                    <div style={{ fontSize: '0.82rem', marginTop: 4 }}>
                      Centres assigned to you by Admin or Project Management will appear here.
                    </div>
                  </td>
                </tr>
              ) : (
                assignments.map((a) => {
                  const c = a.centre || {};
                  return (
                    <tr key={a.id}>
                      <td>
                        <div style={{ fontFamily: 'monospace', fontWeight: 700, fontSize: '0.8rem', color: '#0f172a' }}>
                          {a.assignmentCode}
                        </div>
                        {a.project?.name && (
                          <div style={{ fontSize: '0.74rem', color: '#64748b' }}>{a.project.name}</div>
                        )}
                      </td>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <span
                            className="badge"
                            style={{
                              background: a.auditType === 'PHYSICAL' ? '#fef3c7' : '#eff6ff',
                              color: a.auditType === 'PHYSICAL' ? '#92400e' : '#1e40af',
                              fontWeight: 700,
                              fontSize: '0.72rem',
                              width: 'fit-content',
                            }}
                          >
                            {a.auditType === 'PHYSICAL' ? 'Physical Audit' : 'Online Audit'}
                          </span>
                          <span style={{ fontSize: '0.74rem', color: '#475569' }}>
                            Priority: <strong>{a.priority || 'Medium'}</strong>
                            {a.auditType === 'PHYSICAL' && (a.isPhysicalLocked ? ' • Locked' : ' • Unlocked')}
                          </span>
                        </div>
                      </td>
                      <td>
                        <div style={{ fontFamily: 'monospace', fontWeight: 700, fontSize: '0.78rem', color: '#1e40af' }}>
                          {c.centreCode}
                        </div>
                        <div style={{ fontWeight: 600, color: '#0f172a' }}>{c.centreName}</div>
                      </td>
                      <td style={{ fontSize: '0.82rem' }}>
                        {[c.cityName, c.stateName].filter(Boolean).join(', ') || '—'}
                      </td>
                      <td style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                        {c.capacity?.totalSystems ?? 0} / {c.capacity?.examNodes ?? 0}
                      </td>
                      <td style={{ fontSize: '0.8rem', color: '#475569', whiteSpace: 'nowrap' }}>
                        {a.auditDate ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <Calendar size={12} /> {new Date(a.auditDate).toLocaleDateString('en-IN')}
                          </span>
                        ) : '—'}
                      </td>
                      <td><StatusBadge status={c.centreStatus || 'Draft'} /></td>
                      <td><StatusBadge status={a.status || 'Assigned'} /></td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                          <button
                            type="button"
                            className="btn btn-xs btn-primary"
                            onClick={() => navigate(`${ROUTES.AUDITOR.ONLINE_FORM_CHECKING}?centreId=${c.id}`)}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                          >
                            <FileCheck2 size={12} /> Form Check
                          </button>
                          <button
                            type="button"
                            className="btn btn-xs btn-secondary"
                            onClick={() => navigate(`${ROUTES.AUDITOR.ONLINE_IP_SCANNING}?centreId=${c.id}`)}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                          >
                            <Wifi size={12} /> IP Scan
                          </button>
                          <button
                            type="button"
                            className="btn btn-xs btn-secondary"
                            onClick={() => navigate(`${ROUTES.AUDITOR.PHYSICAL_AUDIT_FORM}?centreId=${c.id}`)}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                          >
                            <ClipboardList size={12} /> Physical Form
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
