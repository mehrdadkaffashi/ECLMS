import { useEffect, useMemo, useState } from 'react';
import { Copy, FileText, FolderTree, List, Plus, RefreshCw, Search, Zap } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useApp } from '../context/AppContext';
import { api } from '../api';
import { toast } from '../toast';
import { formatLocaleDate } from '../utils/date';
import { Card, EmptyState, PageHeader, StatusBadge } from '../components/ui';
import type { BadgeTone } from '../components/ui';
import ContractPanel from '../components/ContractPanel';
import ContractPortfolioTree from '../components/ContractPortfolioTree';
import QuickCreateContractModal from '../components/QuickCreateContractModal';
import type { Contract, Workflow } from '../types/api';

type WorkbasketTab =
  | 'ALL'
  | 'MY_DRAFTS'
  | 'WAITING_FOR_ME'
  | 'IN_REVIEW'
  | 'PENDING_APPROVAL'
  | 'ACTIVE'
  | 'EXPIRING_SOON'
  | 'ARCHIVED';

const ARCHIVED_STATES = new Set(['EXECUTED', 'EXPIRED', 'TERMINATED', 'CLOSED', 'ARCHIVED']);

const stateTone = (s: string): BadgeTone => {
  switch (s) {
    case 'APPROVED': case 'EXECUTED': case 'ACTIVE': return 'success';
    case 'REJECTED': case 'TERMINATED': return 'danger';
    case 'SUBMITTED': case 'UNDER_REVIEW': return 'warning';
    default: return 'neutral';
  }
};

function matchesWorkbasket(contract: Contract, tab: WorkbasketTab, userId?: string): boolean {
  const folder = (contract as Contract & { folder?: string }).folder || (contract.owner_id === userId ? 'SENT' : 'RECEIVED');
  switch (tab) {
    case 'ALL': return true;
    case 'MY_DRAFTS': return contract.state === 'DRAFT' && (!userId || contract.owner_id === userId);
    case 'WAITING_FOR_ME': return folder === 'WAITING_FOR_ME';
    case 'IN_REVIEW': return contract.state === 'UNDER_REVIEW';
    case 'PENDING_APPROVAL': return contract.state === 'SUBMITTED';
    case 'ACTIVE': return contract.state === 'ACTIVE';
    case 'EXPIRING_SOON': {
      if (!contract.expiry_date) return false;
      const days = Math.ceil((new Date(contract.expiry_date).getTime() - Date.now()) / 86400000);
      return days >= 0 && days <= 60;
    }
    case 'ARCHIVED': return ARCHIVED_STATES.has(contract.state);
  }
}

export default function ContractsPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { contractId: routeContractId, tab: routeTab } = useParams<{ contractId?: string; tab?: string }>();
  const { headers, contracts, refreshContracts, selectedContractId, setSelectedContractId, startWorkflow, can, user } = useApp();

  const activeContractId = routeContractId || selectedContractId;

  const [workbasket, setWorkbasket] = useState<WorkbasketTab>('ALL');
  const [viewMode, setViewMode] = useState<'table' | 'tree'>('table');
  const [contractSearch, setContractSearch] = useState('');
  const [contractStateFilter, setContractStateFilter] = useState('');
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [cloningId, setCloningId] = useState<string | null>(null);

  useEffect(() => {
    if (routeContractId && routeContractId !== selectedContractId) {
      setSelectedContractId(routeContractId);
    }
  }, [routeContractId, selectedContractId, setSelectedContractId]);

  const openContractDetail = (id: string) => {
    setSelectedContractId(id);
    navigate(`/contracts/${id}`);
  };

  const closeContractDetail = () => {
    setSelectedContractId(null);
    navigate('/contracts');
  };

  const openContractWorkflow = async (id: string) => {
    try {
      const data = await api<{ workflow: Workflow | null }>(`/api/v1/contracts/${id}/workflow`, {}, headers);
      if (data.workflow?.id) navigate(`/workflows/${data.workflow.id}`);
      else navigate('/workflows');
    } catch {
      navigate('/workflows');
    }
  };

  const cloneContract = async (contract: Contract) => {
    setCloningId(contract.id);
    try {
      const result = await api<{ id: string }>(`/api/v1/contracts/${contract.id}/clone`, { method: 'POST' }, headers);
      await refreshContracts();
      openContractDetail(result.id);
      toast.success('Contract cloned as a new draft.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Unable to clone contract');
    } finally {
      setCloningId(null);
    }
  };

  const tabs: Array<{ key: WorkbasketTab; label: string }> = [
    { key: 'ALL', label: t('workbasket.all') },
    { key: 'MY_DRAFTS', label: t('workbasket.myDrafts') },
    { key: 'WAITING_FOR_ME', label: t('workbasket.waitingForMe') },
    { key: 'IN_REVIEW', label: t('workbasket.inReview') },
    { key: 'PENDING_APPROVAL', label: t('workbasket.pendingApproval') },
    { key: 'ACTIVE', label: t('workbasket.active') },
    { key: 'EXPIRING_SOON', label: t('workbasket.expiringSoon') },
    { key: 'ARCHIVED', label: t('workbasket.archived') },
  ];

  const filteredContracts = useMemo(() => {
    const q = contractSearch.trim().toLowerCase();
    return contracts.filter(c => {
      if (!matchesWorkbasket(c, workbasket, user?.id)) return false;
      if (contractStateFilter && c.state !== contractStateFilter) return false;
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        c.reference_number.toLowerCase().includes(q) ||
        (c.counterparty || '').toLowerCase().includes(q) ||
        c.state.toLowerCase().includes(q) ||
        (c.tags || []).some(tag => tag.toLowerCase().includes(q))
      );
    });
  }, [contractSearch, contractStateFilter, contracts, user?.id, workbasket]);

  if (activeContractId) {
    return (
      <ContractPanel
        contractId={activeContractId}
        initialTab={routeTab}
        onTabChange={(nextTab) => navigate(`/contracts/${activeContractId}/${nextTab}`, { replace: true })}
        headers={headers}
        onClose={closeContractDetail}
        onUpdated={refreshContracts}
      />
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <PageHeader
        title={t('nav.contracts')}
        subtitle={t('page.contracts.activeContracts', { count: filteredContracts.length })}
        actions={
          <>
            <button type="button" className="topbar-btn" onClick={() => void refreshContracts()}>
              <RefreshCw size={14} /> {t('common.refresh')}
            </button>
            {can('contract.create') && (
              <>
                <button type="button" className="topbar-btn" onClick={() => setQuickCreateOpen(true)}>
                  <Zap size={14} /> {t('createContract.quickCreate')}
                </button>
                <button
                  type="button"
                  className="topbar-btn"
                  onClick={() => navigate('/contracts/new')}
                  style={{ background: 'var(--color-accent)', borderColor: 'var(--color-accent)', color: '#fff', fontWeight: 600 }}
                >
                  <Plus size={15} /> {t('contracts.newContract')}
                </button>
              </>
            )}
          </>
        }
      />

      <div role="tablist" aria-label={t('workbasket.label')} style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
        {tabs.map(tab => {
          const active = workbasket === tab.key;
          const count = contracts.filter(c => matchesWorkbasket(c, tab.key, user?.id)).length;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setWorkbasket(tab.key)}
              className="topbar-btn"
              style={{
                borderRadius: '999px',
                background: active ? 'var(--color-accent-soft)' : 'var(--color-surface)',
                borderColor: active ? 'var(--color-accent-border)' : 'var(--color-border)',
                color: active ? 'var(--color-accent)' : 'var(--color-text)',
                fontWeight: active ? 600 : 500,
              }}
            >
              {tab.label} <span style={{ fontSize: '11px', opacity: 0.75 }}>({count})</span>
            </button>
          );
        })}
      </div>

      <Card style={{ padding: '12px 14px' }}>
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, minWidth: '220px', border: '1px solid var(--color-border-strong)', borderRadius: 'var(--radius-sm)', paddingInline: '10px', background: 'var(--color-bg)' }}>
            <Search size={14} color="var(--color-text-muted)" />
            <input
              type="text"
              id="contractSearch"
              aria-label={t('page.contracts.searchPlaceholder')}
              placeholder={t('page.contracts.searchPlaceholder')}
              value={contractSearch}
              onChange={e => setContractSearch(e.target.value)}
              style={{ flex: 1, border: 0, background: 'transparent', padding: '8px 0', fontSize: '13px', outline: 'none' }}
            />
          </div>
          <select
            id="contractStateFilter"
            aria-label={t('page.contracts.allStates')}
            value={contractStateFilter}
            onChange={e => setContractStateFilter(e.target.value)}
            style={{ padding: '8px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--color-border-strong)', fontSize: '13px' }}
          >
            <option value="">{t('page.contracts.allStates')}</option>
            {Array.from(new Set(contracts.map(c => c.state))).map(s => <option key={s}>{s}</option>)}
          </select>
          <div style={{ display: 'inline-flex', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', overflow: 'hidden' }}>
            <button
              type="button"
              className="topbar-btn"
              onClick={() => setViewMode('table')}
              aria-pressed={viewMode === 'table'}
              style={{ border: 0, borderRadius: 0, background: viewMode === 'table' ? 'var(--color-accent-soft)' : 'var(--color-surface)', color: viewMode === 'table' ? 'var(--color-accent)' : 'var(--color-text-muted)' }}
            >
              <List size={14} /> {t('workbasket.tableView')}
            </button>
            <button
              type="button"
              className="topbar-btn"
              onClick={() => setViewMode('tree')}
              aria-pressed={viewMode === 'tree'}
              style={{ border: 0, borderRadius: 0, background: viewMode === 'tree' ? 'var(--color-accent-soft)' : 'var(--color-surface)', color: viewMode === 'tree' ? 'var(--color-accent)' : 'var(--color-text-muted)' }}
            >
              <FolderTree size={14} /> {t('workbasket.treeView')}
            </button>
          </div>
        </div>
      </Card>

      {viewMode === 'tree' ? (
        <ContractPortfolioTree contracts={filteredContracts} onOpenContract={openContractDetail} />
      ) : filteredContracts.length === 0 ? (
        <EmptyState
          icon={<FileText size={28} color="var(--color-text-subtle)" />}
          title={t('page.contracts.noContracts')}
          action={
            can('contract.create') ? (
              <button type="button" className="topbar-btn" onClick={() => navigate('/contracts/new')} style={{ background: 'var(--color-accent)', borderColor: 'var(--color-accent)', color: '#fff' }}>
                <Plus size={14} /> {t('contracts.newContract')}
              </button>
            ) : undefined
          }
        />
      ) : (
        <Card style={{ padding: 0, overflowX: 'auto' }}>
          <table style={{ fontSize: '13.5px' }}>
            <thead>
              <tr style={{ background: 'var(--color-surface-subtle)', borderBottom: '1px solid var(--color-border)', color: 'var(--color-text-muted)', fontSize: '11.5px', textTransform: 'uppercase' }}>
                <th scope="col" style={{ padding: '12px 16px', textAlign: 'start' }}>{t('contracts.title')}</th>
                <th scope="col" style={{ padding: '12px 16px', textAlign: 'start' }}>{t('contracts.counterparty')}</th>
                <th scope="col" style={{ padding: '12px 16px', textAlign: 'start' }}>{t('contracts.state')}</th>
                <th scope="col" style={{ padding: '12px 16px', textAlign: 'end' }}>{t('common.action')}</th>
              </tr>
            </thead>
            <tbody>
              {filteredContracts.map(c => (
                <tr key={c.id} style={{ borderBottom: '1px solid var(--color-border)' }}>
                  <td style={{ padding: '13px 16px' }}>
                    <button
                      type="button"
                      onClick={() => openContractDetail(c.id)}
                      style={{ background: 'none', border: 0, padding: 0, fontWeight: 600, color: 'var(--color-text-strong)', cursor: 'pointer', textAlign: 'start', fontSize: '13.5px' }}
                    >
                      {c.title}
                    </button>
                    <div style={{ fontSize: '11.5px', color: 'var(--color-text-muted)' }}>
                      {c.reference_number}
                      {c.expiry_date && <> · {formatLocaleDate(c.expiry_date, i18n.language, 'yyyy/MM/dd')}</>}
                    </div>
                    {(c.tags || []).length > 0 && (
                      <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginTop: '5px' }}>
                        {c.tags!.map(tag => <StatusBadge key={tag} tone="accent">{tag}</StatusBadge>)}
                      </div>
                    )}
                  </td>
                  <td style={{ padding: '13px 16px', color: 'var(--color-text)' }}>{c.counterparty}</td>
                  <td style={{ padding: '13px 16px' }}>
                    <StatusBadge tone={stateTone(c.state)}>{c.state}</StatusBadge>
                  </td>
                  <td style={{ padding: '13px 16px', textAlign: 'end', whiteSpace: 'nowrap' }}>
                    <div style={{ display: 'inline-flex', gap: '6px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                      <button type="button" className="topbar-btn" onClick={() => openContractDetail(c.id)}>
                        {t('page.contracts.manage')}
                      </button>
                      <button
                        type="button"
                        className="topbar-btn"
                        onClick={() => void cloneContract(c)}
                        disabled={cloningId === c.id}
                      >
                        <Copy size={13} /> {cloningId === c.id ? '…' : 'Clone'}
                      </button>
                      {c.state === 'DRAFT' ? (
                        <button
                          type="button"
                          className="topbar-btn"
                          onClick={() => void startWorkflow(c.id)}
                          style={{ background: 'var(--color-accent)', borderColor: 'var(--color-accent)', color: '#fff' }}
                        >
                          {t('workflows.startWorkflow')}
                        </button>
                      ) : (
                        <button type="button" className="topbar-btn" onClick={() => void openContractWorkflow(c.id)}>
                          {t('page.contracts.viewWorkflow')}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <QuickCreateContractModal
        open={quickCreateOpen}
        headers={headers}
        onClose={() => setQuickCreateOpen(false)}
        onCreated={async (id) => {
          setQuickCreateOpen(false);
          await refreshContracts();
          openContractDetail(id);
        }}
      />
    </div>
  );
}
