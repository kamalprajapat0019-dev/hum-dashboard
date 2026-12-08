import { useState, useRef, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Bell, Search, Menu, ChevronDown, Settings, User, LogOut, HelpCircle, Calendar, ArrowUpRight } from 'lucide-react';
import { useAuth, ROLE_LABELS, ROLE_COLORS, ROLES } from '../../context/AuthContext';
import {
  fetchNotifications,
  getCachedNotifications,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
  subscribeNotifications,
  CATEGORY_META,
  formatRelativeTime,
} from '../../services/notificationService';
import ExamCalendarModal from '../common/ExamCalendarModal';
import { ROUTES } from '../../constants/routes';

const ROUTE_LABELS = {
  '/profile':            ['My Profile'],
  '/preferences':        ['Preferences'],
  '/help-support':       ['Help & Support'],
  '/admin':              ['Executive Overview'],
  '/admin/users':        ['User & Role Management'],
  '/admin/clients':      ['Client Management'],
  '/admin/projects':     ['Project Management'],
  '/admin/centres':      ['Centre Master'],
  '/admin/audit':        ['Audit & Compliance'],
  '/admin/notifications':['Notifications & Alert Center'],
  '/admin/reports':      ['MIS / Reports'],
  '/pm':                 ['My Projects'],
  '/pm/allocation':      ['Allocation Management'],
  '/pm/notifications':   ['Notifications & Alert Center'],
  '/auditor':            ['Auditor Dashboard'],
  '/auditor/assigned-centres': ['My Assigned Centre'],
  '/auditor/online/form-checking': ['Online Audit › Center form Checking'],
  '/auditor/online/ip-scanning': ['Online Audit › IP Scanning'],
  '/auditor/physical/ip-scanning': ['Physical Audit › IP Scanning'],
  '/auditor/physical/audit-form': ['Physical Audit › Physical Audit Form'],
  '/auditor/rework-history': ['Center Rework History'],
  '/ops':                ['Operations Board'],
  '/ops/booking':        ['Booking & Centres'],
  '/ops/documents':      ['Document Checklist'],
  '/ops/notifications':  ['Notifications & Alert Center'],
  '/finance':            ['Finance Overview'],
  '/finance/invoices':   ['Invoice Management'],
  '/centre':             ['Centre Dashboard'],
  '/centre/profile':     ['My Centre Profile'],
  '/centre/documents':   ['Document Checklist'],
  '/centre/notifications':['Notifications & Alert Center'],
};

function NotificationPanel({ onClose, user }) {
  const navigate = useNavigate();
  const [items, setItems] = useState(() => getCachedNotifications());
  const [unreadCount, setUnreadCount] = useState(() => getUnreadCount());

  useEffect(() => {
    const unsubscribe = subscribeNotifications((snap) => {
      setItems(snap.items);
      setUnreadCount(snap.unreadCount);
    });
    fetchNotifications({ limit: 20 });
    return unsubscribe;
  }, [user?.id]);

  const getNotifRoute = () => {
    const role = user?.role || ROLES.ADMIN;
    if (role === ROLES.CENTRE) return '/centre/notifications';
    if (role === ROLES.PM) return '/pm/notifications';
    if (role === ROLES.AUDITOR) return '/auditor/notifications';
    if (role === ROLES.OPERATIONS) return '/ops/notifications';
    return '/admin/notifications';
  };

  const handleItemClick = async (notif) => {
    await markAsRead(notif.id);
    onClose();
    navigate(notif.actionUrl || getNotifRoute());
  };

  const handleMarkAll = async (e) => {
    e.stopPropagation();
    await markAllAsRead();
  };

  const handleViewAll = () => {
    onClose();
    navigate(getNotifRoute());
  };

  return (
    <div className="notif-panel" role="dialog" aria-label="Notifications">
      <div className="notif-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <h4>Notifications</h4>
          {unreadCount > 0 && (
            <span className="badge badge-danger">{unreadCount} new</span>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {unreadCount > 0 && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ fontSize: '0.72rem', padding: '2px 6px' }}
              onClick={handleMarkAll}
            >
              Mark all as read
            </button>
          )}
          <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close">✕</button>
        </div>
      </div>
      <div style={{ maxHeight: 380, overflowY: 'auto' }}>
        {items.length === 0 ? (
          <div style={{ padding: '28px 16px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.8125rem' }}>
            No notifications yet
          </div>
        ) : (
          items.slice(0, 8).map((n) => {
            const catMeta = CATEGORY_META[n.category] || { label: n.category || 'General', badgeClass: 'badge-neutral' };
            return (
              <div
                key={n.id}
                className={`notif-item ${!n.isRead ? 'unread' : ''}`}
                style={{ cursor: 'pointer' }}
                onClick={() => handleItemClick(n)}
              >
                <div
                  className="notif-item__dot"
                  style={{
                    background: !n.isRead ? '#2563eb' : 'transparent',
                    border: !n.isRead ? 'none' : '1px solid var(--border-subtle)',
                  }}
                />
                <div className="notif-item__body">
                  <div className="notif-item__title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <span style={{ fontWeight: !n.isRead ? 600 : 500 }}>{n.title}</span>
                    <ArrowUpRight size={12} style={{ color: 'var(--text-muted)', opacity: 0.7, flexShrink: 0 }} />
                  </div>
                  <div className="notif-item__desc">{n.message}</div>
                  <div className="notif-item__time" style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
                    <span className={`badge ${catMeta.badgeClass}`} style={{ fontSize: '0.625rem' }}>
                      {catMeta.label}
                    </span>
                    <span>·</span>
                    <span>{formatRelativeTime(n.createdAt)}</span>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
      <div className="card-footer" style={{ textAlign: 'center' }}>
        <button className="btn btn-ghost btn-sm" style={{ width: '100%' }} onClick={handleViewAll}>
          View All Notifications →
        </button>
      </div>
    </div>
  );
}

export default function Header({ onMobileMenuToggle }) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [notifOpen, setNotifOpen]       = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [profileOpen, setProfileOpen]   = useState(false);
  const [searchQuery, setSearchQuery]   = useState('');

  const notifRef    = useRef(null);
  const calendarRef = useRef(null);
  const profileRef  = useRef(null);

  // Close panels on outside click or Escape key
  useEffect(() => {
    const handleClick = (e) => {
      if (notifRef.current    && !notifRef.current.contains(e.target))    setNotifOpen(false);
      if (calendarRef.current && !calendarRef.current.contains(e.target)) {
        if (!e.target.closest?.('.calendar-modal-overlay') && !e.target.closest?.('.calendar-modal-container')) {
          setCalendarOpen(false);
        }
      }
      if (profileRef.current  && !profileRef.current.contains(e.target))  setProfileOpen(false);
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setNotifOpen(false);
        setProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const [unreadCount, setUnreadCount] = useState(() => getUnreadCount());

  useEffect(() => {
    const unsubscribe = subscribeNotifications((snap) => {
      setUnreadCount(snap.unreadCount);
    });
    if (user?.id) {
      fetchNotifications({ limit: 20 });
    }
    const handleFocus = () => {
      if (user?.id) fetchNotifications({ limit: 20 });
    };
    window.addEventListener('focus', handleFocus);
    return () => {
      unsubscribe();
      window.removeEventListener('focus', handleFocus);
    };
  }, [user?.id, location.pathname]);

  // Breadcrumb
  const crumbs = ROUTE_LABELS[location.pathname] || [location.pathname.split('/').filter(Boolean).join(' / ')];
  const roleColor = user ? ROLE_COLORS[user.role] : '#1e40af';

  return (
    <header className="app-header" role="banner">
      {/* Left: Mobile menu + Breadcrumb */}
      <div className="header__left">
        <button
          className="btn btn-ghost btn-sm header__menu-btn"
          onClick={onMobileMenuToggle}
          aria-label="Open navigation"
        >
          <Menu size={18} />
        </button>

        <nav className="breadcrumb" aria-label="Breadcrumb">
          <span className="breadcrumb-sep" style={{ color: 'var(--text-muted)' }}>Home</span>
          <span className="breadcrumb-sep">›</span>
          <span className="breadcrumb-current">{crumbs[0]}</span>
        </nav>
      </div>

      {/* Center: Search */}
      <div className="header__search">
        <div className="search-wrapper">
          <Search size={14} className="search-icon" />
          <input
            type="search"
            placeholder="Search projects, centres, documents…"
            className="search-input"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            aria-label="Global search"
          />
        </div>
      </div>

      {/* Right: Calendar + Notifications + Profile */}
      <div className="header__right">
        {/* Examination Calendar */}
        <div className="dropdown" ref={calendarRef}>
          <button
            className="header__icon-btn"
            onClick={() => { setCalendarOpen(o => !o); setNotifOpen(false); setProfileOpen(false); }}
            aria-label="Annual Examination Calendar"
            title="Annual Examination Calendar"
            style={{ position: 'relative' }}
          >
            <Calendar size={17} />
            <span
              style={{
                position: 'absolute',
                top: -3,
                right: -3,
                width: 8,
                height: 8,
                borderRadius: '50%',
                background: '#16a34a',
                border: '2px solid var(--bg-surface)'
              }}
              title="Scheduled Exams"
            />
          </button>
          {calendarOpen && <ExamCalendarModal onClose={() => setCalendarOpen(false)} />}
        </div>

        {/* Notifications */}
        <div className="dropdown" ref={notifRef}>
          <button
            className="header__icon-btn"
            onClick={() => { setNotifOpen(o => !o); setCalendarOpen(false); setProfileOpen(false); }}
            aria-label={`Notifications${unreadCount > 0 ? `, ${unreadCount} unread` : ''}`}
            aria-expanded={notifOpen}
          >
            <Bell size={17} />
            {unreadCount > 0 && (
              <span className="header__notif-badge" aria-hidden="true">{unreadCount}</span>
            )}
          </button>
          {notifOpen && <NotificationPanel onClose={() => setNotifOpen(false)} user={user} />}
        </div>

        {/* Profile menu */}
        <div className="dropdown" ref={profileRef}>
          <button
            className="header__profile-btn"
            onClick={() => { setProfileOpen(o => !o); setNotifOpen(false); }}
            aria-label="Profile menu"
            aria-expanded={profileOpen}
          >
            <div className="avatar avatar-sm" style={{ background: roleColor }}>
              {user?.avatar}
            </div>
            <div className="header__profile-info">
              <span className="header__profile-name">{user?.name}</span>
              <span className="header__profile-role">{ROLE_LABELS[user?.role]}</span>
            </div>
            <ChevronDown size={13} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
          </button>

          {profileOpen && (
            <div
              className="dropdown-menu"
              style={{
                background: '#ffffff',
                backdropFilter: 'none',
                WebkitBackdropFilter: 'none',
                border: '1px solid #e2e8f0',
                boxShadow: '0 14px 36px -4px rgba(15, 23, 42, 0.18), 0 4px 12px rgba(15, 23, 42, 0.08)',
                zIndex: 1100,
              }}
            >
              <div style={{ padding: '10px 14px', borderBottom: '1px solid var(--border-default)', background: '#ffffff' }}>
                <div style={{ fontWeight: 600, fontSize: '0.8125rem' }}>{user?.name}</div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 2 }}>{user?.email}</div>
              </div>
              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  setProfileOpen(false);
                  navigate(ROUTES.PROFILE);
                }}
              >
                <User size={14} /> My Profile
              </button>
              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  setProfileOpen(false);
                  navigate(ROUTES.PREFERENCES);
                }}
              >
                <Settings size={14} /> Preferences
              </button>
              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  setProfileOpen(false);
                  navigate(ROUTES.HELP_SUPPORT);
                }}
              >
                <HelpCircle size={14} /> Help & Support
              </button>
              <div className="dropdown-divider" />
              <button type="button" className="dropdown-item danger" onClick={logout}>
                <LogOut size={14} /> Sign Out
              </button>
            </div>
          )}
        </div>
      </div>

      <style>{`
        .app-header {
          height: var(--header-height);
          background: rgba(255, 255, 255, 0.65);
          backdrop-filter: blur(16px) saturate(135%);
          -webkit-backdrop-filter: blur(16px) saturate(135%);
          border-bottom: 1px solid var(--glass-border);
          box-shadow: 0 4px 20px -2px rgba(15, 23, 42, 0.04), inset 0 1px 0 rgba(255, 255, 255, 0.80);
          display: flex;
          align-items: center;
          gap: 16px;
          padding: 0 24px;
          flex-shrink: 0;
          position: sticky;
          top: 0;
          z-index: 100;
        }

        .header__left {
          display: flex;
          align-items: center;
          gap: 12px;
          flex-shrink: 0;
        }
        .header__menu-btn {
          display: none;
          padding: 6px;
        }

        .header__search {
          flex: 1;
          max-width: 420px;
        }
        .search-wrapper {
          position: relative;
          display: flex;
          align-items: center;
        }
        .search-icon {
          position: absolute;
          left: 11px;
          color: var(--text-muted);
          pointer-events: none;
        }
        .search-input {
          width: 100%;
          padding: 8px 14px 8px 34px;
          background: rgba(255, 255, 255, 0.45);
          backdrop-filter: var(--glass-blur-sm);
          -webkit-backdrop-filter: var(--glass-blur-sm);
          border: 1px solid rgba(255, 255, 255, 0.60);
          border-radius: var(--radius-full);
          font-size: 0.8125rem;
          color: #0f172a;
          font-family: inherit;
          box-shadow: inset 0 1px 2px rgba(15, 23, 42, 0.03);
          transition: all var(--transition-fast);
        }
        .search-input:focus {
          outline: none;
          background: rgba(255, 255, 255, 0.85);
          border-color: var(--color-primary);
          box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.15), inset 0 1px 1px #fff;
        }
        .search-input::placeholder { color: var(--text-muted); }

        .header__right {
          display: flex;
          align-items: center;
          gap: 10px;
          margin-left: auto;
          flex-shrink: 0;
        }

        .header__icon-btn {
          position: relative;
          width: 38px;
          height: 38px;
          border-radius: var(--radius-md);
          background: rgba(255, 255, 255, 0.40);
          backdrop-filter: var(--glass-blur-sm);
          -webkit-backdrop-filter: var(--glass-blur-sm);
          border: 1px solid rgba(255, 255, 255, 0.55);
          color: var(--text-secondary);
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          box-shadow: 0 2px 8px rgba(15, 23, 42, 0.04), inset 0 1px 0 #fff;
          transition: all var(--transition-fast);
        }
        .header__icon-btn:hover {
          background: rgba(255, 255, 255, 0.80);
          color: var(--color-primary);
          box-shadow: 0 4px 14px rgba(37, 99, 235, 0.12), inset 0 1px 0 #fff;
          border-color: rgba(147, 197, 253, 0.6);
          transform: translateY(-1px);
        }
        .header__notif-badge {
          position: absolute;
          top: -4px;
          right: -4px;
          width: 16px;
          height: 16px;
          background: var(--color-danger);
          color: #fff;
          border-radius: 50%;
          font-size: 0.625rem;
          font-weight: 700;
          display: flex;
          align-items: center;
          justify-content: center;
          border: 2px solid var(--bg-surface);
        }

        .header__profile-btn {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 5px 12px 5px 5px;
          background: rgba(255, 255, 255, 0.45);
          backdrop-filter: var(--glass-blur-sm);
          -webkit-backdrop-filter: var(--glass-blur-sm);
          border: 1px solid rgba(255, 255, 255, 0.55);
          border-radius: var(--radius-xl);
          cursor: pointer;
          box-shadow: 0 2px 8px rgba(15, 23, 42, 0.04), inset 0 1px 0 #fff;
          transition: all var(--transition-fast);
        }
        .header__profile-btn:hover {
          background: rgba(255, 255, 255, 0.80);
          border-color: rgba(147, 197, 253, 0.6);
          box-shadow: 0 4px 16px rgba(15, 23, 42, 0.08), inset 0 1px 0 #fff;
          transform: translateY(-1px);
        }
        .header__profile-info {
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          text-align: left;
        }
        .header__profile-name {
          font-size: 0.8125rem;
          font-weight: 600;
          color: var(--text-primary);
          line-height: 1.2;
          white-space: nowrap;
        }
        .header__profile-role {
          font-size: 0.6875rem;
          color: var(--text-muted);
          white-space: nowrap;
        }

        .header__left {
          display: flex;
          align-items: center;
          gap: 12px;
          min-width: 0;
          flex: 1;
        }

        .breadcrumb {
          display: flex;
          align-items: center;
          gap: 6px;
          font-size: 0.75rem;
          color: var(--text-muted);
          min-width: 0;
          overflow: hidden;
        }

        .breadcrumb-current {
          color: var(--text-primary);
          font-weight: 500;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          min-width: 0;
        }

        @media (max-width: 1024px) {
          .header__search { max-width: 260px; }
        }

        @media (max-width: 768px) {
          .header__menu-btn { display: flex; }
          .header__search { display: none; }
          .header__profile-info { display: none; }
          .header__profile-btn { padding: 5px; }
        }

        @media (max-width: 540px) {
          .breadcrumb-sep { display: none; }
          .breadcrumb-current {
            max-width: 140px;
          }
        }

        @media (max-width: 480px) {
          .app-header { padding: 0 10px; gap: 8px; }
          .header__right { gap: 6px; }
          .notif-panel {
            position: fixed;
            top: calc(var(--header-height) + 4px);
            left: 10px;
            right: 10px;
            width: auto;
            max-width: none;
            max-height: calc(100dvh - var(--header-height) - 16px);
          }
          .dropdown-menu {
            position: fixed;
            top: calc(var(--header-height) + 4px);
            right: 10px;
            left: auto;
            max-width: calc(100vw - 20px);
          }
        }

        @media (max-width: 360px) {
          .breadcrumb-current {
            max-width: 95px;
          }
          .header__icon-btn {
            width: 32px;
            height: 32px;
          }
          .app-header {
            padding: 0 8px;
            gap: 6px;
          }
        }
      `}</style>
    </header>
  );
}
