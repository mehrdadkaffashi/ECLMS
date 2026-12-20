import { useEffect, useMemo, useState } from 'react';
import { Copy, FileText, Plus, RefreshCw } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import ContractPanel from '../components/ContractPanel';
import ContractStructureEditor from '../components/ContractStructureEditor';
import ContractCreationWizard from '../components/ContractCreationWizard';
import type { ContractNode } from '../components/ContractStructureEditor';
import { api } from '../api';
import { toast } from '../toast';
import { useTranslation } from 'react-i18next';
import { formatLocaleDate } from '../utils/date';
import type { Contract, ContractTemplate, Workflow } from '../types/api';

export default function ContractsPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { contractId: routeContractId, tab: routeTab } = useParams<{ contractId?: string; tab?: string }>();
  const { headers, contracts, refreshContracts, templates, refreshTemplates, selectedContractId, setSelectedContractId, startWorkflow, user } = useApp();
  const activeContractId = routeContractId || selectedContractId;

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

  // Prepare-from-template state
  const [prepTemplate, setPrepTemplate] = useState<ContractTemplate | null>(null);
  const [prepFields, setPrepFields] = useState<Record<string, string>>({});
  const [prepTitle, setPrepTitle] = useState('');
  const [prepRef, setPrepRef] = useState('');
  const [prepCounterparty, setPrepCounterparty] = useState('');
  const [prepTags, setPrepTags] = useState('');
  const [wizardOpen, setWizardOpen] = useState(false);

  // Create form
  const [newTitle, setNewTitle] = useState('');
  const [newRef, setNewRef] = useState('');
  const [newCounterparty, setNewCounterparty] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newStructure, setNewStructure] = useState<ContractNode[]>([]);
  const [newTags, setNewTags] = useState('');
  const [newDefId, setNewDefId] = useState('contract-approval');

  // Filters
  const [contractSearch, setContractSearch] = useState('');
  const [contractStateFilter, setContractStateFilter] = useState('');
  const [folder, setFolder] = useState('ALL');
  const [cloningId, setCloningId] = useState<string | null>(null);

  const filteredContracts = useMemo(() => {
    const q = contractSearch.toLowerCase();
    return contracts.filter(c => {
      const matchesText = !q || c.title.toLowerCase().includes(q) || c.reference_number.toLowerCase().includes(q) || (c.counterparty || '').toLowerCase().includes(q) || c.state.toLowerCase().includes(q) || (c.tags || []).some(tag => tag.toLowerCase().includes(q));
      const matchesState = !contractStateFilter || c.state === contractStateFilter;
      const itemFolder = (c as Contract & { folder?: string }).folder || (c.owner_id === user?.id ? 'SENT' : 'RECEIVED');
      return matchesText && matchesState && (folder === 'ALL' || itemFolder === folder);
    });
  }, [contracts, contractSearch, contractStateFilter, folder, user?.id]);

  const folderItems = [
    ['ALL', 'All contracts'],
    ['WAITING_FOR_ME', 'Waiting for me'],
    ['RECEIVED', 'Received'],
    ['SENT', 'Sent'],
    ['RETURNED', 'Returned'],
  ] as const;
  const folderCount = (key: string) => key === 'ALL' ? contracts.length : contracts.filter(c => {
    const itemFolder = (c as Contract & { folder?: string }).folder || (c.owner_id === user?.id ? 'SENT' : 'RECEIVED');
    return itemFolder === key;
  }).length;

  const applyContractTemplate = (template: ContractTemplate) => {
    setWizardOpen(true);
    setPrepTemplate(null);
    setPrepFields(Object.fromEntries((template.fields || []).map(f => [f.key, ''])));
    setPrepTitle(template.name || 'New contract');
    setPrepRef(`${String(template.contract_type || 'CONTRACT').slice(0, 8)}-2026-001`);
    setPrepCounterparty('');
    setPrepTags('');
    setSelectedContractId(null);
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
        }),
      }, headers);
      setPrepTemplate(null);
      await refreshContracts();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Template create failed');
    }
  };

  const handleCreateContract = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api<unknown>('/api/v1/contracts', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          title: newTitle,
          reference_number: newRef,
          counterparty: newCounterparty,
          tags: newTags.split(',').map(tag => tag.trim()).filter(Boolean),
          content: newContent || null,
          structure: newStructure.length ? newStructure : null,
        }),
      }, headers);
      setNewTitle('');
      setNewRef('');
      setNewCounterparty('');
      setNewContent('');
      setNewStructure([]);
      setNewTags('');
      await refreshContracts();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Create failed');
    }
  };

  const cloneContract = async (contract: Contract) => {
    setCloningId(contract.id);
    try {
      const result = await api<{ id: string; reference_number: string }>(
        `/api/v1/contracts/${contract.id}/clone`,
        { method: 'POST', headers },
        headers,
      );
      await refreshContracts();
      openContractDetail(result.id);
      toast.success('Contract cloned as a new draft. You can edit it now.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Unable to clone contract');
    } finally {
      setCloningId(null);
    }
  };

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
    <>
      <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '18px', marginBottom: '20px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '18px' }}>{t('contracts.templateLibrary')}</h2>
            <p style={{ margin: '4px 0 0', color: '#64748b', fontSize: '13px' }}>{t('page.contracts.templateLibraryDesc')}</p>
          </div>
          <button onClick={refreshTemplates} style={{ background: '#fff', border: '1px solid #cbd5e1', padding: '7px 11px', borderRadius: '6px', cursor: 'pointer' }}>{t('page.contracts.refreshTemplates')}</button>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px', marginTop: '14px' }}>
          {templates.map(template => (
            <div key={template.key} style={{ border: '1px solid #ddd6fe', background: '#faf5ff', borderRadius: '8px', padding: '12px' }}>
              <strong style={{ color: '#4c1d95' }}>{template.name}</strong>
              <span style={{ marginLeft: '8px', fontSize: '10px', color: '#6d28d9', fontWeight: 700 }}>{template.contract_type}</span>
              <p style={{ fontSize: '12px', color: '#64748b', margin: '5px 0 9px' }}>{template.description}</p>
              <div style={{ fontSize: '11px', color: '#475569' }}>
                <strong>Fields:</strong> {(template.fields || []).map(f => f.label).join(', ')}
              </div>
              <div style={{ fontSize: '11px', color: '#475569', marginTop: '4px' }}>
                  <strong>Guarantees:</strong> {(template.required_guarantees || []).join(', ') || t('contracts.noGuarantees')}
                </div>
                <button type="button" onClick={() => applyContractTemplate(template)} style={{ marginTop: '10px', background: '#7c3aed', color: '#fff', border: 'none', borderRadius: '6px', padding: '7px 10px', cursor: 'pointer', fontSize: '12px', fontWeight: 600 }}>
                  {t('contracts.useTemplate')}
                </button>
            </div>
          ))}
        </div>
      </section>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 380px', gap: '32px' }}>
        <div>
          <nav aria-label="Contract folders" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '16px', padding: '10px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px' }}>
            {folderItems.map(([key, label]) => <button key={key} type="button" onClick={() => setFolder(key)} style={{ border: folder === key ? '1px solid #7c3aed' : '1px solid #e2e8f0', background: folder === key ? '#f5f3ff' : '#fff', color: folder === key ? '#6d28d9' : '#475569', borderRadius: '8px', padding: '9px 12px', cursor: 'pointer', fontWeight: 700, fontSize: '12px' }}>{label} <span style={{ marginLeft: 5, background: folder === key ? '#ddd6fe' : '#f1f5f9', borderRadius: 99, padding: '2px 6px', fontSize: 10 }}>{folderCount(key)}</span></button>)}
          </nav>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', gap: '12px', flexWrap: 'wrap' }}>
            <h2 style={{ fontSize: '18px', margin: 0 }}>{t('page.contracts.activeContracts', { count: filteredContracts.length })}</h2>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
              <select aria-label="Contract folder" value={folder} onChange={e => setFolder(e.target.value)} style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', background: '#fff' }}>
                <option value="ALL">All contracts</option><option value="WAITING_FOR_ME">Waiting for me</option><option value="RECEIVED">Received</option><option value="SENT">Sent</option><option value="RETURNED">Returned</option>
              </select>
              <input
                type="text"
                id="contractSearch"
                aria-label={t('page.contracts.searchPlaceholder')}
                placeholder={t('page.contracts.searchPlaceholder')}
                value={contractSearch}
                onChange={e => setContractSearch(e.target.value)}
                style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', width: '240px' }}
              />
              <select id="contractStateFilter" aria-label={t('page.contracts.allStates')} value={contractStateFilter} onChange={e => setContractStateFilter(e.target.value)} style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', background: '#fff' }}>
                <option value="">{t('page.contracts.allStates')}</option>
                {Array.from(new Set(contracts.map(c => c.state))).map(s => <option key={s}>{s}</option>)}
              </select>
              <button onClick={refreshContracts} style={{ background: 'none', border: '1px solid #cbd5e1', padding: '6px 10px', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}>
                <RefreshCw size={14} /> {t('common.refresh')}
              </button>
            </div>
          </div>

          <div style={{ background: '#fff', borderRadius: '10px', border: '1px solid #e2e8f0', overflow: 'hidden' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px', textAlign: 'left' }}>
              <thead>
                <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569', fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  <th scope="col" style={{ padding: '12px 16px' }}>Title / Ref</th>
                  <th scope="col" style={{ padding: '12px 16px' }}>{t('contracts.counterparty')}</th>
                  <th scope="col" style={{ padding: '12px 16px' }}>{t('contracts.state')}</th>
                  <th scope="col" style={{ padding: '12px 16px', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredContracts.length === 0 ? (
                  <tr><td colSpan={4} style={{ padding: '32px', textAlign: 'center', color: '#94a3b8' }}>{t('page.contracts.noContracts')}</td></tr>
                ) : filteredContracts.map(c => (
                  <tr key={c.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ padding: '14px 16px' }}>
                      <div style={{ fontWeight: 600, color: '#0f172a' }}>{c.title}</div>
                      <div style={{ fontSize: '12px', color: '#64748b' }}>
                        {c.reference_number}
                        {c.expiry_date && <> · {formatLocaleDate(c.expiry_date, i18n.language, 'yyyy/MM/dd')}</>}
                      </div>
                      {(c.tags || []).length > 0 && <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginTop: '5px' }}>{c.tags!.map(tag => <span key={tag} style={{ background: '#ede9fe', color: '#5b21b6', borderRadius: '999px', padding: '2px 7px', fontSize: '10px' }}>{tag}</span>)}</div>}
                    </td>
                    <td style={{ padding: '14px 16px', color: '#334155' }}>{c.counterparty}</td>
                    <td style={{ padding: '14px 16px' }}>
                      <span style={{
                        padding: '4px 10px', borderRadius: '12px', fontSize: '12px', fontWeight: 600,
                        background: c.state === 'APPROVED' ? '#dcfce7' : c.state === 'REJECTED' ? '#fee2e2' : c.state === 'UNDER_REVIEW' ? '#fef3c7' : '#f1f5f9',
                        color: c.state === 'APPROVED' ? '#166534' : c.state === 'REJECTED' ? '#991b1b' : c.state === 'UNDER_REVIEW' ? '#92400e' : '#475569',
                      }}>
                        {c.state}
                      </span>
                    </td>
                    <td style={{ padding: '14px 16px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button
                        onClick={() => openContractDetail(c.id)}
                        style={{ background: '#f1f5f9', color: '#7c3aed', border: '1px solid #e9d5ff', padding: '6px 12px', borderRadius: '6px', fontSize: '13px', fontWeight: 600, cursor: 'pointer', marginRight: '6px' }}
                      >
                        {t('page.contracts.manage')}
                      </button>
                      <button
                        type="button"
                        onClick={() => void cloneContract(c)}
                        disabled={cloningId === c.id}
                        title="Create a new editable draft from this contract"
                        style={{ background: '#fff', color: '#2563eb', border: '1px solid #bfdbfe', padding: '6px 10px', borderRadius: '6px', fontSize: '13px', fontWeight: 600, cursor: cloningId === c.id ? 'wait' : 'pointer', marginRight: '6px', display: 'inline-flex', alignItems: 'center', gap: '5px', opacity: cloningId === c.id ? 0.65 : 1 }}
                      >
                        <Copy size={13} /> {cloningId === c.id ? 'Cloning…' : 'Clone'}
                      </button>
                      {c.state === 'DRAFT' && (
                        <button
                          onClick={() => startWorkflow(c.id, newDefId)}
                          style={{ background: '#7c3aed', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: '6px', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}
                        >
                          {t('workflows.startWorkflow')}
                        </button>
                      )}
                      {c.state !== 'DRAFT' && (
                        <button
                          onClick={() => void openContractWorkflow(c.id)}
                          style={{ background: '#f1f5f9', color: '#334155', border: '1px solid #cbd5e1', padding: '6px 12px', borderRadius: '6px', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}
                        >
                          {t('page.contracts.viewWorkflow')}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div>
          {prepTemplate && (
            <div style={{ background: '#faf5ff', padding: '24px', borderRadius: '10px', border: '1px solid #ddd6fe', boxShadow: '0 1px 3px rgba(0,0,0,0.05)', marginBottom: '20px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                <h3 style={{ fontSize: '16px', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <FileText size={18} color="#7c3aed" /> {t('page.contracts.prepareFromTemplate', { name: prepTemplate.name })}
                </h3>
                <button type="button" onClick={() => setPrepTemplate(null)} style={{ background: '#fff', border: '1px solid #cbd5e1', padding: '6px 12px', borderRadius: '6px', fontSize: '13px', cursor: 'pointer' }}>{t('page.contracts.cancel')}</button>
              </div>
              <form onSubmit={handleCreateFromTemplate} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '12px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>{t('contracts.title')}
                      <input type="text" value={prepTitle} onChange={e => setPrepTitle(e.target.value)} required style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', marginTop: '4px' }} />
                    </label>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>{t('contracts.referenceNumber')}
                      <input type="text" value={prepRef} onChange={e => setPrepRef(e.target.value)} required style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', marginTop: '4px' }} />
                    </label>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>{t('contracts.counterparty')}
                      <input type="text" value={prepCounterparty} onChange={e => setPrepCounterparty(e.target.value)} required placeholder="e.g. Acme Corp" style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', marginTop: '4px' }} />
                    </label>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>{t('contracts.tags')}
                      <input type="text" value={prepTags} onChange={e => setPrepTags(e.target.value)} placeholder="e.g. procurement, 2026" style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', marginTop: '4px' }} />
                    </label>
                  </div>
                </div>
                <div style={{ borderTop: '1px solid #e9d5ff', paddingTop: '14px' }}>
                  <div style={{ fontSize: '12px', fontWeight: 700, color: '#4c1d95', marginBottom: '10px' }}>{t('page.contracts.commercialFields')}</div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '12px' }}>
                    {(prepTemplate.fields || []).map(field => (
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
                    {t('page.contracts.requiredGuarantees', { guarantees: (prepTemplate.required_guarantees || []).join(', ') })}<strong>{(prepTemplate.required_guarantees || []).join(', ')}</strong>
                  </div>
                )}
                <button type="submit" style={{ background: '#7c3aed', color: '#fff', border: 'none', padding: '9px 16px', borderRadius: '6px', fontSize: '13px', fontWeight: 600, cursor: 'pointer', alignSelf: 'flex-start' }}>{t('page.contracts.createFromTemplate')}</button>
              </form>
            </div>
          )}

          <div style={{ background: '#fff', padding: '24px', borderRadius: '10px', border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
            {wizardOpen && <ContractCreationWizard templates={templates} headers={headers} onCancel={() => setWizardOpen(false)} onCreated={async () => { setWizardOpen(false); await refreshContracts(); }} />}
            <h3 style={{ fontSize: '16px', margin: '0 0 16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Plus size={18} color="#7c3aed" /> {t('contracts.newContract')}
            </h3>
            <form onSubmit={handleCreateContract} style={{ display: wizardOpen ? 'none' : 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>{t('contracts.title')}
                  <input type="text" value={newTitle} onChange={e => setNewTitle(e.target.value)} required placeholder="e.g. Master Services Agreement" style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', marginTop: '4px' }} />
                </label>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>{t('contracts.referenceNumber')}
                  <input type="text" value={newRef} onChange={e => setNewRef(e.target.value)} required placeholder="e.g. MSA-2026-001" style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', marginTop: '4px' }} />
                </label>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>{t('contracts.counterparty')}
                  <input type="text" value={newCounterparty} onChange={e => setNewCounterparty(e.target.value)} required placeholder="e.g. Acme Corp" style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', marginTop: '4px' }} />
                </label>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>{t('contracts.tags')}
                  <input type="text" value={newTags} onChange={e => setNewTags(e.target.value)} placeholder="e.g. construction, priority, 2026" style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', marginTop: '4px' }} />
                </label>
                <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '4px' }}>{t('page.contracts.newContractDesc')}</div>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>{t('contracts.content')}
                  <textarea value={newContent} onChange={e => setNewContent(e.target.value)} rows={8} placeholder="Use a template above or enter the initial contract structure..." style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '12px', boxSizing: 'border-box', resize: 'vertical', fontFamily: 'inherit', marginTop: '4px' }} />
                </label>
              </div>
              {newStructure.length > 0 && <ContractStructureEditor value={newStructure} onChange={value => { setNewStructure(value); setNewContent(''); }} />}
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>{t('page.contracts.initialWorkflow')}
                  <select value={newDefId} onChange={e => setNewDefId(e.target.value)} style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', background: '#fff', marginTop: '4px' }}>
                    <option value="contract-approval">{t('page.contracts.standardApproval')}</option>
                    <option value="contract-approval-parallel">{t('page.contracts.parallelReview')}</option>
                    <option value="contract-approval-conditional">{t('page.contracts.conditionalApproval')}</option>
                  </select>
                </label>
              </div>
              <button type="submit" style={{ background: '#7c3aed', color: '#fff', border: 'none', padding: '10px', borderRadius: '6px', fontWeight: 600, fontSize: '14px', cursor: 'pointer', marginTop: '6px' }}>
                {t('page.contracts.createContract')}
              </button>
            </form>
          </div>
        </div>
      </div>
    </>
  );
}
