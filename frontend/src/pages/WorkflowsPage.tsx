import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, CheckCircle2, GitBranch, RefreshCw, XCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from '../toast';
import { api } from '../api';
import { useApp } from '../context/AppContext';
import { Card, EmptyState, PageHeader, StatusBadge } from '../components/ui';
import type { BadgeTone } from '../components/ui';
import type { Workflow, WorkflowHistoryItem } from '../types/api';

const roleLabel: Record<string, string> = {
  ADMIN: 'Administrator',
  EXECUTIVE_AUTHORITY: 'Executive authority',
  CONTRACT_MANAGER: 'Contract Manager',
  LEGAL: 'Legal Counsel',
  FINANCE: 'Finance Controller',
  CONTRACT_ADVISOR: 'Contract Advisor',
  VIEWER: 'Viewer',
};

const statusTone = (status: string): BadgeTone => {
  switch (status) {
    case 'APPROVED': return 'success';
    case 'REJECTED': return 'danger';
    case 'PAUSED': return 'warning';
    case 'RUNNING': return 'info';
    case 'ESCALATED': return 'warning';
    default: return 'neutral';
  }
};

const STATUS_FILTERS = ['ALL', 'RUNNING', 'PAUSED', 'APPROVED', 'REJECTED'] as const;

export default function WorkflowsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { workflowId: routeWorkflowId } = useParams<{ workflowId?: string }>();
  const { headers, contracts, workflowContractId, setWorkflowContractId, refreshContracts } = useApp();

  const [workflowList, setWorkflowList] = useState<Workflow[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  const [workflows, setWorkflows] = useState<Record<string, Workflow>>({});
  const [workflowHistory, setWorkflowHistory] = useState<WorkflowHistoryItem[]>([]);
  const [transitionComment, setTransitionComment] = useState('');
  const [transitionStepName, setTransitionStepName] = useState('');
  const [pauseReason, setPauseReason] = useState('');
  const [delegateToUser, setDelegateToUser] = useState('');
  const [escalateRole, setEscalateRole] = useState('ADMIN');
  const [escalatingOverdue, setEscalatingOverdue] = useState(false);

  const selectedWorkflowId = routeWorkflowId || workflowContractId || '';

  const contractMap = useMemo(
    () => new Map(contracts.map(c => [c.id, c])),
    [contracts],
  );

  const loadWorkflowList = useCallback(async () => {
    setListLoading(true);
    setListError('');
    try {
      const data = await api<{ items: Workflow[]; total: number }>('/api/v1/workflows?limit=100', {}, headers);
      const items = data.items || [];
      setWorkflowList(items);
      setWorkflows(prev => {
        const next = { ...prev };
        for (const item of items) next[item.id] = item;
        return next;
      });
    } catch (e: unknown) {
      setListError(e instanceof Error ? e.message : t('workflows.loadError'));
    } finally {
      setListLoading(false);
    }
  }, [headers, t]);

  const fetchWorkflowHistory = useCallback(async (workflowId: string) => {
    try {
      const data = await api<{ items: WorkflowHistoryItem[] }>(`/api/v1/workflows/${workflowId}/history`, {}, headers);
      setWorkflowHistory(data.items || []);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : t('workflows.loadError'));
    }
  }, [headers, t]);

  const loadWorkflow = useCallback(async (workflowId: string) => {
    try {
      const data = await api<Workflow>(`/api/v1/workflows/${workflowId}`, {}, headers);
      setWorkflows(prev => ({ ...prev, [workflowId]: data }));
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : t('workflows.loadError'));
    }
  }, [headers, t]);

  useEffect(() => {
    void loadWorkflowList();
  }, [loadWorkflowList]);

  useEffect(() => {
    if (routeWorkflowId && routeWorkflowId !== workflowContractId) {
      setWorkflowContractId(routeWorkflowId);
    }
  }, [routeWorkflowId, setWorkflowContractId, workflowContractId]);

  useEffect(() => {
    if (selectedWorkflowId) {
      void fetchWorkflowHistory(selectedWorkflowId);
      void loadWorkflow(selectedWorkflowId);
    }
  }, [fetchWorkflowHistory, loadWorkflow, selectedWorkflowId]);

  const openWorkflowDetail = (id: string) => {
    setWorkflowContractId(id);
    navigate(`/workflows/${id}`);
  };

  const closeWorkflowDetail = () => {
    setWorkflowContractId(null);
    navigate('/workflows');
  };

  const handleWorkflowTransition = async (workflowId: string, decision: 'APPROVE' | 'REJECT') => {
    try {
      const payload: { decision: string; comment: string; step_name?: string } = { decision, comment: transitionComment };
      if (transitionStepName) payload.step_name = transitionStepName;
      const data = await api<Workflow>(`/api/v1/workflows/${workflowId}/transition`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      }, headers);
      setWorkflows(prev => ({ ...prev, [workflowId]: data }));
      setTransitionComment('');
      setTransitionStepName('');
      toast.success(decision === 'APPROVE' ? t('page.contracts.approve') : t('page.contracts.reject'));
      await Promise.all([refreshContracts(), fetchWorkflowHistory(workflowId), loadWorkflowList()]);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : t('admin.transitionFailed'));
    }
  };

  const handleWorkflowPause = async (workflowId: string) => {
    if (!pauseReason.trim()) return;
    try {
      const data = await api<Workflow>(`/api/v1/workflows/${workflowId}/pause`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ reason: pauseReason }),
      }, headers);
      setWorkflows(prev => ({ ...prev, [workflowId]: data }));
      setPauseReason('');
      await Promise.all([fetchWorkflowHistory(workflowId), loadWorkflowList()]);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : t('admin.transitionFailed'));
    }
  };

  const handleWorkflowResume = async (workflowId: string) => {
    try {
      const data = await api<Workflow>(`/api/v1/workflows/${workflowId}/resume`, { method: 'POST', headers }, headers);
      setWorkflows(prev => ({ ...prev, [workflowId]: data }));
      await Promise.all([fetchWorkflowHistory(workflowId), loadWorkflowList()]);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : t('admin.transitionFailed'));
    }
  };

  const handleWorkflowDelegate = async (workflowId: string, stepName?: string) => {
    if (!delegateToUser.trim()) return;
    try {
      const payload: { delegated_to: string; comment: string; step_name?: string } = { delegated_to: delegateToUser, comment: transitionComment };
      if (stepName) payload.step_name = stepName;
      const data = await api<Workflow>(`/api/v1/workflows/${workflowId}/delegate`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      }, headers);
      setWorkflows(prev => ({ ...prev, [workflowId]: data }));
      setDelegateToUser('');
      await Promise.all([fetchWorkflowHistory(workflowId), loadWorkflowList()]);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : t('admin.transitionFailed'));
    }
  };

  const handleWorkflowEscalate = async (workflowId: string, stepName?: string) => {
    try {
      const payload: { role: string; comment: string; step_name?: string } = { role: escalateRole, comment: transitionComment };
      if (stepName) payload.step_name = stepName;
      const data = await api<Workflow>(`/api/v1/workflows/${workflowId}/escalate`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      }, headers);
      setWorkflows(prev => ({ ...prev, [workflowId]: data }));
      await Promise.all([fetchWorkflowHistory(workflowId), loadWorkflowList()]);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : t('admin.transitionFailed'));
    }
  };

  const handleEscalateOverdue = async () => {
    setEscalatingOverdue(true);
    try {
      const res = await api<{ escalated: number }>('/api/v1/workflows/escalate-overdue', { method: 'POST', headers }, headers);
      toast.success(t('page.contracts.escalateOverdueResult', { count: res.escalated ?? 0 }));
      await loadWorkflowList();
      if (selectedWorkflowId) {
        await Promise.all([loadWorkflow(selectedWorkflowId), fetchWorkflowHistory(selectedWorkflowId)]);
      }
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : t('page.contracts.escalateOverdueError'));
    } finally {
      setEscalatingOverdue(false);
    }
  };

  const filteredList = useMemo(
    () => workflowList.filter(item => statusFilter === 'ALL' || item.status === statusFilter),
    [statusFilter, workflowList],
  );

  const current = selectedWorkflowId ? workflows[selectedWorkflowId] : null;
  const currentContract = current ? contractMap.get(current.contract_id) : undefined;

  return (
    <div>
      <PageHeader
        title={t('page.contracts.workflowEngine')}
        subtitle={currentContract ? `${currentContract.title} · ${currentContract.reference_number}` : undefined}
        actions={
          <>
            {current && (
              <button type="button" className="topbar-btn" onClick={closeWorkflowDetail}>
                <ArrowLeft size={14} /> {t('workflows.backToList')}
              </button>
            )}
            <button type="button" className="topbar-btn" onClick={() => void loadWorkflowList()}>
              <RefreshCw size={14} /> {t('common.refresh')}
            </button>
            <button
              type="button"
              onClick={() => void handleEscalateOverdue()}
              disabled={escalatingOverdue}
              className="topbar-btn"
              style={{
                background: 'var(--color-warning-bg)',
                color: 'var(--color-warning-fg)',
                borderColor: 'var(--color-border-strong)',
                opacity: escalatingOverdue ? 0.7 : 1,
                fontWeight: 600,
              }}
            >
              <AlertTriangle size={14} /> {escalatingOverdue ? t('page.contracts.escalatingOverdue') : t('page.contracts.escalateOverdue')}
            </button>
          </>
        }
      />

      {current ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(300px, 380px)', gap: '20px', alignItems: 'start' }}>
          <Card>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', borderBottom: '1px solid var(--color-border)', paddingBottom: '14px', gap: '12px', flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontSize: '11px', color: 'var(--color-text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
                  {current.definition_id}
                </div>
                {currentContract ? (
                  <button
                    type="button"
                    onClick={() => navigate(`/contracts/${currentContract.id}`)}
                    style={{ background: 'none', border: 0, padding: 0, color: 'var(--color-accent)', fontSize: '16px', fontWeight: 700, cursor: 'pointer', textAlign: 'start' }}
                  >
                    {currentContract.title}
                  </button>
                ) : (
                  <div style={{ fontFamily: 'var(--font-mono)', fontSize: '14px', fontWeight: 600, color: 'var(--color-text-strong)' }}>{current.id}</div>
                )}
              </div>
              <StatusBadge tone={statusTone(current.status)}>{current.status}</StatusBadge>
            </div>

            <h3 style={{ fontSize: '15px', marginBottom: '14px' }}>{t('page.contracts.approvalSteps')}</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '22px' }}>
              {current.steps.map((s, idx) => (
                <div
                  key={`${s.name}-${idx}`}
                  style={{
                    padding: '13px 15px',
                    borderRadius: 'var(--radius-md)',
                    border: s.name === current.current_step ? '1px solid var(--color-accent-border)' : '1px solid var(--color-border)',
                    background: s.name === current.current_step ? 'var(--color-accent-soft)' : 'var(--color-bg)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px', gap: '8px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 600, fontSize: '13.5px', color: 'var(--color-text-strong)' }}>{idx + 1}. {s.name}</span>
                      {s.parallel_group_id && <StatusBadge tone="info">{t('page.contracts.parallel', { group: s.parallel_group_id })}</StatusBadge>}
                    </div>
                    <StatusBadge tone={statusTone(s.status)}>{s.status}</StatusBadge>
                  </div>
                  <div style={{ fontSize: '12.5px', color: 'var(--color-text-muted)', display: 'flex', gap: '14px', flexWrap: 'wrap' }}>
                    <span><strong>{roleLabel[s.assigned_role] || s.assigned_role}</strong></span>
                    {s.delegated_to && <span><code>{s.delegated_to}</code></span>}
                    {s.decided_by && <span><code>{s.decided_by}</code></span>}
                  </div>
                  {s.comment && (
                    <div style={{ marginTop: '8px', fontSize: '12.5px', background: 'var(--color-surface)', padding: '6px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--color-border)', color: 'var(--color-text)' }}>
                      “{s.comment}”
                    </div>
                  )}
                </div>
              ))}
            </div>

            <h3 style={{ fontSize: '15px', marginBottom: '10px' }}>{t('workflows.workflowHistory')}</h3>
            <div style={{ background: 'var(--color-bg)', padding: '12px', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', maxHeight: '220px', overflowY: 'auto', fontSize: '12.5px' }}>
              {workflowHistory.length === 0 ? (
                <div style={{ color: 'var(--color-text-muted)', textAlign: 'center', padding: '10px' }}>{t('workflows.historyPrompt')}</div>
              ) : workflowHistory.map((h, i) => (
                <div key={i} style={{ padding: '7px 0', borderBottom: '1px solid var(--color-border)', display: 'flex', justifyContent: 'space-between', gap: '12px' }}>
                  <span><strong>{h.from_state}</strong> → <strong>{h.to_state}</strong> ({h.reason || t('page.contracts.noComment')})</span>
                  <span style={{ color: 'var(--color-text-muted)', fontSize: '11px' }}>{h.actor_id}</span>
                </div>
              ))}
            </div>
          </Card>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {current.status === 'RUNNING' && (
              <Card>
                <h3 style={{ fontSize: '15px', marginBottom: '12px' }}>{t('page.contracts.stepDecision')}</h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <label htmlFor="targetStep" style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-muted)' }}>
                    {t('workflows.targetStepName')}
                    <input id="targetStep" type="text" placeholder={t('page.contracts.targetStepPlaceholder')} value={transitionStepName} onChange={e => setTransitionStepName(e.target.value)} style={{ display: 'block', width: '100%', padding: '8px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--color-border-strong)', fontSize: '13px', marginTop: '4px' }} />
                  </label>
                  <label htmlFor="decisionComment" style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-muted)' }}>
                    {t('workflows.commentReason')}
                    <input id="decisionComment" type="text" placeholder={t('page.contracts.commentPlaceholder')} value={transitionComment} onChange={e => setTransitionComment(e.target.value)} style={{ display: 'block', width: '100%', padding: '8px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--color-border-strong)', fontSize: '13px', marginTop: '4px' }} />
                  </label>
                  <div style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
                    <button type="button" onClick={() => void handleWorkflowTransition(current.id, 'APPROVE')} style={{ flex: 1, background: '#16a34a', color: '#fff', border: 'none', padding: '9px', borderRadius: 'var(--radius-sm)', fontWeight: 600, cursor: 'pointer', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '6px' }}>
                      <CheckCircle2 size={15} /> {t('page.contracts.approve')}
                    </button>
                    <button type="button" onClick={() => void handleWorkflowTransition(current.id, 'REJECT')} style={{ flex: 1, background: '#dc2626', color: '#fff', border: 'none', padding: '9px', borderRadius: 'var(--radius-sm)', fontWeight: 600, cursor: 'pointer', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '6px' }}>
                      <XCircle size={15} /> {t('page.contracts.reject')}
                    </button>
                  </div>
                </div>
              </Card>
            )}

            <Card>
              <h3 style={{ fontSize: '15px', marginBottom: '12px' }}>{t('page.contracts.advancedControls')}</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {current.status === 'RUNNING' && (
                  <label htmlFor="pauseReason" style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-muted)' }}>
                    {t('workflows.pauseReason')}
                    <span style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
                      <input id="pauseReason" type="text" placeholder={t('page.contracts.pauseReasonPlaceholder')} value={pauseReason} onChange={e => setPauseReason(e.target.value)} style={{ flex: 1, padding: '6px 8px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--color-border-strong)', fontSize: '12px' }} />
                      <button type="button" onClick={() => void handleWorkflowPause(current.id)} style={{ background: '#d97706', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: 'var(--radius-sm)', fontWeight: 600, fontSize: '12px', cursor: 'pointer' }}>{t('page.contracts.pause')}</button>
                    </span>
                  </label>
                )}
                {current.status === 'PAUSED' && (
                  <button type="button" onClick={() => void handleWorkflowResume(current.id)} style={{ background: 'var(--color-accent)', color: '#fff', border: 'none', padding: '8px', borderRadius: 'var(--radius-sm)', fontWeight: 600, fontSize: '13px', cursor: 'pointer', width: '100%' }}>
                    {t('page.contracts.resumeWorkflow')}
                  </button>
                )}
                <label htmlFor="delegateUser" style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-muted)' }}>
                  {t('workflows.delegateStepTo')}
                  <span style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
                    <input id="delegateUser" type="text" placeholder={t('page.contracts.delegateUserPlaceholder')} value={delegateToUser} onChange={e => setDelegateToUser(e.target.value)} style={{ flex: 1, padding: '6px 8px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--color-border-strong)', fontSize: '12px' }} />
                    <button type="button" onClick={() => void handleWorkflowDelegate(current.id)} style={{ background: 'var(--color-accent)', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: 'var(--radius-sm)', fontWeight: 600, fontSize: '12px', cursor: 'pointer' }}>{t('page.contracts.delegate')}</button>
                  </span>
                </label>
                <label htmlFor="escalateRole" style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-muted)' }}>
                  {t('page.contracts.escalateTo')}
                  <span style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
                    <select id="escalateRole" value={escalateRole} onChange={e => setEscalateRole(e.target.value)} style={{ flex: 1, padding: '6px 8px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--color-border-strong)', fontSize: '12px' }}>
                      <option value="ADMIN">Administrator</option>
                      <option value="EXECUTIVE_AUTHORITY">Executive authority</option>
                      <option value="CONTRACT_MANAGER">Contract Manager</option>
                      <option value="LEGAL">Legal Counsel</option>
                      <option value="FINANCE">Finance Controller</option>
                    </select>
                    <button type="button" onClick={() => void handleWorkflowEscalate(current.id)} style={{ background: '#475569', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: 'var(--radius-sm)', fontWeight: 600, fontSize: '12px', cursor: 'pointer' }}>{t('page.contracts.escalate')}</button>
                  </span>
                </label>
              </div>
            </Card>
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {STATUS_FILTERS.map(filter => {
              const active = statusFilter === filter;
              const count = filter === 'ALL' ? workflowList.length : workflowList.filter(item => item.status === filter).length;
              return (
                <button
                  key={filter}
                  type="button"
                  onClick={() => setStatusFilter(filter)}
                  className="topbar-btn"
                  style={{
                    borderRadius: '999px',
                    background: active ? 'var(--color-accent-soft)' : 'var(--color-surface)',
                    borderColor: active ? 'var(--color-accent-border)' : 'var(--color-border)',
                    color: active ? 'var(--color-accent)' : 'var(--color-text)',
                    fontWeight: active ? 600 : 500,
                  }}
                >
                  {filter === 'ALL' ? t('workflows.statusAll') : filter} ({count})
                </button>
              );
            })}
          </div>

          {listError && (
            <div role="alert" style={{ padding: '12px 14px', borderRadius: 'var(--radius-md)', background: 'var(--color-danger-bg)', color: 'var(--color-danger-fg)', fontSize: '13px' }}>
              {listError}
            </div>
          )}

          {listLoading ? (
            <Card><div className="app-loading">{t('common.loading')}</div></Card>
          ) : filteredList.length === 0 ? (
            <EmptyState
              icon={<GitBranch size={28} color="var(--color-text-subtle)" />}
              title={t('workflows.noWorkflowsYet')}
              description={t('workflows.noWorkflows')}
            />
          ) : (
            <Card style={{ padding: 0, overflowX: 'auto' }}>
              <table style={{ fontSize: '13px' }}>
                <thead>
                  <tr style={{ background: 'var(--color-surface-subtle)', borderBottom: '1px solid var(--color-border)', color: 'var(--color-text-muted)', fontSize: '11.5px', textTransform: 'uppercase' }}>
                    <th scope="col" style={{ padding: '12px 16px', textAlign: 'start' }}>{t('workflows.contractColumn')}</th>
                    <th scope="col" style={{ padding: '12px 16px', textAlign: 'start' }}>{t('workflows.currentStepColumn')}</th>
                    <th scope="col" style={{ padding: '12px 16px', textAlign: 'start' }}>{t('common.status')}</th>
                    <th scope="col" style={{ padding: '12px 16px', textAlign: 'end' }}>{t('workflows.actionsColumn')}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredList.map(item => {
                    const contract = contractMap.get(item.contract_id);
                    const doneSteps = item.steps.filter(s => s.status === 'APPROVED' || s.status === 'SKIPPED').length;
                    return (
                      <tr key={item.id} style={{ borderBottom: '1px solid var(--color-border)' }}>
                        <td style={{ padding: '12px 16px' }}>
                          <div style={{ fontWeight: 600, color: 'var(--color-text-strong)' }}>{contract?.title || item.contract_id}</div>
                          <div style={{ fontSize: '11.5px', color: 'var(--color-text-muted)' }}>
                            {contract?.reference_number || item.definition_id} · {doneSteps}/{item.steps.length}
                          </div>
                        </td>
                        <td style={{ padding: '12px 16px', color: 'var(--color-text)' }}>
                          {item.current_step || '—'}
                          {item.current_step_role && (
                            <div style={{ fontSize: '11.5px', color: 'var(--color-text-muted)' }}>
                              {roleLabel[item.current_step_role] || item.current_step_role}
                            </div>
                          )}
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          <StatusBadge tone={statusTone(item.status)}>{item.status}</StatusBadge>
                        </td>
                        <td style={{ padding: '12px 16px', textAlign: 'end', whiteSpace: 'nowrap' }}>
                          <button type="button" className="topbar-btn" onClick={() => openWorkflowDetail(item.id)}>
                            {t('common.viewDetails')}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
