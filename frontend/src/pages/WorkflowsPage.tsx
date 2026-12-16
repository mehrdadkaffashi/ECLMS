import { useEffect, useState } from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import { AlertTriangle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from '../toast';
import { api } from '../api';
import { useApp } from '../context/AppContext';
import type { Workflow, WorkflowHistoryItem } from '../types/api';

const roleLabel: Record<string, string> = { ADMIN: 'Administrator', EXECUTIVE_AUTHORITY: 'Executive authority / authorized signatory', CONTRACT_MANAGER: 'Contract Manager', LEGAL: 'Legal Counsel / Legal Advisor', FINANCE: 'Finance Controller / ذیحساب', CONTRACT_ADVISOR: 'Contract Advisor', VIEWER: 'Viewer' };
const stepAction = (name: string) => name.toLowerCase().includes('authorization') || name.toLowerCase().includes('sign') ? 'Authorize / sign' : 'Review and approve';

export default function WorkflowsPage() {
  const { t } = useTranslation();
  const { headers, workflowContractId, setWorkflowContractId, refreshContracts } = useApp();
  const [workflows, setWorkflows] = useState<Record<string, Workflow>>({});
  const [workflowHistory, setWorkflowHistory] = useState<WorkflowHistoryItem[]>([]);
  const [transitionComment, setTransitionComment] = useState('');
  const [transitionStepName, setTransitionStepName] = useState('');
  const [pauseReason, setPauseReason] = useState('');
  const [delegateToUser, setDelegateToUser] = useState('');
  const [escalateRole, setEscalateRole] = useState('ADMIN');
  const [escalatingOverdue, setEscalatingOverdue] = useState(false);

  const selectedWorkflowId = workflowContractId;

  const fetchWorkflowHistory = async (workflowId: string) => {
    try {
      const data = await api<{ items: WorkflowHistoryItem[] }>(`/api/v1/workflows/${workflowId}/history`, {}, headers);
      setWorkflowHistory(data.items || []);
    } catch (e) {
      console.error(e);
    }
  };

  const loadWorkflow = async (workflowId: string) => {
    try {
      const data = await api<Workflow>(`/api/v1/workflows/${workflowId}`, {}, headers);
      setWorkflows(prev => ({ ...prev, [workflowId]: data }));
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    if (workflowContractId) {
      fetchWorkflowHistory(workflowContractId);
      loadWorkflow(workflowContractId);
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [workflowContractId]);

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
      await refreshContracts();
      fetchWorkflowHistory(workflowId);
    } catch (e) {
      console.error(e);
    }
  };

  const handleWorkflowPause = async (workflowId: string) => {
    if (!pauseReason) return;
    try {
      const data = await api<Workflow>(`/api/v1/workflows/${workflowId}/pause`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ reason: pauseReason }),
      }, headers);
      setWorkflows(prev => ({ ...prev, [workflowId]: data }));
      setPauseReason('');
      fetchWorkflowHistory(workflowId);
    } catch (e) {
      console.error(e);
    }
  };

  const handleWorkflowResume = async (workflowId: string) => {
    try {
      const data = await api<Workflow>(`/api/v1/workflows/${workflowId}/resume`, { method: 'POST', headers }, headers);
      setWorkflows(prev => ({ ...prev, [workflowId]: data }));
      fetchWorkflowHistory(workflowId);
    } catch (e) {
      console.error(e);
    }
  };

  const handleWorkflowDelegate = async (workflowId: string, stepName?: string) => {
    if (!delegateToUser) return;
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
      fetchWorkflowHistory(workflowId);
    } catch (e) {
      console.error(e);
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
      fetchWorkflowHistory(workflowId);
    } catch (e) {
      console.error(e);
    }
  };

  const handleEscalateOverdue = async () => {
    setEscalatingOverdue(true);
    try {
      const res = await api<{ escalated: number }>('/api/v1/workflows/escalate-overdue', { method: 'POST', headers }, headers);
      toast.success(t('page.contracts.escalateOverdueResult', { count: res.escalated ?? 0 }));
      if (selectedWorkflowId) {
        await Promise.all([loadWorkflow(selectedWorkflowId), fetchWorkflowHistory(selectedWorkflowId)]);
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : t('page.contracts.escalateOverdueError');
      toast.error(msg);
    } finally {
      setEscalatingOverdue(false);
    }
  };

  const current = selectedWorkflowId ? workflows[selectedWorkflowId] : null;

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', gap: '12px', flexWrap: 'wrap' }}>
        <h2 style={{ fontSize: '18px', margin: 0 }}>{t('page.contracts.workflowEngine')}</h2>
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
          <input
            type="text"
            placeholder={t('page.contracts.enterWorkflowId')}
            aria-label="Workflow ID"
            value={selectedWorkflowId || ''}
            onChange={e => setWorkflowContractId(e.target.value)}
            style={{ padding: '6px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', width: '280px' }}
          />
          <button
            onClick={() => { if (selectedWorkflowId) { fetchWorkflowHistory(selectedWorkflowId); loadWorkflow(selectedWorkflowId); } }}
            style={{ background: '#7c3aed', color: '#fff', border: 'none', padding: '6px 14px', borderRadius: '6px', fontWeight: 600, fontSize: '13px', cursor: 'pointer' }}
          >
            {t('page.contracts.loadWorkflow')}
          </button>
          <button
            onClick={handleEscalateOverdue}
            disabled={escalatingOverdue}
            style={{ background: '#fff7ed', color: '#c2410c', border: '1px solid #fdba74', padding: '6px 12px', borderRadius: '6px', fontWeight: 600, fontSize: '13px', cursor: escalatingOverdue ? 'not-allowed' : 'pointer', opacity: escalatingOverdue ? 0.7 : 1, display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <AlertTriangle size={14} /> {escalatingOverdue ? t('page.contracts.escalatingOverdue') : t('page.contracts.escalateOverdue')}
          </button>
        </div>
      </div>

      {current ? (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 380px', gap: '32px' }}>
          <div style={{ background: '#fff', padding: '24px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', borderBottom: '1px solid #f1f5f9', paddingBottom: '16px' }}>
              <div>
                <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>WORKFLOW INSTANCE</div>
                <div style={{ fontFamily: 'monospace', fontSize: '15px', fontWeight: 600, color: '#0f172a' }}>{current.id}</div>
              </div>
              <span style={{
                padding: '6px 14px', borderRadius: '20px', fontSize: '13px', fontWeight: 600,
                background: current.status === 'APPROVED' ? '#dcfce7' : current.status === 'REJECTED' ? '#fee2e2' : current.status === 'PAUSED' ? '#fef3c7' : '#e0e7ff',
                color: current.status === 'APPROVED' ? '#166534' : current.status === 'REJECTED' ? '#991b1b' : current.status === 'PAUSED' ? '#92400e' : '#3730a3',
              }}>
                {current.status}
              </span>
            </div>

            <h3 style={{ fontSize: '15px', marginBottom: '16px' }}>{t('page.contracts.approvalSteps')}</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '24px' }}>
              {current.steps.map((s, idx) => (
                <div key={idx} style={{ padding: '14px 16px', borderRadius: '8px', border: '1px solid #e2e8f0', background: s.name === current.current_step ? '#faf5ff' : '#f8fafc', borderColor: s.name === current.current_step ? '#d8b4fe' : '#e2e8f0' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ fontWeight: 600, fontSize: '14px', color: '#0f172a' }}>{idx + 1}. {s.name}</span>
                      {s.parallel_group_id && <span style={{ background: '#e0e7ff', color: '#3730a3', fontSize: '11px', padding: '2px 6px', borderRadius: '4px' }}>{t('page.contracts.parallel', { group: s.parallel_group_id })}</span>}
                    </div>
                    <span style={{ fontSize: '12px', fontWeight: 600, color: s.status === 'APPROVED' ? '#166534' : s.status === 'REJECTED' ? '#991b1b' : s.status === 'SKIPPED' ? '#64748b' : '#7c3aed' }}>
                      {s.status}
                    </span>
                  </div>
                  <div style={{ fontSize: '13px', color: '#64748b', display: 'flex', gap: '16px' }}>
                    <span>{t('page.contracts.role', { role: s.assigned_role })}<strong>{roleLabel[s.assigned_role] || s.assigned_role}</strong></span>
                    <span><strong>{stepAction(s.name)}</strong></span>
                    {s.delegated_to && <span>{t('page.contracts.delegatedTo', { user: s.delegated_to })}<code>{s.delegated_to}</code></span>}
                    {s.decided_by && <span>{t('page.contracts.decidedBy', { user: s.decided_by })}<code>{s.decided_by}</code></span>}
                  </div>
                  {s.comment && <div style={{ marginTop: '8px', fontSize: '13px', background: '#fff', padding: '6px 10px', borderRadius: '4px', border: '1px solid #cbd5e1', color: '#334155' }}>"{s.comment}"</div>}
                </div>
              ))}
            </div>

            <h3 style={{ fontSize: '15px', marginBottom: '12px' }}>{t('workflows.workflowHistory')}</h3>
            <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0', maxHeight: '200px', overflowY: 'auto', fontSize: '13px' }}>
              {workflowHistory.length === 0 ? (
                <div style={{ color: '#94a3b8', textAlign: 'center', padding: '10px' }}>{t('workflows.historyPrompt')}</div>
              ) : workflowHistory.map((h, i) => (
                <div key={i} style={{ padding: '6px 0', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between' }}>
                  <span><strong>{h.from_state}</strong> → <strong>{h.to_state}</strong> ({h.reason || t('page.contracts.noComment')})</span>
                  <span style={{ color: '#64748b', fontSize: '11px' }}>{h.actor_id}</span>
                </div>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {current.status === 'RUNNING' && (
              <div style={{ background: '#fff', padding: '20px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                <h3 style={{ fontSize: '15px', margin: '0 0 14px' }}>{t('page.contracts.stepDecision')}</h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div>
                    <label htmlFor="targetStep" style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>{t('workflows.targetStepName')}
                      <input id="targetStep" type="text" placeholder={t('page.contracts.targetStepPlaceholder')} value={transitionStepName} onChange={e => setTransitionStepName(e.target.value)} style={{ display: 'block', width: '100%', padding: '8px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', marginTop: '4px' }} />
                    </label>
                  </div>
                  <div>
                    <label htmlFor="decisionComment" style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>{t('workflows.commentReason')}
                      <input id="decisionComment" type="text" placeholder={t('page.contracts.commentPlaceholder')} value={transitionComment} onChange={e => setTransitionComment(e.target.value)} style={{ display: 'block', width: '100%', padding: '8px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', marginTop: '4px' }} />
                    </label>
                  </div>
                  <div style={{ display: 'flex', gap: '10px', marginTop: '4px' }}>
                    <button onClick={() => handleWorkflowTransition(current.id, 'APPROVE')} style={{ flex: 1, background: '#16a34a', color: '#fff', border: 'none', padding: '10px', borderRadius: '6px', fontWeight: 600, cursor: 'pointer', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '6px' }}>
                      <CheckCircle2 size={16} /> {t('page.contracts.approve')}
                    </button>
                    <button onClick={() => handleWorkflowTransition(current.id, 'REJECT')} style={{ flex: 1, background: '#dc2626', color: '#fff', border: 'none', padding: '10px', borderRadius: '6px', fontWeight: 600, cursor: 'pointer', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '6px' }}>
                      <XCircle size={16} /> {t('page.contracts.reject')}
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div style={{ background: '#fff', padding: '20px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
              <h3 style={{ fontSize: '15px', margin: '0 0 14px' }}>{t('page.contracts.advancedControls')}</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {current.status === 'RUNNING' && (
                  <div>
                    <label htmlFor="pauseReason" style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>{t('workflows.pauseReason')}
                      <span style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
                        <input id="pauseReason" type="text" placeholder={t('page.contracts.pauseReasonPlaceholder')} value={pauseReason} onChange={e => setPauseReason(e.target.value)} style={{ flex: 1, padding: '6px 8px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '12px' }} />
                        <button onClick={() => handleWorkflowPause(current.id)} style={{ background: '#d97706', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: '6px', fontWeight: 600, fontSize: '12px', cursor: 'pointer' }}>{t('page.contracts.pause')}</button>
                      </span>
                    </label>
                  </div>
                )}
                {current.status === 'PAUSED' && (
                  <button onClick={() => handleWorkflowResume(current.id)} style={{ background: '#2563eb', color: '#fff', border: 'none', padding: '8px', borderRadius: '6px', fontWeight: 600, fontSize: '13px', cursor: 'pointer', width: '100%' }}>
                    {t('page.contracts.resumeWorkflow')}
                  </button>
                )}
                <div>
                  <label htmlFor="delegateUser" style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>{t('workflows.delegateStepTo')}
                    <span style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
                      <input id="delegateUser" type="text" placeholder={t('page.contracts.delegateUserPlaceholder')} value={delegateToUser} onChange={e => setDelegateToUser(e.target.value)} style={{ flex: 1, padding: '6px 8px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '12px' }} />
                      <button onClick={() => handleWorkflowDelegate(current.id)} style={{ background: '#7c3aed', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: '6px', fontWeight: 600, fontSize: '12px', cursor: 'pointer' }}>{t('page.contracts.delegate')}</button>
                    </span>
                  </label>
                </div>
                <div>
                  <label htmlFor="escalateRole" style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>{t('page.contracts.escalateTo')}
                    <span style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
                      <select id="escalateRole" value={escalateRole} onChange={e => setEscalateRole(e.target.value)} style={{ flex: 1, padding: '6px 8px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '12px', background: '#fff' }}>
                        <option value="ADMIN">Administrator</option>
                        <option value="EXECUTIVE_AUTHORITY">Executive authority / authorized signatory</option>
                        <option value="CONTRACT_MANAGER">Contract Manager</option>
                        <option value="LEGAL">Legal Counsel</option>
                        <option value="FINANCE">Finance Controller / ذیحساب</option>
                      </select>
                      <button onClick={() => handleWorkflowEscalate(current.id)} style={{ background: '#475569', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: '6px', fontWeight: 600, fontSize: '12px', cursor: 'pointer' }}>{t('page.contracts.escalate')}</button>
                    </span>
                  </label>
                </div>
                <button onClick={() => fetchWorkflowHistory(current.id)} style={{ background: '#f1f5f9', color: '#334155', border: '1px solid #cbd5e1', padding: '8px', borderRadius: '6px', fontWeight: 600, fontSize: '13px', cursor: 'pointer', width: '100%', marginTop: '4px' }}>
                  {t('page.contracts.loadWorkflowHistory')}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div style={{ background: '#fff', padding: '48px', textAlign: 'center', borderRadius: '10px', border: '1px solid #e2e8f0', color: '#64748b' }}>
          {t('page.contracts.selectWorkflow')}
        </div>
      )}
    </div>
  );
}
