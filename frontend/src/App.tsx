import React, { useState, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { 
  Shield, FileText, GitBranch, Users, CheckCircle2, XCircle, 
  RefreshCw, LogOut, AlertCircle, Plus, UserPlus, Bell, Webhook, Activity,
BarChart3, Search, AlertTriangle, FileSearch, Brain, Wallet, ClipboardCheck, Settings, Mail, MessageSquare, Download, Upload, Plug, LayoutDashboard, Menu, X
} from 'lucide-react';
import { useDirection } from './hooks/useDirection';
import LanguageSwitcher from './components/LanguageSwitcher';
import FinancesTab from './components/FinancesTab';
import ObligationsTab from './components/ObligationsTab';
import ContractPanel from './components/ContractPanel';
import SettingsModal from './components/SettingsModal';
import SystemHealthTab from './components/SystemHealthTab';
import DataImportTab from './components/DataImportTab';
import IntegrationsTab from './components/IntegrationsTab';
import DashboardTab from './components/DashboardTab';
import type { ContractNode } from './components/ContractStructureEditor';
import type {
  AlertItem,
  ClauseAnalysisResult,
  ContractRiskAssessment,
  ContractTemplate,
  EmailDelivery,
  EmailDeliverySummary,
  GuaranteeWarning,
  NotificationItem,
  NotificationListResponse,
  OrganizationRiskSummary,
  ReportingOverview,
  SearchHit,
  SmsDelivery,
  SmsDeliverySummary,
  WebhookDelivery,
  WebhookDeliverySummary,
  WebhookSubscription,
} from './types/api';
import ContractStructureEditor from './components/ContractStructureEditor';
import GuaranteesTab from './components/GuaranteesTab';
import ApprovalInbox from './components/ApprovalInbox';
import AdminCenterTab from './components/AdminCenterTab';
import { api } from './api';
import ErrorBoundary from './components/ErrorBoundary';
import Toaster from './components/Toaster';
import { toast } from './toast';
import { downloadAuthenticated } from './download';

interface User {
  id: string;
  username: string;
  email: string;
  full_name: string;
  organization_id: string;
  roles?: string[];
  is_active?: boolean;
}

interface AuditItem {
  id: string;
  event_type: string;
  source_module: string;
  actor_id?: string;
  entity_type?: string;
  entity_id?: string;
  created_at: string;
}



interface WebhookSub {
  id: string;
  url: string;
  event_type: string;
  is_active?: boolean;
}

interface Contract {
  id: string;
  title: string;
  reference_number: string;
  counterparty: string;
  state: string;
  owner_id: string;
  organization_id: string;
  current_version_id?: string;
  created_at?: string;
  tags?: string[];
}

interface WorkflowStep {
  name: string;
  assigned_role: string;
  status: string;
  parallel_group_id?: string;
  delegated_to?: string;
  escalated_at?: string;
  decided_by?: string;
  comment?: string;
}

interface Workflow {
  id: string;
  contract_id: string;
  definition_id: string;
  status: string;
  current_step_number?: number;
  current_step?: string;
  current_step_role?: string;
  steps: WorkflowStep[];
}

export default function App() {
  const { t } = useTranslation();
  useDirection();
  const [token, setToken] = useState<string | null>(localStorage.getItem('eclms_token'));
  const [user, setUser] = useState<User | null>(null);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState<'dashboard' | 'contracts' | 'approvals' | 'workflows' | 'users' | 'admin' | 'notifications' | 'audit' | 'reporting' | 'intelligence' | 'finances' | 'obligations' | 'guarantees' | 'imports' | 'integrations' | 'system'>('dashboard');
  
  // Auth state
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');

  // Data state
  const [contracts, setContracts] = useState<Contract[]>([]);
  const [templates, setTemplates] = useState<ContractTemplate[]>([]);
  const [prepTemplate, setPrepTemplate] = useState<ContractTemplate | null>(null);
  const [prepFields, setPrepFields] = useState<Record<string, string>>({});
  const [prepTitle, setPrepTitle] = useState('');
  const [prepRef, setPrepRef] = useState('');
  const [prepCounterparty, setPrepCounterparty] = useState('');
  const [prepTags, setPrepTags] = useState('');
  const [workflows, setWorkflows] = useState<Record<string, Workflow>>({});
  const [users, setUsers] = useState<User[]>([]);
  const [roleOptions, setRoleOptions] = useState<Array<{ name: string; description?: string }>>([]);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [userEditName, setUserEditName] = useState('');
  const [userEditEmail, setUserEditEmail] = useState('');
  const [userEditRole, setUserEditRole] = useState('CONTRACT_MANAGER');
  const [userResetPassword, setUserResetPassword] = useState('');
  const [userMessage, setUserMessage] = useState('');
  const [confirmDeactivateId, setConfirmDeactivateId] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [webhooks, setWebhooks] = useState<WebhookSub[]>([]);
  const [webhookDeliveries, setWebhookDeliveries] = useState<Record<string, WebhookDeliverySummary>>({});
  const [emailDeliveries, setEmailDeliveries] = useState<EmailDeliverySummary | null>(null);
  const [smsDeliveries, setSmsDeliveries] = useState<SmsDeliverySummary | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditItem[]>([]);
  const [reporting, setReporting] = useState<ReportingOverview | null>(null);

  const [riskOverview, setRiskOverview] = useState<OrganizationRiskSummary | null>(null);
  const [contractRisk, setContractRisk] = useState<ContractRiskAssessment | null>(null);
  const [clauseAnalysis, setClauseAnalysis] = useState<ClauseAnalysisResult | null>(null);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchHit[]>([]);
  const [riskLoading, setRiskLoading] = useState(false);
  
  // Selected Contract & Workflow
  const [selectedWorkflowId, setSelectedWorkflowId] = useState<string | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isNavOpen, setIsNavOpen] = useState(false);
  const [workflowHistory, setWorkflowHistory] = useState<Array<{ from_state: string; to_state: string; reason?: string; actor_id?: string }>>([]);

  // Forms
  const [newTitle, setNewTitle] = useState('');
  const [newRef, setNewRef] = useState('');
  const [newCounterparty, setNewCounterparty] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newStructure, setNewStructure] = useState<ContractNode[]>([]);
  const [newTags, setNewTags] = useState('');
  const [newDefId, setNewDefId] = useState('contract-approval');
  
  const [newUsername, setNewUsername] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState('CONTRACT_MANAGER');

  const [transitionComment, setTransitionComment] = useState('');
  const [transitionStepName, setTransitionStepName] = useState('');
  const [pauseReason, setPauseReason] = useState('');
  const [delegateToUser, setDelegateToUser] = useState('');
  const [escalateRole, setEscalateRole] = useState('ADMIN');

  const [selectedContractId, setSelectedContractId] = useState<string | null>(null);

  const [contractSearch, setContractSearch] = useState('');
  const [contractStateFilter, setContractStateFilter] = useState('');
  const filteredContracts = contracts.filter(c => {
    const q = contractSearch.toLowerCase();
    const matchesText = !q || c.title.toLowerCase().includes(q) || c.reference_number.toLowerCase().includes(q) || (c.counterparty || '').toLowerCase().includes(q) || c.state.toLowerCase().includes(q) || (c.tags || []).some(tag => tag.toLowerCase().includes(q));
    const matchesState = !contractStateFilter || c.state === contractStateFilter;
    return matchesText && matchesState;
  });

  // Notifications / webhooks form
  const [whUrl, setWhUrl] = useState('');
  const [whEvent, setWhEvent] = useState('*');
  const [whSecret, setWhSecret] = useState('');

  // Memoized on the token so the object identity is stable across renders.
  // Every child receives this and several use it as an effect dependency; an
  // inline literal changed identity on every render, which is why those effects
  // needed dependency suppressions.
  const headers: Record<string, string> = useMemo(
    (): Record<string, string> => (token
      ? { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' }
      : { 'Content-Type': 'application/json' }),
    [token],
  );

  // The fetch helpers are component-local and recreated on render. Re-running
  // this bootstrap effect for each helper identity would create request loops;
  // token is the intentional lifecycle boundary for the authenticated shell.
  useEffect(() => {
    if (token) {
      fetchMe();
      fetchContracts();
      fetchTemplates();
      fetchUsers();
      fetchRoles();
      fetchNotifications();
      fetchWebhooks();
      fetchEmailDeliveries();
      fetchSmsDeliveries();
      fetchAudit();
      fetchReporting();
      fetchIntelligence();
    }
  // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    try {
      const res = await fetch('/api/v1/identity/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password })
      });
      const data = await res.json();
      if (data.success) {
        const t = data.data.access_token;
        localStorage.setItem('eclms_token', t);
        setToken(t);
      } else {
        setLoginError(data.error?.message || 'Login failed');
      }
    } catch (err: any) {
      setLoginError(err.message || 'Network error');
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('eclms_token');
    setToken(null);
    setUser(null);
    setPermissions([]);
  };

  const fetchMe = async () => {
    try {
      const data = await api<{ id: string; username: string; email: string; full_name: string; organization_id: string; roles?: string[] }>('/api/v1/identity/auth/me', {}, headers);
      if (data) {
        setUser({ ...data, id: data.id, username: data.username, email: data.email, full_name: data.full_name, organization_id: data.organization_id, roles: data.roles || [] });
        const access = await api<{ permissions: string[] }>('/api/v1/identity/auth/me/permissions', {}, headers);
        setPermissions(access.permissions || []);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const can = (permission: string) => Boolean(user?.roles?.includes('ADMIN') || permissions.includes(permission));

  useEffect(() => {
    const required: Record<string, string> = {
      users: 'user.manage', admin: 'user.manage', audit: 'user.manage', integrations: 'user.manage', system: 'user.manage',
      imports: 'data.import', finances: 'finance.read', reporting: 'reporting.read', intelligence: 'intelligence.read',
      contracts: 'contract.read', approvals: 'contract.read', workflows: 'contract.read', obligations: 'obligation.read', guarantees: 'contract.read', notifications: 'contract.read',
    };
    if (activeTab !== 'dashboard' && required[activeTab] && !can(required[activeTab])) setActiveTab('dashboard');
  }, [activeTab, permissions, user]);

  const fetchContracts = async () => {
    try {
      const data = await api<{ items: Contract[] }>('/api/v1/contracts?limit=200', {}, headers);
      setContracts(data.items || []);
    } catch (e) {
      console.error(e);
    }
  };

  const fetchTemplates = async () => {
    try {
      const data = await api<{ items: ContractTemplate[] }>('/api/v1/contracts/templates', {}, headers);
      setTemplates(data.items || []);
    } catch (e) {
      console.error(e);
    }
  };

  const fetchUsers = async () => {
    try {
      const data = await api<{ items: User[] }>('/api/v1/identity/users', {}, headers);
      setUsers(data.items || []);
    } catch (e) {
      console.error(e);
    }
  };

  const fetchRoles = async () => {
    try {
      const data = await api<{ roles: Array<{ name: string; description?: string }> }>('/api/v1/identity/roles', {}, headers);
      setRoleOptions(data.roles || []);
    } catch (e) { console.error(e); }
  };

  const fetchNotifications = async () => {
    try {
      const [data, warningData] = await Promise.all([
        api<NotificationListResponse>('/api/v1/notifications', {}, headers),
        api<{ items: GuaranteeWarning[] }>('/api/v1/contracts/guarantees/warnings?days=30', {}, headers),
      ]);
      const guaranteeNotifications: NotificationItem[] = (warningData?.items || []).map(item => ({
        id: `guarantee-${item.id}`,
        subject: item.warning === 'RELEASE_OVERDUE' ? 'Guarantee release overdue' : 'Guarantee expiry warning',
        body: `${item.guarantee_type} guarantee ${item.serial_number} requires attention before ${item.expires_on}.`,
        channel: 'in_app', is_read: false, created_at: item.created_at,
      }));
      setNotifications([...guaranteeNotifications, ...(data?.items || [])]);
    } catch (e) {
      console.error(e);
    }
  };

  const fetchWebhooks = async () => {
    try {
      const data = await api<{ items: WebhookSubscription[] }>('/api/v1/notifications/webhooks', {}, headers);
      setWebhooks(data.items || []);
      (data.items || []).forEach((w: WebhookSubscription) => fetchWebhookDeliveries(w.id));
    } catch (e) {
      console.error(e);
    }
  };

  const fetchWebhookDeliveries = async (webhookId: string) => {
    try {
      const data = await api<{ total: number; failed: number; items: WebhookDelivery[] }>(`/api/v1/notifications/webhooks/${webhookId}/deliveries?limit=25`, {}, headers);
      setWebhookDeliveries(prev => ({ ...prev, [webhookId]: { total: data.total || 0, failed: data.failed || 0, deliveries: data.items || [] } }));
    } catch (e) {
      console.error(e);
    }
  };

  const fetchEmailDeliveries = async () => {
    try {
      const data = await api<{ total: number; failed: number; sent: number; items: EmailDelivery[] }>('/api/v1/notifications/email/deliveries?limit=25', {}, headers);
      setEmailDeliveries({ total: data.total || 0, failed: data.failed || 0, sent: data.sent || 0, items: data.items || [] });
    } catch (e) {
      console.error(e);
    }
  };

  const fetchSmsDeliveries = async () => {
    try {
      const data = await api<{ total: number; failed: number; sent: number; items: SmsDelivery[] }>('/api/v1/notifications/sms/deliveries?limit=25', {}, headers);
      setSmsDeliveries({ total: data.total || 0, failed: data.failed || 0, sent: data.sent || 0, items: data.items || [] });
    } catch (e) {
      console.error(e);
    }
  };

  const fetchAudit = async () => {
    try {
      const data = await api<{ items: AuditItem[] }>('/api/v1/audit', {}, headers);
      setAuditLogs(data.items || []);
    } catch (e) {
      console.error(e);
    }
  };

  const fetchReporting = async () => {
    try {
      const data = await api<ReportingOverview>('/api/v1/reporting/overview', {}, headers);
      setReporting(data);
    } catch (e) {
      console.error(e);
    }
  };

  const fetchIntelligence = async () => {
    setRiskLoading(true);
    try {
      const [riskData, alertsData] = await Promise.all([
        api<OrganizationRiskSummary>('/api/v1/intelligence/risk/overview', {}, headers),
        api<{ alerts: AlertItem[]; total: number }>('/api/v1/intelligence/alerts', {}, headers),
      ]);
      if (riskData) setRiskOverview(riskData);
      if (alertsData) setAlerts(alertsData.alerts || []);
    } catch (e) {
      console.error(e);
    } finally {
      setRiskLoading(false);
    }
  };

  const handleAssessContractRisk = async (contractId: string) => {
    try {
      const data = await api<ContractRiskAssessment>(`/api/v1/intelligence/risk/contracts/${contractId}`, {}, headers);
      setContractRisk(data);
    } catch (e: any) {
      toast.error(e.message || 'Risk assessment failed');
    }
  };

  const handleAnalyzeClauses = async (contractId: string) => {
    try {
      const data = await api<ClauseAnalysisResult>(`/api/v1/intelligence/clauses/${contractId}`, {}, headers);
      setClauseAnalysis(data);
    } catch (e: any) {
      toast.error(e.message || 'Clause analysis failed');
    }
  };

  const handleSemanticSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    try {
      const data = await api<{ results: SearchHit[]; query: string }>(`/api/v1/intelligence/search?q=${encodeURIComponent(searchQuery)}&limit=10`, {}, headers);
      setSearchResults(data.results || []);
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const riskColor = (level: string) => {
    switch (level) {
      case 'CRITICAL': return { bg: '#fee2e2', color: '#991b1b' };
      case 'HIGH': return { bg: '#ffedd5', color: '#9a3412' };
      case 'MEDIUM': return { bg: '#fef3c7', color: '#92400e' };
      default: return { bg: '#dcfce7', color: '#166534' };
    }
  };

  const markNotificationRead = async (id: string) => {
    try {
      await api<unknown>(`/api/v1/notifications/${id}/read`, { method: 'POST' }, headers);
      setNotifications(prev => prev.map(n => n.id === id ? { ...n, is_read: true } : n));
    } catch (e) {
      console.error(e);
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await api<unknown>('/api/v1/notifications/read-all', { method: 'POST' }, headers);
      setNotifications(prev => prev.map(n => ({ ...n, is_read: true })));
    } catch (e) {
      console.error(e);
    }
  };

  const handleSubscribeWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api<unknown>('/api/v1/notifications/webhooks', {
        method: 'POST',
        headers,
        body: JSON.stringify({ url: whUrl, event_type: whEvent, secret: whSecret })
      }, headers);
      setWhUrl('');
      setWhSecret('');
      fetchWebhooks();
      toast.success('Webhook subscribed');
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleCreateContract = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api<unknown>('/api/v1/contracts', {
        method: 'POST',
        headers,
        body: JSON.stringify({ title: newTitle, reference_number: newRef, counterparty: newCounterparty, tags: newTags.split(',').map(tag => tag.trim()).filter(Boolean), content: newContent || null, structure: newStructure.length ? newStructure : null })
      }, headers);
      setNewTitle('');
      setNewRef('');
      setNewCounterparty('');
      setNewContent('');
      setNewStructure([]);
      setNewTags('');
      fetchContracts();
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const applyContractTemplate = (template: any) => {
    setPrepTemplate(template);
    setPrepFields(Object.fromEntries((template.fields || []).map((f: any) => [f.key, ''])));
    setPrepTitle(template.name || 'New contract');
    setPrepRef(`${String(template.contract_type || 'CONTRACT').slice(0, 8)}-2026-001`);
    setPrepCounterparty('');
    setPrepTags('');
    setSelectedContractId(null);
    setActiveTab('contracts');
  };

  const handleCreateFromTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prepTemplate) return;
    try {
      await api<unknown>('/api/v1/contracts/from-template', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          template_key: prepTemplate.key,
          title: prepTitle,
          reference_number: prepRef,
          counterparty: prepCounterparty,
          field_values: prepFields,
          tags: prepTags.split(',').map(tag => tag.trim()).filter(Boolean),
        })
      }, headers);
      setPrepTemplate(null);
      fetchContracts();
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api<unknown>('/api/v1/identity/users', {
        method: 'POST',
        headers,
        body: JSON.stringify({ username: newUsername, email: newEmail, full_name: newFullName, password: newPassword, role: newRole })
      }, headers);
      setNewUsername('');
      setNewEmail('');
      setNewFullName('');
      fetchUsers();
      toast.success('User created successfully');
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const selectUserForEdit = (u: User) => {
    setSelectedUserId(u.id);
    setUserEditName(u.full_name);
    setUserEditEmail(u.email);
    setUserEditRole(u.roles?.[0] || 'VIEWER');
    setUserResetPassword('');
    setUserMessage('');
  };

  const handleUserAction = async (path: string, options: RequestInit, message: string) => {
    try {
      await api<unknown>(path, { ...options, headers }, headers);
      await fetchUsers();
      setUserMessage(message);
    } catch (e: any) { setUserMessage(e.message || 'User action failed'); }
  };

  const saveUserProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUserId) return;
    await handleUserAction(`/api/v1/identity/users/${selectedUserId}`, { method: 'PATCH', body: JSON.stringify({ full_name: userEditName, email: userEditEmail }) }, 'User details saved.');
  };

  const saveUserRole = async () => {
    if (!selectedUserId) return;
    await handleUserAction(`/api/v1/identity/users/${selectedUserId}/roles`, { method: 'PUT', body: JSON.stringify({ roles: [userEditRole] }) }, 'Role updated.');
  };

  const resetSelectedPassword = async () => {
    if (!selectedUserId || userResetPassword.length < 8) { setUserMessage('Password must be at least 8 characters.'); return; }
    await handleUserAction(`/api/v1/identity/users/${selectedUserId}/password`, { method: 'POST', body: JSON.stringify({ password: userResetPassword }) }, 'Password replaced.');
    setUserResetPassword('');
  };

  const setSelectedStatus = async (userId: string, is_active: boolean) => {
    await handleUserAction(`/api/v1/identity/users/${userId}/status`, { method: 'POST', body: JSON.stringify({ is_active }) }, is_active ? 'User restored.' : 'User deactivated.');
    setConfirmDeactivateId(null);
  };

  const handleStartWorkflow = async (contractId: string, defId: string = 'contract-approval') => {
    try {
      const data = await api<Workflow>('/api/v1/workflows/start', {
        method: 'POST',
        headers,
        body: JSON.stringify({ contract_id: contractId, definition_id: defId })
      }, headers);
      setSelectedWorkflowId(data.id);
      setWorkflows(prev => ({ ...prev, [data.id]: data }));
      fetchContracts();
      setActiveTab('workflows');
    } catch (e: any) {
      toast.error(e.message || 'Failed to start workflow');
    }
  };

  const handleWorkflowTransition = async (workflowId: string, decision: 'APPROVE' | 'REJECT') => {
    try {
      const payload: any = { decision, comment: transitionComment };
      if (transitionStepName) payload.step_name = transitionStepName;

      const data = await api<Workflow>(`/api/v1/workflows/${workflowId}/transition`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload)
      }, headers);
      setWorkflows(prev => ({ ...prev, [workflowId]: data }));
      setTransitionComment('');
      setTransitionStepName('');
      fetchContracts();
      fetchWorkflowHistory(workflowId);
    } catch (e: any) {
      toast.error(e.message || 'Transition failed');
    }
  };

  const handleWorkflowPause = async (workflowId: string) => {
    if (!pauseReason) { toast.error('Enter a pause reason'); return; }
    try {
      const data = await api<Workflow>(`/api/v1/workflows/${workflowId}/pause`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ reason: pauseReason })
      }, headers);
      setWorkflows(prev => ({ ...prev, [workflowId]: data }));
      setPauseReason('');
      fetchWorkflowHistory(workflowId);
    } catch (e: any) { toast.error(e.message); }
  };

  const handleWorkflowResume = async (workflowId: string) => {
    try {
      const data = await api<Workflow>(`/api/v1/workflows/${workflowId}/resume`, {
        method: 'POST',
        headers
      }, headers);
      setWorkflows(prev => ({ ...prev, [workflowId]: data }));
      fetchWorkflowHistory(workflowId);
    } catch (e: any) { toast.error(e.message); }
  };

  const handleWorkflowDelegate = async (workflowId: string) => {
    if (!delegateToUser) { toast.error('Select a delegate user ID'); return; }
    try {
      const payload: any = { delegated_to: delegateToUser, comment: transitionComment };
      if (transitionStepName) payload.step_name = transitionStepName;
      const res = await fetch(`/api/v1/workflows/${workflowId}/delegate`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (data.success) {
        setWorkflows(prev => ({ ...prev, [workflowId]: data.data }));
        setDelegateToUser('');
        fetchWorkflowHistory(workflowId);
      } else { toast.error(data.error?.message || 'Request failed'); }
    } catch (e: any) { toast.error(e.message); }
  };

  const handleWorkflowEscalate = async (workflowId: string) => {
    try {
      const payload: any = { role: escalateRole, comment: transitionComment };
      if (transitionStepName) payload.step_name = transitionStepName;
      const res = await fetch(`/api/v1/workflows/${workflowId}/escalate`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (data.success) {
        setWorkflows(prev => ({ ...prev, [workflowId]: data.data }));
        fetchWorkflowHistory(workflowId);
      } else { toast.error(data.error?.message || 'Request failed'); }
    } catch (e: any) { toast.error(e.message); }
  };

  const fetchWorkflowHistory = async (workflowId: string) => {
    try {
      const res = await fetch(`/api/v1/workflows/${workflowId}/history`, { headers });
      const data = await res.json();
      if (data.success) setWorkflowHistory(data.data.items || []);
    } catch (e) { console.error(e); }
  };

  if (!token) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh', background: '#f8fafc', width: '100%' }}>
        <div style={{ background: '#fff', padding: '40px', borderRadius: '12px', boxShadow: '0 4px 12px rgba(0,0,0,0.08)', width: '400px', textAlign: 'left' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '24px' }}>
            <Shield size={36} color="#7c3aed" />
            <div>
               <h2 style={{ margin: 0, fontSize: '24px', color: '#1e293b' }}>{t('app.title')}</h2>
              <p style={{ fontSize: '14px', color: '#64748b' }}>{t('app.subtitle')}</p>
            </div>
          </div>
          {loginError && (
            <div style={{ background: '#fee2e2', color: '#991b1b', padding: '10px', borderRadius: '6px', marginBottom: '16px', fontSize: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <AlertCircle size={16} /> {loginError}
            </div>
          )}
          <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div>
<label htmlFor="username" style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>{t('login.username')}</label>
              <input 
                id="username"
                type="text" 
                value={username} 
                onChange={e => setUsername(e.target.value)} 
                style={{ width: '100%', padding: '10px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '14px', boxSizing: 'border-box' }} 
              />
            </div>
            <div>
                <label htmlFor="password" style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>{t('login.password')}</label>
              <input 
                id="password"
                type="password" 
                value={password} 
                onChange={e => setPassword(e.target.value)} 
                style={{ width: '100%', padding: '10px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '14px', boxSizing: 'border-box' }} 
              />
            </div>
            <button type="submit" style={{ background: '#7c3aed', color: '#fff', border: 'none', padding: '12px', borderRadius: '6px', fontWeight: 600, fontSize: '15px', cursor: 'pointer', marginTop: '8px' }}>
              {t('login.signIn')}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const navigationGroups = [
    {
      label: t('nav.workspace'),
      items: [
        { id: 'dashboard', label: t('nav.dashboard'), icon: LayoutDashboard },
        ...(can('contract.read') ? [{ id: 'contracts', label: t('nav.contracts'), icon: FileText }] : []),
        ...(can('contract.read') ? [{ id: 'approvals', label: t('nav.approvals'), icon: CheckCircle2 }] : []),
        ...(can('contract.read') ? [{ id: 'workflows', label: t('nav.workflows'), icon: GitBranch }] : []),
      ],
    },
    {
      label: t('nav.operations'),
      items: [
        ...(can('obligation.read') ? [{ id: 'obligations', label: t('nav.obligations'), icon: ClipboardCheck }] : []),
        ...(can('contract.read') ? [{ id: 'guarantees', label: t('nav.guarantees'), icon: Shield }] : []),
        ...(can('finance.read') ? [{ id: 'finances', label: t('nav.finances'), icon: Wallet }] : []),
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
  return (
    <ErrorBoundary>
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh', width: '100%', background: '#f8fafc', color: '#1e293b' }}>
      {/* Responsive application shell */}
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
          <button className="app-header__action" onClick={() => setActiveTab('notifications')} aria-label={t('nav.notifications')}>
            <Bell size={16} />
            <span className="app-header__action-label">{t('nav.notifications')}</span>
            {notifications.filter(n => !n.is_read).length > 0 && (
              <span className="notification-badge">{notifications.filter(n => !n.is_read).length}</span>
            )}
          </button>
          {can('user.manage') && <button className="app-header__action" onClick={() => setIsSettingsOpen(true)}>
            <Settings size={16} />
            <span className="app-header__action-label">{t('system.llmSettings')}</span>
          </button>}
          <LanguageSwitcher />
          <button className="app-header__action app-header__action--logout" onClick={handleLogout}>
            <LogOut size={16} />
            <span className="app-header__action-label">{t('nav.logout')}</span>
          </button>
          <button className="mobile-nav-toggle" onClick={() => setIsNavOpen(value => !value)} aria-expanded={isNavOpen} aria-controls="primary-navigation" aria-label={isNavOpen ? t('common.close') : t('common.menu')}>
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
                    const active = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        className={'navigation-item' + (active ? ' is-active' : '')}
                        onClick={() => { setActiveTab(tab.id as any); setIsNavOpen(false); }}
                        aria-current={active ? 'page' : undefined}
                      >
                        <Icon size={17} />
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </nav>
      </div>
      {/* Main Content */}
      <main style={{ padding: '32px', flex: 1, maxWidth: '1400px', width: '100%', boxSizing: 'border-box', margin: '0 auto' }}>

        {activeTab === 'dashboard' && (
          <DashboardTab
            reporting={reporting}
            riskOverview={riskOverview}
            alerts={alerts}
            notifications={notifications}
            contracts={contracts}
            onNavigate={tab => setActiveTab(tab as any)}
            onOpenContract={contractId => { setSelectedContractId(contractId); setActiveTab('contracts'); }}
            canImport={can('data.import')}
            canIntegrate={can('user.manage')}
          />
        )}

        {activeTab === 'approvals' && (
          <ApprovalInbox
            headers={headers}
            user={user}
            contracts={contracts}
            onOpenContract={contractId => { setSelectedContractId(contractId); setActiveTab('contracts'); }}
          />
        )}
        
        {/* CONTRACTS TAB */}
        {activeTab === 'contracts' && (
          <>
          {selectedContractId ? (
            <ContractPanel
              contractId={selectedContractId}
              headers={headers}
              onClose={() => setSelectedContractId(null)}
              onUpdated={fetchContracts}
            />
          ) : (
          <>
          <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '18px', marginBottom: '20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><div><h2 style={{ margin: 0, fontSize: '18px' }}>Contract Template Library</h2><p style={{ margin: '4px 0 0', color: '#64748b', fontSize: '13px' }}>Reusable structures for fields, clauses, reviewers, SLAs, and required guarantees.</p></div><button onClick={fetchTemplates} style={{ background: '#fff', border: '1px solid #cbd5e1', padding: '7px 11px', borderRadius: '6px', cursor: 'pointer' }}>Refresh templates</button></div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px', marginTop: '14px' }}>{templates.map(template => <div key={template.key} style={{ border: '1px solid #ddd6fe', background: '#faf5ff', borderRadius: '8px', padding: '12px' }}><strong style={{ color: '#4c1d95' }}>{template.name}</strong><span style={{ marginLeft: '8px', fontSize: '10px', color: '#6d28d9', fontWeight: 700 }}>{template.contract_type}</span><p style={{ fontSize: '12px', color: '#64748b', margin: '5px 0 9px' }}>{template.description}</p><div style={{ fontSize: '11px', color: '#475569' }}><strong>Fields:</strong> {(template.fields || []).map((f: any) => f.label).join(', ')}</div><div style={{ fontSize: '11px', color: '#475569', marginTop: '4px' }}><strong>Guarantees:</strong> {(template.required_guarantees || []).join(', ') || 'None'}</div><button type="button" onClick={() => applyContractTemplate(template)} style={{ marginTop: '10px', background: '#7c3aed', color: '#fff', border: 'none', borderRadius: '6px', padding: '7px 10px', cursor: 'pointer', fontSize: '12px', fontWeight: 600 }}>Use this template</button></div>)}</div>
          </section>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 380px', gap: '32px' }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                <h2 style={{ fontSize: '18px', margin: 0 }}>Active Contracts ({filteredContracts.length})</h2>
                <div style={{ display: 'flex', gap: '10px' }}>
                  <input
                    type="text"
                    placeholder="Search title / ref / counterparty / tag…"
                    value={contractSearch}
                    onChange={e => setContractSearch(e.target.value)}
                    style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', width: '260px' }}
                  />
                  <select value={contractStateFilter} onChange={e => setContractStateFilter(e.target.value)} style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', background: '#fff' }}>
                    <option value="">All states</option>
                    {Array.from(new Set(contracts.map(c => c.state))).map(s => <option key={s}>{s}</option>)}
                  </select>
                  <button onClick={fetchContracts} style={{ background: 'none', border: '1px solid #cbd5e1', padding: '6px 10px', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}>
                    <RefreshCw size={14} /> {t('common.refresh')}
                  </button>
                </div>
              </div>

              <div style={{ background: '#fff', borderRadius: '10px', border: '1px solid #e2e8f0', overflow: 'hidden' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px', textAlign: 'left' }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569', fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                      <th style={{ padding: '12px 16px' }}>Title / Ref</th>
                      <th style={{ padding: '12px 16px' }}>Counterparty</th>
                      <th style={{ padding: '12px 16px' }}>State</th>
                      <th style={{ padding: '12px 16px', textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredContracts.length === 0 ? (
                      <tr><td colSpan={4} style={{ padding: '32px', textAlign: 'center', color: '#94a3b8' }}>No contracts found. Adjust the filters or create one using the form.</td></tr>
                    ) : filteredContracts.map(c => (
                      <tr key={c.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '14px 16px' }}>
                          <div style={{ fontWeight: 600, color: '#0f172a' }}>{c.title}</div>
                          <div style={{ fontSize: '12px', color: '#64748b' }}>{c.reference_number}</div>
                          {(c.tags || []).length > 0 && <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginTop: '5px' }}>{c.tags!.map(tag => <span key={tag} style={{ background: '#ede9fe', color: '#5b21b6', borderRadius: '999px', padding: '2px 7px', fontSize: '10px' }}>{tag}</span>)}</div>}
                        </td>
                        <td style={{ padding: '14px 16px', color: '#334155' }}>{c.counterparty}</td>
                        <td style={{ padding: '14px 16px' }}>
                          <span style={{ 
                            padding: '4px 10px', borderRadius: '12px', fontSize: '12px', fontWeight: 600,
                            background: c.state === 'APPROVED' ? '#dcfce7' : c.state === 'REJECTED' ? '#fee2e2' : c.state === 'UNDER_REVIEW' ? '#fef3c7' : '#f1f5f9',
                            color: c.state === 'APPROVED' ? '#166534' : c.state === 'REJECTED' ? '#991b1b' : c.state === 'UNDER_REVIEW' ? '#92400e' : '#475569'
                          }}>
                            {c.state}
                          </span>
                        </td>
                        <td style={{ padding: '14px 16px', textAlign: 'right' }}>
                          <button 
                            onClick={() => setSelectedContractId(c.id)}
                            style={{ background: '#f1f5f9', color: '#7c3aed', border: '1px solid #e9d5ff', padding: '6px 12px', borderRadius: '6px', fontSize: '13px', fontWeight: 600, cursor: 'pointer', marginRight: '6px' }}
                          >
                            Manage
                          </button>
                          {c.state === 'DRAFT' && (
                            <button 
                              onClick={() => handleStartWorkflow(c.id, newDefId)}
                              style={{ background: '#7c3aed', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: '6px', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}
                            >
                              Start Workflow
                            </button>
                          )}
                          {c.state !== 'DRAFT' && (
                            <button 
                              onClick={() => setActiveTab('workflows')}
                              style={{ background: '#f1f5f9', color: '#334155', border: '1px solid #cbd5e1', padding: '6px 12px', borderRadius: '6px', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}
                            >
                              View Workflow
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Prepare From Template (Phase 6) */}
            {prepTemplate && (
              <div>
                <div style={{ background: '#faf5ff', padding: '24px', borderRadius: '10px', border: '1px solid #ddd6fe', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                    <h3 style={{ fontSize: '16px', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <FileText size={18} color="#7c3aed" /> Prepare from Template: {prepTemplate.name}
                    </h3>
                    <button type="button" onClick={() => setPrepTemplate(null)} style={{ background: '#fff', border: '1px solid #cbd5e1', padding: '6px 12px', borderRadius: '6px', fontSize: '13px', cursor: 'pointer' }}>Cancel</button>
                  </div>
                  <form onSubmit={handleCreateFromTemplate} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '12px' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Title
                          <input type="text" value={prepTitle} onChange={e => setPrepTitle(e.target.value)} required style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', marginTop: '4px' }} />
                        </label>
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Reference Number
                          <input type="text" value={prepRef} onChange={e => setPrepRef(e.target.value)} required style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', marginTop: '4px' }} />
                        </label>
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Counterparty
                          <input type="text" value={prepCounterparty} onChange={e => setPrepCounterparty(e.target.value)} required placeholder="e.g. Acme Corp" style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', marginTop: '4px' }} />
                        </label>
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Tags
                          <input type="text" value={prepTags} onChange={e => setPrepTags(e.target.value)} placeholder="e.g. procurement, 2026" style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', marginTop: '4px' }} />
                        </label>
                      </div>
                    </div>
                    <div style={{ borderTop: '1px solid #e9d5ff', paddingTop: '14px' }}>
                      <div style={{ fontSize: '12px', fontWeight: 700, color: '#4c1d95', marginBottom: '10px' }}>Commercial fields (required fields are validated by the template)</div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '12px' }}>
                        {(prepTemplate.fields || []).map((field: any) => (
                          <div key={field.key}>
                            <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>
                              {field.label}{field.required !== false && <span style={{ color: '#dc2626' }}> *</span>}
                              <input
                                type="text"
                                value={prepFields[field.key] ?? ''}
                                onChange={e => setPrepFields({ ...prepFields, [field.key]: e.target.value })}
                                style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', marginTop: '4px' }}
                              />
                            </label>
                          </div>
                        ))}
                      </div>
                    </div>
                    {(prepTemplate.required_guarantees || []).length > 0 && (
                      <div style={{ fontSize: '12px', color: '#6d28d9', background: '#f5f3ff', border: '1px dashed #ddd6fe', borderRadius: '6px', padding: '8px 10px' }}>
                        After creation, register the required guarantees: <strong>{(prepTemplate.required_guarantees || []).join(', ')}</strong>
                      </div>
                    )}
                    <button type="submit" style={{ background: '#7c3aed', color: '#fff', border: 'none', padding: '9px 16px', borderRadius: '6px', fontSize: '13px', fontWeight: 600, cursor: 'pointer', alignSelf: 'flex-start' }}>Create contract from template</button>
                  </form>
                </div>
              </div>
            )}

            {/* Create Contract Form */}
            <div>
              <div style={{ background: '#fff', padding: '24px', borderRadius: '10px', border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
                <h3 style={{ fontSize: '16px', margin: '0 0 16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Plus size={18} color="#7c3aed" /> New Contract
                </h3>
                <form onSubmit={handleCreateContract} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Title
                      <input type="text" value={newTitle} onChange={e => setNewTitle(e.target.value)} required placeholder="e.g. Master Services Agreement" style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', marginTop: '4px' }} />
                    </label>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Reference Number
                      <input type="text" value={newRef} onChange={e => setNewRef(e.target.value)} required placeholder="e.g. MSA-2026-001" style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', marginTop: '4px' }} />
                    </label>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Counterparty
                      <input type="text" value={newCounterparty} onChange={e => setNewCounterparty(e.target.value)} required placeholder="e.g. Acme Corp" style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', marginTop: '4px' }} />
                    </label>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Tags
                      <input type="text" value={newTags} onChange={e => setNewTags(e.target.value)} placeholder="e.g. construction, priority, 2026" style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', marginTop: '4px' }} />
                    </label>
                    <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '4px' }}>Separate tags with commas.</div>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Contract content
                      <textarea value={newContent} onChange={e => setNewContent(e.target.value)} rows={8} placeholder="Use a template above or enter the initial contract structure…" style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '12px', boxSizing: 'border-box', resize: 'vertical', fontFamily: 'inherit', marginTop: '4px' }} />
                    </label>
                  </div>
                  {newStructure.length > 0 && <ContractStructureEditor value={newStructure} onChange={value => { setNewStructure(value); setNewContent(''); }} />}
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Initial Workflow Blueprint
                    <select value={newDefId} onChange={e => setNewDefId(e.target.value)} style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', background: '#fff', marginTop: '4px' }}>
                      <option value="contract-approval">Standard Approval (Sequential)</option>
                      <option value="contract-approval-parallel">Parallel Review (Legal + Compliance)</option>
                      <option value="contract-approval-conditional">Conditional (CFO if Acme)</option>
                    </select>
                    </label>
                  </div>
                  <button type="submit" style={{ background: '#7c3aed', color: '#fff', border: 'none', padding: '10px', borderRadius: '6px', fontWeight: 600, fontSize: '14px', cursor: 'pointer', marginTop: '6px' }}>
                    Create Contract
                  </button>
                </form>
              </div>
            </div>
          </div>
          </>)}
          </>)}
        {/* WORKFLOWS TAB */}
        {activeTab === 'workflows' && (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <h2 style={{ fontSize: '18px', margin: 0 }}>Workflow & Approval Engine</h2>
              <div style={{ display: 'flex', gap: '10px' }}>
                <input 
                  type="text" 
                  placeholder="Enter Workflow ID" 
                  value={selectedWorkflowId || ''} 
                  onChange={e => setSelectedWorkflowId(e.target.value)} 
                  style={{ padding: '6px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', width: '280px' }} 
                />
                <button 
                  onClick={() => { if (selectedWorkflowId) { fetchWorkflowHistory(selectedWorkflowId); fetch(`/api/v1/workflows/${selectedWorkflowId}`, { headers }).then(r=>r.json()).then(d => { if(d.success) setWorkflows(prev=>({...prev, [selectedWorkflowId]: d.data})) }); } }}
                  style={{ background: '#7c3aed', color: '#fff', border: 'none', padding: '6px 14px', borderRadius: '6px', fontWeight: 600, fontSize: '13px', cursor: 'pointer' }}
                >
                  Load Workflow
                </button>
              </div>
            </div>

            {selectedWorkflowId && workflows[selectedWorkflowId] ? (() => {
              const wf = workflows[selectedWorkflowId];
              return (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 380px', gap: '32px' }}>
                  <div style={{ background: '#fff', padding: '24px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', borderBottom: '1px solid #f1f5f9', paddingBottom: '16px' }}>
                      <div>
                        <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>WORKFLOW INSTANCE</div>
                        <div style={{ fontFamily: 'monospace', fontSize: '15px', fontWeight: 600, color: '#0f172a' }}>{wf.id}</div>
                      </div>
                      <span style={{ 
                        padding: '6px 14px', borderRadius: '20px', fontSize: '13px', fontWeight: 600,
                        background: wf.status === 'APPROVED' ? '#dcfce7' : wf.status === 'REJECTED' ? '#fee2e2' : wf.status === 'PAUSED' ? '#fef3c7' : '#e0e7ff',
                        color: wf.status === 'APPROVED' ? '#166534' : wf.status === 'REJECTED' ? '#991b1b' : wf.status === 'PAUSED' ? '#92400e' : '#3730a3'
                      }}>
                        {wf.status}
                      </span>
                    </div>

                    <h3 style={{ fontSize: '15px', marginBottom: '16px' }}>Approval Steps & Status</h3>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '24px' }}>
                      {wf.steps.map((s, idx) => (
                        <div key={idx} style={{ padding: '14px 16px', borderRadius: '8px', border: '1px solid #e2e8f0', background: s.name === wf.current_step ? '#faf5ff' : '#f8fafc', borderColor: s.name === wf.current_step ? '#d8b4fe' : '#e2e8f0' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <span style={{ fontWeight: 600, fontSize: '14px', color: '#0f172a' }}>{idx + 1}. {s.name}</span>
                              {s.parallel_group_id && <span style={{ background: '#e0e7ff', color: '#3730a3', fontSize: '11px', padding: '2px 6px', borderRadius: '4px' }}>Parallel: {s.parallel_group_id}</span>}
                            </div>
                            <span style={{ fontSize: '12px', fontWeight: 600, color: s.status === 'APPROVED' ? '#166534' : s.status === 'REJECTED' ? '#991b1b' : s.status === 'SKIPPED' ? '#64748b' : '#7c3aed' }}>
                              {s.status}
                            </span>
                          </div>
                          <div style={{ fontSize: '13px', color: '#64748b', display: 'flex', gap: '16px' }}>
                            <span>Role: <strong>{s.assigned_role}</strong></span>
                            {s.delegated_to && <span>Delegated To: <code>{s.delegated_to}</code></span>}
                            {s.decided_by && <span>Decided By: <code>{s.decided_by}</code></span>}
                          </div>
                          {s.comment && <div style={{ marginTop: '8px', fontSize: '13px', background: '#fff', padding: '6px 10px', borderRadius: '4px', border: '1px solid #cbd5e1', color: '#334155' }}>"{s.comment}"</div>}
                        </div>
                      ))}
                    </div>

                    <h3 style={{ fontSize: '15px', marginBottom: '12px' }}>Execution History Log</h3>
                    <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0', maxHeight: '200px', overflowY: 'auto', fontSize: '13px' }}>
                      {workflowHistory.length === 0 ? (
                        <div style={{ color: '#94a3b8', textAlign: 'center', padding: '10px' }}>Click "Load Workflow History" below to view audit trail.</div>
                      ) : workflowHistory.map((h, i) => (
                        <div key={i} style={{ padding: '6px 0', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between' }}>
                          <span><strong>{h.from_state}</strong> → <strong>{h.to_state}</strong> ({h.reason || 'no comment'})</span>
                          <span style={{ color: '#64748b', fontSize: '11px' }}>{h.actor_id}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Workflow Control Actions */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                    {wf.status === 'RUNNING' && (
                      <div style={{ background: '#fff', padding: '20px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                        <h3 style={{ fontSize: '15px', margin: '0 0 14px' }}>Step Decision</h3>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                          <div>
                            <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Target Step Name (Optional for Parallel)
                              <input type="text" placeholder="e.g. Legal Review" value={transitionStepName} onChange={e => setTransitionStepName(e.target.value)} style={{ display: 'block', width: '100%', padding: '8px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', marginTop: '4px' }} />
                            </label>
                          </div>
                          <div>
                            <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Comment / Reason
                              <input type="text" placeholder="e.g. Approved per terms" value={transitionComment} onChange={e => setTransitionComment(e.target.value)} style={{ display: 'block', width: '100%', padding: '8px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', marginTop: '4px' }} />
                            </label>
                          </div>
                          <div style={{ display: 'flex', gap: '10px', marginTop: '4px' }}>
                            <button onClick={() => handleWorkflowTransition(wf.id, 'APPROVE')} style={{ flex: 1, background: '#16a34a', color: '#fff', border: 'none', padding: '10px', borderRadius: '6px', fontWeight: 600, cursor: 'pointer', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '6px' }}>
                              <CheckCircle2 size={16} /> Approve
                            </button>
                            <button onClick={() => handleWorkflowTransition(wf.id, 'REJECT')} style={{ flex: 1, background: '#dc2626', color: '#fff', border: 'none', padding: '10px', borderRadius: '6px', fontWeight: 600, cursor: 'pointer', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '6px' }}>
                              <XCircle size={16} /> Reject
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Phase 2 Advanced Controls */}
                    <div style={{ background: '#fff', padding: '20px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                      <h3 style={{ fontSize: '15px', margin: '0 0 14px' }}>Phase 2 Advanced Controls</h3>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                        {wf.status === 'RUNNING' && (
                          <div>
                            <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Pause Reason
                              <span style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
                                <input type="text" placeholder="Reason..." value={pauseReason} onChange={e => setPauseReason(e.target.value)} style={{ flex: 1, padding: '6px 8px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '12px' }} />
                                <button onClick={() => handleWorkflowPause(wf.id)} style={{ background: '#d97706', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: '6px', fontWeight: 600, fontSize: '12px', cursor: 'pointer' }}>Pause</button>
                              </span>
                            </label>
                          </div>
                        )}
                        {wf.status === 'PAUSED' && (
                          <button onClick={() => handleWorkflowResume(wf.id)} style={{ background: '#2563eb', color: '#fff', border: 'none', padding: '8px', borderRadius: '6px', fontWeight: 600, fontSize: '13px', cursor: 'pointer', width: '100%' }}>
                            Resume Workflow
                          </button>
                        )}
                        <div>
                            <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Delegate Step to User ID
                              <span style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
                                <input type="text" placeholder="User UUID..." value={delegateToUser} onChange={e => setDelegateToUser(e.target.value)} style={{ flex: 1, padding: '6px 8px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '12px' }} />
                                <button onClick={() => handleWorkflowDelegate(wf.id)} style={{ background: '#7c3aed', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: '6px', fontWeight: 600, fontSize: '12px', cursor: 'pointer' }}>Delegate</button>
                              </span>
                            </label>
                        </div>
                        <div>
                            <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Escalate Step to Role
                              <span style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
                                <select value={escalateRole} onChange={e => setEscalateRole(e.target.value)} style={{ flex: 1, padding: '6px 8px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '12px', background: '#fff' }}>
                                  <option value="ADMIN">ADMIN</option>
                                  <option value="CONTRACT_MANAGER">CONTRACT_MANAGER</option>
                                </select>
                                <button onClick={() => handleWorkflowEscalate(wf.id)} style={{ background: '#475569', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: '6px', fontWeight: 600, fontSize: '12px', cursor: 'pointer' }}>Escalate</button>
                              </span>
                            </label>
                        </div>
                        <button onClick={() => fetchWorkflowHistory(wf.id)} style={{ background: '#f1f5f9', color: '#334155', border: '1px solid #cbd5e1', padding: '8px', borderRadius: '6px', fontWeight: 600, fontSize: '13px', cursor: 'pointer', width: '100%', marginTop: '4px' }}>
                          Load Workflow History
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })() : (
              <div style={{ background: '#fff', padding: '48px', textAlign: 'center', borderRadius: '10px', border: '1px solid #e2e8f0', color: '#64748b' }}>
                Select a workflow from the Contracts tab or enter a Workflow ID above.
              </div>
            )}
          </div>
        )}

        {/* OBLIGATIONS TAB */}
        {activeTab === 'obligations' && (
          <ObligationsTab headers={headers} contracts={contracts} />
        )}

        {activeTab === 'guarantees' && <GuaranteesTab headers={headers} contracts={contracts} />}

        {/* FINANCE TAB */}
        {activeTab === 'finances' && (
          <FinancesTab headers={headers} contracts={contracts} />
        )}

        {activeTab === 'imports' && (
          <DataImportTab headers={headers} contracts={contracts} />
        )}

        {activeTab === 'integrations' && (
          <IntegrationsTab headers={headers} />
        )}

        {activeTab === 'admin' && (
          <AdminCenterTab user={user} users={users} headers={headers} onNavigate={tab => setActiveTab(tab as any)} onOpenSettings={() => setIsSettingsOpen(true)} />
        )}

        {/* USERS TAB */}
        {activeTab === 'users' && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 380px', gap: '32px' }}>
            <div>
              <h2 style={{ fontSize: '18px', marginBottom: '8px' }}>Organization Users & Roles</h2>
              <p style={{ color: '#64748b', fontSize: '13px', marginTop: 0 }}>Administrators can edit identity details, replace passwords, change roles, and deactivate or restore accounts. Deactivation preserves contract and audit history.</p>
              {userMessage && <div style={{ background: '#ecfdf5', color: '#166534', padding: '10px 12px', borderRadius: '6px', marginBottom: '12px', fontSize: '13px' }}>{userMessage}</div>}
              <div style={{ background: '#fff', borderRadius: '10px', border: '1px solid #e2e8f0', overflow: 'hidden' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px', textAlign: 'left' }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569', fontSize: '12px', textTransform: 'uppercase' }}>
                      <th style={{ padding: '12px 16px' }}>Full Name / Username</th>
                      <th style={{ padding: '12px 16px' }}>Email</th>
                      <th style={{ padding: '12px 16px' }}>Assigned Roles</th>
                      <th style={{ padding: '12px 16px' }}>Status</th>
                      <th style={{ padding: '12px 16px' }}>Actions</th>
                      <th style={{ padding: '12px 16px' }}>User ID</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map(u => (
                      <tr key={u.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '14px 16px' }}>
                          <div style={{ fontWeight: 600, color: '#0f172a' }}>{u.full_name}</div>
                          <div style={{ fontSize: '12px', color: '#64748b' }}>{u.username}</div>
                        </td>
                        <td style={{ padding: '14px 16px', color: '#334155' }}>{u.email}</td>
                        <td style={{ padding: '14px 16px' }}>
                          {u.roles?.map(r => (
                            <span key={r} style={{ background: '#e0e7ff', color: '#3730a3', fontSize: '11px', padding: '2px 8px', borderRadius: '10px', fontWeight: 600, marginRight: '4px' }}>
                              {r}
                            </span>
                          ))}
                        </td>
                        <td style={{ padding: '14px 16px', color: u.is_active === false ? '#b91c1c' : '#166534', fontWeight: 600 }}>{u.is_active === false ? 'Inactive' : 'Active'}</td>
                        <td style={{ padding: '14px 16px', whiteSpace: 'nowrap' }}>
                          <button type="button" onClick={() => selectUserForEdit(u)} style={{ marginRight: '6px', border: '1px solid #cbd5e1', background: '#fff', padding: '6px 9px', borderRadius: '5px', cursor: 'pointer' }}>Manage</button>
                          {u.is_active === false ? (
                            <button type="button" onClick={() => { selectUserForEdit(u); setSelectedStatus(u.id, true); }} style={{ border: '1px solid #86efac', background: '#f0fdf4', color: '#166534', padding: '6px 9px', borderRadius: '5px', cursor: 'pointer' }}>Restore</button>
                          ) : (
                            confirmDeactivateId === u.id ? <><button type="button" onClick={() => { selectUserForEdit(u); setSelectedStatus(u.id, false); }} style={{ border: '1px solid #fca5a5', background: '#fef2f2', color: '#b91c1c', padding: '6px 9px', borderRadius: '5px', cursor: 'pointer' }}>Confirm</button><button type="button" onClick={() => setConfirmDeactivateId(null)} style={{ marginLeft: '4px', border: 0, background: 'transparent', cursor: 'pointer' }}>Cancel</button></> : <button type="button" onClick={() => setConfirmDeactivateId(u.id)} style={{ border: '1px solid #fecaca', background: '#fff', color: '#b91c1c', padding: '6px 9px', borderRadius: '5px', cursor: 'pointer' }}>Deactivate</button>
                          )}
                        </td>
                        <td style={{ padding: '14px 16px' }}>
                          <code style={{ fontSize: '11px', background: '#f1f5f9', padding: '2px 6px', borderRadius: '4px' }}>{u.id}</code>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {selectedUserId && <div style={{ background: '#fff', padding: '20px', borderRadius: '10px', border: '1px solid #ddd6fe', marginTop: '16px' }}>
                <h3 style={{ margin: '0 0 14px', fontSize: '16px' }}>Manage selected user</h3>
                <form onSubmit={saveUserProfile} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: '10px', alignItems: 'end' }}>
                  <label style={{ fontSize: '12px', fontWeight: 600 }}>Full name<input value={userEditName} onChange={e => setUserEditName(e.target.value)} required style={{ display: 'block', width: '100%', marginTop: 4, padding: '8px', boxSizing: 'border-box' }} /></label>
                  <label style={{ fontSize: '12px', fontWeight: 600 }}>Email<input type="email" value={userEditEmail} onChange={e => setUserEditEmail(e.target.value)} required style={{ display: 'block', width: '100%', marginTop: 4, padding: '8px', boxSizing: 'border-box' }} /></label>
                  <button type="submit" style={{ background: '#4f46e5', color: '#fff', border: 0, padding: '9px 12px', borderRadius: '5px', cursor: 'pointer' }}>Save details</button>
                </form>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: '10px', alignItems: 'end', marginTop: '14px' }}>
                  <label style={{ fontSize: '12px', fontWeight: 600 }}>Role<select value={userEditRole} onChange={e => setUserEditRole(e.target.value)} style={{ display: 'block', width: '100%', marginTop: 4, padding: '8px' }}>{(roleOptions.length ? roleOptions : [{ name: 'CONTRACT_MANAGER' }, { name: 'ADMIN' }, { name: 'VIEWER' }]).map(r => <option key={r.name} value={r.name}>{r.name}</option>)}</select></label>
                  <label style={{ fontSize: '12px', fontWeight: 600 }}>New password<input type="password" value={userResetPassword} onChange={e => setUserResetPassword(e.target.value)} placeholder="At least 8 characters" style={{ display: 'block', width: '100%', marginTop: 4, padding: '8px', boxSizing: 'border-box' }} /></label>
                  <div><button type="button" onClick={saveUserRole} style={{ background: '#0f766e', color: '#fff', border: 0, padding: '9px 12px', borderRadius: '5px', cursor: 'pointer', marginRight: '5px' }}>Save role</button><button type="button" onClick={resetSelectedPassword} style={{ background: '#7c3aed', color: '#fff', border: 0, padding: '9px 12px', borderRadius: '5px', cursor: 'pointer' }}>Replace password</button></div>
                </div>
              </div>}
            </div>

            {/* Create User Form */}
            <div>
              <div style={{ background: '#fff', padding: '24px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                <h3 style={{ fontSize: '16px', margin: '0 0 16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <UserPlus size={18} color="#7c3aed" /> Provision User
                </h3>
                <form onSubmit={handleCreateUser} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Username
                      <input type="text" value={newUsername} onChange={e => setNewUsername(e.target.value)} required placeholder="e.g. jmanager" style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', marginTop: '4px' }} />
                    </label>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Email
                      <input type="email" value={newEmail} onChange={e => setNewEmail(e.target.value)} required placeholder="user@eclms.local" style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', marginTop: '4px' }} />
                    </label>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Full Name
                      <input type="text" value={newFullName} onChange={e => setNewFullName(e.target.value)} required placeholder="Jane Manager" style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', marginTop: '4px' }} />
                    </label>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Password
                      <input type="password" value={newPassword} onChange={e => setNewPassword(e.target.value)} required style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', marginTop: '4px' }} />
                    </label>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Role
                    <select value={newRole} onChange={e => setNewRole(e.target.value)} style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', background: '#fff', marginTop: '4px' }}>
                      <option value="CONTRACT_MANAGER">CONTRACT_MANAGER</option>
                      <option value="ADMIN">ADMIN</option>
                      <option value="VIEWER">VIEWER</option>
                      <option value="LEGAL">LEGAL</option>
                      <option value="FINANCE">FINANCE</option>
                      <option value="CONTRACT_ADVISOR">CONTRACT_ADVISOR</option>
                    </select>
                    </label>
                  </div>
                  <button type="submit" style={{ background: '#7c3aed', color: '#fff', border: 'none', padding: '10px', borderRadius: '6px', fontWeight: 600, fontSize: '14px', cursor: 'pointer', marginTop: '6px' }}>
                    Create User
                  </button>
                </form>
              </div>
            </div>
          </div>
        )}

      {/* NOTIFICATIONS & WEBHOOKS TAB */}
        {activeTab === 'notifications' && (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <h2 style={{ fontSize: '18px', margin: 0 }}>Notifications & Webhooks</h2>
              <button onClick={() => { fetchNotifications(); fetchWebhooks(); fetchEmailDeliveries(); fetchSmsDeliveries(); }} style={{ background: 'none', border: '1px solid #cbd5e1', padding: '6px 10px', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}>
                <RefreshCw size={14} /> {t('common.refresh')}
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 380px', gap: '32px' }}>
              {/* In-app notifications */}
              <div>
                <h3 style={{ fontSize: '15px', marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Bell size={16} color="#7c3aed" /> In-App Notifications
                  {notifications.filter(n => !n.is_read).length > 0 && (
                    <button
                      onClick={handleMarkAllRead}
                      style={{ marginLeft: 'auto', background: '#7c3aed', color: '#fff', border: 'none', padding: '4px 12px', borderRadius: '6px', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
                    >
                      Mark All Read
                    </button>
                  )}
                </h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {notifications.length === 0 ? (
                    <div style={{ background: '#fff', padding: '32px', textAlign: 'center', borderRadius: '10px', border: '1px solid #e2e8f0', color: '#94a3b8' }}>
                      No notifications yet. Workflow and contract events will appear here.
                    </div>
                  ) : notifications.map(n => (
                    <div key={n.id} onClick={() => markNotificationRead(n.id)} style={{
                      background: '#fff', padding: '14px 16px', borderRadius: '10px', border: '1px solid #e2e8f0',
                      cursor: 'pointer', opacity: n.is_read ? 0.6 : 1, borderLeft: n.is_read ? '4px solid #e2e8f0' : '4px solid #7c3aed'
                    }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                        <span style={{ fontWeight: 600, fontSize: '14px', color: '#0f172a' }}>{n.subject}</span>
                        <span style={{ fontSize: '11px', color: '#64748b', background: '#f1f5f9', padding: '2px 8px', borderRadius: '10px' }}>{n.channel}</span>
                      </div>
                      <div style={{ fontSize: '13px', color: '#475569' }}>{n.body}</div>
                      {!n.is_read && <div style={{ marginTop: '6px', fontSize: '11px', color: '#7c3aed', fontWeight: 600 }}>Click to mark as read</div>}
                    </div>
                  ))}
                </div>
              </div>

              {/* Webhook subscriptions */}
              <div>
                <div style={{ background: '#fff', padding: '24px', borderRadius: '10px', border: '1px solid #e2e8f0', marginBottom: '20px' }}>
                  <h3 style={{ fontSize: '16px', margin: '0 0 16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Webhook size={18} color="#7c3aed" /> Subscribe Webhook
                  </h3>
                  <form onSubmit={handleSubscribeWebhook} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Endpoint URL
                        <input type="text" value={whUrl} onChange={e => setWhUrl(e.target.value)} required placeholder="https://your-system.com/hook" style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', marginTop: '4px' }} />
                      </label>
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Event Type
                      <select value={whEvent} onChange={e => setWhEvent(e.target.value)} style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', background: '#fff', marginTop: '4px' }}>
                        <option value="*">All events (*)</option>
                        <option value="contract.created">contract.created</option>
                        <option value="contract.state_changed">contract.state_changed</option>
                        <option value="workflow.started">workflow.started</option>
                        <option value="workflow.step_decided">workflow.step_decided</option>
                        <option value="workflow.paused">workflow.paused</option>
                        <option value="document.uploaded">document.uploaded</option>
                      </select>
                      </label>
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Signing Secret
                        <input type="password" value={whSecret} onChange={e => setWhSecret(e.target.value)} required placeholder="min 6 characters" style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', marginTop: '4px' }} />
                      </label>
                    </div>
                    <button type="submit" style={{ background: '#7c3aed', color: '#fff', border: 'none', padding: '10px', borderRadius: '6px', fontWeight: 600, fontSize: '14px', cursor: 'pointer' }}>
                      Subscribe
                    </button>
                  </form>
                </div>

                <div style={{ background: '#fff', padding: '20px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                  <h3 style={{ fontSize: '15px', margin: '0 0 12px' }}>Active Webhooks</h3>
                  {webhooks.length === 0 ? (
                    <div style={{ fontSize: '13px', color: '#94a3b8', textAlign: 'center', padding: '12px' }}>No webhook subscriptions.</div>
                  ) : webhooks.map(w => {
                    const dlv = webhookDeliveries[w.id];

  return (
                    <div key={w.id} style={{ padding: '10px 12px', borderRadius: '8px', border: '1px solid #e2e8f0', marginBottom: '8px', fontSize: '12px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <code style={{ background: '#f1f5f9', padding: '2px 6px', borderRadius: '4px' }}>{w.event_type}</code>
                        <span style={{ color: w.is_active === false ? '#94a3b8' : '#16a34a', fontWeight: 600 }}>{w.is_active === false ? 'inactive' : 'active'}</span>
                      </div>
                      <div style={{ color: '#475569', marginTop: '4px', wordBreak: 'break-all' }}>{w.url}</div>
                      {dlv && (
                        <div style={{ marginTop: '8px', display: 'flex', gap: '12px', fontSize: '12px' }}>
                          <span style={{ color: '#64748b' }}>Deliveries: <strong>{dlv.total || 0}</strong></span>
                          <span style={{ color: (dlv.failed || 0) > 0 ? '#dc2626' : '#16a34a', fontWeight: 600 }}>
                            Failed: {dlv.failed || 0}
                          </span>
                          <button
                            onClick={() => fetchWebhookDeliveries(w.id)}
                            style={{ marginLeft: 'auto', background: '#f1f5f9', border: '1px solid #cbd5e1', padding: '2px 8px', borderRadius: '4px', fontSize: '11px', cursor: 'pointer' }}
                          >
                            Refresh
                          </button>
                        </div>
                      )}
                    </div>
                    );
                  })}
                </div>

                <div style={{ background: '#fff', padding: '20px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                  <h3 style={{ fontSize: '15px', margin: '0 0 12px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Mail size={16} color="#7c3aed" /> Email Deliveries
                  </h3>
                  {!emailDeliveries ? (
                    <div style={{ fontSize: '13px', color: '#94a3b8', textAlign: 'center', padding: '12px' }}>No email deliveries recorded.</div>
                  ) : (
                    <>
                      <div style={{ display: 'flex', gap: '16px', marginBottom: '12px', fontSize: '13px' }}>
                        <span style={{ color: '#64748b' }}>Total: <strong>{emailDeliveries.total || 0}</strong></span>
                        <span style={{ color: (emailDeliveries.failed || 0) > 0 ? '#dc2626' : '#16a34a', fontWeight: 600 }}>
                          Failed: {emailDeliveries.failed || 0}
                        </span>
                        <span style={{ color: '#16a34a' }}>Sent: {emailDeliveries.sent || 0}</span>
                        <button
                          onClick={fetchEmailDeliveries}
                          style={{ marginLeft: 'auto', background: '#f1f5f9', border: '1px solid #cbd5e1', padding: '2px 8px', borderRadius: '4px', fontSize: '11px', cursor: 'pointer' }}
                        >
                          Refresh
                        </button>
                      </div>
                      {emailDeliveries.items?.length === 0 ? (
                        <div style={{ fontSize: '12px', color: '#94a3b8', textAlign: 'center', padding: '8px' }}>No deliveries yet.</div>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '260px', overflowY: 'auto' }}>
                          {emailDeliveries.items?.map((d: any) => (
                            <div key={d.id} style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '12px' }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <span style={{ fontWeight: 600, color: '#0f172a' }}>{d.subject}</span>
                                <span style={{ color: d.status === 'sent' ? '#16a34a' : '#dc2626', fontWeight: 600 }}>{d.status}</span>
                              </div>
                              <div style={{ color: '#475569', marginTop: '2px' }}>{d.recipient_email}</div>
                              <div style={{ color: '#94a3b8', marginTop: '2px' }}>{d.event_type}{d.error ? ` · ${d.error}` : ''}</div>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>

                <div style={{ background: '#fff', padding: '20px', borderRadius: '10px', border: '1px solid #e2e8f0', marginTop: '20px' }}>
                  <h3 style={{ fontSize: '15px', margin: '0 0 12px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <MessageSquare size={16} color="#7c3aed" /> SMS Deliveries
                  </h3>
                  {!smsDeliveries ? (
                    <div style={{ fontSize: '13px', color: '#94a3b8', textAlign: 'center', padding: '12px' }}>No SMS deliveries recorded.</div>
                  ) : (
                    <>
                      <div style={{ display: 'flex', gap: '16px', marginBottom: '12px', fontSize: '13px' }}>
                        <span style={{ color: '#64748b' }}>Total: <strong>{smsDeliveries.total || 0}</strong></span>
                        <span style={{ color: (smsDeliveries.failed || 0) > 0 ? '#dc2626' : '#16a34a', fontWeight: 600 }}>
                          Failed: {smsDeliveries.failed || 0}
                        </span>
                        <span style={{ color: '#16a34a' }}>Sent: {smsDeliveries.sent || 0}</span>
                        <button
                          onClick={fetchSmsDeliveries}
                          style={{ marginLeft: 'auto', background: '#f1f5f9', border: '1px solid #cbd5e1', padding: '2px 8px', borderRadius: '4px', fontSize: '11px', cursor: 'pointer' }}
                        >
                          Refresh
                        </button>
                      </div>
                      {smsDeliveries.items?.length === 0 ? (
                        <div style={{ fontSize: '12px', color: '#94a3b8', textAlign: 'center', padding: '8px' }}>No deliveries yet.</div>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '260px', overflowY: 'auto' }}>
                          {smsDeliveries.items?.map((d: any) => (
                            <div key={d.id} style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '12px' }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <span style={{ fontWeight: 600, color: '#0f172a' }}>{d.recipient_phone}</span>
                                <span style={{ color: d.status === 'sent' ? '#16a34a' : '#dc2626', fontWeight: 600 }}>{d.status}</span>
                              </div>
                              <div style={{ color: '#475569', marginTop: '2px' }}>{d.body}</div>
                              <div style={{ color: '#94a3b8', marginTop: '2px' }}>{d.event_type}{d.error ? ` · ${d.error}` : ''}</div>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* AUDIT TRAIL TAB */}
        {activeTab === 'audit' && (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <div>
                <h2 style={{ fontSize: '18px', margin: 0 }}>Immutable Audit Trail (Article VIII)</h2>
                <p style={{ fontSize: '13px', color: '#64748b', margin: '4px 0 0' }}>Append-only record of all system events and domain transitions.</p>
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button onClick={fetchAudit} style={{ background: 'none', border: '1px solid #cbd5e1', padding: '6px 10px', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}>
                  <RefreshCw size={14} /> {t('common.refresh')}
                </button>
                <button onClick={() => downloadAuthenticated('/api/v1/audit/export.csv?limit=500', { Authorization: `Bearer ${token}` }, `audit_export_${Date.now()}.csv`)} style={{ background: 'none', border: '1px solid #cbd5e1', padding: '6px 10px', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}>
                  <Download size={14} /> Export CSV
                </button>
              </div>
            </div>

            <div style={{ background: '#fff', borderRadius: '10px', border: '1px solid #e2e8f0', overflow: 'hidden' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', textAlign: 'left' }}>
                <thead>
                  <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569' }}>
                    <th style={{ padding: '12px 16px' }}>Timestamp</th>
                    <th style={{ padding: '12px 16px' }}>Event Type</th>
                    <th style={{ padding: '12px 16px' }}>Module</th>
                    <th style={{ padding: '12px 16px' }}>Entity</th>
                    <th style={{ padding: '12px 16px' }}>Actor ID</th>
                  </tr>
                </thead>
                <tbody>
                  {auditLogs.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ padding: '32px', textAlign: 'center', color: '#94a3b8' }}>No audit records found.</td>
                    </tr>
                  ) : auditLogs.map(a => (
                    <tr key={a.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '12px 16px', color: '#64748b', whiteSpace: 'nowrap' }}>{new Date(a.created_at).toLocaleString()}</td>
                      <td style={{ padding: '12px 16px' }}><code style={{ background: '#f1f5f9', padding: '2px 6px', borderRadius: '4px', color: '#7c3aed', fontWeight: 600 }}>{a.event_type}</code></td>
                      <td style={{ padding: '12px 16px', color: '#334155' }}>{a.source_module}</td>
                      <td style={{ padding: '12px 16px', color: '#475569' }}>{a.entity_type ? `${a.entity_type}: ${a.entity_id}` : '-'}</td>
                      <td style={{ padding: '12px 16px', color: '#64748b', fontFamily: 'monospace' }}>{a.actor_id || 'system'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ANALYTICS & REPORTING TAB */}
        {activeTab === 'reporting' && (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <div>
                <h2 style={{ fontSize: '18px', margin: 0 }}>Executive Intelligence & Analytics (RPT-022)</h2>
                <p style={{ fontSize: '13px', color: '#64748b', margin: '4px 0 0' }}>Read-optimized overview of operational, workflow, obligation, and financial metrics.</p>
              </div>
              <button onClick={fetchReporting} style={{ background: 'none', border: '1px solid #cbd5e1', padding: '6px 10px', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}>
                <RefreshCw size={14} /> {t('common.refresh')} Analytics
              </button>
              <button onClick={() => downloadAuthenticated('/api/v1/reporting/export.csv', headers, 'eclms-report.csv')} style={{ background: '#7c3aed', color: '#fff', border: 'none', padding: '6px 10px', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 600 }}>
                Download CSV
              </button>
            </div>

            {!reporting ? (
              <div style={{ background: '#fff', padding: '48px', textAlign: 'center', borderRadius: '10px', border: '1px solid #e2e8f0', color: '#64748b' }}>
                Loading analytics report...
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '24px' }}>
                {/* Contracts Card */}
                <div style={{ background: '#fff', padding: '24px', borderRadius: '10px', border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid #f1f5f9', paddingBottom: '12px' }}>
                    <h3 style={{ fontSize: '16px', margin: 0, display: 'flex', alignItems: 'center', gap: '8px', color: '#0f172a' }}>
                      <FileText size={18} color="#7c3aed" /> Contract Analytics
                    </h3>
                    <span style={{ fontSize: '20px', fontWeight: 700, color: '#7c3aed' }}>{reporting.contracts?.total_contracts || 0} Total</span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '16px', marginBottom: '16px' }}>
                    <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                      <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>Active Contracts</div>
                      <div style={{ fontSize: '22px', fontWeight: 700, color: '#166534', marginTop: '4px' }}>{reporting.contracts?.active || 0}</div>
                    </div>
                    <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                      <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>Avg Lifecycle (Days)</div>
                      <div style={{ fontSize: '22px', fontWeight: 700, color: '#3b82f6', marginTop: '4px' }}>{reporting.contracts?.avg_lifecycle_days ?? 'N/A'}</div>
                    </div>
                  </div>
                  <div style={{ fontSize: '13px', fontWeight: 600, color: '#475569', marginBottom: '8px' }}>Distribution by State:</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                    {Object.entries(reporting.contracts?.by_state || {}).map(([state, count]) => (
                      <span key={state} style={{ background: '#f1f5f9', padding: '4px 10px', borderRadius: '12px', fontSize: '12px', color: '#334155' }}>
                        <strong>{state}</strong>: {count as number}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Workflows Card */}
                <div style={{ background: '#fff', padding: '24px', borderRadius: '10px', border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid #f1f5f9', paddingBottom: '12px' }}>
                    <h3 style={{ fontSize: '16px', margin: 0, display: 'flex', alignItems: 'center', gap: '8px', color: '#0f172a' }}>
                      <GitBranch size={18} color="#7c3aed" /> Workflow Engine
                    </h3>
                    <span style={{ fontSize: '20px', fontWeight: 700, color: '#7c3aed' }}>{reporting.workflows?.total_workflows || 0} Total</span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '16px', marginBottom: '16px' }}>
                    <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                      <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>Avg Step Duration</div>
                      <div style={{ fontSize: '22px', fontWeight: 700, color: '#3b82f6', marginTop: '4px' }}>{reporting.workflows?.avg_step_days ?? 0} days</div>
                    </div>
                    <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                      <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>Approved Ratio</div>
                      <div style={{ fontSize: '22px', fontWeight: 700, color: '#166534', marginTop: '4px' }}>
                        {reporting.workflows?.total_workflows ? Math.round(((reporting.workflows?.by_status?.APPROVED || 0) / reporting.workflows.total_workflows) * 100) : 0}%
                      </div>
                    </div>
                  </div>
                  <div style={{ fontSize: '13px', fontWeight: 600, color: '#475569', marginBottom: '8px' }}>Status Breakdown:</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                    {Object.entries(reporting.workflows?.by_status || {}).map(([status, count]) => (
                      <span key={status} style={{ background: '#f1f5f9', padding: '4px 10px', borderRadius: '12px', fontSize: '12px', color: '#334155' }}>
                        <strong>{status}</strong>: {count as number}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Obligations Card */}
                <div style={{ background: '#fff', padding: '24px', borderRadius: '10px', border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid #f1f5f9', paddingBottom: '12px' }}>
                    <h3 style={{ fontSize: '16px', margin: 0, display: 'flex', alignItems: 'center', gap: '8px', color: '#0f172a' }}>
                      <CheckCircle2 size={18} color="#7c3aed" /> Obligation Tracking
                    </h3>
                    <span style={{ fontSize: '20px', fontWeight: 700, color: '#7c3aed' }}>{reporting.obligations?.total_obligations || 0} Total</span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '16px', marginBottom: '16px' }}>
                    <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                      <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>Overdue Obligations</div>
                      <div style={{ fontSize: '22px', fontWeight: 700, color: reporting.obligations?.overdue ? '#dc2626' : '#166534', marginTop: '4px' }}>
                        {reporting.obligations?.overdue || 0}
                      </div>
                    </div>
                    <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                      <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>SLA Compliance Rate</div>
                      <div style={{ fontSize: '22px', fontWeight: 700, color: '#3b82f6', marginTop: '4px' }}>
                        {reporting.obligations?.sla_compliance_rate !== null && reporting.obligations?.sla_compliance_rate !== undefined ? `${Math.round(reporting.obligations.sla_compliance_rate * 100)}%` : 'N/A'}
                      </div>
                    </div>
                  </div>
                  <div style={{ fontSize: '13px', fontWeight: 600, color: '#475569', marginBottom: '8px' }}>Obligation Statuses:</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                    {Object.entries(reporting.obligations?.by_status || {}).map(([st, cnt]) => (
                      <span key={st} style={{ background: '#f1f5f9', padding: '4px 10px', borderRadius: '12px', fontSize: '12px', color: '#334155' }}>
                        <strong>{st}</strong>: {cnt as number}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Finances Card */}
                <div style={{ background: '#fff', padding: '24px', borderRadius: '10px', border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid #f1f5f9', paddingBottom: '12px' }}>
                    <h3 style={{ fontSize: '16px', margin: 0, display: 'flex', alignItems: 'center', gap: '8px', color: '#0f172a' }}>
                      <Activity size={18} color="#7c3aed" /> Financial Exposure & Payments
                    </h3>
                    <span style={{ fontSize: '20px', fontWeight: 700, color: '#7c3aed' }}>${(reporting.finances?.total_value || 0).toLocaleString()} Value</span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px', marginBottom: '16px' }}>
                    <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                      <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 600 }}>Total Paid</div>
                      <div style={{ fontSize: '18px', fontWeight: 700, color: '#166534', marginTop: '4px' }}>${(reporting.finances?.paid || 0).toLocaleString()}</div>
                    </div>
                    <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                      <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 600 }}>Active Exposure</div>
                      <div style={{ fontSize: '18px', fontWeight: 700, color: '#d97706', marginTop: '4px' }}>${(reporting.finances?.active_exposure || 0).toLocaleString()}</div>
                    </div>
                    <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                      <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 600 }}>Completion Rate</div>
                      <div style={{ fontSize: '18px', fontWeight: 700, color: '#3b82f6', marginTop: '4px' }}>
                        {reporting.finances?.payment_completion_rate !== null && reporting.finances?.payment_completion_rate !== undefined ? `${Math.round(reporting.finances.payment_completion_rate * 100)}%` : '0%'}
                      </div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#64748b', background: '#f8fafc', padding: '8px 12px', borderRadius: '6px' }}>
                    <span>Total Scheduled Installments: <strong>{reporting.finances?.total_payments || 0}</strong></span>
                    <span>Overdue Payments: <strong style={{ color: reporting.finances?.overdue_payments ? '#dc2626' : '#166534' }}>{reporting.finances?.overdue_payments || 0}</strong></span>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* INTELLIGENCE TAB */}
        {activeTab === 'intelligence' && (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <div>
                <h2 style={{ fontSize: '18px', margin: 0 }}>Intelligence & Optimization</h2>
                <p style={{ fontSize: '13px', color: '#64748b', margin: '4px 0 0' }}>Risk detection, clause analysis, semantic search, and predictive alerts.</p>
              </div>
              <button onClick={fetchIntelligence} style={{ background: 'none', border: '1px solid #cbd5e1', padding: '6px 10px', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}>
                <RefreshCw size={14} /> {t('common.refresh')} Intelligence
              </button>
            </div>

            {/* Risk Overview */}
            <div style={{ background: '#fff', padding: '24px', borderRadius: '10px', border: '1px solid #e2e8f0', marginBottom: '24px', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid #f1f5f9', paddingBottom: '12px' }}>
                <h3 style={{ fontSize: '16px', margin: 0, display: 'flex', alignItems: 'center', gap: '8px', color: '#0f172a' }}>
                  <AlertTriangle size={18} color="#d97706" /> Portfolio Risk Overview
                </h3>
                <div style={{ display: 'flex', gap: '20px', fontSize: '14px' }}>
                  <span>Contracts Assessed: <strong>{riskOverview?.total_contracts_assessed ?? 0}</strong></span>
                  <span>High/Critical: <strong style={{ color: (riskOverview?.high_or_critical_risk_contracts || 0) > 0 ? '#dc2626' : '#166534' }}>{riskOverview?.high_or_critical_risk_contracts ?? 0}</strong></span>
                  <span>Avg Score: <strong style={{ color: '#3b82f6' }}>{riskOverview?.average_portfolio_risk_score ?? 0}</strong></span>
                </div>
              </div>

              {riskLoading ? (
                <div style={{ color: '#64748b', fontSize: '13px' }}>Assessing portfolio risk...</div>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', textAlign: 'left' }}>
                    <thead>
                      <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569', fontSize: '11px', textTransform: 'uppercase' }}>
                        <th style={{ padding: '10px 12px' }}>Contract</th>
                        <th style={{ padding: '10px 12px' }}>State</th>
                        <th style={{ padding: '10px 12px' }}>Score</th>
                        <th style={{ padding: '10px 12px' }}>Risk Level</th>
                        <th style={{ padding: '10px 12px' }}>Factors</th>
                        <th style={{ padding: '10px 12px', textAlign: 'right' }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(riskOverview?.contracts || []).length === 0 ? (
                        <tr><td colSpan={6} style={{ padding: '24px', textAlign: 'center', color: '#94a3b8' }}>
                          No contracts to assess. Create contracts in the Contracts tab.
                        </td></tr>
                      ) : ((riskOverview ?? {}) as { contracts?: Array<{ contract_id: string; title: string; state: string; overall_score: number; risk_level: string; risk_factors_count?: number }> }).contracts!.map((c: any) => (
                        <tr key={c.contract_id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                          <td style={{ padding: '12px', fontWeight: 600, color: '#0f172a' }}>{c.title}</td>
                          <td style={{ padding: '12px', color: '#334155' }}>{c.state}</td>
                          <td style={{ padding: '12px', fontWeight: 700, color: '#3b82f6' }}>{c.overall_score}</td>
                          <td style={{ padding: '12px' }}>
                            <span style={{ padding: '3px 10px', borderRadius: '12px', fontSize: '11px', fontWeight: 700, background: riskColor(c.risk_level).bg, color: riskColor(c.risk_level).color }}>
                              {c.risk_level}
                            </span>
                          </td>
                          <td style={{ padding: '12px', color: '#64748b' }}>{c.risk_factors_count}</td>
                          <td style={{ padding: '12px', textAlign: 'right' }}>
                            <button
                              onClick={() => handleAssessContractRisk(c.contract_id)}
                              style={{ background: '#f1f5f9', color: '#7c3aed', border: '1px solid #e9d5ff', padding: '4px 10px', borderRadius: '6px', fontSize: '11px', fontWeight: 600, cursor: 'pointer', marginRight: '6px' }}
                            >
                              Assess
                            </button>
                            <button
                              onClick={() => handleAnalyzeClauses(c.contract_id)}
                              style={{ background: '#f1f5f9', color: '#334155', border: '1px solid #cbd5e1', padding: '4px 10px', borderRadius: '6px', fontSize: '11px', fontWeight: 600, cursor: 'pointer' }}
                            >
                              Analyze Clauses
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Assessed Contract Detail */}
            {contractRisk && (
              <div style={{ background: '#fff', padding: '24px', borderRadius: '10px', border: '1px solid #e2e8f0', marginBottom: '24px', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid #f1f5f9', paddingBottom: '12px' }}>
                  <h3 style={{ fontSize: '16px', margin: 0, display: 'flex', alignItems: 'center', gap: '8px', color: '#0f172a' }}>
                    <AlertTriangle size={18} color="#d97706" /> Risk Assessment — Contract {contractRisk.entity_id?.slice(0, 8)}
                    <span style={{ padding: '3px 10px', borderRadius: '12px', fontSize: '11px', fontWeight: 700, background: riskColor(contractRisk.risk_level).bg, color: riskColor(contractRisk.risk_level).color }}>
                      {contractRisk.risk_level} · {contractRisk.overall_score}/100
                    </span>
                  </h3>
                  <button onClick={() => setContractRisk(null)} style={{ background: '#f1f5f9', border: '1px solid #cbd5e1', padding: '4px 10px', borderRadius: '6px', fontSize: '12px', cursor: 'pointer' }}>Dismiss</button>
                </div>
                {contractRisk.risk_factors?.length === 0 ? (
                  <div style={{ color: '#94a3b8', fontSize: '13px' }}>No material risk factors identified for this contract.</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {contractRisk.risk_factors.map((f: any, i: number) => (
                      <div key={i} style={{ padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0', borderLeft: '4px solid ' + riskColor(f.severity).color, background: '#f8fafc' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                          <span style={{ fontWeight: 700, fontSize: '12px', color: '#0f172a' }}>
                            <code style={{ background: '#f1f5f9', padding: '1px 6px', borderRadius: '4px', marginRight: '8px' }}>{f.category}</code>
                            {f.code}
                          </span>
                          <span style={{ padding: '2px 8px', borderRadius: '10px', fontSize: '10px', fontWeight: 700, background: riskColor(f.severity).bg, color: riskColor(f.severity).color }}>
                            {f.severity} · +{f.score_impact}
                          </span>
                        </div>
                        <div style={{ fontSize: '13px', color: '#334155' }}>{f.message}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Clauses + Search side-by-side */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px', marginBottom: '24px' }}>
              {/* Clause Analysis */}
              <div style={{ background: '#fff', padding: '24px', borderRadius: '10px', border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
                <h3 style={{ fontSize: '16px', margin: '0 0 14px', display: 'flex', alignItems: 'center', gap: '8px', color: '#0f172a' }}>
                  <FileSearch size={18} color="#7c3aed" /> Clause Analysis
                </h3>
                {!clauseAnalysis ? (
                  <div style={{ color: '#94a3b8', fontSize: '13px', textAlign: 'center', padding: '24px' }}>
                    Select "Analyze Clauses" on a contract above to parse its clauses.
                  </div>
                ) : (
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#64748b', marginBottom: '12px', background: '#f8fafc', padding: '8px 12px', borderRadius: '6px' }}>
                      <span>Version {clauseAnalysis.version_number} — {clauseAnalysis.total_clauses} clauses</span>
                      <span>High Risk: <strong style={{ color: clauseAnalysis.high_risk_clauses_count ? '#dc2626' : '#166534' }}>{clauseAnalysis.high_risk_clauses_count}</strong></span>
                    </div>
                    {clauseAnalysis.note && <div style={{ fontSize: '11px', color: '#94a3b8', marginBottom: '10px' }}>{clauseAnalysis.note}</div>}
                    {clauseAnalysis.missing_recommended_types?.length > 0 && (
                      <div style={{ marginBottom: '12px', fontSize: '12px' }}>
                        <span style={{ fontWeight: 600, color: '#92400e' }}>Missing recommended clauses:</span>{' '}
                        {clauseAnalysis.missing_recommended_types.map((m: string) => (
                          <span key={m} style={{ background: '#fef3c7', color: '#92400e', padding: '2px 8px', borderRadius: '10px', fontWeight: 600, marginRight: '4px', fontSize: '11px' }}>{m}</span>
                        ))}
                      </div>
                    )}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '320px', overflowY: 'auto' }}>
                      {clauseAnalysis.clauses?.map((cl: any, i: number) => (
                        <div key={i} style={{ padding: '10px 12px', borderRadius: '8px', border: '1px solid #e2e8f0', background: '#f8fafc' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                            <span style={{ fontWeight: 600, fontSize: '12px', color: '#0f172a' }}>{cl.title}</span>
                            <span style={{ padding: '2px 8px', borderRadius: '10px', fontSize: '10px', fontWeight: 700, background: riskColor(cl.risk_level).bg, color: riskColor(cl.risk_level).color }}>
                              {cl.risk_level}
                            </span>
                          </div>
                          <div style={{ fontSize: '11px', color: '#64748b' }}>{cl.analysis_notes}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Predictive Alerts */}
              <div style={{ background: '#fff', padding: '24px', borderRadius: '10px', border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
                <h3 style={{ fontSize: '16px', margin: '0 0 14px', display: 'flex', alignItems: 'center', gap: '8px', color: '#0f172a' }}>
                  <Bell size={18} color="#7c3aed" /> Predictive Alerts ({alerts.length})
                </h3>
                {alerts.length === 0 ? (
                  <div style={{ color: '#94a3b8', fontSize: '13px', textAlign: 'center', padding: '24px' }}>
                    No predictive alerts. Expiring contracts, due obligations, and high-risk contracts appear here.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '360px', overflowY: 'auto' }}>
                    {alerts.map((a, i) => (
                      <div key={i} style={{ padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0', borderLeft: '4px solid ' + (a.severity === 'CRITICAL' ? '#dc2626' : a.severity === 'HIGH' ? '#d97706' : a.severity === 'MEDIUM' ? '#d97706' : '#16a34a'), background: '#f8fafc' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                          <span style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: (a.severity === 'CRITICAL' ? '#dc2626' : a.severity === 'HIGH' ? '#d97706' : '#166534') }}>
                            {a.alert_type.replace('.', ' · ')}
                          </span>
                          <span style={{ padding: '2px 8px', borderRadius: '10px', fontSize: '10px', fontWeight: 700, background: riskColor(a.severity).bg, color: riskColor(a.severity).color }}>{a.severity}</span>
                        </div>
                        <div style={{ fontSize: '13px', color: '#334155' }}>{a.message}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Semantic Search */}
            <div style={{ background: '#fff', padding: '24px', borderRadius: '10px', border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
              <h3 style={{ fontSize: '16px', margin: '0 0 14px', display: 'flex', alignItems: 'center', gap: '8px', color: '#0f172a' }}>
                <Search size={18} color="#7c3aed" /> Semantic Contract Search
              </h3>
              <form onSubmit={handleSemanticSearch} style={{ display: 'flex', gap: '10px', marginBottom: '16px' }}>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="e.g. indemnification liability cap payment terms"
                  style={{ flex: 1, padding: '10px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '14px' }}
                />
                <button type="submit" style={{ background: '#7c3aed', color: '#fff', border: 'none', padding: '10px 18px', borderRadius: '6px', fontWeight: 600, cursor: 'pointer' }}>
                  Search
                </button>
              </form>
              {searchResults.length === 0 ? (
                <div style={{ color: '#94a3b8', fontSize: '13px', textAlign: 'center', padding: '16px' }}>
                  Search results appear here. Contracts must have version text content to be indexable.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {searchResults.map((r, i) => (
                    <div key={i} style={{ padding: '12px 14px', borderRadius: '8px', border: '1px solid #e2e8f0', background: '#f8fafc' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                        <span style={{ fontWeight: 600, fontSize: '14px', color: '#0f172a' }}>{r.title}</span>
                        <span style={{ background: '#e0e7ff', color: '#3730a3', fontSize: '11px', padding: '2px 8px', borderRadius: '10px', fontWeight: 700 }}>
                          {(r.similarity_score * 100).toFixed(1)}% match
                        </span>
                      </div>
                      <div style={{ fontSize: '12px', color: '#64748b' }}>{r.snippet}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'system' && (
          <SystemHealthTab headers={{ Authorization: `Bearer ${token}` }} />
        )}

       </main>
        <SettingsModal isOpen={isSettingsOpen} onClose={() => setIsSettingsOpen(false)} headers={{ Authorization: `Bearer ${token}` }} />
        <Toaster />
      </div>
    </ErrorBoundary>
    );
}
