import React, { useEffect, useState } from 'react';
import { X, History, ChevronDown, ChevronRight, Loader2, AlertCircle, User, Clock } from 'lucide-react';
import { apiClient } from '@/services/apiClient';
import { ENDPOINTS } from '@/services/endpoints';

export function ActivityLogModal({ isOpen, onClose, centre, currentUserRole = 'PM' }) {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [expandedIds, setExpandedIds] = useState({});

  useEffect(() => {
    if (!isOpen || !centre?.id) return;
    let cancelled = false;

    const loadLogs = async () => {
      setLoading(true);
      setError('');
      setExpandedIds({});
      try {
        const isAdmin = String(currentUserRole).toUpperCase() === 'ADMIN';
        const endpoint = isAdmin
          ? ENDPOINTS.ADMIN.CENTRE_ACTIVITY_LOGS(centre.id)
          : ENDPOINTS.CENTRE_PORTAL.ACTIVITY_LOGS(centre.id);
        const res = await apiClient.get(endpoint);
        if (!cancelled) {
          if (res?.success && Array.isArray(res.data?.logs)) {
            setLogs(res.data.logs);
          } else {
            setLogs([]);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setError(err?.message || 'Failed to load centre activity logs.');
          setLogs([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadLogs();
    return () => {
      cancelled = true;
    };
  }, [isOpen, centre?.id, currentUserRole]);

  if (!isOpen || !centre) return null;

  const toggleExpand = (id) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const formatActionLabel = (action) =>
    String(action || 'ACTIVITY')
      .replace(/_/g, ' ')
      .toLowerCase()
      .replace(/\b\w/g, (c) => c.toUpperCase());

  return (
    <div className="modal-backdrop" style={{ zIndex: 1200 }} onClick={onClose}>
      <div
        className="modal"
        style={{
          maxWidth: 760,
          width: '95%',
          maxHeight: '86vh',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: 12,
          background: '#ffffff',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="modal-header"
          style={{
            padding: '16px 24px',
            borderBottom: '1px solid var(--border-color, #e2e8f0)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 8,
                background: '#eff6ff',
                color: '#1e40af',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <History size={18} />
            </div>
            <div>
              <h3 className="modal-title" style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>
                Activity Log — {centre.centreName}
              </h3>
              <div style={{ fontSize: '0.78rem', color: '#64748b' }}>
                Centre ID: <span style={{ fontFamily: 'monospace', fontWeight: 600 }}>{centre.centreCode || centre.id}</span> • Latest first
              </div>
            </div>
          </div>
          <button type="button" className="btn-ghost" onClick={onClose} aria-label="Close activity log">
            <X size={18} />
          </button>
        </div>

        <div
          className="modal-body"
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '18px 24px',
            background: '#f8fafc',
          }}
        >
          {loading ? (
            <div style={{ textAlign: 'center', padding: '40px 0', color: '#64748b' }}>
              <Loader2 size={24} className="animate-spin" style={{ margin: '0 auto 8px', display: 'block' }} />
              Loading activity logs...
            </div>
          ) : error ? (
            <div
              style={{
                padding: '14px 16px',
                borderRadius: 8,
                background: '#fef2f2',
                border: '1px solid #fecaca',
                color: '#991b1b',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: '0.875rem',
              }}
            >
              <AlertCircle size={18} />
              <span>{error}</span>
            </div>
          ) : logs.length === 0 ? (
            <div className="card" style={{ padding: 32, textAlign: 'center', color: '#64748b' }}>
              No activity logs recorded for this centre yet.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {logs.map((log) => {
                const isExpanded = Boolean(expandedIds[log.id]);
                const hasDetails = log.details && typeof log.details === 'object' && Object.keys(log.details).length > 0;
                const actorName = log.user?.name || log.userEmail || 'System';
                const actorRole = log.user?.role || 'SYSTEM';

                return (
                  <div
                    key={log.id}
                    style={{
                      background: '#ffffff',
                      border: '1px solid #e2e8f0',
                      borderRadius: 8,
                      padding: '12px 16px',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'flex-start',
                        gap: 12,
                        flexWrap: 'wrap',
                      }}
                    >
                      <div style={{ flex: 1, minWidth: 220 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <span style={{ fontWeight: 700, fontSize: '0.9rem', color: '#0f172a' }}>
                            {formatActionLabel(log.action)}
                          </span>
                          <span
                            style={{
                              fontSize: '0.7rem',
                              fontFamily: 'monospace',
                              background: '#f1f5f9',
                              color: '#475569',
                              padding: '1px 6px',
                              borderRadius: 4,
                            }}
                          >
                            {log.action}
                          </span>
                        </div>

                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 12,
                            marginTop: 4,
                            fontSize: '0.8rem',
                            color: '#64748b',
                            flexWrap: 'wrap',
                          }}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <User size={12} /> <strong>{actorName}</strong> ({actorRole})
                          </span>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <Clock size={12} />{' '}
                            {new Date(log.createdAt).toLocaleString('en-IN', {
                              dateStyle: 'medium',
                              timeStyle: 'short',
                            })}
                          </span>
                        </div>
                      </div>

                      {hasDetails && (
                        <button
                          type="button"
                          className="btn btn-xs btn-secondary"
                          onClick={() => toggleExpand(log.id)}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                        >
                          {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                          {isExpanded ? 'Hide Details' : 'Remarks / Details'}
                        </button>
                      )}
                    </div>

                    {isExpanded && hasDetails && (
                      <div
                        style={{
                          marginTop: 10,
                          padding: '10px 12px',
                          background: '#f8fafc',
                          border: '1px solid #e2e8f0',
                          borderRadius: 6,
                          fontSize: '0.78rem',
                          color: '#334155',
                        }}
                      >
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 }}>
                          {Object.entries(log.details).map(([k, v]) => (
                            <div key={k} style={{ wordBreak: 'break-word' }}>
                              <span style={{ color: '#64748b', fontWeight: 600 }}>{k}:</span>{' '}
                              <span>{typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v ?? '—')}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div
          className="modal-footer"
          style={{
            padding: '12px 24px',
            borderTop: '1px solid var(--border-color, #e2e8f0)',
            display: 'flex',
            justifyContent: 'flex-end',
          }}
        >
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

export default ActivityLogModal;
