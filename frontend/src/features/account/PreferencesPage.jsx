import { useEffect, useState } from 'react';
import { Settings, Bell, Table2, Save, RotateCcw, CheckCircle2 } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { ROLE_LABELS, normalizeRole } from '@/constants/roles';

const DEFAULT_PREFS = {
  inAppNotifications: true,
  emailAlerts: true,
  whatsappAlerts: true,
  auditReminders: true,
  defaultPageSize: '10',
  tableDensity: 'comfortable',
  dateFormat: 'DD MMM YYYY',
  timeFormat: '12h',
};

function getPrefStorageKey(userId) {
  return `oecm_preferences_${userId || 'guest'}`;
}

export default function PreferencesPage() {
  const { user } = useAuth();
  const storageKey = getPrefStorageKey(user?.id);

  const [prefs, setPrefs] = useState(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      return raw ? { ...DEFAULT_PREFS, ...JSON.parse(raw) } : DEFAULT_PREFS;
    } catch {
      return DEFAULT_PREFS;
    }
  });
  const [savedMsg, setSavedMsg] = useState('');

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      setPrefs(raw ? { ...DEFAULT_PREFS, ...JSON.parse(raw) } : DEFAULT_PREFS);
    } catch {
      setPrefs(DEFAULT_PREFS);
    }
  }, [storageKey]);

  const applyPreferences = (next) => {
    localStorage.setItem(storageKey, JSON.stringify(next));
    document.documentElement.dataset.tableDensity = next.tableDensity;
    document.documentElement.dataset.dateFormat = next.dateFormat;
  };

  const handleSave = (e) => {
    e.preventDefault();
    applyPreferences(prefs);
    setSavedMsg('Preferences saved for your account.');
    setTimeout(() => setSavedMsg(''), 3500);
  };

  const handleReset = () => {
    setPrefs(DEFAULT_PREFS);
    applyPreferences(DEFAULT_PREFS);
    setSavedMsg('Preferences reset to default settings.');
    setTimeout(() => setSavedMsg(''), 3500);
  };

  const roleLabel = ROLE_LABELS[normalizeRole(user?.role)] || user?.role || 'User';

  return (
    <div style={{ maxWidth: 920, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="page-header" style={{ marginBottom: 4 }}>
        <h1 className="page-header__title">Preferences</h1>
        <p className="page-header__subtitle">
          Customize notification alerts and table/date display settings for {user?.name || 'your account'} ({roleLabel}).
        </p>
      </div>

      {savedMsg && (
        <div
          role="status"
          style={{
            padding: '12px 16px',
            borderRadius: 8,
            background: '#f0fdf4',
            border: '1px solid #bbf7d0',
            color: '#166534',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: '0.875rem',
            fontWeight: 600,
          }}
        >
          <CheckCircle2 size={16} />
          <span>{savedMsg}</span>
        </div>
      )}

      <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        {/* Notification Preferences */}
        <div className="card" style={{ padding: 20 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
            <Bell size={18} color="#1e40af" />
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>Notification Preferences</h3>
          </div>

          <div style={{ display: 'grid', gap: 12 }}>
            {[
              { key: 'inAppNotifications', label: 'In-App Notification Alerts', desc: 'Show live status updates and alerts in the top notification bell.' },
              { key: 'emailAlerts', label: 'Email Notifications', desc: 'Receive onboarding, audit, and approval updates on your registered email.' },
              { key: 'whatsappAlerts', label: 'WhatsApp Alerts', desc: 'Receive high-priority OTP and schedule alerts on WhatsApp.' },
              { key: 'auditReminders', label: 'Audit & Readiness Reminders', desc: 'Remind before scheduled examination audits and readiness deadlines.' },
            ].map((item) => (
              <label
                key={item.key}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: 16,
                  padding: '12px 14px',
                  border: '1px solid #e2e8f0',
                  borderRadius: 8,
                  cursor: 'pointer',
                  background: '#ffffff',
                }}
              >
                <div>
                  <div style={{ fontWeight: 600, fontSize: '0.9rem', color: '#0f172a' }}>{item.label}</div>
                  <div style={{ fontSize: '0.8rem', color: '#64748b', marginTop: 2 }}>{item.desc}</div>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(prefs[item.key])}
                  onChange={(e) => setPrefs((p) => ({ ...p, [item.key]: e.target.checked }))}
                  style={{ width: 18, height: 18, marginTop: 2 }}
                />
              </label>
            ))}
          </div>
        </div>

        {/* Table & Date Display Preferences */}
        <div className="card" style={{ padding: 20 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
            <Table2 size={18} color="#1e40af" />
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>Table &amp; Date Display</h3>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
            <div className="form-group">
              <label className="form-label" style={{ fontWeight: 600 }}>Default Rows Per Page</label>
              <select
                className="form-control"
                value={prefs.defaultPageSize}
                onChange={(e) => setPrefs((p) => ({ ...p, defaultPageSize: e.target.value }))}
              >
                <option value="10">10 rows</option>
                <option value="25">25 rows</option>
                <option value="50">50 rows</option>
                <option value="100">100 rows</option>
              </select>
            </div>

            <div className="form-group">
              <label className="form-label" style={{ fontWeight: 600 }}>Table Density</label>
              <select
                className="form-control"
                value={prefs.tableDensity}
                onChange={(e) => setPrefs((p) => ({ ...p, tableDensity: e.target.value }))}
              >
                <option value="comfortable">Comfortable</option>
                <option value="compact">Compact</option>
              </select>
            </div>

            <div className="form-group">
              <label className="form-label" style={{ fontWeight: 600 }}>Date Format</label>
              <select
                className="form-control"
                value={prefs.dateFormat}
                onChange={(e) => setPrefs((p) => ({ ...p, dateFormat: e.target.value }))}
              >
                <option value="DD MMM YYYY">DD MMM YYYY (e.g. 07 Dec 2026)</option>
                <option value="DD/MM/YYYY">DD/MM/YYYY (e.g. 07/12/2026)</option>
                <option value="YYYY-MM-DD">YYYY-MM-DD (e.g. 2026-12-07)</option>
              </select>
            </div>

            <div className="form-group">
              <label className="form-label" style={{ fontWeight: 600 }}>Time Format</label>
              <select
                className="form-control"
                value={prefs.timeFormat}
                onChange={(e) => setPrefs((p) => ({ ...p, timeFormat: e.target.value }))}
              >
                <option value="12h">12-Hour (AM / PM)</option>
                <option value="24h">24-Hour</option>
              </select>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button type="button" className="btn btn-secondary" onClick={handleReset} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <RotateCcw size={14} /> Reset Defaults
          </button>
          <button type="submit" className="btn btn-primary" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Save size={14} /> Save Preferences
          </button>
        </div>
      </form>
    </div>
  );
}
