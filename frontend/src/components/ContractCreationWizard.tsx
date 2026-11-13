import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, FileText, Loader2, Search, Star } from 'lucide-react';
import { api } from '../api';
import { toast } from '../toast';
import type { ContractTemplate } from '../types/api';
import ContractStructureEditor, { type ContractNode } from './ContractStructureEditor';

interface Props { templates: ContractTemplate[]; headers: Record<string, string>; onCreated: () => Promise<void>; onCancel: () => void; }
interface Draft { templateKey: string; title: string; reference: string; counterparty: string; tags: string; fields: Record<string, string>; legalEntity: string; department: string; owner: string; value: string; currency: string; effectiveDate: string; expiryDate: string; risk: string; aiDecisions?: Record<number, 'accepted' | 'rejected'>; }
interface WorkflowPreview { id: string; name: string; steps: Array<{ role: string; name: string; order: number; sla_hours: number; escalation_role?: string | null; condition?: string | null; parallel_group_id?: string | null }>; }
const defaultWorkflowOptions: WorkflowPreview[] = [{ id: 'contract-approval', name: 'Standard approval', steps: [{ role: 'LEGAL', name: 'Legal Approval', order: 1, sla_hours: 24, escalation_role: 'ADMIN' }, { role: 'FINANCE', name: 'Finance Approval', order: 2, sla_hours: 24 }, { role: 'ADMIN', name: 'Executive Authorization', order: 3, sla_hours: 24 }] }];
const clauseLibrary = [{ id: 'confidentiality', name: 'Confidentiality', text: 'Each party shall protect the other party’s confidential information and use it only to perform this agreement.' }, { id: 'governing-law', name: 'Governing law', text: 'This agreement is governed by the laws of the applicable jurisdiction, without regard to conflict-of-law rules.' }, { id: 'termination', name: 'Termination', text: 'Either party may terminate this agreement for material breach if the breach is not cured within the applicable cure period.' }];
const draftKey = 'eclms_contract_creation_draft';
const inputStyle = { display: 'block', width: '100%', padding: '9px 10px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box' as const, marginTop: '5px' };

export default function ContractCreationWizard({ templates, headers, onCreated, onCancel }: Props) {
  const [step, setStep] = useState(1);
  const [templateKey, setTemplateKey] = useState('');
  const [title, setTitle] = useState('');
  const [reference, setReference] = useState('');
  const [counterparty, setCounterparty] = useState('');
  const [tags, setTags] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [legalEntity, setLegalEntity] = useState('');
  const [department, setDepartment] = useState('');
  const [owner, setOwner] = useState('');
  const [value, setValue] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [effectiveDate, setEffectiveDate] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [risk, setRisk] = useState('MEDIUM');
  const [structure, setStructure] = useState<ContractNode[]>([]);
  const [requiredArticleIds, setRequiredArticleIds] = useState<string[]>([]);
  const [draftContractId, setDraftContractId] = useState<string | null>(null);
  const serverDraftRef = useRef<{ id: string | null; version: number | null }>({ id: null, version: null });
  const [aiReview, setAiReview] = useState<{ overall_risk_level?: string; findings?: Array<{ category?: string; title: string; severity: string; message?: string; explanation?: string; suggestion?: string; provider?: string }>; warnings?: string[] } | null>(null);
  const [aiDecisions, setAiDecisions] = useState<Record<number, 'accepted' | 'rejected'>>({});
  const [reviewing, setReviewing] = useState(false);
  const [workflowId, setWorkflowId] = useState('contract-approval');
  const [workflowOptions, setWorkflowOptions] = useState<WorkflowPreview[]>(defaultWorkflowOptions);
  const [saving, setSaving] = useState(false);
  const [templateSearch, setTemplateSearch] = useState('');
  const [favorites, setFavorites] = useState<string[]>(() => JSON.parse(localStorage.getItem('eclms_favorite_templates') || '[]') as string[]);
  const [recent, setRecent] = useState<string[]>(() => JSON.parse(localStorage.getItem('eclms_recent_templates') || '[]') as string[]);
  const template = useMemo(() => templates.find(item => item.key === templateKey), [templates, templateKey]);
  const visibleTemplates = useMemo(() => {
    const query = templateSearch.trim().toLowerCase();
    return templates.filter(item => !query || `${item.name} ${item.contract_type} ${item.description}`.toLowerCase().includes(query)).sort((a, b) => {
      const score = (item: ContractTemplate) => (favorites.includes(item.key) ? 4 : 0) + (recent.indexOf(item.key) >= 0 ? 2 - recent.indexOf(item.key) / 100 : 0);
      return score(b) - score(a);
    });
  }, [templates, templateSearch, favorites, recent]);

  useEffect(() => {
    try {
      const draft = JSON.parse(sessionStorage.getItem(draftKey) || 'null') as Draft | null;
      if (draft) { setTemplateKey(draft.templateKey); setTitle(draft.title); setReference(draft.reference); setCounterparty(draft.counterparty); setTags(draft.tags); setFields(draft.fields); setLegalEntity(draft.legalEntity || ''); setDepartment(draft.department || ''); setOwner(draft.owner || ''); setValue(draft.value || ''); setCurrency(draft.currency || 'USD'); setEffectiveDate(draft.effectiveDate || ''); setExpiryDate(draft.expiryDate || ''); setRisk(draft.risk || 'MEDIUM'); setAiDecisions(draft.aiDecisions || {}); }
    } catch { /* Ignore malformed local drafts. */ }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void api<{ items: Array<{ id: string; template_key: string; payload: Draft; version: number }> }>('/api/v1/contracts/drafts', { signal: controller.signal }, headers)
      .then(data => {
        const draft = data.items?.[0];
        if (!draft || controller.signal.aborted) return;
        serverDraftRef.current = { id: draft.id, version: draft.version };
        const saved = draft.payload;
        setTemplateKey(saved.templateKey || draft.template_key); setTitle(saved.title || ''); setReference(saved.reference || ''); setCounterparty(saved.counterparty || ''); setTags(saved.tags || ''); setFields(saved.fields || {}); setLegalEntity(saved.legalEntity || ''); setDepartment(saved.department || ''); setOwner(saved.owner || ''); setValue(saved.value || ''); setCurrency(saved.currency || 'USD'); setEffectiveDate(saved.effectiveDate || ''); setExpiryDate(saved.expiryDate || ''); setRisk(saved.risk || 'MEDIUM'); setAiDecisions(saved.aiDecisions || {});
      }).catch(() => { /* Local recovery remains available if the server is unavailable. */ });
    return () => controller.abort();
  }, [headers]);

  useEffect(() => {
    const draft: Draft = { templateKey, title, reference, counterparty, tags, fields, legalEntity, department, owner, value, currency, effectiveDate, expiryDate, risk, aiDecisions };
    if (templateKey || title || reference || counterparty) sessionStorage.setItem(draftKey, JSON.stringify(draft));
    if (!templateKey) return;
    const timer = window.setTimeout(() => {
      void api<{ id: string; version: number }>('/api/v1/contracts/drafts', { method: 'POST', headers, body: JSON.stringify({ id: serverDraftRef.current.id || undefined, expected_version: serverDraftRef.current.version || undefined, template_key: templateKey, payload: draft }) }, headers)
        .then(saved => { serverDraftRef.current = { id: saved.id, version: saved.version }; })
        .catch(() => { /* Do not block typing when the draft service is temporarily unavailable. */ });
    }, 600);
    return () => window.clearTimeout(timer);
  }, [templateKey, title, reference, counterparty, tags, fields, legalEntity, department, owner, value, currency, effectiveDate, expiryDate, risk, aiDecisions, headers]);

  useEffect(() => {
    const controller = new AbortController();
    void api<{ items: WorkflowPreview[] }>('/api/v1/workflows/definitions', { signal: controller.signal }, headers)
      .then(data => {
        if (data.items?.length) {
          setWorkflowOptions(data.items);
          setWorkflowId(current => data.items.some(item => item.id === current) ? current : (data.items[0]?.id || 'contract-approval'));
        }
      })
      .catch(() => { /* Keep the safe default preview when the definitions request is unavailable. */ });
    return () => controller.abort();
  }, [headers]);

  const chooseTemplate = (next: ContractTemplate) => {
    setTemplateKey(next.key);
    setTitle(next.name || 'New contract');
    setReference(`${next.contract_type.slice(0, 8).toUpperCase()}-${new Date().getFullYear()}-001`);
    setFields(Object.fromEntries((next.fields || []).map(field => [field.key, ''])));
    const nodes = next.fields.map(field => ({ id: `${next.key}-${field.key}`, title: field.label, body: '', children: [], notes: [] }));
    setRequiredArticleIds(nodes.filter((_, index) => next.fields[index]?.required !== false).map(node => node.id));
    setStructure(nodes);
    const nextRecent = [next.key, ...recent.filter(key => key !== next.key)].slice(0, 5);
    setRecent(nextRecent);
    localStorage.setItem('eclms_recent_templates', JSON.stringify(nextRecent));
  };
  const toggleFavorite = (key: string) => {
    const next = favorites.includes(key) ? favorites.filter(item => item !== key) : [...favorites, key];
    setFavorites(next);
    localStorage.setItem('eclms_favorite_templates', JSON.stringify(next));
  };
  const isFieldVisible = (field: { visible_when?: Record<string, string> }) => !field.visible_when || Object.entries(field.visible_when).every(([key, expected]) => (fields[key] || '').trim() === expected);
  const missingFields = (template?.fields || []).filter(field => isFieldVisible(field) && field.required !== false && !fields[field.key]?.trim());
  const incompleteRequiredArticles = requiredArticleIds.filter(id => { const article = structure.find(node => node.id === id); return !article || !article.title.trim() || !article.body.replace(/<[^>]+>/g, '').trim(); });
  const canContinue = step === 1 ? Boolean(template) : step === 2 ? Boolean(title.trim() && reference.trim() && counterparty.trim()) : step === 3 ? missingFields.length === 0 : step === 4 ? incompleteRequiredArticles.length === 0 : true;
  const submit = async () => {
    if (!template) return;
    setSaving(true);
    try {
      let contractId = draftContractId;
      if (!contractId) {
        const created = await api<{ id: string }>('/api/v1/contracts/from-template', { method: 'POST', headers, body: JSON.stringify({ template_key: template.key, title, reference_number: reference, counterparty, field_values: { ...fields, legal_entity: legalEntity, department, owner, contract_value: value, currency, effective_date: effectiveDate, expiry_date: expiryDate, risk_classification: risk, ai_review_decisions: JSON.stringify(aiDecisions) }, tags: tags.split(',').map(tag => tag.trim()).filter(Boolean) }) }, headers);
        contractId = created.id;
      }
      await api('/api/v1/workflows/start', { method: 'POST', headers, body: JSON.stringify({ contract_id: contractId, definition_id: workflowId }) }, headers);
      sessionStorage.removeItem(draftKey);
      toast.success('Contract submitted for approval');
      await onCreated();
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Contract creation failed'); }
    finally { setSaving(false); }
  };
  const runAIReview = async () => {
    if (!template || reviewing) return;
    setReviewing(true);
    try {
      const created = await api<{ id: string }>('/api/v1/contracts/from-template', { method: 'POST', headers, body: JSON.stringify({ template_key: template.key, title, reference_number: reference, counterparty, field_values: { ...fields, legal_entity: legalEntity, department, owner, contract_value: value, currency, effective_date: effectiveDate, expiry_date: expiryDate, risk_classification: risk, ai_review_decisions: JSON.stringify(aiDecisions) }, tags: tags.split(',').map(tag => tag.trim()).filter(Boolean) }) }, headers);
      setDraftContractId(created.id);
      const review = await api<typeof aiReview>(`/api/v1/intelligence/review/${created.id}`, {}, headers);
      setAiReview(review);
      toast.success('AI preparation review completed');
    } catch (error) { toast.error(error instanceof Error ? error.message : 'AI preparation review failed'); }
    finally { setReviewing(false); }
  };

  return <dialog open aria-labelledby="creation-wizard-title" style={{ background: '#fff', border: '1px solid #ddd6fe', borderRadius: '12px', padding: '22px', boxShadow: '0 12px 30px rgba(76,29,149,.10)', width: 'min(900px, calc(100vw - 32px))' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: '12px' }}><div><h3 id="creation-wizard-title" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px', color: '#4c1d95' }}><FileText size={19} /> Create a contract</h3><p style={{ margin: '5px 0 0', color: '#64748b', fontSize: '12px' }}>Complete each step. Your progress is saved automatically.</p></div><button type="button" onClick={onCancel} style={{ border: '1px solid #cbd5e1', background: '#fff', borderRadius: '6px', padding: '6px 10px', cursor: 'pointer' }}>Cancel</button></div>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '6px', margin: '20px 0' }}>{['Choose template', 'Contract details', 'Required fields', 'Structure review', 'AI review', 'Workflow', 'Create'].map((label, index) => <div key={label} style={{ borderTop: `3px solid ${step >= index + 1 ? '#7c3aed' : '#e2e8f0'}`, paddingTop: '7px', color: step === index + 1 ? '#4c1d95' : '#64748b', fontWeight: 600, fontSize: '9px' }}>{index + 1}. {label}</div>)}</div>
    {step === 1 && <div><label style={{ display: 'flex', alignItems: 'center', gap: '7px', padding: '9px 10px', borderRadius: '7px', border: '1px solid #cbd5e1', marginBottom: '11px' }}><Search size={15} color="#64748b" /><input aria-label="Search templates" value={templateSearch} onChange={event => setTemplateSearch(event.target.value)} placeholder="Search by name, type, or purpose" style={{ border: 0, outline: 0, flex: 1, fontSize: '13px' }} /></label><div style={{ display: 'grid', gap: '9px' }}>{visibleTemplates.map(item => <div key={item.key} style={{ display: 'flex', gap: '8px', alignItems: 'stretch' }}><button type="button" onClick={() => chooseTemplate(item)} style={{ flex: 1, textAlign: 'left', border: templateKey === item.key ? '2px solid #7c3aed' : '1px solid #e2e8f0', background: templateKey === item.key ? '#faf5ff' : '#fff', borderRadius: '8px', padding: '12px', cursor: 'pointer' }}><strong>{item.name}</strong><span style={{ marginLeft: '8px', color: '#7c3aed', fontSize: '10px' }}>{item.contract_type}</span>{recent.includes(item.key) && <span style={{ marginLeft: '8px', color: '#0891b2', fontSize: '10px' }}>Recent</span>}<div style={{ color: '#64748b', fontSize: '12px', marginTop: '4px' }}>{item.description}</div><div style={{ color: '#475569', fontSize: '11px', marginTop: '6px' }}>{item.fields.length} required information field{item.fields.length === 1 ? '' : 's'}</div></button><button type="button" aria-label={favorites.includes(item.key) ? `Remove ${item.name} from favorites` : `Favorite ${item.name}`} onClick={() => toggleFavorite(item.key)} style={{ width: '38px', border: '1px solid #e2e8f0', borderRadius: '8px', background: '#fff', color: favorites.includes(item.key) ? '#eab308' : '#94a3b8', cursor: 'pointer' }}><Star size={16} fill={favorites.includes(item.key) ? 'currentColor' : 'none'} /></button></div>)}</div>{visibleTemplates.length === 0 && <div style={{ padding: '22px', textAlign: 'center', color: '#64748b', fontSize: '12px' }}>No templates match your search.</div>}</div>}
    {step === 2 && template && <div style={{ display: 'grid', gap: '13px' }}><div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}><label style={{ fontSize: '12px', fontWeight: 600 }}>Contract title<input value={title} onChange={event => setTitle(event.target.value)} style={inputStyle} /></label><label style={{ fontSize: '12px', fontWeight: 600 }}>Reference number<input value={reference} onChange={event => setReference(event.target.value)} style={inputStyle} /></label></div><label style={{ fontSize: '12px', fontWeight: 600 }}>Counterparty<input value={counterparty} onChange={event => setCounterparty(event.target.value)} placeholder="Company or person" style={inputStyle} /></label><div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}><label style={{ fontSize: '12px', fontWeight: 600 }}>Legal entity<input value={legalEntity} onChange={event => setLegalEntity(event.target.value)} placeholder="Owning company" style={inputStyle} /></label><label style={{ fontSize: '12px', fontWeight: 600 }}>Department<input value={department} onChange={event => setDepartment(event.target.value)} placeholder="Procurement, legal…" style={inputStyle} /></label><label style={{ fontSize: '12px', fontWeight: 600 }}>Owner<input value={owner} onChange={event => setOwner(event.target.value)} placeholder="User or team" style={inputStyle} /></label><label style={{ fontSize: '12px', fontWeight: 600 }}>Risk classification<select value={risk} onChange={event => setRisk(event.target.value)} style={inputStyle}><option value="LOW">Low</option><option value="MEDIUM">Medium</option><option value="HIGH">High</option><option value="CRITICAL">Critical</option></select></label><label style={{ fontSize: '12px', fontWeight: 600 }}>Contract value<input value={value} onChange={event => setValue(event.target.value)} inputMode="decimal" placeholder="0.00" style={inputStyle} /></label><label style={{ fontSize: '12px', fontWeight: 600 }}>Currency<select value={currency} onChange={event => setCurrency(event.target.value)} style={inputStyle}>{['USD','EUR','AED','IRR','GBP','SAR','QAR','KWD','TRY','CNY','JPY','INR','CAD','AUD'].map(code => <option key={code} value={code}>{code}</option>)}</select></label><label style={{ fontSize: '12px', fontWeight: 600 }}>Effective date<input type="date" value={effectiveDate} onChange={event => setEffectiveDate(event.target.value)} style={inputStyle} /></label><label style={{ fontSize: '12px', fontWeight: 600 }}>Expiry date<input type="date" value={expiryDate} onChange={event => setExpiryDate(event.target.value)} style={inputStyle} /></label></div><label style={{ fontSize: '12px', fontWeight: 600 }}>Tags<input value={tags} onChange={event => setTags(event.target.value)} placeholder="procurement, priority" style={inputStyle} /></label><div style={{ borderTop: '1px solid #ede9fe', paddingTop: '13px' }}><strong style={{ fontSize: '12px', color: '#4c1d95' }}>Information from this template</strong><div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginTop: '10px' }}>{template.fields.map(field => <label key={field.key} style={{ fontSize: '12px', fontWeight: 600 }}>{field.label}{field.required !== false && <span style={{ color: '#dc2626' }}> *</span>}<input value={fields[field.key] || ''} onChange={event => setFields(current => ({ ...current, [field.key]: event.target.value }))} style={inputStyle} /></label>)}</div></div>{missingFields.length > 0 && <div style={{ color: '#991b1b', background: '#fef2f2', borderRadius: '7px', padding: '9px', fontSize: '12px' }}>Complete: {missingFields.map(field => field.label).join(', ')}</div>}</div>}
    {step === 3 && template && <div style={{ display: 'grid', gap: '10px' }}><div style={{ background: '#f5f3ff', borderRadius: '8px', padding: '11px', color: '#5b21b6', fontSize: '12px' }}>These fields come from the selected template. Required fields are marked with *. Some fields may only apply to specific contract types.</div>{template.fields.filter(isFieldVisible).map(field => <label key={field.key} style={{ display: 'block', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '11px', fontSize: '12px', fontWeight: 700 }}>{field.label}{field.required !== false && <span style={{ color: '#dc2626' }}> *</span>}<div style={{ color: '#64748b', fontSize: '11px', fontWeight: 400, marginTop: '3px' }}>{field.help_text || (field.required !== false ? 'Required to prepare this contract and route it correctly.' : 'Optional field; complete it when relevant to this contract.')}</div>{field.field_type === 'textarea' ? <textarea aria-required={field.required !== false} aria-invalid={field.required !== false && !fields[field.key]?.trim()} value={fields[field.key] || ''} onChange={event => setFields(current => ({ ...current, [field.key]: event.target.value }))} placeholder={field.placeholder} rows={4} style={{ ...inputStyle, borderColor: field.required !== false && !fields[field.key]?.trim() ? '#fca5a5' : '#cbd5e1' }} /> : <input type={field.field_type === 'number' ? 'number' : field.field_type === 'date' ? 'date' : 'text'} inputMode={field.field_type === 'number' ? 'decimal' : undefined} aria-required={field.required !== false} aria-invalid={field.required !== false && !fields[field.key]?.trim()} value={fields[field.key] || ''} onChange={event => setFields(current => ({ ...current, [field.key]: event.target.value }))} placeholder={field.placeholder} style={{ ...inputStyle, borderColor: field.required !== false && !fields[field.key]?.trim() ? '#fca5a5' : '#cbd5e1' }} />} {field.required !== false && !fields[field.key]?.trim() && <div style={{ color: '#b91c1c', fontSize: '11px', marginTop: '4px' }}>This field is required.</div>}</label>)}</div>}
    {step === 4 && <div><div style={{ background: '#f8fafc', borderRadius: '8px', padding: '11px', color: '#475569', fontSize: '12px', marginBottom: '10px' }}>Review the article structure, edit article titles and text, and use the editor controls to add or reorder articles before AI review.</div><div style={{ display: 'grid', gap: '7px', marginBottom: '12px' }}><strong style={{ fontSize: '12px' }}>Required article completion</strong>{requiredArticleIds.map(id => { const article = structure.find(node => node.id === id); const complete = Boolean(article?.title.trim() && article.body.replace(/<[^>]+>/g, '').trim()); return <div key={id} style={{ color: complete ? '#166534' : '#b91c1c', fontSize: '11px' }}>{complete ? '✓' : '○'} {article?.title || 'Required article'}</div>; })}</div><div style={{ border: '1px solid #ddd6fe', background: '#faf5ff', borderRadius: '8px', padding: '10px', marginBottom: '12px' }}><strong style={{ fontSize: '12px', color: '#4c1d95' }}>Clause library</strong><div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '7px' }}>{clauseLibrary.map(clause => <button key={clause.id} type="button" onClick={() => setStructure(current => { const target = current.find(node => !node.body.trim()) || current[0]; if (!target) return [...current, { id: `${Date.now()}-${clause.id}`, title: clause.name, body: clause.text, children: [], notes: [] }]; return current.map(node => node.id === target.id ? { ...node, body: node.body ? `${node.body}\n\n${clause.text}` : clause.text } : node); })} style={{ border: '1px solid #c4b5fd', background: '#fff', color: '#5b21b6', borderRadius: '6px', padding: '6px 9px', cursor: 'pointer', fontSize: '11px' }}>Insert {clause.name}</button>)}</div></div><ContractStructureEditor value={structure} onChange={setStructure} /></div>}
    {step === 5 && <div style={{ background: '#faf5ff', border: '1px solid #ddd6fe', borderRadius: '8px', padding: '16px' }}><h4 style={{ margin: '0 0 6px', color: '#4c1d95' }}>AI preparation review</h4><p style={{ color: '#64748b', fontSize: '12px', marginTop: 0 }}>The draft will be checked for missing clauses, unusual terms, commercial risks, policy conflicts, and safer fallback wording.</p>{!aiReview ? <button type="button" disabled={reviewing} onClick={() => void runAIReview()} style={{ border: 0, borderRadius: '7px', padding: '9px 13px', background: '#7c3aed', color: '#fff', fontWeight: 700, cursor: reviewing ? 'wait' : 'pointer' }}>{reviewing ? 'Reviewing draft…' : 'Run AI preparation review'}</button> : <div style={{ display: 'grid', gap: '9px' }}><strong>Overall risk: {aiReview.overall_risk_level || 'REVIEWED'}</strong>{aiReview.warnings?.map(warning => <div key={warning} style={{ background: '#fff7ed', color: '#9a3412', padding: '9px', borderRadius: '6px', fontSize: '12px' }}>{warning}</div>)}{(aiReview.findings || []).map((finding, index) => <div key={`${finding.title}-${index}`} style={{ background: '#fff', border: aiDecisions[index] === 'accepted' ? '2px solid #86efac' : aiDecisions[index] === 'rejected' ? '2px solid #cbd5e1' : '1px solid #e2e8f0', borderRadius: '7px', padding: '10px', opacity: aiDecisions[index] === 'rejected' ? .65 : 1 }}><div><strong>{finding.title}</strong><span style={{ marginLeft: '8px', color: '#b91c1c', fontSize: '10px' }}>{finding.severity}</span></div><div style={{ color: '#64748b', fontSize: '11px', marginTop: '4px' }}>Source: contract-wide AI review · Category: {finding.category || 'risk analysis'} · Provider: {finding.provider || 'review engine'}</div>{(finding.explanation || finding.message) && <div style={{ color: '#475569', fontSize: '12px', marginTop: '5px' }}>{finding.explanation || finding.message}</div>}{finding.suggestion && <div style={{ color: '#166534', fontSize: '12px', marginTop: '5px' }}><strong>Suggested fallback wording:</strong> {finding.suggestion}</div>}<div style={{ display: 'flex', gap: '6px', marginTop: '8px' }}><button type="button" onClick={() => setAiDecisions(current => ({ ...current, [index]: 'accepted' }))} style={{ border: '1px solid #86efac', background: aiDecisions[index] === 'accepted' ? '#dcfce7' : '#fff', color: '#166534', borderRadius: '5px', padding: '5px 8px', cursor: 'pointer', fontSize: '11px' }}>Accept recommendation</button><button type="button" onClick={() => setAiDecisions(current => ({ ...current, [index]: 'rejected' }))} style={{ border: '1px solid #cbd5e1', background: aiDecisions[index] === 'rejected' ? '#e2e8f0' : '#fff', color: '#475569', borderRadius: '5px', padding: '5px 8px', cursor: 'pointer', fontSize: '11px' }}>Reject</button></div></div>)}{!aiReview.findings?.length && !aiReview.warnings?.length && <div style={{ color: '#166534', fontSize: '12px' }}>No material findings were detected.</div>}</div>}</div>}
    {step === 6 && <div style={{ background: '#f0fdfa', border: '1px solid #99f6e4', borderRadius: '8px', padding: '15px' }}><h4 style={{ margin: '0 0 6px', color: '#115e59' }}>Approval route preview</h4><label style={{ display: 'block', fontSize: '12px', fontWeight: 700 }}>Workflow<select value={workflowId} onChange={event => setWorkflowId(event.target.value)} style={{ ...inputStyle, background: '#fff' }}>{workflowOptions.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}</select></label>{(() => { const selected = workflowOptions.find(option => option.id === workflowId) || workflowOptions[0]; if (!selected) return null; const total = selected.steps.reduce((sum, item) => sum + item.sla_hours, 0); return <><div style={{ display: 'flex', gap: '7px', flexWrap: 'wrap', marginTop: '14px' }}>{selected.steps.map((item, index) => <div key={item.name} style={{ flex: '1 1 130px', background: '#fff', border: '1px solid #ccfbf1', borderRadius: '7px', padding: '10px' }}><strong style={{ display: 'block', fontSize: '12px' }}>{index + 1}. {item.name}</strong><span style={{ display: 'block', color: '#0f766e', fontSize: '11px', marginTop: '4px' }}>Required reviewer: {item.role}</span><span style={{ color: '#64748b', fontSize: '11px' }}>SLA: {item.sla_hours} hours</span>{item.escalation_role && <span style={{ display: 'block', color: '#b45309', fontSize: '11px', marginTop: '3px' }}>Escalates to: {item.escalation_role}</span>}{item.condition && <span style={{ display: 'block', color: '#475569', fontSize: '11px', marginTop: '3px' }}>Condition: {item.condition}</span>}</div>)}</div><div style={{ marginTop: '13px', color: '#115e59', fontSize: '12px', fontWeight: 700 }}>Estimated approval SLA: {total} hours ({Math.ceil(total / 24)} days)</div></>; })()}</div>}
    {step === 7 && template && <div style={{ background: '#f8fafc', borderRadius: '8px', padding: '15px', fontSize: '13px' }}><h4 style={{ margin: '0 0 12px' }}>Ready to create</h4><div><strong>{title}</strong><div style={{ color: '#64748b', marginTop: '3px' }}>{reference} · {counterparty}</div></div><hr style={{ border: 0, borderTop: '1px solid #e2e8f0', margin: '13px 0' }} /><div style={{ display: 'grid', gap: '7px' }}>{template.fields.map(field => <div key={field.key} style={{ display: 'flex', justifyContent: 'space-between', gap: '20px' }}><span style={{ color: '#64748b' }}>{field.label}</span><strong>{fields[field.key] || 'Not provided'}</strong></div>)}</div><div style={{ marginTop: '14px', color: '#475569', fontSize: '12px' }}>{draftContractId ? 'AI review and workflow preview are complete. Confirm to finish this draft.' : 'Complete the AI review before creating this draft.'}</div></div>}
    <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '20px' }}>{step > 1 ? <button type="button" onClick={() => setStep(current => current - 1)} style={{ border: '1px solid #cbd5e1', background: '#fff', borderRadius: '7px', padding: '8px 12px', cursor: 'pointer', display: 'flex', gap: '6px', alignItems: 'center' }}><ArrowLeft size={14} /> Back</button> : <span />}{step < 7 ? <button type="button" disabled={!canContinue || (step === 5 && !draftContractId)} onClick={() => setStep(current => current + 1)} style={{ background: canContinue && (step !== 5 || draftContractId) ? '#7c3aed' : '#cbd5e1', color: '#fff', border: 0, borderRadius: '7px', padding: '8px 13px', cursor: canContinue && (step !== 5 || draftContractId) ? 'pointer' : 'not-allowed', display: 'flex', gap: '6px', alignItems: 'center' }}>Continue <ArrowRight size={14} /></button> : <button type="button" disabled={saving || !draftContractId} onClick={() => void submit()} style={{ background: '#16a34a', color: '#fff', border: 0, borderRadius: '7px', padding: '8px 13px', cursor: saving ? 'wait' : 'pointer', display: 'flex', gap: '6px', alignItems: 'center' }}>{saving ? <Loader2 size={14} className="spin" /> : <Check size={14} />} Confirm draft</button>}</div>
  </dialog>;
}
