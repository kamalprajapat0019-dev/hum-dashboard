import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Wifi, Save, RefreshCw, Loader2, AlertCircle, CheckCircle2 } from 'lucide-react';
import { apiClient } from '@/services/apiClient';
import { ENDPOINTS } from '@/services/endpoints';
import { StatusBadge } from '@/components/common';

export default function AuditorIpScanningPage({ mode = 'online' }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [assigned, setAssigned] = useState([]);
  const [selectedCentreId, setSelectedCentreId] = useState(searchParams.get('centreId') || '');
  const [history, setHistory] = useState([]);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingScans, setLoadingScans] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState(null);

  const [form, setForm] = useState({
    publicIp: '',
    localSubnet: '',
    gatewayIp: '',
    dnsServers: '',
    bandwidthMbps: '',
    latencyMs: '',
    packetLossPct: '0',
    portIsolationOk: true,
    proxyBlocked: true,
    firewallActive: true,
    scanStatus: 'Passed',
    remarks: '',
  });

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

  const loadScans = useCallback(async (cid) => {
    if (!cid) return;
    setLoadingScans(true);
    setError('');
    try {
      const res = await apiClient.get(ENDPOINTS.AUDITS.IP_SCAN(cid), { params: { mode } });
      const hist = res?.success && Array.isArray(res.data?.history) ? res.data.history : [];
      setHistory(hist);
      if (res?.data?.latest?.details) {
        const d = res.data.latest.details;
        setForm({
          publicIp: d.publicIp || '',
          localSubnet: d.localSubnet || '',
          gatewayIp: d.gatewayIp || '',
          dnsServers: d.dnsServers || '',
          bandwidthMbps: d.bandwidthMbps ?? '',
          latencyMs: d.latencyMs ?? '',
          packetLossPct: d.packetLossPct ?? '0',
          portIsolationOk: d.portIsolationOk ?? true,
          proxyBlocked: d.proxyBlocked ?? true,
          firewallActive: d.firewallActive ?? true,
          scanStatus: d.scanStatus || 'Passed',
          remarks: d.remarks || '',
        });
      }
    } catch (err) {
      setError(err?.message || 'Failed to load IP scan history.');
    } finally {
      setLoadingScans(false);
    }
  }, [mode]);

  useEffect(() => {
    if (selectedCentreId) loadScans(selectedCentreId);
  }, [selectedCentreId, loadScans]);

  const handleSave = async (e) => {
    e.preventDefault();
    if (!selectedCentreId) return;
    setSaving(true);
    try {
      const res = await apiClient.post(ENDPOINTS.AUDITS.IP_SCAN(selectedCentreId), {
        mode,
        ...form,
      });
      if (res?.success) {
        showToast(`${mode === 'physical' ? 'Physical' : 'Online'} IP scan saved.`);
        loadScans(selectedCentreId);
      }
    } catch (err) {
      showToast(err?.message || 'Failed to save IP scan.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <div className="page-header" style={{ marginBottom: 20 }}>
        <div className="page-header__top">
          <div>
            <h1 className="page-header__title">
              {mode === 'physical' ? 'Physical Audit — IP Scanning' : 'Online Audit — IP Scanning'}
            </h1>
            <p className="page-header__subtitle">
              {mode === 'physical'
                ? 'Verify onsite LAN subnet, gateway, bandwidth, and port isolation during physical centre inspection.'
                : 'Conduct remote IP, DNS, bandwidth, and network security verification for assigned centres.'}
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
                  {a.centre?.centreCode} — {a.centre?.centreName}
                </option>
              ))}
            </select>
            <button className="btn btn-secondary btn-sm" onClick={() => loadScans(selectedCentreId)} disabled={loadingScans || !selectedCentreId}>
              <RefreshCw size={13} className={loadingScans ? 'animate-spin' : ''} /> Refresh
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

      {!selectedCentreId ? (
        <div className="card" style={{ padding: 40, textAlign: 'center', color: '#64748b' }}>
          Select an assigned centre to record or review IP scanning results.
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 20 }}>
          <form className="card" onSubmit={handleSave} style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Wifi size={18} color="#1e40af" />
              <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>Record IP &amp; Network Scan</h3>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div className="form-group">
                <label className="form-label" style={{ fontWeight: 600 }}>Public Static IP</label>
                <input type="text" className="form-control" value={form.publicIp} onChange={(e) => setForm({ ...form, publicIp: e.target.value })} placeholder="e.g. 203.0.113.10" />
              </div>
              <div className="form-group">
                <label className="form-label" style={{ fontWeight: 600 }}>Local LAN Subnet</label>
                <input type="text" className="form-control" value={form.localSubnet} onChange={(e) => setForm({ ...form, localSubnet: e.target.value })} placeholder="e.g. 192.168.10.0/24" />
              </div>
              <div className="form-group">
                <label className="form-label" style={{ fontWeight: 600 }}>Gateway IP</label>
                <input type="text" className="form-control" value={form.gatewayIp} onChange={(e) => setForm({ ...form, gatewayIp: e.target.value })} placeholder="e.g. 192.168.10.1" />
              </div>
              <div className="form-group">
                <label className="form-label" style={{ fontWeight: 600 }}>DNS Servers</label>
                <input type="text" className="form-control" value={form.dnsServers} onChange={(e) => setForm({ ...form, dnsServers: e.target.value })} placeholder="e.g. 8.8.8.8, 1.1.1.1" />
              </div>
              <div className="form-group">
                <label className="form-label" style={{ fontWeight: 600 }}>Bandwidth (Mbps)</label>
                <input type="number" className="form-control" value={form.bandwidthMbps} onChange={(e) => setForm({ ...form, bandwidthMbps: e.target.value })} placeholder="100" />
              </div>
              <div className="form-group">
                <label className="form-label" style={{ fontWeight: 600 }}>Latency (ms)</label>
                <input type="number" className="form-control" value={form.latencyMs} onChange={(e) => setForm({ ...form, latencyMs: e.target.value })} placeholder="18" />
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.84rem' }}>
                <input type="checkbox" checked={form.portIsolationOk} onChange={(e) => setForm({ ...form, portIsolationOk: e.target.checked })} />
                VLAN / Port Isolation Verified
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.84rem' }}>
                <input type="checkbox" checked={form.proxyBlocked} onChange={(e) => setForm({ ...form, proxyBlocked: e.target.checked })} />
                Unauthorized Proxy Blocked
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.84rem' }}>
                <input type="checkbox" checked={form.firewallActive} onChange={(e) => setForm({ ...form, firewallActive: e.target.checked })} />
                Firewall Active
              </label>
            </div>

            <div className="form-group">
              <label className="form-label" style={{ fontWeight: 600 }}>Scan Result Status</label>
              <select className="form-control" value={form.scanStatus} onChange={(e) => setForm({ ...form, scanStatus: e.target.value })}>
                <option value="Passed">Passed</option>
                <option value="Flagged">Flagged</option>
                <option value="Failed">Failed</option>
              </select>
            </div>

            <div className="form-group">
              <label className="form-label" style={{ fontWeight: 600 }}>Scan Remarks</label>
              <textarea className="form-control" rows={2} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} placeholder="Observations from IP/network scan..." />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="submit" className="btn btn-primary" disabled={saving} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Save size={14} /> {saving ? 'Saving...' : 'Save IP Scan'}
              </button>
            </div>
          </form>

          <div className="card" style={{ padding: 20 }}>
            <h3 style={{ margin: '0 0 14px', fontSize: '1rem', fontWeight: 700 }}>Scan History ({history.length})</h3>
            {loadingScans ? (
              <div style={{ padding: 24, textAlign: 'center', color: '#64748b' }}>
                <Loader2 className="animate-spin" size={20} style={{ margin: '0 auto 6px', display: 'block' }} />
                Loading scans...
              </div>
            ) : history.length === 0 ? (
              <div style={{ padding: 24, textAlign: 'center', color: '#64748b', fontSize: '0.85rem' }}>
                No {mode} IP scans recorded for this centre yet.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 460, overflowY: 'auto' }}>
                {history.map((h) => {
                  const d = h.details || {};
                  return (
                    <div key={h.id} style={{ padding: '12px 14px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                        <StatusBadge status={d.scanStatus || 'Passed'} />
                        <span style={{ fontSize: '0.75rem', color: '#64748b' }}>
                          {new Date(h.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.82rem', color: '#334155', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
                        <div><strong>Public IP:</strong> {d.publicIp || '—'}</div>
                        <div><strong>Subnet:</strong> {d.localSubnet || '—'}</div>
                        <div><strong>Bandwidth:</strong> {d.bandwidthMbps ? `${d.bandwidthMbps} Mbps` : '—'}</div>
                        <div><strong>Latency:</strong> {d.latencyMs ? `${d.latencyMs} ms` : '—'}</div>
                      </div>
                      {d.remarks && <div style={{ fontSize: '0.78rem', color: '#475569', marginTop: 6 }}>{d.remarks}</div>}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
