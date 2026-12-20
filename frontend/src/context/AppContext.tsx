import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, setUnauthorizedHandler } from '../api';
import type {
  AlertItem,
  AuditItem,
  Contract,
  ContractTemplate,
  NotificationItem,
  NotificationListResponse,
  OrganizationRiskSummary,
  ReportingOverview,
  RoleDefinition,
  User,
  Workflow,
} from '../types/api';

interface AppContextValue {
  // Auth
  token: string | null;
  user: User | null;
  permissions: string[];
  headers: Record<string, string>;
  can: (permission: string) => boolean;
  login: (token: string) => void;
  logout: () => void;

  // Shared data
  contracts: Contract[];
  refreshContracts: () => Promise<void>;
  templates: ContractTemplate[];
  refreshTemplates: () => Promise<void>;
  users: User[];
  refreshUsers: () => Promise<void>;
  roleOptions: RoleDefinition[];
  refreshRoles: () => Promise<void>;
  notifications: NotificationItem[];
  refreshNotifications: () => Promise<void>;
  auditLogs: AuditItem[];
  refreshAudit: () => Promise<void>;
  reporting: ReportingOverview | null;
  reportingError: string | null;
  refreshReporting: () => Promise<void>;
  riskOverview: OrganizationRiskSummary | null;
  alerts: AlertItem[];
  refreshIntelligence: () => Promise<void>;

  // Workflow management
  startWorkflow: (contractId: string, definitionId?: string) => Promise<void>;
  workflowContractId: string | null;
  setWorkflowContractId: (id: string | null) => void;

  // Selection / navigation
  selectedContractId: string | null;
  setSelectedContractId: (id: string | null) => void;
  openContract: (id: string) => void;
  openWorkflow: (id: string) => void;

  // Settings modal (LLM configuration)
  settingsOpen: boolean;
  openSettings: () => void;
  closeSettings: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

// oxlint-disable-next-line react/only-export-components
export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}

// Refresh credentials are held by the HttpOnly cookie managed by the API.

export function AppProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [permissions, setPermissions] = useState<string[]>([]);

  const [contracts, setContracts] = useState<Contract[]>([]);
  const [templates, setTemplates] = useState<ContractTemplate[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [roleOptions, setRoleOptions] = useState<RoleDefinition[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditItem[]>([]);
  const [reporting, setReporting] = useState<ReportingOverview | null>(null);
  const [reportingError, setReportingError] = useState<string | null>(null);
  const [riskOverview, setRiskOverview] = useState<OrganizationRiskSummary | null>(null);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);

  const [selectedContractId, setSelectedContractId] = useState<string | null>(null);
  const [workflowContractId, setWorkflowContractId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const refreshPromiseRef = useRef<Promise<string | null> | null>(null);
  const hasBootstrappedRef = useRef(false);
  const attemptedHydrationRef = useRef(false);

  const headers = useMemo(
    (): Record<string, string> => (token ? { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } : { 'Content-Type': 'application/json' }),
    [token],
  );

  const can = useCallback(
    (permission: string) => Boolean(user?.roles?.includes('ADMIN') || permissions.includes(permission)),
    [user, permissions],
  );

  const login = useCallback((next: string) => {
    setToken(next);
  }, []);

  const logout = useCallback(() => {
    hasBootstrappedRef.current = false;
    void api('/api/v1/identity/auth/logout', { method: 'POST' }, headers).catch(() => undefined);
    setToken(null);
    setUser(null);
    setPermissions([]);
    setContracts([]);
    setTemplates([]);
    setNotifications([]);
    setUsers([]);
    setRoleOptions([]);
    setAuditLogs([]);
    setReporting(null);
    setReportingError(null);
    setRiskOverview(null);
    setAlerts([]);
  }, [headers]);

  const refreshAccessToken = useCallback(async (redirectOnFail = true): Promise<string | null> => {
    if (refreshPromiseRef.current) return refreshPromiseRef.current;
    const task = (async () => {
      try {
        const data = await api<{ access_token: string; refresh_token?: string }>('/api/v1/identity/auth/refresh', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        });
        setToken(data.access_token);
        return data.access_token;
      } catch {
        hasBootstrappedRef.current = false;
        setToken(null);
        setUser(null);
        setPermissions([]);
        if (redirectOnFail) navigate('/login');
        return null;
      } finally {
        refreshPromiseRef.current = null;
      }
    })();
    refreshPromiseRef.current = task;
    return task;
  }, [navigate]);

  useEffect(() => {
    setUnauthorizedHandler(() => refreshAccessToken(true));
    return () => setUnauthorizedHandler(null);
  }, [refreshAccessToken]);

  useEffect(() => {
    if (attemptedHydrationRef.current || token) return;
    attemptedHydrationRef.current = true;
    void refreshAccessToken(false);
  }, [refreshAccessToken, token]);

  const refreshContracts = useCallback(async () => {
    try {
      const data = await api<{ items: Contract[] }>('/api/v1/contracts?limit=200', {}, headers);
      setContracts(data.items || []);
    } catch (e) {
      console.error(e);
    }
  }, [headers]);

  const refreshTemplates = useCallback(async () => {
    try {
      const data = await api<{ items: ContractTemplate[] }>('/api/v1/contracts/templates', {}, headers);
      setTemplates(data.items || []);
    } catch (e) {
      console.error(e);
    }
  }, [headers]);

  const refreshUsers = useCallback(async () => {
    try {
      const data = await api<{ items: User[] }>('/api/v1/identity/users', {}, headers);
      setUsers(data.items || []);
    } catch (e) {
      console.error(e);
    }
  }, [headers]);

  const refreshRoles = useCallback(async () => {
    try {
      const data = await api<{ roles: RoleDefinition[] }>('/api/v1/identity/roles', {}, headers);
      setRoleOptions(data.roles || []);
    } catch (e) {
      console.error(e);
    }
  }, [headers]);

  const refreshNotifications = useCallback(async () => {
    try {
      const [data, warningData] = await Promise.all([
        api<NotificationListResponse>('/api/v1/notifications', {}, headers),
        api<{ items: Array<{ id: string; contract_id: string; guarantee_type: string; serial_number: string; warning: string; expires_on: string; created_at?: string }> }>('/api/v1/contracts/guarantees/warnings?days=30', {}, headers),
      ]);
      const guaranteeNotifications: NotificationItem[] = (warningData?.items || []).map(item => ({
        id: `guarantee-${item.id}`,
        subject: item.warning === 'RELEASE_OVERDUE' ? 'Guarantee release overdue' : 'Guarantee expiry warning',
        body: `${item.guarantee_type} guarantee ${item.serial_number} requires attention before ${item.expires_on}.`,
        channel: 'in_app',
        is_read: false,
        created_at: item.created_at,
      }));
      setNotifications([...guaranteeNotifications, ...(data?.items || [])]);
    } catch (e) {
      console.error(e);
    }
  }, [headers]);

  const refreshAudit = useCallback(async () => {
    try {
      const data = await api<{ items: AuditItem[] }>('/api/v1/audit', {}, headers);
      setAuditLogs(data.items || []);
    } catch (e) {
      console.error(e);
    }
  }, [headers]);

  const refreshReporting = useCallback(async () => {
    setReportingError(null);
    try {
      const [overview, trendRes] = await Promise.all([
        api<ReportingOverview>('/api/v1/reporting/overview', {}, headers),
        api<{ months?: ReportingOverview['trends'] }>('/api/v1/reporting/trends?months=6', {}, headers).catch(() => ({ months: [] })),
      ]);
      setReporting({ ...overview, trends: trendRes?.months || overview.trends || [] });
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Unable to load reporting data';
      setReportingError(message);
      console.error(e);
    }
  }, [headers]);

  const refreshIntelligence = useCallback(async () => {
    try {
      const [riskData, alertsData] = await Promise.all([
        api<OrganizationRiskSummary>('/api/v1/intelligence/risk/overview', {}, headers),
        api<{ alerts: AlertItem[]; total: number }>('/api/v1/intelligence/alerts', {}, headers),
      ]);
      if (riskData) setRiskOverview(riskData);
      if (alertsData) setAlerts(alertsData.alerts || []);
    } catch (e) {
      console.error(e);
    }
  }, [headers]);

  const startWorkflow = useCallback(async (contractId: string, definitionId = 'contract-approval') => {
    try {
      const data = await api<Workflow>('/api/v1/workflows/start', {
        method: 'POST',
        headers,
        body: JSON.stringify({ contract_id: contractId, definition_id: definitionId }),
      }, headers);
      setWorkflowContractId(data.id);
      await refreshContracts();
      navigate(`/workflows/${data.id}`);
    } catch (e) {
      console.error(e);
    }
  }, [headers, navigate, refreshContracts]);

  const openContract = useCallback((id: string) => {
    setSelectedContractId(id);
    navigate(`/contracts/${id}`);
  }, [navigate]);

  const openWorkflow = useCallback((id: string) => {
    setWorkflowContractId(id);
    navigate(`/workflows/${id}`);
  }, [navigate]);

  const openSettings = useCallback(() => setSettingsOpen(true), []);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);

  const isAuthenticated = Boolean(token);
  const headersRef = useRef(headers);
  headersRef.current = headers;

  useEffect(() => {
    if (!isAuthenticated) {
      hasBootstrappedRef.current = false;
      return;
    }
    if (hasBootstrappedRef.current) return;
    hasBootstrappedRef.current = true;
    const controller = new AbortController();
    const bootstrap = async () => {
      let isAdmin = false;
      let nextPermissions: string[] = [];
      try {
        const requestOptions = { signal: controller.signal };
        const me = await api<User>('/api/v1/identity/auth/me', requestOptions, headersRef.current);
        setUser(me);
        const access = await api<{ permissions: string[] }>('/api/v1/identity/auth/me/permissions', requestOptions, headersRef.current);
        nextPermissions = access.permissions || [];
        setPermissions(nextPermissions);
        isAdmin = Boolean(me.roles?.includes('ADMIN') || nextPermissions.includes('user.manage'));
      } catch (e) {
        if (controller.signal.aborted) {
          hasBootstrappedRef.current = false;
          return;
        }
        console.error(e);
      }
      if (controller.signal.aborted) {
        hasBootstrappedRef.current = false;
        return;
      }
      const hasPerm = (code: string) => isAdmin || nextPermissions.includes(code);
      await Promise.all([
        ...(hasPerm('contract.read') ? [refreshContracts(), refreshTemplates(), refreshNotifications()] : []),
        ...(hasPerm('reporting.read') ? [refreshReporting()] : []),
        ...(hasPerm('intelligence.read') ? [refreshIntelligence()] : []),
        ...(isAdmin ? [refreshUsers(), refreshRoles(), refreshAudit()] : []),
      ]);
    };
    void bootstrap();
    return () => {
      controller.abort();
      hasBootstrappedRef.current = false;
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated]);

  const value: AppContextValue = useMemo(
    () => ({
      token,
      user,
      permissions,
      headers,
      can,
      login,
      logout,
      contracts,
      refreshContracts,
      templates,
      refreshTemplates,
      users,
      refreshUsers,
      roleOptions,
      refreshRoles,
      notifications,
      refreshNotifications,
      auditLogs,
      refreshAudit,
      reporting,
      reportingError,
      refreshReporting,
      riskOverview,
      alerts,
      refreshIntelligence,
      startWorkflow,
      workflowContractId,
      setWorkflowContractId,
      selectedContractId,
      setSelectedContractId,
      openContract,
      openWorkflow,
      settingsOpen,
      openSettings,
      closeSettings,
    }),
    // Context value is intentionally recreated on every state change — the shell
    // and pages read from it directly. Exhaustive deps would list ~20 members;
    // narrowing is acceptable for this provider.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [token, user, permissions, headers, can, contracts, templates, users, roleOptions, notifications, auditLogs, reporting, reportingError, riskOverview, alerts, selectedContractId, workflowContractId, settingsOpen],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
