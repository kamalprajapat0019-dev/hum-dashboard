import { useEffect, useState } from 'react';
import { User, Mail, Phone, Shield, Lock, Save, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { ROLE_LABELS, ROLE_COLORS, normalizeRole } from '@/constants/roles';
import { apiClient } from '@/services/apiClient';
import { ENDPOINTS } from '@/services/endpoints';

export default function MyProfilePage() {
  const { user, updateUserProfile } = useAuth();
  const [profile, setProfile] = useState(user || {});
  const [name, setName] = useState(user?.name || '');
  const [phoneNumber, setPhoneNumber] = useState(user?.phoneNumber || '');
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  const [toast, setToast] = useState(null);

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  };

  useEffect(() => {
    let cancelled = false;
    const loadMe = async () => {
      setLoadingProfile(true);
      try {
        const res = await apiClient.get(ENDPOINTS.AUTH.ME);
        if (!cancelled && res?.success && res.data) {
          setProfile(res.data);
          setName(res.data.name || '');
          setPhoneNumber(res.data.phoneNumber || '');
        }
      } catch {
        // Fallback cleanly to AuthContext user
      } finally {
        if (!cancelled) setLoadingProfile(false);
      }
    };
    loadMe();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    if (!name.trim() || name.trim().length < 2) {
      showToast('Full name must be at least 2 characters.', 'error');
      return;
    }
    setSavingProfile(true);
    try {
      const res = await apiClient.patch(ENDPOINTS.AUTH.UPDATE_ME, {
        name: name.trim(),
        phoneNumber: phoneNumber.trim() || null,
      });
      if (res?.success && res.data) {
        setProfile(res.data);
        updateUserProfile?.({
          name: res.data.name,
          phoneNumber: res.data.phoneNumber,
          avatar: res.data.avatar,
        });
        showToast('Profile details updated successfully.');
      }
    } catch (err) {
      showToast(err?.data?.error?.message || err?.message || 'Failed to update profile.', 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (!currentPassword) {
      showToast('Current password is required.', 'error');
      return;
    }
    if (newPassword.length < 8) {
      showToast('New password must be at least 8 characters.', 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      showToast('New password and confirm password do not match.', 'error');
      return;
    }

    setSavingPassword(true);
    try {
      const res = await apiClient.post(ENDPOINTS.AUTH.CHANGE_PASSWORD, {
        currentPassword,
        newPassword,
        confirmPassword,
      });
      if (res?.success) {
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
        showToast('Password changed successfully.');
      }
    } catch (err) {
      showToast(err?.data?.error?.message || err?.message || 'Failed to update password.', 'error');
    } finally {
      setSavingPassword(false);
    }
  };

  const roleKey = normalizeRole(profile?.role || user?.role);
  const roleLabel = ROLE_LABELS[roleKey] || profile?.role || 'User';
  const roleColor = ROLE_COLORS[roleKey] || '#1e40af';

  return (
    <div style={{ maxWidth: 960, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="page-header" style={{ marginBottom: 4 }}>
        <h1 className="page-header__title">My Profile</h1>
        <p className="page-header__subtitle">
          Manage your personal account details, contact information, and password security.
        </p>
      </div>

      {toast && (
        <div
          role="alert"
          style={{
            padding: '12px 16px',
            borderRadius: 8,
            background: toast.type === 'error' ? '#fef2f2' : '#f0fdf4',
            border: `1px solid ${toast.type === 'error' ? '#fecaca' : '#bbf7d0'}`,
            color: toast.type === 'error' ? '#991b1b' : '#166534',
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

      {/* Account Summary Card */}
      <div
        className="card"
        style={{
          padding: 20,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 16,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <div
            className="avatar"
            style={{
              width: 56,
              height: 56,
              fontSize: '1.25rem',
              fontWeight: 700,
              background: roleColor,
              color: '#ffffff',
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {profile?.avatar || user?.avatar || (name ? name.charAt(0).toUpperCase() : 'U')}
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700, color: '#0f172a' }}>
                {profile?.name || user?.name || 'User'}
              </h2>
              <span
                className="badge"
                style={{
                  background: '#eff6ff',
                  color: '#1e40af',
                  fontWeight: 600,
                  fontSize: '0.75rem',
                }}
              >
                {roleLabel}
              </span>
              <span className="badge badge-success" style={{ fontSize: '0.75rem' }}>
                {profile?.status || 'Active'}
              </span>
            </div>
            <div style={{ fontSize: '0.84rem', color: '#64748b', marginTop: 4 }}>
              {profile?.email || user?.email}
            </div>
          </div>
        </div>
        {loadingProfile && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.8rem', color: '#64748b' }}>
            <Loader2 size={14} className="animate-spin" /> Syncing...
          </div>
        )}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 20 }}>
        {/* Edit Personal Details */}
        <form className="card" onSubmit={handleSaveProfile} style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <User size={17} color="#1e40af" />
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>Profile Information</h3>
          </div>

          <div className="form-group">
            <label className="form-label" style={{ fontWeight: 600 }}>Full Name *</label>
            <input
              type="text"
              className="form-control"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              minLength={2}
            />
          </div>

          <div className="form-group">
            <label className="form-label" style={{ fontWeight: 600 }}>
              <Mail size={13} style={{ display: 'inline', marginRight: 4 }} /> Email Address
            </label>
            <input
              type="email"
              className="form-control"
              value={profile?.email || user?.email || ''}
              disabled
              readOnly
              style={{ background: '#f8fafc' }}
            />
          </div>

          <div className="form-group">
            <label className="form-label" style={{ fontWeight: 600 }}>
              <Shield size={13} style={{ display: 'inline', marginRight: 4 }} /> Assigned Role
            </label>
            <input
              type="text"
              className="form-control"
              value={roleLabel}
              disabled
              readOnly
              style={{ background: '#f8fafc' }}
            />
          </div>

          <div className="form-group">
            <label className="form-label" style={{ fontWeight: 600 }}>
              <Phone size={13} style={{ display: 'inline', marginRight: 4 }} /> Mobile / Phone Number
            </label>
            <input
              type="tel"
              className="form-control"
              value={phoneNumber}
              onChange={(e) => setPhoneNumber(e.target.value)}
              placeholder="e.g. 9876543210"
              maxLength={20}
            />
          </div>

          <div style={{ marginTop: 'auto', paddingTop: 8, display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" className="btn btn-primary" disabled={savingProfile} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Save size={14} /> {savingProfile ? 'Saving...' : 'Save Profile'}
            </button>
          </div>
        </form>

        {/* Change Password */}
        <form className="card" onSubmit={handleChangePassword} style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <Lock size={17} color="#1e40af" />
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>Change Password</h3>
          </div>

          <div className="form-group">
            <label className="form-label" style={{ fontWeight: 600 }}>Current Password *</label>
            <input
              type="password"
              className="form-control"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Enter current password"
              required
            />
          </div>

          <div className="form-group">
            <label className="form-label" style={{ fontWeight: 600 }}>New Password *</label>
            <input
              type="password"
              className="form-control"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Minimum 8 characters"
              minLength={8}
              required
            />
          </div>

          <div className="form-group">
            <label className="form-label" style={{ fontWeight: 600 }}>Confirm New Password *</label>
            <input
              type="password"
              className="form-control"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter new password"
              minLength={8}
              required
            />
          </div>

          <div style={{ marginTop: 'auto', paddingTop: 8, display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" className="btn btn-primary" disabled={savingPassword} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Lock size={14} /> {savingPassword ? 'Updating...' : 'Update Password'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
