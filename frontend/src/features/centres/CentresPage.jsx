import { useState, useEffect, useCallback, useRef, useMemo, lazy, Suspense } from 'react';
import {
  Building2, Search, Filter, Eye, MapPin, RefreshCw, Download,
  CheckCircle2, Clock, AlertTriangle, ShieldCheck, X, Check,
  AlertCircle, Loader2, ChevronLeft, ChevronRight, UserCheck, Ban, Edit, Send,
  History, ArrowUpDown, ArrowUp, ArrowDown
} from 'lucide-react';
import { apiClient } from '@/services/apiClient';
import { ENDPOINTS } from '@/services/endpoints';
import { useAuth } from '@/context/AuthContext';
import { useClient } from '@/context/ClientContext';
import { normalizeRole, ROLES } from '@/constants/roles';
import { StatusBadge, ActionGroup, ViewAction, EditAction } from '@/components/common';

const CentreProfileModal = lazy(() => import('./components/CentreProfileModal'));
const SendSignUpLinkModal = lazy(() => import('./components/profile-dialogs/SendSignUpLinkModal'));
const SignUpInvitesModal = lazy(() => import('./components/profile-dialogs/SignUpInvitesModal'));
const AuditorModal = lazy(() =>
  import('./components/profile-dialogs/AuditorModal').then((m) => ({
    default: m.AuditorModal || m.default,
  }))
);
const ActivityLogModal = lazy(() =>
  import('./components/profile-dialogs/ActivityLogModal').then((m) => ({
    default: m.ActivityLogModal || m.default,
  }))
);

const STATUS_OPTIONS = [
  'All',
  'Registered',
  'Ready to Book',
  'Invited',
  'Booked',
  'Auditor Assigned',
  'Audited',
  'Allocated',
  'Approved',
  'Active',
  'Rejected',
  'Blacklisted',
];

const REGION_OPTIONS = ['All', 'North', 'South', 'East', 'West', 'Central', 'North-East'];
const CATEGORY_OPTIONS = [
  'All',
  'College',
  'School',
  'University',
  'Government Institution',
  'Private Educational Institution',
  'Dedicated Examination Centre',
  'Other',
];

export default function CentresPage() {
  const { user } = useAuth();
  const { clients } = useClient();

  // Role permissions for Centre Master actions
  const userRoleNormalized = normalizeRole(user?.role);
  const canEdit =
    userRoleNormalized === ROLES.ADMIN ||
    userRoleNormalized === ROLES.OPERATIONS ||
    user?.role === 'ADMIN' ||
    user?.role === 'OPERATIONS';

  const [centres, setCentres] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Pagination state
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [totalPages, setTotalPages] = useState(1);
  const [totalRecords, setTotalRecords] = useState(0);

  // Search & Filter state (Local exclusively to Centre Master table)
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [clientFilter, setClientFilter] = useState('');
  const [regionFilter, setRegionFilter] = useState('All');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [stateFilter, setStateFilter] = useState('');
  const [debouncedState, setDebouncedState] = useState('');
  const [cityFilter, setCityFilter] = useState('');
  const [debouncedCity, setDebouncedCity] = useState('');
  const [sortBy, setSortBy] = useState('createdAt');
  const [sortOrder, setSortOrder] = useState('desc');
  const [exporting, setExporting] = useState(false);

  // Status Summary Cards (FRD Sec. 3.1)
  const [summary, setSummary] = useState({
    card1: { all: 0, registered: 0, readyForBooking: 0 },
    card2: { audited: 0, invited: 0, booked: 0 },
    card3: { booked: 0, allocated: 0, auditorAssigned: 0, audited: 0 },
    card4: { rejected: 0, blacklisted: 0 },
  });
  const [loadingSummary, setLoadingSummary] = useState(false);
  const [showSendSignUpModal, setShowSendSignUpModal] = useState(false);
  const [showInvitesModal, setShowInvitesModal] = useState(false);
  const [auditorTargetCentre, setAuditorTargetCentre] = useState(null);
  const [activityLogCentre, setActivityLogCentre] = useState(null);

  // Centre Profile Modal
  const [selectedCentreProfile, setSelectedCentreProfile] = useState(null);
  const [isEditMode, setIsEditMode] = useState(false);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [loadingCentreId, setLoadingCentreId] = useState(null);
  const [toast, setToast] = useState(null);
  const toastTimerRef = useRef(null);

  const showToast = useCallback((message, type = 'success') => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ message, type });
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 4500);
  }, []);

  // Debounce search, state and city inputs
  const searchTimerRef = useRef(null);
  useEffect(() => {
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    searchTimerRef.current = setTimeout(() => {
      setDebouncedSearch(search);
      setDebouncedState(stateFilter);
      setDebouncedCity(cityFilter);
      setPage(1); // Reset to page 1 on new search/filter
    }, 300);
    return () => {
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    };
  }, [search, stateFilter, cityFilter]);

  // Load Status Summary Cards (Independent unfiltered authorized dataset)
  const loadSummary = useCallback(async () => {
    setLoadingSummary(true);
    try {
      const summaryEndpoint = userRoleNormalized === ROLES.ADMIN
        ? ENDPOINTS.ADMIN.CENTRES_SUMMARY
        : (ENDPOINTS.CENTRE_PORTAL?.SUMMARY || '/centre/summary');
      const res = await apiClient.get(summaryEndpoint);
      if (res && res.success && res.data) {
        setSummary(res.data);
      }
    } catch (err) {
      console.warn('Failed to fetch centre status summary:', err);
    } finally {
      setLoadingSummary(false);
    }
  }, [userRoleNormalized]);

  // Load Centre Master Listing Table (Scoped exclusively to local table filters)
  const loadCentres = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const listEndpoint = userRoleNormalized === ROLES.ADMIN
        ? ENDPOINTS.ADMIN.CENTRES
        : (ENDPOINTS.CENTRE_PORTAL?.LIST || '/centre/list');
      const res = await apiClient.get(listEndpoint, {
        params: {
          page,
          limit,
          search: debouncedSearch.trim() || undefined,
          regionId: regionFilter !== 'All' ? regionFilter : undefined,
          centreCategory: categoryFilter !== 'All' ? categoryFilter : undefined,
          status: statusFilter !== 'All' ? statusFilter : undefined,
          stateId: debouncedState.trim() || undefined,
          cityId: debouncedCity.trim() || undefined,
          clientId: clientFilter || undefined,
          sortBy,
          sortOrder,
        },
      });

      if (res && res.success) {
        setCentres(Array.isArray(res.data) ? res.data : []);
        if (res.meta) {
          setTotalRecords(res.meta.total || 0);
          setTotalPages(res.meta.totalPages || 1);
        }
      } else {
        setCentres([]);
      }
    } catch (err) {
      console.error('Failed to query centre master:', err);
      setError(err.message || 'Unable to connect to centre database');
      setCentres([]);
    } finally {
      setLoading(false);
    }
  }, [page, limit, debouncedSearch, regionFilter, categoryFilter, statusFilter, debouncedState, debouncedCity, clientFilter, sortBy, sortOrder, userRoleNormalized]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    loadCentres();
  }, [loadCentres]);

  // Open Full Centre Profile Modal (View or Edit)
  const handleViewProfile = async (centreId, isEdit = false) => {
    if (!centreId) return;
    setIsEditMode(isEdit);
    setLoadingProfile(true);
    setLoadingCentreId(centreId);
    try {
      const profileEndpoint = userRoleNormalized === ROLES.ADMIN
        ? ENDPOINTS.ADMIN.CENTRE_PROFILE(centreId)
        : (ENDPOINTS.CENTRE_PORTAL?.PROFILE?.(centreId) || `/centre/${centreId}/profile`);
      const res = await apiClient.get(profileEndpoint);
      if (res && res.success && res.data) {
        setSelectedCentreProfile(res.data);
      } else {
        showToast(res?.error?.message || 'Unable to load full centre profile details.', 'error');
      }
    } catch (err) {
      console.error('Failed to load full centre profile:', err);
      showToast(err?.message || 'Failed to load full centre profile details from server.', 'error');
    } finally {
      setLoadingProfile(false);
      setLoadingCentreId(null);
    }
  };

  // Local client filter object for table header display
  const filteredClientObj = useMemo(() => {
    return clients?.find((c) => c.id === clientFilter) || null;
  }, [clients, clientFilter]);

  const handleSort = (field) => {
    if (sortBy === field) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortOrder(field === 'createdAt' ? 'desc' : 'asc');
    }
    setPage(1);
  };

  const renderSortIcon = (field) => {
    if (sortBy !== field) return <ArrowUpDown size={12} style={{ opacity: 0.4 }} />;
    return sortOrder === 'asc' ? <ArrowUp size={12} color="#1e40af" /> : <ArrowDown size={12} color="#1e40af" />;
  };

  // Export filtered list to CSV (FRD Sec. 3.5)
  const handleExport = async () => {
    if (totalRecords === 0 && centres.length === 0) return;
    setExporting(true);
    try {
      const listEndpoint = userRoleNormalized === ROLES.ADMIN
        ? ENDPOINTS.ADMIN.CENTRES
        : (ENDPOINTS.CENTRE_PORTAL?.LIST || '/centre/list');
      const res = await apiClient.get(listEndpoint, {
        params: {
          page: 1,
          limit: 100,
          search: debouncedSearch.trim() || undefined,
          regionId: regionFilter !== 'All' ? regionFilter : undefined,
          centreCategory: categoryFilter !== 'All' ? categoryFilter : undefined,
          status: statusFilter !== 'All' ? statusFilter : undefined,
          stateId: debouncedState.trim() || undefined,
          cityId: debouncedCity.trim() || undefined,
          clientId: clientFilter || undefined,
          sortBy,
          sortOrder,
        },
      });
      const exportRows = res?.success && Array.isArray(res.data) ? res.data : centres;
      if (exportRows.length === 0) return;

      const headers = [
        'Centre ID',
        'Centre Name',
        'Centre Category',
        'Region',
        'State',
        'City',
        'Actual Nodes',
        'Exam Nodes',
        'Registration Date',
        'Status',
      ];
      const csvEscape = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
      const rows = exportRows.map((c) => [
        csvEscape(c.centreCode || c.centre_id || ''),
        csvEscape(c.centreName || c.centre_name || ''),
        csvEscape(c.centreCategory ? `${c.centreCategory}${c.customCentreCategory ? ` (${c.customCentreCategory})` : ''}` : ''),
        csvEscape(c.regionId || ''),
        csvEscape(c.stateName || ''),
        csvEscape(c.cityName || ''),
        c.capacity?.totalSystems ?? c.actualNodes ?? 0,
        c.capacity?.examNodes ?? c.examNodes ?? c.totalNodes ?? 0,
        csvEscape(c.createdAt ? new Date(c.createdAt).toLocaleDateString('en-IN') : ''),
        csvEscape(c.centreStatus || c.centre_status || 'Draft'),
      ]);

      const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');
      const encodedUri = encodeURI(csvContent);
      const link = document.createElement('a');
      link.setAttribute('href', encodedUri);
      link.setAttribute('download', `OEMP_Centre_Master_${new Date().toISOString().split('T')[0]}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      showToast(err?.message || 'Failed to export filtered centre list.', 'error');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div>
      {/* ── Page Header ── */}
      <div className="page-header" style={{ marginBottom: 20 }}>
        <div className="page-header__top">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <h1 className="page-header__title">Centre Master — Examination Venues</h1>
              {filteredClientObj && (
                <span className="badge badge-subtle" style={{ background: '#eff6ff', color: '#1e40af', fontWeight: 600 }}>
                  Client: {filteredClientObj.name}
                </span>
              )}
            </div>
            <p className="page-header__subtitle">
              Review, verify, audit, and approve registered examination centres across India.
            </p>
          </div>
          <div className="page-header__actions" style={{ display: 'flex', gap: 8 }}>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => {
                loadSummary();
                loadCentres();
              }}
              disabled={loading || loadingSummary}
              title="Refresh Records"
            >
              <RefreshCw size={13} className={(loading || loadingSummary) ? 'animate-spin' : ''} /> Refresh
            </button>
            <button
              className="btn btn-secondary btn-sm"
              onClick={handleExport}
              disabled={centres.length === 0 || exporting}
              title="Export Filtered Listing to CSV"
            >
              <Download size={13} /> {exporting ? 'Exporting...' : 'Export'}
            </button>
            {(canEdit || userRoleNormalized === ROLES.PM || user?.role === 'PM') && (
              <>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => setShowInvitesModal(true)}
                  title="View 72-Hour Sign-Up Invites & Operations Follow-up (FRD Sec. 4.1)"
                  style={{ display: 'flex', alignItems: 'center', gap: 6 }}
                >
                  <Clock size={13} /> Sign-Up Invites & Follow-Up
                </button>
                <button
                  className="btn btn-primary btn-sm"
                  onClick={() => setShowSendSignUpModal(true)}
                  title="Dispatch 72-Hour Sign-Up Link to Centre (FRD Sec. 4.1)"
                  style={{ display: 'flex', alignItems: 'center', gap: 6 }}
                >
                  <Send size={13} /> Send Sign-Up Link
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* ── Section 1.1: Centre Status Summary Cards (OEMP PDF Specification) ── */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))',
          gap: 16,
          marginBottom: 24,
        }}
      >
        {/* Card 1: All & Registered */}
        <div
          className="card"
          style={{
            padding: '16px 20px',
            background: 'var(--color-bg-card, #ffffff)',
            border: '1px solid var(--border-color, #e2e8f0)',
            borderRadius: '10px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
          }}
        >
          <div style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-muted, #64748b)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            CENTRE ONBOARDING
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: 12 }}>
            <div>
              <div style={{ fontSize: '0.8125rem', color: '#475569' }}>All</div>
              <div style={{ fontSize: '1.75rem', fontWeight: 700, color: '#0f172a', lineHeight: 1.2 }}>
                {loadingSummary ? '...' : (summary.card1?.all ?? 0)}
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: '0.8125rem', color: '#166534', fontWeight: 500 }}>Registered</div>
              <div style={{ fontSize: '1.75rem', fontWeight: 700, color: '#16a34a', lineHeight: 1.2 }}>
                {loadingSummary ? '...' : (summary.card1?.registered ?? summary.rawCounts?.Registered ?? 0)}
              </div>
            </div>
          </div>
        </div>

        {/* Card 2: Audited & Centre Invited */}
        <div
          className="card"
          style={{
            padding: '16px 20px',
            background: 'var(--color-bg-card, #ffffff)',
            border: '1px solid var(--border-color, #e2e8f0)',
            borderRadius: '10px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
          }}
        >
          <div style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-muted, #64748b)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            AUDIT &amp; INVITATIONS
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: 12 }}>
            <div>
              <div style={{ fontSize: '0.8125rem', color: '#7c3aed', fontWeight: 500 }}>Audited</div>
              <div style={{ fontSize: '1.75rem', fontWeight: 700, color: '#7c3aed', lineHeight: 1.2 }}>
                {loadingSummary ? '...' : (summary.card2?.audited ?? summary.card3?.audited ?? 0)}
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: '0.8125rem', color: '#0284c7', fontWeight: 500 }}>Centre Invited</div>
              <div style={{ fontSize: '1.75rem', fontWeight: 700, color: '#0284c7', lineHeight: 1.2 }}>
                {loadingSummary ? '...' : (summary.card2?.invited ?? 0)}
              </div>
            </div>
          </div>
        </div>

        {/* Card 3: Booked & Allocated */}
        <div
          className="card"
          style={{
            padding: '16px 20px',
            background: 'var(--color-bg-card, #ffffff)',
            border: '1px solid var(--border-color, #e2e8f0)',
            borderRadius: '10px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
          }}
        >
          <div style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-muted, #64748b)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            BOOKING &amp; ALLOCATION
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: 12 }}>
            <div>
              <div style={{ fontSize: '0.8125rem', color: '#1e40af', fontWeight: 500 }}>Booked</div>
              <div style={{ fontSize: '1.75rem', fontWeight: 700, color: '#2563eb', lineHeight: 1.2 }}>
                {loadingSummary ? '...' : (summary.card3?.booked ?? summary.card2?.booked ?? 0)}
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: '0.8125rem', color: '#0d9488', fontWeight: 500 }}>Allocated</div>
              <div style={{ fontSize: '1.75rem', fontWeight: 700, color: '#0d9488', lineHeight: 1.2 }}>
                {loadingSummary ? '...' : (summary.card3?.allocated ?? summary.rawCounts?.Allocated ?? 0)}
              </div>
            </div>
          </div>
        </div>

        {/* Card 4: Rejected & Blacklisted */}
        <div
          className="card"
          style={{
            padding: '16px 20px',
            background: 'var(--color-bg-card, #ffffff)',
            border: '1px solid var(--border-color, #e2e8f0)',
            borderRadius: '10px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
          }}
        >
          <div style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-muted, #64748b)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            EXCEPTIONS &amp; RISK
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: 12 }}>
            <div>
              <div style={{ fontSize: '0.8125rem', color: '#dc2626' }}>Rejected</div>
              <div style={{ fontSize: '1.75rem', fontWeight: 700, color: '#dc2626', lineHeight: 1.2 }}>
                {loadingSummary ? '...' : (summary.card4?.rejected ?? 0)}
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: '0.8125rem', color: '#991b1b', fontWeight: 500 }}>Blacklisted</div>
              <div style={{ fontSize: '1.75rem', fontWeight: 700, color: '#991b1b', lineHeight: 1.2 }}>
                {loadingSummary ? '...' : (summary.card4?.blacklisted ?? 0)}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ── Error Banner ── */}
      {error && (
        <div
          style={{
            background: '#fee2e2',
            border: '1px solid #ef4444',
            borderRadius: 'var(--radius-md, 8px)',
            padding: '12px 16px',
            marginBottom: 20,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            color: '#991b1b',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <AlertCircle size={20} />
            <div>
              <strong>Database Connection Error:</strong> {error}
            </div>
          </div>
          <button
            className="btn btn-sm btn-secondary"
            onClick={loadCentres}
            style={{ background: '#fff', borderColor: '#f87171', color: '#991b1b' }}
          >
            Retry
          </button>
        </div>
      )}

      {/* ── Section 1.2: Unified Centre Master Data Container (Filters + Table + Pagination) ── */}
      <div
        className="card"
        style={{
          background: 'var(--color-bg-card, #ffffff)',
          border: '1px solid var(--border-color, #e2e8f0)',
          borderRadius: '10px',
          boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
          overflow: 'hidden',
          marginBottom: 24,
        }}
      >
        {/* 1. Filter Toolbar at the top */}
        <div
          style={{
            padding: '16px 20px',
            background: 'var(--color-bg-card, #ffffff)',
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
            {/* Search by Centre ID, Centre Name, City */}
            <div style={{ flex: '1 1 200px', minWidth: 180, position: 'relative' }}>
              <Search
                size={15}
                style={{
                  position: 'absolute',
                  left: 12,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-muted, #94a3b8)',
                }}
              />
              <input
                type="text"
                className="form-control"
                style={{ paddingLeft: 36, height: 38 }}
                placeholder="Search Centre Name, Official Email, or ID..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            {/* Client Filter (Local to Centre Master table only) */}
            <div style={{ minWidth: 140 }}>
              <select
                className="form-control"
                style={{ height: 38 }}
                value={clientFilter}
                onChange={(e) => {
                  setClientFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">All Clients</option>
                {clients?.map((cl) => (
                  <option key={cl.id} value={cl.id}>
                    {cl.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Region Filter */}
            <div style={{ minWidth: 120 }}>
              <select
                className="form-control"
                style={{ height: 38 }}
                value={regionFilter}
                onChange={(e) => {
                  setRegionFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="All">All Regions</option>
                {REGION_OPTIONS.filter((r) => r !== 'All').map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            {/* Centre Category Filter */}
            <div style={{ minWidth: 145 }}>
              <select
                className="form-control"
                style={{ height: 38 }}
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="All">All Categories</option>
                {CATEGORY_OPTIONS.filter((cat) => cat !== 'All').map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            {/* State Filter */}
            <div style={{ minWidth: 120 }}>
              <input
                type="text"
                className="form-control"
                style={{ height: 38 }}
                placeholder="Filter State..."
                value={stateFilter}
                onChange={(e) => setStateFilter(e.target.value)}
              />
            </div>

            {/* City Filter */}
            <div style={{ minWidth: 120 }}>
              <input
                type="text"
                className="form-control"
                style={{ height: 38 }}
                placeholder="Filter City..."
                value={cityFilter}
                onChange={(e) => setCityFilter(e.target.value)}
              />
            </div>

            {/* Workflow Status Filter */}
            <div style={{ minWidth: 140 }}>
              <select
                className="form-control"
                style={{ height: 38 }}
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="All">All Statuses</option>
                {STATUS_OPTIONS.filter((s) => s !== 'All').map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            {/* Reset Filters (Resets only local Centre Master table filters) */}
            {(search || clientFilter || regionFilter !== 'All' || categoryFilter !== 'All' || statusFilter !== 'All' || stateFilter || cityFilter) && (
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setSearch('');
                  setDebouncedSearch('');
                  setClientFilter('');
                  setRegionFilter('All');
                  setCategoryFilter('All');
                  setStatusFilter('All');
                  setStateFilter('');
                  setDebouncedState('');
                  setCityFilter('');
                  setDebouncedCity('');
                  setPage(1);
                }}
                style={{ color: '#64748b' }}
              >
                <X size={14} /> Clear
              </button>
            )}
          </div>
        </div>

        {/* 2. Subtle horizontal divider below the filters */}
        <div style={{ borderTop: '1px solid var(--border-color, #e2e8f0)' }} />

        {/* 3. Centre Master Data Table immediately below the divider */}
        <div className="table-responsive">
          <table className="table" style={{ marginBottom: 0 }}>
            <thead>
              <tr>
                <th style={{ cursor: 'pointer', whiteSpace: 'nowrap' }} onClick={() => handleSort('centreCode')}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    Centre ID {renderSortIcon('centreCode')}
                  </span>
                </th>
                <th style={{ cursor: 'pointer', whiteSpace: 'nowrap' }} onClick={() => handleSort('centreName')}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    Centre Name {renderSortIcon('centreName')}
                  </span>
                </th>
                <th>Centre Category</th>
                <th>Region</th>
                <th>State</th>
                <th>City</th>
                <th style={{ textAlign: 'right', cursor: 'pointer', whiteSpace: 'nowrap' }} onClick={() => handleSort('actualNodes')}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    Actual Nodes {renderSortIcon('actualNodes')}
                  </span>
                </th>
                <th style={{ textAlign: 'right', cursor: 'pointer', whiteSpace: 'nowrap' }} onClick={() => handleSort('examNodes')}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    Exam Nodes {renderSortIcon('examNodes')}
                  </span>
                </th>
                <th style={{ cursor: 'pointer', whiteSpace: 'nowrap' }} onClick={() => handleSort('createdAt')}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    Registration Date {renderSortIcon('createdAt')}
                  </span>
                </th>
                <th>Status</th>
                <th style={{ textAlign: 'center', minWidth: 160 }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={11} style={{ textAlign: 'center', padding: '40px 0', color: 'var(--text-muted)' }}>
                    <Loader2 className="animate-spin" size={24} style={{ margin: '0 auto 8px', display: 'block' }} />
                    Loading centre records from MySQL database...
                  </td>
                </tr>
              ) : centres.length === 0 ? (
                <tr>
                  <td colSpan={11} style={{ textAlign: 'center', padding: '48px 0', color: 'var(--text-muted)' }}>
                    <Building2 size={36} style={{ margin: '0 auto 12px', opacity: 0.4, display: 'block' }} />
                    <div style={{ fontWeight: 600, fontSize: '1rem', color: '#334155' }}>No Centre Records Found</div>
                    <div style={{ fontSize: '0.875rem', marginTop: 4 }}>
                      {debouncedSearch || statusFilter !== 'All' || categoryFilter !== 'All'
                        ? 'Try clearing search filters to see all examination centres.'
                        : 'New centres will appear here once submitted by Centre Users through the Centre Portal.'}
                    </div>
                  </td>
                </tr>
              ) : (
                centres.map((c, idx) => {
                  const actualNodesVal = c.capacity?.totalSystems ?? c.actualNodes ?? 0;
                  const examNodesVal = c.capacity?.examNodes ?? c.examNodes ?? c.totalNodes ?? 0;
                  const regDateStr = c.createdAt
                    ? new Date(c.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
                    : '—';

                  return (
                    <tr key={c.id || idx} style={{ transition: 'background 0.15s ease' }}>
                      <td>
                        <span
                          style={{
                            fontFamily: 'monospace',
                            fontWeight: 700,
                            color: '#1e40af',
                            background: '#eff6ff',
                            padding: '2px 8px',
                            borderRadius: 4,
                          }}
                        >
                          {c.centreCode || c.centre_id || '—'}
                        </span>
                      </td>
                      <td>
                        <div style={{ fontWeight: 600, color: '#0f172a' }}>{c.centreName || c.centre_name}</div>
                        {(c.centreOfficialEmail || c.officialEmail) && (
                          <div style={{ fontSize: '0.75rem', color: '#64748b', maxWidth: 260, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {c.centreOfficialEmail || c.officialEmail}
                          </div>
                        )}
                      </td>
                      <td>
                        {c.centreCategory || '—'}
                        {c.customCentreCategory ? ` (${c.customCentreCategory})` : ''}
                      </td>
                      <td>{c.regionId || '—'}</td>
                      <td>{c.stateName || '—'}</td>
                      <td>{c.cityName || '—'}</td>
                      <td style={{ textAlign: 'right', fontWeight: 600 }}>
                        {Number(actualNodesVal).toLocaleString()}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 600, color: '#0d9488' }}>
                        {Number(examNodesVal).toLocaleString()}
                      </td>
                      <td style={{ whiteSpace: 'nowrap', fontSize: '0.8125rem', color: '#475569' }}>
                        {regDateStr}
                      </td>
                      <td>
                        <StatusBadge status={c.centreStatus || c.centre_status || 'Draft'} />
                      </td>
                      <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                        <ActionGroup align="center">
                          <ViewAction
                            onClick={() => handleViewProfile(c.id, false)}
                            tooltip={loadingCentreId === c.id ? 'Loading profile...' : 'View Complete Centre Profile'}
                            disabled={loadingProfile}
                          />
                          {(canEdit || userRoleNormalized === ROLES.PM || user?.role === 'PM') && (
                            <>
                              <button
                                type="button"
                                className="btn btn-xs btn-ghost"
                                onClick={() => setAuditorTargetCentre(c)}
                                title="Assign Auditor"
                                style={{ padding: '4px 6px', color: '#1e40af' }}
                              >
                                <UserCheck size={14} />
                              </button>
                              <button
                                type="button"
                                className="btn btn-xs btn-ghost"
                                onClick={() => setActivityLogCentre(c)}
                                title="View Activity Log"
                                style={{ padding: '4px 6px', color: '#475569' }}
                              >
                                <History size={14} />
                              </button>
                            </>
                          )}
                          {canEdit && (
                            <EditAction
                              onClick={() => handleViewProfile(c.id, true)}
                              tooltip={loadingCentreId === c.id ? 'Loading editor...' : 'Edit Centre Details'}
                              disabled={loadingProfile}
                            />
                          )}
                        </ActionGroup>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* ── Table Footer & Continuous Server-Side Pagination (Section 1.5) ── */}
        <div
          style={{
            padding: '12px 20px',
            borderTop: '1px solid var(--border-color, #e2e8f0)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'var(--color-bg-subtle, #f8fafc)',
            fontSize: '0.8125rem',
            color: '#64748b',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span>
              Showing {centres.length > 0 ? (page - 1) * limit + 1 : 0} to{' '}
              {Math.min(page * limit, totalRecords)} of {totalRecords} centres
            </span>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span>Show:</span>
              <select
                className="form-control"
                style={{ width: 80, height: 30, padding: '2px 8px', fontSize: '0.8125rem' }}
                value={limit}
                onChange={(e) => {
                  setLimit(Number(e.target.value));
                  setPage(1);
                }}
              >
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              className="btn btn-sm btn-secondary"
              onClick={() => setPage((p) => Math.max(p - 1, 1))}
              disabled={page <= 1 || loading}
              style={{ padding: '4px 8px' }}
            >
              <ChevronLeft size={14} /> Previous
            </button>

            <span style={{ padding: '0 8px', fontWeight: 600 }}>
              Page {page} of {totalPages || 1}
            </span>

            <button
              className="btn btn-sm btn-secondary"
              onClick={() => setPage((p) => Math.min(p + 1, totalPages))}
              disabled={page >= totalPages || loading}
              style={{ padding: '4px 8px' }}
            >
              Next <ChevronRight size={14} />
            </button>
          </div>
        </div>
      </div>

      {/* ── Toast Feedback ── */}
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

      {/* ── Instant Loading Modal while Fetching Full Centre Profile ── */}
      {loadingProfile && !selectedCentreProfile && (
        <div className="modal-backdrop" style={{ zIndex: 1100 }}>
          <div
            className="modal"
            style={{
              maxWidth: 420,
              padding: '28px 24px',
              background: '#ffffff',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 12,
            }}
          >
            <Loader2 size={32} className="animate-spin" color="#2563eb" />
            <div style={{ fontWeight: 700, fontSize: '1rem', color: '#0f172a' }}>
              {isEditMode ? 'Opening Centre Editor...' : 'Loading Centre Profile...'}
            </div>
            <div style={{ fontSize: '0.82rem', color: '#64748b' }}>
              Fetching details, personnel, documents, and infrastructure from database.
            </div>
          </div>
        </div>
      )}

      {/* ── Centre Full Profile Modal (8-Tab Admin Review) ── */}
      {selectedCentreProfile && (
        <Suspense fallback={null}>
          <CentreProfileModal
            key={`${selectedCentreProfile.id}_${isEditMode ? 'edit' : 'view'}`}
            centre={selectedCentreProfile}
            initialEditMode={isEditMode}
            onClose={() => {
              setSelectedCentreProfile(null);
              setIsEditMode(false);
            }}
            onRefresh={() => {
              loadSummary();
              loadCentres();
              if (selectedCentreProfile) {
                handleViewProfile(selectedCentreProfile.id, isEditMode);
              }
            }}
            currentUserRole={userRoleNormalized === ROLES.ADMIN ? 'ADMIN' : (userRoleNormalized === ROLES.OPERATIONS ? 'OPERATIONS' : (user?.role || 'ADMIN'))}
          />
        </Suspense>
      )}

      {/* ── FRD Sec. 4.1: Send Sign-Up Link Modal ── */}
      {showSendSignUpModal && (
        <Suspense fallback={null}>
          <SendSignUpLinkModal
            isOpen={showSendSignUpModal}
            onClose={() => setShowSendSignUpModal(false)}
            onSuccess={() => {
              loadSummary();
              loadCentres();
            }}
          />
        </Suspense>
      )}

      {/* ── FRD Sec. 4.1: Sign-Up Links & Follow-Up Modal ── */}
      {showInvitesModal && (
        <Suspense fallback={null}>
          <SignUpInvitesModal
            isOpen={showInvitesModal}
            onClose={() => setShowInvitesModal(false)}
          />
        </Suspense>
      )}

      {/* ── FRD Sec. 3.4: Assign Auditor Modal ── */}
      {Boolean(auditorTargetCentre) && (
        <Suspense fallback={null}>
          <AuditorModal
            isOpen={Boolean(auditorTargetCentre)}
            onClose={() => setAuditorTargetCentre(null)}
            centre={auditorTargetCentre}
            currentUserRole={userRoleNormalized === ROLES.ADMIN ? 'ADMIN' : (userRoleNormalized === ROLES.OPERATIONS ? 'OPERATIONS' : 'PM')}
            onSuccess={(_data, auditor) => {
              showToast(`Auditor ${auditor?.name || ''} assigned to ${auditorTargetCentre?.centreName || 'centre'}.`);
              loadSummary();
              loadCentres();
            }}
          />
        </Suspense>
      )}

      {/* ── FRD Sec. 3.4: Centre Activity Log Modal ── */}
      {Boolean(activityLogCentre) && (
        <Suspense fallback={null}>
          <ActivityLogModal
            isOpen={Boolean(activityLogCentre)}
            onClose={() => setActivityLogCentre(null)}
            centre={activityLogCentre}
            currentUserRole={userRoleNormalized === ROLES.ADMIN ? 'ADMIN' : (userRoleNormalized === ROLES.OPERATIONS ? 'OPERATIONS' : 'PM')}
          />
        </Suspense>
      )}
    </div>
  );
}
