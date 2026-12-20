import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import {
  Activity, BarChart3, Bell, Brain, CheckCircle2, ClipboardCheck, FilePlus2, FileText, GitBranch,
  LayoutDashboard, LogOut, Menu, Moon, PanelLeftClose, PanelLeftOpen, Plug, RefreshCw,
  Search, Settings, Shield, Sun, Upload, Users, X,
} from 'lucide-react';
import { useDirection } from './hooks/useDirection';
import { useTheme } from './hooks/useTheme';
import LanguageSwitcher from './components/LanguageSwitcher';
import ErrorBoundary from './components/ErrorBoundary';
import SettingsModal from './components/SettingsModal';
import CommandPalette from './components/CommandPalette';
import type { CommandNavItem } from './components/CommandPalette';
import Toaster from './components/Toaster';
import { useApp } from './context/AppContext';
import LoginPage from './pages/LoginPage';

const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const ContractsPage = lazy(() => import('./pages/ContractsPage'));
const NewContractPage = lazy(() => import('./pages/NewContractPage'));
const RequestsPage = lazy(() => import('./pages/RequestsPage'));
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

const SIDEBAR_STORAGE_KEY = 'eclms-sidebar-collapsed';

function readInitialCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function RequirePermission({ permission, children }: { permission: string; children: ReactNode }) {
  const { can } = useApp();
  return can(permission) ? children : <Navigate to="/dashboard" replace />;
}

function RoleHomeRedirect() {
  const { user, can } = useApp();
  const roles = new Set(user?.roles || []);
  let target = '/dashboard';
  if (!can('contract.read') && can('contract_request.read')) {
    target = '/requests';
  } else if (!can('contract.create')) {
    if (roles.has('EXECUTIVE_AUTHORITY')) target = '/approvals';
    else if (roles.has('FINANCE') && can('finance.read')) target = '/finances';
    else if (can('contract.review') && (roles.has('LEGAL') || roles.has('TECHNICAL_REVIEWER') || roles.has('COMPLIANCE'))) {
      target = '/review-center';
    }
  }
  return <Navigate to={target} replace />;
}

export default function App() {
  const { t } = useTranslation();
  useDirection();
  const { theme, toggleTheme } = useTheme();

  const { token, headers, user, notifications, can, logout, settingsOpen, openSettings, closeSettings } = useApp();
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState<boolean>(readInitialCollapsed);
  const [commandOpen, setCommandOpen] = useState(false);

  const unread = notifications.filter(n => !n.is_read).length;
  const navigationGroups = useMemo(() => buildNavigation(t, can, unread), [t, can, unread]);

  const flatNavItems = useMemo<CommandNavItem[]>(
    () => navigationGroups.flatMap(group => group.items.map(item => ({ id: item.id, label: item.label, group: group.label, icon: item.icon }))),
    [navigationGroups],
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(isCollapsed));
    } catch {
      // Ignore storage errors.
    }
  }, [isCollapsed]);

  useEffect(() => {
    if (!token) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setCommandOpen(open => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [token]);

  if (!token) return <LoginPage />;

  const shellClass = [
    'app-shell',
    isCollapsed ? 'is-collapsed' : '',
    isMobileNavOpen ? 'is-mobile-nav-open' : '',
  ].filter(Boolean).join(' ');

  return (
    <ErrorBoundary>
      <div className={shellClass}>
        <button
          type="button"
          className="sidebar-backdrop"
          aria-label={t('common.close')}
          onClick={() => setIsMobileNavOpen(false)}
        />

        <aside id="primary-navigation" className="app-sidebar" aria-label={t('app.title')}>
          <div className="sidebar-brand">
            <div className="sidebar-brand__mark"><Shield size={18} /></div>
            <div className="sidebar-brand__copy">
              <div className="sidebar-brand__name">{t('app.title')}</div>
              <div className="sidebar-brand__subtitle">{t('app.subtitle')}</div>
            </div>
            <button
              type="button"
              className="sidebar-mobile-close"
              aria-label={t('common.close')}
              onClick={() => setIsMobileNavOpen(false)}
            >
              <X size={16} />
            </button>
          </div>

          <nav className="sidebar-scroll" aria-label={t('nav.menu')}>
            {navigationGroups.map(group => (
              <div className="sidebar-group" key={group.key}>
                <div className="sidebar-group__label">{group.label}</div>
                {group.items.map(item => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.id}
                      to={`/${item.id}`}
                      title={item.label}
                      className={({ isActive }) => 'sidebar-link' + (isActive ? ' is-active' : '')}
                      onClick={() => setIsMobileNavOpen(false)}
                    >
                      <Icon size={17} />
                      <span className="sidebar-link__label">{item.label}</span>
                      {item.badge !== undefined && item.badge > 0 && (
                        <span className="sidebar-link__badge">{item.badge}</span>
                      )}
                    </NavLink>
                  );
                })}
              </div>
            ))}
          </nav>

          <div className="sidebar-footer">
            <button
              type="button"
              className="sidebar-collapse-btn"
              onClick={() => setIsCollapsed(value => !value)}
              aria-label={isCollapsed ? t('nav.expandSidebar') : t('nav.collapseSidebar')}
            >
              {isCollapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
              <span className="sidebar-footer__label">
                {isCollapsed ? t('nav.expandSidebar') : t('nav.collapseSidebar')}
              </span>
            </button>
          </div>
        </aside>

        <div className="app-content">
          <header className="app-topbar">
            <div className="app-topbar__start">
              <button
                type="button"
                className="mobile-menu-btn"
                onClick={() => setIsMobileNavOpen(value => !value)}
                aria-expanded={isMobileNavOpen}
                aria-controls="primary-navigation"
                aria-label={isMobileNavOpen ? t('common.close') : t('common.menu')}
              >
                {isMobileNavOpen ? <X size={18} /> : <Menu size={18} />}
              </button>
              <button
                type="button"
                className="command-trigger"
                onClick={() => setCommandOpen(true)}
                aria-label={t('command.open')}
              >
                <Search size={14} />
                <span className="command-trigger__text">{t('command.trigger')}</span>
                <span className="command-trigger__kbd">Ctrl+K</span>
              </button>
            </div>

            <div className="app-topbar__end">
              <NavLink to="/notifications" className="topbar-btn topbar-btn--icon" aria-label={t('nav.notifications')} title={t('nav.notifications')}>
                <Bell size={16} />
                {unread > 0 && <span className="topbar-badge">{unread}</span>}
              </NavLink>
              <button
                type="button"
                className="topbar-btn topbar-btn--icon"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? t('theme.switchToLight') : t('theme.switchToDark')}
                title={theme === 'dark' ? t('theme.switchToLight') : t('theme.switchToDark')}
              >
                {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
              </button>
              {can('user.manage') && (
                <button
                  type="button"
                  className="topbar-btn topbar-btn--icon"
                  onClick={openSettings}
                  aria-label={t('system.llmSettings')}
                  title={t('system.llmSettings')}
                >
                  <Settings size={16} />
                </button>
              )}
              <LanguageSwitcher />
              {user && (
                <div className="topbar-user" title={user.email}>
                  <span className="topbar-user__avatar">{(user.full_name || user.username).slice(0, 1).toUpperCase()}</span>
                  <span className="topbar-user__copy">
                    <strong>{user.full_name || user.username}</strong>
                    <small>{user.organization_id}</small>
                  </span>
                </div>
              )}
              <button type="button" className="topbar-btn" onClick={logout} aria-label={t('nav.logout')} title={t('nav.logout')}>
                <LogOut size={15} />
                <span className="topbar-btn__label">{t('nav.logout')}</span>
              </button>
            </div>
          </header>

          <main className="app-main">
            <Suspense fallback={<div className="app-loading">{t('common.loading')}</div>}>
              <Routes>
                <Route path="/" element={<RoleHomeRedirect />} />
                <Route path="/login" element={<RoleHomeRedirect />} />
                <Route path="/dashboard" element={<DashboardPage />} />
                <Route path="/contracts" element={<RequirePermission permission="contract.read"><ContractsPage /></RequirePermission>} />
                <Route path="/contracts/new" element={<RequirePermission permission="contract.create"><NewContractPage /></RequirePermission>} />
                <Route path="/requests" element={<RequirePermission permission="contract_request.read"><RequestsPage /></RequirePermission>} />
                <Route path="/contracts/:contractId" element={<RequirePermission permission="contract.read"><ContractsPage /></RequirePermission>} />
                <Route path="/contracts/:contractId/:tab" element={<RequirePermission permission="contract.read"><ContractsPage /></RequirePermission>} />
                <Route path="/approvals" element={<RequirePermission permission="contract.read"><ApprovalsPage /></RequirePermission>} />
                <Route path="/review-center" element={<RequirePermission permission="contract.review"><ReviewCenterPage /></RequirePermission>} />
                <Route path="/workflows" element={<RequirePermission permission="contract.read"><WorkflowsPage /></RequirePermission>} />
                <Route path="/workflows/:workflowId" element={<RequirePermission permission="contract.read"><WorkflowsPage /></RequirePermission>} />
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
        </div>

        <CommandPalette
          open={commandOpen}
          onClose={() => setCommandOpen(false)}
          navItems={flatNavItems}
          theme={theme}
          onToggleTheme={toggleTheme}
        />
        {can('user.manage') && (
          <SettingsModal isOpen={settingsOpen} onClose={closeSettings} headers={headers} />
        )}
        <Toaster />
      </div>
    </ErrorBoundary>
  );
}

interface NavGroup {
  key: string;
  label: string;
  items: Array<{ id: string; label: string; icon: CommandNavItem['icon']; badge?: number }>;
}

/**
 * Primary navigation aligned with docs/UX_FLOW_SPEC.md Q46:
 * Home · Inbox · Contracts · Post-Award · Insights · Admin
 */
function buildNavigation(t: ReturnType<typeof useTranslation>['t'], can: (permission: string) => boolean, unread: number): NavGroup[] {
  const groups: NavGroup[] = [
    {
      key: 'home',
      label: t('nav.home'),
      items: [
        { id: 'dashboard', label: t('nav.dashboard'), icon: LayoutDashboard },
      ],
    },
    {
      key: 'inbox',
      label: t('nav.inbox'),
      items: [
        ...(can('contract.read') ? [{ id: 'approvals', label: t('nav.approvals'), icon: CheckCircle2 }] : []),
        ...(can('contract.review') ? [{ id: 'review-center', label: t('nav.reviewCenter'), icon: ClipboardCheck }] : []),
        ...(can('contract.read') ? [{ id: 'workflows', label: t('nav.workflows'), icon: GitBranch }] : []),
        ...(can('contract.read') ? [{ id: 'notifications', label: t('nav.notifications'), icon: Bell, badge: unread }] : []),
      ],
    },
    {
      key: 'contracts',
      label: t('nav.contractsGroup'),
      items: [
        ...(can('contract.read') ? [{ id: 'contracts', label: t('nav.contracts'), icon: FileText }] : []),
        ...(can('contract_request.read') ? [{ id: 'requests', label: t('nav.requests'), icon: FilePlus2 }] : []),
      ],
    },
    {
      key: 'post-award',
      label: t('nav.postAward'),
      items: [
        ...(can('obligation.read') ? [{ id: 'obligations', label: t('nav.obligations'), icon: ClipboardCheck }] : []),
        ...(can('contract.read') ? [{ id: 'guarantees', label: t('nav.guarantees'), icon: Shield }] : []),
        ...(can('finance.read') ? [{ id: 'finances', label: t('nav.finances'), icon: RefreshCw }] : []),
      ],
    },
    {
      key: 'insights',
      label: t('nav.insightsGroup'),
      items: [
        ...(can('reporting.read') ? [{ id: 'reporting', label: t('nav.reporting'), icon: BarChart3 }] : []),
        ...(can('intelligence.read') ? [{ id: 'intelligence', label: t('nav.intelligence'), icon: Brain }] : []),
        ...(can('user.manage') ? [{ id: 'audit', label: t('nav.audit'), icon: Activity }] : []),
      ],
    },
    {
      key: 'admin',
      label: t('nav.adminGroup'),
      items: [
        ...(can('user.manage') ? [{ id: 'admin', label: t('nav.admin'), icon: Settings }] : []),
        ...(can('user.manage') ? [{ id: 'users', label: t('admin.orgUsers'), icon: Users }] : []),
        ...(can('data.import') ? [{ id: 'imports', label: t('system.importData'), icon: Upload }] : []),
        ...(can('user.manage') ? [{ id: 'integrations', label: t('system.integrations'), icon: Plug }] : []),
        ...(can('user.manage') ? [{ id: 'system', label: t('system.health'), icon: Activity }] : []),
      ],
    },
  ];
  return groups.filter(group => group.items.length > 0);
}
