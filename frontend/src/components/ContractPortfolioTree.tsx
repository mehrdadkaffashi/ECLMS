import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, FileText, FolderTree } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatLocaleDate } from '../utils/date';
import { Card, EmptyState, StatusBadge } from './ui';
import type { BadgeTone } from './ui';
import type { Contract } from '../types/api';

interface Props {
  contracts: Contract[];
  onOpenContract: (id: string) => void;
}

const stateTone = (s: string): BadgeTone => {
  switch (s) {
    case 'APPROVED': case 'EXECUTED': case 'ACTIVE': return 'success';
    case 'REJECTED': case 'TERMINATED': return 'danger';
    case 'SUBMITTED': case 'UNDER_REVIEW': return 'warning';
    default: return 'neutral';
  }
};

/**
 * Organization Portfolio Tree (درخت پیگیری قرارداد — UX_FLOW_SPEC B1).
 * Groups contracts hierarchically by Organization -> Department/Tag -> State.
 */
export default function ContractPortfolioTree({ contracts, onOpenContract }: Props) {
  const { t, i18n } = useTranslation();
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const tree = useMemo(() => {
    const orgMap = new Map<string, Map<string, Contract[]>>();
    for (const contract of contracts) {
      const org = contract.organization_id || 'org-default';
      const stateGroup = contract.state || 'DRAFT';
      const orgBucket = orgMap.get(org) || new Map<string, Contract[]>();
      const stateList = orgBucket.get(stateGroup) || [];
      stateList.push(contract);
      orgBucket.set(stateGroup, stateList);
      orgMap.set(org, orgBucket);
    }
    return orgMap;
  }, [contracts]);

  if (contracts.length === 0) {
    return (
      <EmptyState
        icon={<FolderTree size={28} color="var(--color-text-subtle)" />}
        title={t('page.contracts.noContracts')}
      />
    );
  }

  const toggle = (key: string) => setCollapsed(prev => ({ ...prev, [key]: !prev[key] }));

  return (
    <Card style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '14px', color: 'var(--color-text-strong)' }}>
        <FolderTree size={16} color="var(--color-accent)" />
        {t('workspace.tree.portfolioTitle')}
      </div>
      {Array.from(tree.entries()).map(([orgId, states]) => {
        const orgKey = `org:${orgId}`;
        const orgOpen = !collapsed[orgKey];
        const orgCount = Array.from(states.values()).reduce((sum, list) => sum + list.length, 0);
        return (
          <div key={orgKey} style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', padding: '8px 12px', background: 'var(--color-bg)' }}>
            <button
              type="button"
              onClick={() => toggle(orgKey)}
              style={{ display: 'flex', alignItems: 'center', gap: '8px', width: '100%', background: 'none', border: 0, padding: '4px 0', cursor: 'pointer', color: 'var(--color-text-strong)', fontWeight: 700, fontSize: '13.5px', textAlign: 'start' }}
            >
              {orgOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              <span style={{ flex: 1 }}>{orgId}</span>
              <StatusBadge tone="accent">{orgCount}</StatusBadge>
            </button>
            {orgOpen && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', paddingInlineStart: '18px', marginTop: '6px' }}>
                {Array.from(states.entries()).map(([state, list]) => {
                  const stKey = `${orgKey}:${state}`;
                  const stOpen = !collapsed[stKey];
                  return (
                    <div key={stKey}>
                      <button
                        type="button"
                        onClick={() => toggle(stKey)}
                        style={{ display: 'flex', alignItems: 'center', gap: '8px', width: '100%', background: 'none', border: 0, padding: '4px 0', cursor: 'pointer', textAlign: 'start' }}
                      >
                        {stOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                        <StatusBadge tone={stateTone(state)}>{state}</StatusBadge>
                        <span style={{ fontSize: '11.5px', color: 'var(--color-text-muted)' }}>({list.length})</span>
                      </button>
                      {stOpen && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', paddingInlineStart: '22px', marginTop: '4px' }}>
                          {list.map(contract => (
                            <button
                              key={contract.id}
                              type="button"
                              onClick={() => onOpenContract(contract.id)}
                              style={{ display: 'flex', alignItems: 'center', gap: '8px', width: '100%', padding: '7px 10px', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', background: 'var(--color-surface)', color: 'var(--color-text)', cursor: 'pointer', textAlign: 'start', fontSize: '12.5px' }}
                            >
                              <FileText size={13} color="var(--color-accent)" />
                              <span style={{ fontWeight: 600, color: 'var(--color-text-strong)', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{contract.title}</span>
                              <span style={{ fontSize: '11px', color: 'var(--color-text-muted)', whiteSpace: 'nowrap' }}>{contract.reference_number}</span>
                              {contract.expiry_date && (
                                <span style={{ fontSize: '11px', color: 'var(--color-text-muted)', whiteSpace: 'nowrap' }}>
                                  {formatLocaleDate(contract.expiry_date, i18n.language, 'yyyy/MM/dd')}
                                </span>
                              )}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </Card>
  );
}
