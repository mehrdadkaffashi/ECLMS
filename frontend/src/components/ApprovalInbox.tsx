import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle, CheckCircle2, Clock3, CornerUpLeft, ExternalLink, FileText,
  Filter, GitBranch, MessageSquare, RefreshCw, ShieldAlert, UserPlus, XCircle,
} from 'lucide-react';
import { api } from '../api';
import { Card, EmptyState, PageHeader, StatusBadge } from '../components/ui';
import type { BadgeTone } from '../components/ui';
import { toast } from '../toast';
import { formatLocaleDate } from '../utils/date';

interface Props {
  headers: Record<string, string>;
  user: { id: string; roles?: string[] } | null;
  contracts: { id: string; title: string; reference_number: string; counterparty: string; state: string; effective_date?: string | null; expiry_date?: string | null }[];
  onOpenContract: (contractId: string) => void;
}

interface WorkflowStep {
  name: string;
  assigned_role: string;
  status: string;
  delegated_to?: string;
  escalated_at?: string;
  started_at?: string;
  timeout_hours?: number;
  escalation_role?: string;
  comment?: string;
}

interface Workflow {
  id: string;
  contract_id: string;
  status: string;
  definition_id: string;
  current_step?: string;
  current_step_role?: string;
  steps: WorkflowStep[];
}

interface DirectoryUser {
  id: string;
  username: string;
  full_name: string;
  roles: string[];
}

interface SummaryData {
  contract?: { id: string; title: string; reference_number: string; counterparty: string; state: string; effective_date?: string | null; expiry_date?: string | null; tags?: string[] };
  history: Array<{ from_state?: string; to_state?: string; actor_id?: string; reason?: string; created_at?: string }>;
  risk?: { score?: number; risk_level?: string; findings?: Array<{ title?: string; severity?: string; detail?: string }> } | null;
}

function statusTone(status: string): BadgeTone {
  if (status === 'ESCALATED' || status === 'REJECTED') return 'danger';
  if (status === 'DELEGATED') return 'accent';
  if (status === 'APPROVED') return 'success';
  if (status === 'REVISION_REQUIRED') return 'warning';
  return 'info';
}

export default function ApprovalInbox({ headers, user, contracts, onOpenContract }: Props) {
  const { t, i18n } = useTranslation();
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [directory, setDirectory] = useState<DirectoryUser[]>([]);
  const [filter, setFilter] = useState<'action' | 'mine' | 'escalated' | 'all'>('action');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [comment, setComment] = useState<Record<string, string>>({});
  const [deciding, setDeciding] = useState<string | null>(null);

  const [delegateTarget, setDelegateTarget] = useState<{ workflow: Workflow; step: WorkflowStep } | null>(null);
  const [delegateSearch, setDelegateSearch] = useState('');
  const [delegateUserId, setDelegateUserId] = useState('');
  const [delegateComment, setDelegateComment] = useState('');
  const [delegating, setDelegating] = useState(false);

  const [summaryTarget, setSummaryTarget] = useState<{ workflow: Workflow; step: WorkflowStep } | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryData, setSummaryData] = useState<SummaryData | null>(null);

  const roles = user?.roles || [];

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [wfData, dirData] = await Promise.all([
        api<{ items: Workflow[] }>('/api/v1/workflows?status=RUNNING&limit=200', {}, headers),
        api<{ items: DirectoryUser[] }>('/api/v1/identity/directory', {}, headers).catch(() => ({ items: [] })),
      ]);
      setWorkflows(wfData.items || []);
      setDirectory(dirData.items || []);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t('common.error'));
    } finally {
      setLoading(false);
    }
  }, [headers, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const dueText = (step: WorkflowStep) => {
    if (!step.started_at || !step.timeout_hours) return t('approvals.noSla');
    const deadline = new Date(step.started_at).getTime() + step.timeout_hours * 60 * 60 * 1000;
    const hours = Math.round((deadline - Date.now()) / (60 * 60 * 1000));
    if (hours < 0) return t('approvals.overdue', { hours: Math.abs(hours) });
    if (hours < 24) return t('approvals.hoursRemaining', { hours });
    return t('approvals.daysRemaining', { days: Math.ceil(hours / 24) });
  };

  const contractById = useMemo(() => new Map(contracts.map(contract => [contract.id, contract])), [contracts]);
  const rows = workflows.map(workflow => {
    const step = workflow.steps.find(item => item.name === workflow.current_step) || workflow.steps.find(item => ['PENDING', 'ESCALATED', 'DELEGATED'].includes(item.status));
    const canAct = Boolean(step && (roles.includes(step.assigned_role) || (step.status === 'ESCALATED' && step.escalation_role && roles.includes(step.escalation_role)) || (step.status === 'DELEGATED' && step.delegated_to === user?.id)));
    return { workflow, step, contract: contractById.get(workflow.contract_id), canAct };
  });
  const visibleRows = rows.filter(row => {
    if (filter === 'action') return row.canAct;
    if (filter === 'escalated') return row.step?.status === 'ESCALATED';
    if (filter === 'mine') return row.canAct && row.step?.assigned_role && roles.includes(row.step.assigned_role);
    return true;
  });
  const actionable = rows.filter(row => row.canAct).length;
  const escalated = rows.filter(row => row.step?.status === 'ESCALATED').length;

  const filteredDirectory = useMemo(() => {
    const q = delegateSearch.trim().toLowerCase();
    return directory.filter(person => {
      if (person.id === user?.id) return false;
      if (!q) return true;
      return (
        person.full_name.toLowerCase().includes(q)
        || person.username.toLowerCase().includes(q)
        || person.roles.some(r => r.toLowerCase().includes(q))
      );
    });
  }, [directory, delegateSearch, user?.id]);

  const decide = async (workflow: Workflow, step: WorkflowStep, decision: 'APPROVE' | 'REJECT' | 'RETURN') => {
    setDeciding(workflow.id);
    setError('');
    try {
      await api<unknown>(
        `/api/v1/workflows/${workflow.id}/transition`,
        { method: 'POST', body: JSON.stringify({ decision, step_name: step.name, comment: comment[workflow.id] || undefined }) },
        headers,
      );
      setComment(prev => ({ ...prev, [workflow.id]: '' }));
      toast.success(t('approvals.decisionSaved', { decision }));
      await load();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t('common.error'));
    } finally {
      setDeciding(null);
    }
  };

  const openDelegate = (workflow: Workflow, step: WorkflowStep) => {
    setDelegateTarget({ workflow, step });
    setDelegateSearch('');
    setDelegateUserId('');
    setDelegateComment('');
  };

  const confirmDelegate = async () => {
    if (!delegateTarget || !delegateUserId) return;
    setDelegating(true);
    try {
      await api<unknown>(
        `/api/v1/workflows/${delegateTarget.workflow.id}/delegate`,
        {
          method: 'POST',
          body: JSON.stringify({
            delegated_to: delegateUserId,
            step_name: delegateTarget.step.name,
            comment: delegateComment.trim() || undefined,
          }),
        },
        headers,
      );
      toast.success(t('approvals.delegateSuccess'));
      setDelegateTarget(null);
      await load();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : t('common.error'));
    } finally {
      setDelegating(false);
    }
  };

  const openSummary = async (workflow: Workflow, step: WorkflowStep) => {
    setSummaryTarget({ workflow, step });
    setSummaryLoading(true);
    setSummaryData(null);
    try {
      const [contractRes, historyRes, riskRes] = await Promise.all([
        api<SummaryData['contract']>(`/api/v1/contracts/${workflow.contract_id}`, {}, headers).catch(() => undefined),
        api<{ items: SummaryData['history'] }>(`/api/v1/workflows/${workflow.id}/history`, {}, headers).catch(() => ({ items: [] })),
        api<SummaryData['risk']>(`/api/v1/intelligence/risk/contracts/${workflow.contract_id}`, {}, headers).catch(() => null),
      ]);
      setSummaryData({
        contract: contractRes,
        history: historyRes.items || [],
        risk: riskRes,
      });
    } finally {
      setSummaryLoading(false);
    }
  };

  const summaryCards = [
    { label: t('approvals.needsDecision'), value: actionable, Icon: CheckCircle2, color: 'var(--color-accent)' },
    { label: t('approvals.escalated'), value: escalated, Icon: ShieldAlert, color: 'var(--color-danger)' },
    { label: t('approvals.inProgress'), value: workflows.length, Icon: GitBranch, color: '#0891b2' },
  ];

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <PageHeader
        title={t('approvals.title')}
        subtitle={t('approvals.subtitle')}
        actions={
          <button type="button" onClick={() => void load()} className="ui-btn ui-btn--ghost">
            <RefreshCw size={14} />
            <span>{t('common.refresh')}</span>
          </button>
        }
      />

      {error && (
        <div role="alert" style={{ background: 'var(--color-danger-bg)', color: 'var(--color-danger-fg)', padding: '12px', borderRadius: 8, display: 'flex', gap: 8, alignItems: 'center' }}>
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
        {summaryCards.map(({ label, value, Icon, color }) => (
          <Card key={label}>
            <div style={{ borderTop: `3px solid ${color}`, paddingTop: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--color-text-secondary)', fontSize: 12, fontWeight: 700 }}>
                <span>{label}</span>
                <Icon size={17} color={color} />
              </div>
              <strong style={{ display: 'block', fontSize: 28, marginTop: 8 }}>{value}</strong>
            </div>
          </Card>
        ))}
      </div>

      <Card>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Filter size={15} color="var(--color-text-secondary)" />
          <span style={{ fontSize: 12, color: 'var(--color-text-secondary)', fontWeight: 700 }}>{t('approvals.show')}</span>
          {(['action', 'mine', 'escalated', 'all'] as const).map(value => {
            const active = filter === value;
            return (
              <button
                key={value}
                type="button"
                onClick={() => setFilter(value)}
                style={{
                  border: `1px solid ${active ? 'var(--color-accent)' : 'var(--color-border)'}`,
                  borderRadius: 999,
                  padding: '6px 12px',
                  fontSize: 12,
                  cursor: 'pointer',
                  background: active ? 'var(--color-accent-soft)' : 'var(--color-surface)',
                  color: active ? 'var(--color-accent)' : 'var(--color-text-secondary)',
                  fontWeight: active ? 700 : 500,
                }}
              >
                {value === 'action' ? t('approvals.filterAction') : value === 'mine' ? t('approvals.filterMine') : value === 'escalated' ? t('approvals.filterEscalated') : t('approvals.filterAll')}
              </button>
            );
          })}
        </div>
      </Card>

      {loading && workflows.length === 0 ? (
        <Card>
          <div style={{ textAlign: 'center', color: 'var(--color-text-muted)', padding: 36 }}>{t('approvals.loading')}</div>
        </Card>
      ) : visibleRows.length === 0 ? (
        <Card>
          <EmptyState
            icon={<CheckCircle2 size={32} />}
            title={t('approvals.caughtUp')}
            description={filter === 'action' ? t('approvals.caughtUpAction') : t('approvals.caughtUpFilter')}
          />
        </Card>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {visibleRows.map(({ workflow, step, contract, canAct }) => {
            if (!step) return null;
            const status = step.status || 'PENDING';
            return (
              <Card key={workflow.id}>
                <article style={{ display: 'grid', gap: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', gap: 12, minWidth: 0 }}>
                      <div style={{ width: 36, height: 36, borderRadius: 9, background: status === 'ESCALATED' ? 'var(--color-danger-bg)' : 'var(--color-accent-soft)', color: status === 'ESCALATED' ? 'var(--color-danger-fg)' : 'var(--color-accent)', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
                        <GitBranch size={18} />
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <button
                          type="button"
                          onClick={() => contract && onOpenContract(contract.id)}
                          style={{ border: 0, background: 'none', padding: 0, cursor: contract ? 'pointer' : 'default', textAlign: 'start', color: 'var(--color-text)', fontWeight: 800, fontSize: 15 }}
                        >
                          {contract?.title || `Contract ${workflow.contract_id.slice(0, 8)}`}
                        </button>
                        <div style={{ color: 'var(--color-text-secondary)', fontSize: 12, marginTop: 4 }}>
                          {contract?.reference_number || workflow.contract_id} · {contract?.counterparty || '—'}
                        </div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <button type="button" className="ui-btn ui-btn--ghost" onClick={() => void openSummary(workflow, step)}>
                        <FileText size={14} />
                        <span>{t('approvals.summary')}</span>
                      </button>
                      <StatusBadge tone={statusTone(status)}>{status}</StatusBadge>
                    </div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, alignItems: 'center', flexWrap: 'wrap', borderTop: '1px solid var(--color-border)', paddingTop: 10 }}>
                    <div>
                      <div style={{ fontSize: 11, color: 'var(--color-text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>{t('approvals.currentStep')}</div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4, flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: 14 }}>{step.name}</strong>
                        <span style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>{t('approvals.assignedTo', { role: step.assigned_role })}</span>
                      </div>
                      <div style={{ display: 'flex', gap: 12, marginTop: 6, fontSize: 12, color: 'var(--color-text-secondary)', flexWrap: 'wrap' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Clock3 size={13} /> {dueText(step)}</span>
                        {step.escalation_role && <span><ShieldAlert size={13} style={{ verticalAlign: '-2px' }} /> {t('approvals.escalatesTo', { role: step.escalation_role })}</span>}
                        {step.delegated_to && <span>{t('approvals.delegatedTo', { id: directory.find(d => d.id === step.delegated_to)?.full_name || step.delegated_to.slice(0, 8) })}</span>}
                      </div>
                    </div>
                    <div style={{ textAlign: 'end' }}>
                      <div style={{ fontSize: 11, color: 'var(--color-text-muted)' }}>{t('approvals.progress')}</div>
                      <strong style={{ fontSize: 14 }}>{workflow.steps.filter(item => ['APPROVED', 'SKIPPED'].includes(item.status)).length} / {workflow.steps.length}</strong>
                    </div>
                  </div>

                  {canAct ? (
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', borderTop: '1px solid var(--color-border)', paddingTop: 10 }}>
                      <MessageSquare size={15} color="var(--color-text-muted)" />
                      <input
                        value={comment[workflow.id] || ''}
                        onChange={event => setComment(prev => ({ ...prev, [workflow.id]: event.target.value }))}
                        placeholder={t('approvals.commentPlaceholder')}
                        style={{ flex: '1 1 200px', minWidth: 140, border: '1px solid var(--color-border)', borderRadius: 7, padding: '8px 10px', fontSize: 12, background: 'var(--color-surface)', color: 'var(--color-text)' }}
                      />
                      <button type="button" className="ui-btn ui-btn--ghost" disabled={deciding === workflow.id} onClick={() => openDelegate(workflow, step)}>
                        <UserPlus size={14} />
                        <span>{t('approvals.delegate')}</span>
                      </button>
                      <button type="button" className="ui-btn ui-btn--ghost" disabled={deciding === workflow.id} onClick={() => void decide(workflow, step, 'RETURN')}>
                        <CornerUpLeft size={14} />
                        <span>{t('approvals.returnForRevision')}</span>
                      </button>
                      <button type="button" className="ui-btn ui-btn--ghost" style={{ color: 'var(--color-danger)' }} disabled={deciding === workflow.id} onClick={() => void decide(workflow, step, 'REJECT')}>
                        <XCircle size={14} />
                        <span>{t('approvals.reject')}</span>
                      </button>
                      <button type="button" className="ui-btn ui-btn--primary" disabled={deciding === workflow.id} onClick={() => void decide(workflow, step, 'APPROVE')}>
                        <CheckCircle2 size={14} />
                        <span>{t('approvals.approve')}</span>
                      </button>
                    </div>
                  ) : (
                    <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: 10, color: 'var(--color-text-muted)', fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
                      <FileText size={13} />
                      <span>{t('approvals.waitingFor', { role: step.assigned_role })}</span>
                    </div>
                  )}
                </article>
              </Card>
            );
          })}
        </div>
      )}

      {delegateTarget && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, zIndex: 60 }}>
          <dialog open aria-label={t('approvals.delegateTitle', { step: delegateTarget.step.name })} style={{ position: 'static', margin: 0, width: 'min(460px, 100%)', borderRadius: 12, border: '1px solid var(--color-border)', background: 'var(--color-surface)', color: 'var(--color-text)', padding: 20, display: 'grid', gap: 12 }}>
            <h3 style={{ margin: 0 }}>{t('approvals.delegateTitle', { step: delegateTarget.step.name })}</h3>
            <input
              value={delegateSearch}
              onChange={e => setDelegateSearch(e.target.value)}
              placeholder={t('approvals.delegateSearch')}
              style={{ border: '1px solid var(--color-border)', borderRadius: 7, padding: '8px 10px', background: 'var(--color-surface)', color: 'var(--color-text)' }}
            />
            <div style={{ maxHeight: 180, overflowY: 'auto', display: 'grid', gap: 4 }}>
              {filteredDirectory.map(person => {
                const picked = delegateUserId === person.id;
                return (
                  <button
                    key={person.id}
                    type="button"
                    onClick={() => setDelegateUserId(person.id)}
                    style={{
                      textAlign: 'start',
                      padding: '8px 10px',
                      borderRadius: 7,
                      border: `1px solid ${picked ? 'var(--color-accent)' : 'var(--color-border)'}`,
                      background: picked ? 'var(--color-accent-soft)' : 'var(--color-surface)',
                      color: 'var(--color-text)',
                      cursor: 'pointer',
                    }}
                  >
                    <strong>{person.full_name}</strong>{' '}
                    <small style={{ color: 'var(--color-text-secondary)' }}>({person.username} · {person.roles.join(', ')})</small>
                  </button>
                );
              })}
            </div>
            <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
              <span>{t('approvals.delegateComment')}</span>
              <textarea rows={2} value={delegateComment} onChange={e => setDelegateComment(e.target.value)} />
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="ui-btn ui-btn--ghost" onClick={() => setDelegateTarget(null)}>{t('common.cancel')}</button>
              <button type="button" className="ui-btn ui-btn--primary" disabled={!delegateUserId || delegating} onClick={() => void confirmDelegate()}>
                {t('approvals.delegateConfirm')}
              </button>
            </div>
          </dialog>
        </div>
      )}

      {summaryTarget && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.45)', display: 'flex', justifyContent: 'flex-end', zIndex: 60 }}>
          <dialog open aria-label={t('approvals.summary')} style={{ position: 'static', margin: 0, width: 'min(480px, 100%)', height: '100%', maxHeight: '100vh', overflowY: 'auto', border: 'none', borderInlineStart: '1px solid var(--color-border)', background: 'var(--color-surface)', color: 'var(--color-text)', padding: 20, display: 'grid', alignContent: 'start', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <h3 style={{ margin: 0, fontSize: 17 }}>
                {t('approvals.summaryTitle', { title: summaryData?.contract?.title || contractById.get(summaryTarget.workflow.contract_id)?.title || summaryTarget.workflow.contract_id.slice(0, 8) })}
              </h3>
              <button type="button" className="ui-btn ui-btn--ghost" onClick={() => setSummaryTarget(null)}>{t('common.close')}</button>
            </div>
            {summaryLoading ? (
              <div style={{ color: 'var(--color-text-muted)' }}>{t('approvals.summaryLoading')}</div>
            ) : (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, fontSize: 13 }}>
                  <div><small style={{ color: 'var(--color-text-muted)', display: 'block' }}>{t('approvals.reference')}</small><strong>{summaryData?.contract?.reference_number || '—'}</strong></div>
                  <div><small style={{ color: 'var(--color-text-muted)', display: 'block' }}>{t('approvals.counterparty')}</small><strong>{summaryData?.contract?.counterparty || '—'}</strong></div>
                  <div><small style={{ color: 'var(--color-text-muted)', display: 'block' }}>{t('approvals.state')}</small><StatusBadge tone={statusTone(summaryData?.contract?.state || '')}>{summaryData?.contract?.state || '—'}</StatusBadge></div>
                  <div><small style={{ color: 'var(--color-text-muted)', display: 'block' }}>{t('approvals.dates')}</small><span>{formatLocaleDate(summaryData?.contract?.effective_date, i18n.language)} → {formatLocaleDate(summaryData?.contract?.expiry_date, i18n.language)}</span></div>
                </div>

                <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: 12 }}>
                  <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>{t('approvals.riskScore')}</div>
                  {summaryData?.risk && summaryData.risk.score !== undefined ? (
                    <div>
                      <StatusBadge tone={(summaryData.risk.score || 0) >= 70 ? 'danger' : (summaryData.risk.score || 0) >= 40 ? 'warning' : 'success'}>
                        {summaryData.risk.score} / 100 {summaryData.risk.risk_level ? `· ${summaryData.risk.risk_level}` : ''}
                      </StatusBadge>
                      <div style={{ marginTop: 8, fontSize: 12, color: 'var(--color-text-secondary)' }}>
                        <strong>{t('approvals.riskFindings')}</strong>
                        {(summaryData.risk.findings || []).length === 0 ? (
                          <div>{t('approvals.noFindings')}</div>
                        ) : (
                          <ul style={{ margin: '6px 0 0', paddingInlineStart: 18 }}>
                            {(summaryData.risk.findings || []).slice(0, 6).map((f, idx) => (
                              <li key={idx}>{f.title || f.detail} {f.severity ? `(${f.severity})` : ''}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>{t('approvals.riskUnavailable')}</div>
                  )}
                </div>

                <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: 12 }}>
                  <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>{t('approvals.history')}</div>
                  {(summaryData?.history || []).length === 0 ? (
                    <div style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>{t('approvals.noHistory')}</div>
                  ) : (
                    <div style={{ display: 'grid', gap: 6 }}>
                      {(summaryData?.history || []).map((h, idx) => (
                        <div key={idx} style={{ fontSize: 12, padding: '6px 8px', borderRadius: 6, background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}>
                          <div><strong>{h.from_state || '—'} → {h.to_state || '—'}</strong> · {formatLocaleDate(h.created_at, i18n.language)}</div>
                          {h.reason && <div style={{ color: 'var(--color-text-secondary)', marginTop: 2 }}>{h.reason}</div>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <button type="button" className="ui-btn ui-btn--primary" onClick={() => { onOpenContract(summaryTarget.workflow.contract_id); setSummaryTarget(null); }}>
                  <ExternalLink size={14} />
                  <span>{t('approvals.openContract')}</span>
                </button>
              </>
            )}
          </dialog>
        </div>
      )}
    </div>
  );
}
