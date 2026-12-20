import { lazy, Suspense, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink, Route, Routes, Navigate } from 'react-router-dom';
import {
  Activity, BarChart3, Bell, Brain, CheckCircle2, ClipboardCheck, FileText, GitBranch,
  LayoutDashboard, LogOut, Menu, Plug, RefreshCw, Settings, Shield, Upload, Users, X,
} from 'lucide-react';
import { useDirection } from './hooks/useDirection';
import LanguageSwitcher from './components/LanguageSwitcher';
import ErrorBoundary from './components/ErrorBoundary';
import SettingsModal from './components/SettingsModal';
import Toaster from './components/Toaster';
import { useApp } from './context/AppContext';
import LoginPage from './pages/LoginPage';

const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const ContractsPage = lazy(() => import('./pages/ContractsPage'));
const ApprovalsPage = lazy(() => import('./pages/ApprovalsPage'));
const ReviewCenterPage = lazy(() => import('./pages/ReviewCenterPage'));
const WorkflowsPage = lazy(() => import('./pages/WorkflowsPage'));
const ObligationsPage = lazy(() => import('./pages/ObligationsPage'));
const GuaranteesPage = lazy(() => import('./pages/GuaranteesPage'));
const FinancesPage = lazy(() => import('./pages/FinancesPage'));
const ImportsPage = lazy(() => import('./pages/ImportsPage'));
const IntegrationsPage = lazy(() => import('./pages/IntegrationsPage'));
const NotificationsPage = lazy(() => import('./pages/NotificationsPage'));
const AuditPage = lazy(() => import('./pages/AuditPage'));
const ReportingPage = lazy(() => import('./pages/ReportingPage'));
const IntelligencePage = lazy(() => import('./pages/IntelligencePage'));
const SystemPage = lazy(() => import('./pages/SystemPage'));
const UsersPage = lazy(() => import('./pages/UsersPage'));
const AdminPage = lazy(() => import('./pages/admin/AdminPage'));

const loadingFallback = (
  <div style={{ padding: '48px', textAlign: 'center', color: '#64748b', fontSize: '14px' }}>Loading…</div>
);

function RequirePermission({ permission, children }: { permission: string; children: ReactNode }) {
  const { can } = useApp();
  return can(permission) ? children : <Navigate to="/dashboard" replace />;
}

export default function App() {
  const { t } = useTranslation();
  useDirection();

  const { token, headers, user, notifications, can, logout, settingsOpen, openSettings, closeSettings } = useApp();
  const [isNavOpen, setIsNavOpen] = useState(false);

  const unread = notifications.filter(n => !n.is_read).length;

  const navigationGroups = useMemo(() => buildNavigation(t, can), [t, can]);

  if (!token) return <LoginPage />;

  return (
    <ErrorBoundary>
      <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh', width: '100%', background: '#f8fafc', color: '#1e293b' }}>
        <header className="app-header">
          <div className="app-brand">
            <div className="app-brand__mark"><Shield size={22} /></div>
            <div>
              <div className="app-brand__name">{t('app.title')}</div>
              <div className="app-brand__subtitle">{t('app.subtitle')}</div>
            </div>
          </div>

          <div className="app-header__actions">
            {user && (
              <div className="app-user-chip" title={user.email}>
                <span className="app-user-chip__avatar">{(user.full_name || user.username).slice(0, 1).toUpperCase()}</span>
                <span className="app-user-chip__copy">
                  <strong>{user.full_name || user.username}</strong>
                  <small>{user.organization_id}</small>
                </span>
              </div>
            )}
            <NavLink to="/notifications" className="app-header__action" aria-label={t('nav.notifications')}>
              <Bell size={16} />
              <span className="app-header__action-label">{t('nav.notifications')}</span>
              {unread > 0 && <span className="notification-badge">{unread}</span>}
            </NavLink>
            {can('user.manage') && (
              <button className="app-header__action" onClick={openSettings}>
                <Settings size={16} />
                <span className="app-header__action-label">{t('system.llmSettings')}</span>
              </button>
            )}
            <LanguageSwitcher />
            <button className="app-header__action app-header__action--logout" onClick={logout}>
              <LogOut size={16} />
              <span className="app-header__action-label">{t('nav.logout')}</span>
            </button>
            <button
              className="mobile-nav-toggle"
              onClick={() => setIsNavOpen(value => !value)}
              aria-expanded={isNavOpen}
              aria-controls="primary-navigation"
              aria-label={isNavOpen ? t('common.close') : t('common.menu')}
            >
              {isNavOpen ? <X size={22} /> : <Menu size={22} />}
            </button>
          </div>
        </header>

        <div className={'app-navigation-shell' + (isNavOpen ? ' is-open' : '')}>
          <button className="navigation-backdrop" aria-label={t('common.close')} onClick={() => setIsNavOpen(false)} />
          <nav id="primary-navigation" className="app-navigation" aria-label={t('app.title')}>
            <div className="mobile-navigation-header">
              <span>{t('nav.menu')}</span>
              <button onClick={() => setIsNavOpen(false)} aria-label={t('common.close')}><X size={20} /></button>
            </div>
            <div className="navigation-groups">
              {navigationGroups.map(group => (
                <div className="navigation-group" key={group.label}>
                  <div className="navigation-group__label">{group.label}</div>
                  <div className="navigation-group__items">
                    {group.items.map(tab => {
                      const Icon = tab.icon;
                      return (
                        <NavLink
                          key={tab.id}
                          to={`/${tab.id}`}
                          className={({ isActive }) => 'navigation-item' + (isActive ? ' is-active' : '')}
                          onClick={() => setIsNavOpen(false)}
                        >
                          <Icon size={17} />
                          <span>{tab.label}</span>
                        </NavLink>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </nav>
        </div>

        <main style={{ padding: '32px', flex: 1, maxWidth: '1400px', width: '100%', boxSizing: 'border-box', margin: '0 auto' }}>
          <Suspense fallback={loadingFallback}>
            <Routes>
              <Route path="/" element={<Navigate to="/dashboard" replace />} />
              <Route path="/login" element={<Navigate to="/dashboard" replace />} />
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/contracts" element={<RequirePermission permission="contract.read"><ContractsPage /></RequirePermission>} />
              <Route path="/approvals" element={<RequirePermission permission="contract.read"><ApprovalsPage /></RequirePermission>} />
              <Route path="/review-center" element={<RequirePermission permission="contract.review"><ReviewCenterPage /></RequirePermission>} />
              <Route path="/workflows" element={<RequirePermission permission="contract.read"><WorkflowsPage /></RequirePermission>} />
              <Route path="/obligations" element={<RequirePermission permission="obligation.read"><ObligationsPage /></RequirePermission>} />
              <Route path="/guarantees" element={<RequirePermission permission="contract.read"><GuaranteesPage /></RequirePermission>} />
              <Route path="/finances" element={<RequirePermission permission="finance.read"><FinancesPage /></RequirePermission>} />
              <Route path="/notifications" element={<RequirePermission permission="contract.read"><NotificationsPage /></RequirePermission>} />
              <Route path="/reporting" element={<RequirePermission permission="reporting.read"><ReportingPage /></RequirePermission>} />
              <Route path="/intelligence" element={<RequirePermission permission="intelligence.read"><IntelligencePage /></RequirePermission>} />
              <Route path="/audit" element={<RequirePermission permission="user.manage"><AuditPage /></RequirePermission>} />
              <Route path="/users" element={<RequirePermission permission="user.manage"><UsersPage /></RequirePermission>} />
              <Route path="/imports" element={<RequirePermission permission="data.import"><ImportsPage /></RequirePermission>} />
              <Route path="/integrations" element={<RequirePermission permission="user.manage"><IntegrationsPage /></RequirePermission>} />
              <Route path="/system" element={<RequirePermission permission="user.manage"><SystemPage /></RequirePermission>} />
              <Route path="/admin/*" element={<RequirePermission permission="user.manage"><AdminPage /></RequirePermission>} />
              <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Routes>
          </Suspense>
        </main>

        {can('user.manage') && (
          <SettingsModal isOpen={settingsOpen} onClose={closeSettings} headers={headers} />
        )}
        <Toaster />
      </div>
    </ErrorBoundary>
  );
}

function buildNavigation(t: ReturnType<typeof useTranslation>['t'], can: (permission: string) => boolean) {
  return [
    {
      label: t('nav.workspace'),
      items: [
        { id: 'dashboard', label: t('nav.dashboard'), icon: LayoutDashboard },
        ...(can('contract.read') ? [{ id: 'contracts', label: t('nav.contracts'), icon: FileText }] : []),
        ...(can('contract.read') ? [{ id: 'approvals', label: t('nav.approvals'), icon: CheckCircle2 }] : []),
        ...(can('contract.review') ? [{ id: 'review-center', label: 'Review Center', icon: ClipboardCheck }] : []),
        ...(can('contract.read') ? [{ id: 'workflows', label: t('nav.workflows'), icon: GitBranch }] : []),
      ],
    },
    {
      label: t('nav.operations'),
      items: [
        ...(can('obligation.read') ? [{ id: 'obligations', label: t('nav.obligations'), icon: ClipboardCheck }] : []),
        ...(can('contract.read') ? [{ id: 'guarantees', label: t('nav.guarantees'), icon: Shield }] : []),
        ...(can('finance.read') ? [{ id: 'finances', label: t('nav.finances'), icon: RefreshCw }] : []),
        ...(can('contract.read') ? [{ id: 'notifications', label: t('nav.notifications'), icon: Bell }] : []),
      ],
    },
    {
      label: t('nav.insights'),
      items: [
        ...(can('reporting.read') ? [{ id: 'reporting', label: t('nav.reporting'), icon: BarChart3 }] : []),
        ...(can('intelligence.read') ? [{ id: 'intelligence', label: t('nav.intelligence'), icon: Brain }] : []),
        ...(can('user.manage') ? [{ id: 'audit', label: t('nav.audit'), icon: Activity }] : []),
      ],
    },
    {
      label: t('nav.administration'),
      items: [
        ...(can('user.manage') ? [{ id: 'users', label: t('admin.orgUsers'), icon: Users }] : []),
        ...(can('user.manage') ? [{ id: 'admin', label: t('nav.admin'), icon: Settings }] : []),
        ...(can('data.import') ? [{ id: 'imports', label: t('system.importData'), icon: Upload }] : []),
        ...(can('user.manage') ? [{ id: 'integrations', label: t('system.integrations'), icon: Plug }] : []),
        ...(can('user.manage') ? [{ id: 'system', label: t('system.health'), icon: Activity }] : []),
      ],
    },
  ];
}
