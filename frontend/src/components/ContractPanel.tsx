import React, { useEffect, useState } from 'react';
import { ArrowLeft, Save, History, Upload, FileText, AlertTriangle, FileSearch, CheckCircle2, AlertCircle, ShieldAlert, Download, Eye, X } from 'lucide-react';
import { api, ApiError, raw } from '../api';
import { downloadAuthenticated } from '../download';
import ContractStructureEditor from './ContractStructureEditor';
import type { ContractNode } from './ContractStructureEditor';
import { sanitizeRichHtml } from './richTextUtils';
import ContractAccessPanel from './ContractAccessPanel';

interface Props {
  contractId: string;
  headers: Record<string, string>;
  onClose: () => void;
  onUpdated?: () => void;
}

interface ContractDetail {
  id: string;
  title: string;
  reference_number: string;
  counterparty: string;
  state: string;
  owner_id: string;
  organization_id: string;
  tags?: string[];
  current_version_id?: string;
  effective_date?: string | null;
  expiry_date?: string | null;
}

interface Version { id: string; version_number: number; title: string; counterparty: string; content: string | null; structure?: ContractNode[] | null; is_active: boolean; created_at: string; }
interface DocumentItem { id: string; contract_id: string; doc_type: string; title: string; created_at: string; version_count?: number; }
interface WorkflowSummary { id: string; contract_id: string; status: string; current_step?: string; current_step_role?: string; steps: { name: string; status: string; assigned_role: string }[]; }
interface Feedback { id: string; version_id: string; reviewer_id: string; reviewer_role: string; kind: string; body: string; proposed_text?: string; assignment_id?: string; status: string; created_at: string; }
interface Obligation { id: string; description: string; due_date: string; status: string; }
interface SignatureRecipient { name: string; email: string; role: string; recipient_type: 'SIGNER' | 'APPROVER' | 'WITNESS' | 'CC'; organization_role: string; order: number; }
interface ReviewFinding { severity: string; title: string; message: string; suggestion?: string; }
interface ReviewResult { overall_risk_level: string; provider: string; version_number: number; warnings?: string[]; findings?: ReviewFinding[]; }
interface ClauseFinding { title: string; risk_level: string; analysis_notes: string; }
interface ClauseResult { missing_recommended_types?: string[]; clauses?: ClauseFinding[]; }

const stateSt = (s: string) => {
  switch (s) {
    case 'APPROVED': case 'EXECUTED': case 'ACTIVE': return { bg: '#dcfce7', color: '#166534' };
    case 'REJECTED': case 'TERMINATED': return { bg: '#fee2e2', color: '#991b1b' };
    case 'SUBMITTED': case 'UNDER_REVIEW': return { bg: '#fef3c7', color: '#92400e' };
    default: return { bg: '#f1f5f9', color: '#475569' };
  }
};

const riskSt = (s: string) => {
  switch (s) {
    case 'CRITICAL': return { bg: '#fee2e2', color: '#991b1b' };
    case 'HIGH': return { bg: '#ffedd5', color: '#9a3412' };
    case 'MEDIUM': return { bg: '#fef3c7', color: '#92400e' };
    default: return { bg: '#dcfce7', color: '#166534' };
  }
};

const LIFECYCLE_STATES = ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'EXECUTED', 'ACTIVE'];
const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
const ALLOWED_DOCUMENT_TYPES = new Set(['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/msword', 'image/png', 'image/jpeg', 'text/plain']);

const expiryStatus = (date?: string | null) => {
  if (!date) return null;
  const days = Math.ceil((new Date(date).getTime() - Date.now()) / 86400000);
  return days < 0 ? { label: `Expired ${Math.abs(days)} day(s) ago`, color: '#991b1b', background: '#fee2e2' } : { label: `Expires in ${days} day(s)`, color: days <= 30 ? '#9a3412' : '#166534', background: days <= 30 ? '#ffedd5' : '#dcfce7' };
};
const errorMessage = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;

export default function ContractPanel({ contractId, headers, onClose, onUpdated }: Props) {
  const [detail, setDetail] = useState<ContractDetail | null>(null);
  const [versions, setVersions] = useState<Version[]>([]);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [workflow, setWorkflow] = useState<WorkflowSummary | null>(null);
  const [editing, setEditing] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [conflictOpen, setConflictOpen] = useState(false);

  const [title, setTitle] = useState('');
  const [ref, setRef] = useState('');
  const [counterparty, setCounterparty] = useState('');
  const [tags, setTags] = useState('');
  const [content, setContent] = useState('');
  const [structure, setStructure] = useState<ContractNode[]>([]);

  const [review, setReview] = useState<ReviewResult | null>(null);
  const [clauses, setClauses] = useState<ClauseResult | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [maxDocumentBytes, setMaxDocumentBytes] = useState(MAX_DOCUMENT_BYTES);
  const [docType, setDocType] = useState('attachment');
  const [file, setFile] = useState<File | null>(null);
  // Let the backend use the active LLM profile selected in Settings by
  // default. Explicit Rules/LLM choices remain available as overrides.
  const [reviewProvider, setReviewProvider] = useState('default');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<Feedback[]>([]);
  const [obligations, setObligations] = useState<Obligation[]>([]);
  const [mergeContent, setMergeContent] = useState('');
  const [mergeTarget, setMergeTarget] = useState<Feedback | null>(null);
  const [exporting, setExporting] = useState('');
  const [pdfPreviewUrl, setPdfPreviewUrl] = useState('');
  const [signaturePackage, setSignaturePackage] = useState<{ package_id: string; version_number: number; status: string; signers: SignatureRecipient[] } | null>(null);
  const [signatureRecipients, setSignatureRecipients] = useState<SignatureRecipient[]>([{ name: '', email: '', role: 'Signer', recipient_type: 'SIGNER', organization_role: 'AUTHORIZED_REPRESENTATIVE', order: 1 }]);
  const [sendingReview, setSendingReview] = useState(false);



  const load = async (signal?: AbortSignal) => {
    setLoading(true);
    setError('');
    try {
      const options = { signal };
      const d = await api<ContractDetail>(`/api/v1/contracts/${contractId}`, options, headers);
      setDetail(d);
      const v = await api<{ items: Version[] }>(`/api/v1/contracts/${contractId}/versions`, options, headers);
      setVersions(v.items || []);
      try {
        const docs = await api<{ items: DocumentItem[] }>(`/api/v1/documents/contract/${contractId}`, options, headers);
        setDocuments(docs.items || []);
      } catch { setDocuments([]); }
      try {
        const running = await api<{ items: WorkflowSummary[] }>(`/api/v1/workflows?status=RUNNING&limit=200`, options, headers);
        setWorkflow((running.items || []).find((item: WorkflowSummary) => item.contract_id === contractId) || null);
      } catch { setWorkflow(null); }
      try {
        const reviewItems = await api<{ items: Feedback[] }>(`/api/v1/contracts/${contractId}/feedback`, options, headers);
        setFeedback(reviewItems.items || []);
      } catch { setFeedback([]); }
      try {
        const obligationItems = await api<{ items: Obligation[] }>(`/api/v1/obligations?contract_id=${encodeURIComponent(contractId)}&limit=200`, options, headers);
        setObligations(obligationItems.items || []);
      } catch { setObligations([]); }
      try {
        const packageInfo = await api<{ package_id: string; version_number: number; status: string; signers: SignatureRecipient[] }>(`/api/v1/contracts/${contractId}/signature-package`, options, headers);
        setSignaturePackage(packageInfo);
      } catch { setSignaturePackage(null); }
    } catch (e: unknown) { if (!signal?.aborted) setError(errorMessage(e, 'Unable to load contract')); }
    finally { if (!signal?.aborted) setLoading(false); }
  };

  const decideFeedback = async (item: Feedback, status: 'ACCEPTED' | 'REJECTED') => {
    setError(''); setMsg('');
    try {
      await api<unknown>(`/api/v1/contracts/feedback/${item.id}/decision`, {
        method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ status }),
      }, headers);
      setMsg(`Feedback ${status.toLowerCase()}`);
      await load();
    } catch (e: unknown) { if (e instanceof ApiError && e.status === 409) { setConflictOpen(true); await load(); } setError(errorMessage(e, 'Save failed')); }
  };

  const mergeFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mergeTarget) return;
    setError(''); setMsg('');
    try {
      await api<unknown>(`/api/v1/contracts/${contractId}/feedback/${mergeTarget.id}/merge`, {
        method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ new_content: mergeContent }),
      }, headers);
      setMergeTarget(null); setMergeContent(''); setMsg('Accepted feedback merged into a new official version');
      await load();
      if (onUpdated) onUpdated();
    } catch (e: unknown) { setError(errorMessage(e, 'Unable to merge feedback')); }
  };

  // oxlint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { const controller = new AbortController(); void load(controller.signal); return () => controller.abort(); }, [contractId]);
  useEffect(() => { void api<{ max_mb: number }>('/api/v1/documents/upload-policy', {}, headers).then(policy => setMaxDocumentBytes(policy.max_mb * 1024 * 1024)).catch(() => undefined); }, [headers]);

  const startEdit = () => {
    if (!detail) return;
    setTitle(detail.title);
    setRef(detail.reference_number);
    setCounterparty(detail.counterparty);
    setTags((detail.tags || []).join(', '));
    const active = versions.find(v => v.is_active);
    setContent(active?.content || '');
    setStructure(active?.structure || (active?.content ? [{ id: `legacy-${Date.now()}`, title: 'متن قرارداد', body: active.content, children: [], notes: [] }] : []));
    setEditing(true);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setMsg('');
    try {
      const activeVersionId = versions.find(version => version.is_active)?.id || detail?.current_version_id;
      const payload: { title: string; reference_number: string; counterparty: string; tags: string[]; structure: ContractNode[]; expected_version_id?: string; content?: string } = { title, reference_number: ref, counterparty, tags: tags.split(',').map(tag => tag.trim()).filter(Boolean), structure, expected_version_id: activeVersionId };
      if (!structure.length && content) payload.content = content;
      await api(`/api/v1/contracts/${contractId}`, {
        method: 'PATCH',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      setMsg('Contract updated (new immutable version created)');
      setEditing(false);
      await load();
      if (onUpdated) onUpdated();
    } catch (e: unknown) { setError(errorMessage(e, 'Unable to save contract')); }
  };

  const exportContract = async (format: 'docx' | 'pdf') => {
    setExporting(format); setError('');
    try {
      await downloadAuthenticated(`/api/v1/contracts/${contractId}/export?format=${format}`, headers, `${detail?.reference_number || 'contract'}.${format}`);
      setMsg(`${format.toUpperCase()} export downloaded`);
    } catch (e: unknown) { setError(errorMessage(e, 'Export failed')); }
    finally { setExporting(''); }
  };

  const createRenewal = async () => {
    setError(''); setMsg('');
    try {
      await api(`/api/v1/contracts/${contractId}/renewal`, { method: 'POST' }, headers);
      setMsg('Renewal draft created and linked to this contract');
      if (onUpdated) await onUpdated();
    } catch (e: unknown) { setError(errorMessage(e, 'Unable to create renewal draft')); }
  };

  const prepareSignaturePackage = async () => {
    setError(''); setMsg('');
    try {
      const recipients = signatureRecipients.map(item => ({ ...item, name: item.name.trim(), email: item.email.trim(), role: item.role.trim() }));
      if (!recipients.some(item => item.recipient_type === 'SIGNER' && item.name && item.email)) { setError('Add at least one Signer with a name and email before preparing the packet'); return; }
      if (recipients.some(item => !item.name || !item.email)) { setError('Complete or remove every recipient row before preparing the packet'); return; }
      const packageInfo = await api<{ package_id: string; version_number: number; status: string; signers: SignatureRecipient[] }>(`/api/v1/contracts/${contractId}/signature-package`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ signers: recipients }) }, headers);
      setSignaturePackage(packageInfo);
      setMsg(`Signature package v${packageInfo.version_number} is ready for handoff`);
    } catch (e: unknown) { setError(errorMessage(e, 'Unable to prepare signature package')); }
  };

  const updateSignatureStatus = async (status: string) => {
    try {
      const updated = await api<typeof signaturePackage>(`/api/v1/contracts/${contractId}/signature-package`, { method: 'PATCH', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) }, headers);
      if (updated) setSignaturePackage(updated);
      setMsg(`Signature status updated to ${status.replaceAll('_', ' ').toLowerCase()}`);
    } catch (e: unknown) { setError(errorMessage(e, 'Unable to update signature status')); }
  };

  const sendSignaturePackage = async () => {
    setError(''); setMsg('');
    try {
      const sent = await api<{ status: string; provider?: string; provider_envelope_id?: string }>(`/api/v1/contracts/${contractId}/signature-package/send`, { method: 'POST' }, headers);
      setSignaturePackage(current => current ? { ...current, ...sent } : current);
      setMsg('Signature packet sent to the assigned participants');
    } catch (e: unknown) { setError(errorMessage(e, 'Unable to send signature packet')); }
  };

  const previewPdf = async () => {
    setExporting('preview'); setError('');
    try {
      const response = await raw(`/api/v1/contracts/${contractId}/export?format=pdf&preview=true`, { headers });
      if (!response.ok) throw new Error('PDF preview failed');
      const nextUrl = URL.createObjectURL(await response.blob());
      if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl);
      setPdfPreviewUrl(nextUrl);
    } catch (e: unknown) { setError(errorMessage(e, 'PDF preview failed')); }
    finally { setExporting(''); }
  };

  const sendForReview = async () => {
    setSendingReview(true); setError('');
    try {
      await api(`/api/v1/contracts/${contractId}/review-assignments`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({}) }, headers);
      setMsg('Legal and Finance review assignments created');
      await load();
    } catch (e: unknown) { setError(errorMessage(e, 'Unable to send contract for review')); }
    finally { setSendingReview(false); }
  };

  useEffect(() => () => { if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl); }, [pdfPreviewUrl]);

  const runReview = async () => {
    setReviewing(true); setError('');
    try {
      const r = await api<ReviewResult>(`/api/v1/intelligence/review/${contractId}?provider=${encodeURIComponent(reviewProvider)}`, {}, headers);
      setReview(r);
    } catch (e: unknown) { setError(errorMessage(e, 'Unable to run AI review')); }
    finally { setReviewing(false); }
  };

  const runClauses = async () => {
    setAnalyzing(true); setError('');
    try {
      const c = await api<ClauseResult>(`/api/v1/intelligence/clauses/${contractId}`, {}, headers);
      setClauses(c);
    } catch (e: unknown) { setError(errorMessage(e, 'Unable to analyze clauses')); }
    finally { setAnalyzing(false); }
  };

  const uploadDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return setError('Choose a file');
    if (!ALLOWED_DOCUMENT_TYPES.has(file.type)) return setError('Unsupported file type. Upload PDF, Word, PNG, JPEG, or text files.');
    if (file.size > maxDocumentBytes) return setError(`File is larger than the ${Math.round(maxDocumentBytes / 1024 / 1024)} MB upload limit.`);
    setUploading(true); setError(''); setMsg('');
    const fd = new FormData();
    fd.append('contract_id', contractId);
    fd.append('file', file);
    fd.append('doc_type', docType);
    try {
      await api('/api/v1/documents/upload', { method: 'POST', body: fd }, headers);
      setMsg(`Uploaded ${file.name}`);
      setFile(null);
      const docs = await api<{ items: DocumentItem[] }>(`/api/v1/documents/contract/${contractId}`, {}, headers);
      setDocuments(docs.items || []);
    } catch (e: unknown) { setError(errorMessage(e, 'Upload failed')); }
    finally { setUploading(false); }
  };

  if (!detail) {
    return <div className="contract-workspace__state" style={emptyBox()}>
      {loading ? <><div className="contract-workspace__spinner" /> <strong>Loading contract workspace…</strong><span>Gathering versions, documents, and analysis tools.</span></> : <><AlertCircle size={28} color="#dc2626" /><strong>We couldn’t open this contract</strong><span>{error || 'The contract may have been removed or you may not have access.'}</span><button onClick={() => void load()} style={btn('primary')}>Try again</button></>}
    </div>;
  }

  const lifecycleIndex = LIFECYCLE_STATES.indexOf(detail.state);
  const lifecycleProgress = lifecycleIndex >= 0 ? ((lifecycleIndex + 1) / LIFECYCLE_STATES.length) * 100 : 0;
  const activeVersion = versions.find(v => v.is_active) || versions[versions.length - 1];

  return (
    <div className="contract-workspace" style={{ background: '#fff', borderRadius: '14px', border: '1px solid #e2e8f0', padding: '24px', marginBottom: '24px', boxShadow: '0 12px 30px rgba(15, 23, 42, .06)' }}>
      <div className="contract-workspace__header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid #f1f5f9', paddingBottom: '14px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <button onClick={onClose} style={btn('ghost')}><ArrowLeft size={16} /> Back</button>
          <div>
            <div style={{ fontWeight: 700, fontSize: '16px', color: '#0f172a' }}>{detail.title}</div>
            <div style={{ fontSize: '12px', color: '#64748b' }}>{detail.reference_number} · {detail.counterparty} · Owner {detail.owner_id.slice(0, 8)}</div>
          </div>
        </div>
        <span style={pill(detail.state)}>{detail.state}</span>
      </div>

      {error && <div style={banner('#fee2e2', '#991b1b')}><AlertCircle size={16} /> {error}</div>}
      {msg && <div style={banner('#dcfce7', '#166534')}><CheckCircle2 size={16} /> {msg}</div>}

      <ContractAccessPanel contractId={contractId} />

      <div className="contract-workspace__lifecycle" aria-label={`Contract lifecycle: ${detail.state}`}>
        <div className="contract-workspace__lifecycle-line"><span style={{ width: `${lifecycleProgress}%` }} /></div>
        {LIFECYCLE_STATES.map((state, index) => <div key={state} className={`contract-workspace__lifecycle-step ${index <= lifecycleIndex ? 'is-complete' : ''} ${state === detail.state ? 'is-current' : ''}`}><span>{index <= lifecycleIndex ? '✓' : index + 1}</span><small>{state.replace('_', ' ')}</small></div>)}
      </div>

      <section style={{ marginBottom: '24px', border: '1px solid #c4b5fd', borderRadius: '10px', background: '#faf5ff', padding: '16px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
          <div><h3 style={{ margin: 0, fontSize: '16px', color: '#4c1d95' }}>Official contract content</h3><span style={{ fontSize: '12px', color: '#6b21a8' }}>{activeVersion ? `Version ${activeVersion.version_number} · immutable official version` : 'No content yet'}</span></div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <button onClick={startEdit} style={btn('primary')}><Save size={14} /> Edit / add content</button>
            <button onClick={sendForReview} disabled={sendingReview || !!workflow} style={btn('outline')}>{sendingReview ? 'Sending…' : workflow ? 'Review in progress' : 'Send for Legal & Finance review'}</button>
            <button onClick={() => exportContract('docx')} disabled={!!exporting} style={btn('outline')}>{exporting === 'docx' ? 'Exporting…' : 'Export Word'}</button>
            <button onClick={previewPdf} disabled={!!exporting} style={btn('outline')}><Eye size={14} /> {exporting === 'preview' ? 'Preparing…' : 'Preview PDF'}</button>
            <button onClick={() => exportContract('pdf')} disabled={!!exporting} style={btn('outline')}>{exporting === 'pdf' ? 'Exporting…' : 'Export PDF'}</button>
          </div>
        </div>
        {activeVersion?.content ? <div style={{ maxHeight: '320px', overflow: 'auto', fontSize: '13px', lineHeight: 1.55, color: '#334155', background: '#fff', border: '1px solid #e9d5ff', borderRadius: '7px', padding: '14px' }} dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(activeVersion.content) }} /> : <div style={{ color: '#64748b', background: '#fff', border: '1px solid #e9d5ff', borderRadius: '7px', padding: '14px' }}>This contract has no document content yet. Click “Edit / add content” to create the first official version.</div>}
        {pdfPreviewUrl && <div style={{ marginTop: '14px', border: '1px solid #cbd5e1', borderRadius: '8px', overflow: 'hidden', background: '#f8fafc' }}><div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 10px', borderBottom: '1px solid #e2e8f0' }}><strong style={{ fontSize: '12px' }}>PDF preview</strong><button type="button" onClick={() => { URL.revokeObjectURL(pdfPreviewUrl); setPdfPreviewUrl(''); }} style={{ ...btn('ghost'), padding: '4px 7px' }}><X size={14} /> Close</button></div><iframe title="Contract PDF preview" src={pdfPreviewUrl} style={{ width: '100%', height: '620px', border: 0 }} /></div>}
      </section>

      <div className="contract-workspace__overview" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px', marginBottom: '24px' }}>
        {/* Edit / metadata */}
        <div>
          <h3 style={{ fontSize: '15px', margin: '0 0 14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Save size={16} color="#7c3aed" /> Edit Contract
          </h3>
          {!editing ? (
            <div>
              <div style={kv()}><span>Title</span><strong>{detail.title}</strong></div>
              <div style={kv()}><span>Reference</span><strong>{detail.reference_number}</strong></div>
              <div style={kv()}><span>Counterparty</span><strong>{detail.counterparty}</strong></div>
              <div style={kv()}><span>Tags</span><div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>{(detail.tags || []).length ? detail.tags!.map(tag => <span key={tag} style={{ background: '#ede9fe', color: '#5b21b6', borderRadius: '999px', padding: '3px 8px', fontSize: '11px' }}>{tag}</span>) : <strong>None</strong>}</div></div>
              <div style={kv()}><span>State</span><strong>{detail.state}</strong></div>
              {detail.expiry_date && <div style={kv()}><span>Contract term</span><strong>{detail.effective_date ? new Date(detail.effective_date).toLocaleDateString() : '—'} → {new Date(detail.expiry_date).toLocaleDateString()} <span style={{ marginLeft: '6px', background: expiryStatus(detail.expiry_date)?.background, color: expiryStatus(detail.expiry_date)?.color, borderRadius: '999px', padding: '3px 7px', fontSize: '10px' }}>{expiryStatus(detail.expiry_date)?.label}</span>{expiryStatus(detail.expiry_date) && <button type="button" onClick={() => void createRenewal()} style={{ marginLeft: '8px', border: '1px solid #c4b5fd', background: '#faf5ff', color: '#6d28d9', borderRadius: '5px', padding: '4px 7px', cursor: 'pointer', fontSize: '10px' }}>Create renewal draft</button>}</strong></div>}
              <div style={{ marginTop: '12px', display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                <button onClick={startEdit} style={btn('primary')}>Edit Metadata / Content</button>
                <select value={reviewProvider} onChange={e => setReviewProvider(e.target.value)} style={{ ...input(), width: 'auto', background: '#fff' }}>
                  <option value="default">Configured reviewer</option>
                  <option value="rules">Rules reviewer</option>
                  <option value="llm">LLM reviewer</option>
                </select>
                <button onClick={runReview} disabled={reviewing} style={btn('primary')}>
                  <ShieldAlert size={14} /> {reviewing ? 'Reviewing…' : 'AI Review'}
                </button>
                <button onClick={runClauses} disabled={analyzing} style={btn('outline')}>
                  <FileSearch size={14} /> {analyzing ? 'Analyzing…' : 'Analyze Clauses'}
                </button>
                <div style={{ width: '100%', borderTop: '1px solid #e2e8f0', paddingTop: '10px' }}>
                  <strong style={{ fontSize: '12px' }}>Signature packet participants</strong>
                  <div style={{ color: '#64748b', fontSize: '11px', margin: '4px 0 8px' }}>Use Signer for people who apply a signature. Legal and finance may be Approvers unless your authority matrix makes them signers.</div>
                  {signatureRecipients.map((recipient, index) => <div key={index} style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', marginBottom: '6px', alignItems: 'center' }}>
                    <span style={{ width: '18px', fontSize: '11px', color: '#64748b' }}>{index + 1}</span>
                    <input value={recipient.name} onChange={e => setSignatureRecipients(items => items.map((item, i) => i === index ? { ...item, name: e.target.value } : item))} placeholder="Full name" style={{ ...input(), width: '135px' }} />
                    <input value={recipient.email} onChange={e => setSignatureRecipients(items => items.map((item, i) => i === index ? { ...item, email: e.target.value } : item))} placeholder="Email" type="email" style={{ ...input(), width: '165px' }} />
                    <select value={recipient.recipient_type} onChange={e => setSignatureRecipients(items => items.map((item, i) => i === index ? { ...item, recipient_type: e.target.value as SignatureRecipient['recipient_type'], role: e.target.value === 'SIGNER' ? 'Signer' : e.target.value === 'APPROVER' ? 'Approver' : e.target.value === 'WITNESS' ? 'Witness' : 'Copy recipient' } : item))} style={{ ...input(), width: '125px' }}><option value="SIGNER">Signer</option><option value="APPROVER">Approver</option><option value="WITNESS">Witness</option><option value="CC">Copy recipient</option></select>
                    <select value={recipient.organization_role} onChange={e => setSignatureRecipients(items => items.map((item, i) => i === index ? { ...item, organization_role: e.target.value } : item))} style={{ ...input(), width: '190px' }}><option value="LEGAL_COUNSEL">Legal Counsel / Legal Advisor</option><option value="FINANCE_CONTROLLER">Finance Controller / ذیحساب</option><option value="DEPUTY_DEVELOPMENT">Deputy for Development / معاون توسعه</option><option value="MINISTRY_HEAD">Ministry Head / Head of Ministry</option><option value="CEO">Chief Executive Officer / Company Chief</option><option value="AUTHORIZED_REPRESENTATIVE">Authorized Representative</option><option value="EXTERNAL_COUNTERPARTY">External Counterparty Representative</option></select>
                    <button type="button" onClick={() => setSignatureRecipients(items => items.length > 1 ? items.filter((_, i) => i !== index).map((item, i) => ({ ...item, order: i + 1 })) : items)} style={{ ...btn('outline'), padding: '6px 8px' }}>Remove</button>
                  </div>)}
                  <button type="button" onClick={() => setSignatureRecipients(items => [...items, { name: '', email: '', role: 'Signer', recipient_type: 'SIGNER', organization_role: 'AUTHORIZED_REPRESENTATIVE', order: items.length + 1 }])} style={{ ...btn('outline'), padding: '6px 9px' }}>+ Add participant</button>
                </div>
                <button onClick={() => void prepareSignaturePackage()} style={btn('outline')}>
                  <CheckCircle2 size={14} /> Prepare signature package
                </button>
                {signaturePackage?.status === 'READY_FOR_SIGNATURE' && <button onClick={() => void sendSignaturePackage()} style={btn('primary')}>
                  <CheckCircle2 size={14} /> Send for e-signature
                </button>}
              </div>
              {signaturePackage && <div style={{ marginTop: '10px', background: '#ecfdf5', color: '#166534', border: '1px solid #86efac', borderRadius: '7px', padding: '9px', fontSize: '11px' }}><div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>E-signature packet · {signaturePackage.package_id} · Version {signaturePackage.version_number}<select value={signaturePackage.status} onChange={e => void updateSignatureStatus(e.target.value)} style={{ marginLeft: 'auto', fontSize: '11px', border: '1px solid #86efac', borderRadius: '5px', padding: '3px', color: '#166534' }}>{['READY_FOR_SIGNATURE', 'SENT', 'VIEWED', 'SIGNED', 'DECLINED', 'VOIDED'].map(status => <option key={status} value={status}>{status.replaceAll('_', ' ')}</option>)}</select></div><div style={{ marginTop: '5px' }}>{signaturePackage.signers.map((item, index) => <div key={`${item.email}-${index}`}>{index + 1}. {item.name} · {item.role} · {item.organization_role.replaceAll('_', ' ')}</div>)}</div></div>}
            </div>
          ) : (
            <form onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {conflictOpen && activeVersion && <div style={{ border: '1px solid #fca5a5', background: '#fff7ed', borderRadius: '8px', padding: '12px' }}><strong style={{ color: '#9a3412', fontSize: '13px' }}>This contract changed while you were editing.</strong><div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginTop: '10px', fontSize: '11px' }}><div><strong>Latest official version</strong><div style={{ background: '#fff', border: '1px solid #fed7aa', padding: '8px', marginTop: '4px', maxHeight: '130px', overflow: 'auto' }} dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(activeVersion.content || '') }} /></div><div><strong>Your current draft</strong><div style={{ background: '#fff', border: '1px solid #fed7aa', padding: '8px', marginTop: '4px', maxHeight: '130px', overflow: 'auto' }}>{content || 'Metadata-only changes'}</div></div></div><button type="button" onClick={() => { setConflictOpen(false); startEdit(); }} style={{ marginTop: '10px', border: 0, borderRadius: '6px', padding: '7px 10px', background: '#9a3412', color: '#fff', cursor: 'pointer', fontWeight: 700 }}>Reload latest version</button></div>}
              <div>
                <label style={label()}>Title
                  <input value={title} onChange={e => setTitle(e.target.value)} required style={{ ...input(), display: 'block', marginTop: '4px' }} />
                </label>
              </div>
              <div>
                <label style={label()}>Reference Number
                  <input value={ref} onChange={e => setRef(e.target.value)} required style={{ ...input(), display: 'block', marginTop: '4px' }} />
                </label>
              </div>
              <div>
                <label style={label()}>Counterparty
                  <input value={counterparty} onChange={e => setCounterparty(e.target.value)} required style={{ ...input(), display: 'block', marginTop: '4px' }} />
                </label>
              </div>
              <div>
                <label style={label()}>Tags
                  <input value={tags} onChange={e => setTags(e.target.value)} placeholder="construction, priority, 2026" style={{ ...input(), display: 'block', marginTop: '4px' }} />
                </label>
                <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '4px' }}>Separate tags with commas.</div>
              </div>
              <ContractStructureEditor value={structure} onChange={setStructure} contractId={contractId} headers={headers} versions={versions} reviewProvider={reviewProvider} onVersionCreated={load} />
              <div style={{ display: 'flex', gap: '8px' }}>
                <button type="submit" style={btn('primary')}>Save (new version)</button>
                <button type="button" onClick={() => setEditing(false)} style={btn('ghost')}>Cancel</button>
              </div>
            </form>
          )}

          <div style={{ marginTop: '16px', color: '#64748b', fontSize: '12px' }}>Contract state changes are managed through the approval workflow.</div>

          <div className="contract-workspace__approval-summary">
            <div><div className="contract-workspace__eyebrow">Approval workflow</div><strong>{workflow ? workflow.current_step || 'In progress' : 'No active workflow'}</strong></div>
            {workflow ? <><span style={pill(workflow.status)}>{workflow.status}</span><span className="contract-workspace__approval-role">{workflow.current_step_role || 'Awaiting review'}</span></> : <span className="contract-workspace__approval-role">Start a workflow from the Contracts or Approval Inbox view.</span>}
          </div>
          <div style={{ marginTop: '14px', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '12px', background: '#f8fafc' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><strong style={{ fontSize: '13px' }}>Post-signature obligations</strong><span style={{ fontSize: '11px', color: '#64748b' }}>{obligations.length} tracked</span></div>
            {obligations.length === 0 ? <div style={{ color: '#64748b', fontSize: '11px', marginTop: '6px' }}>No obligations have been recorded for this contract yet.</div> : <div style={{ display: 'grid', gap: '5px', marginTop: '8px' }}>{obligations.slice(0, 4).map(item => <div key={item.id} style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', fontSize: '11px' }}><span>{item.description}</span><span style={{ color: item.status === 'OVERDUE' ? '#b91c1c' : '#64748b', whiteSpace: 'nowrap' }}>{item.status} · {new Date(item.due_date).toLocaleDateString()}</span></div>)}</div>}
          </div>
        </div>

        {/* Documents */}
        <div>
          <h3 style={{ fontSize: '15px', margin: '0 0 14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Upload size={16} color="#7c3aed" /> Documents ({documents.length})
          </h3>
          <form onSubmit={uploadDoc} style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '14px' }}>
            <div className="contract-workspace__upload" style={{ display: 'flex', gap: '8px' }}>
              <select value={docType} onChange={e => setDocType(e.target.value)} style={{ ...input(), width: '160px', background: '#fff' }}>
                <option value="attachment">Attachment</option>
                <option value="contract">Contract</option>
                <option value="amendment">Amendment</option>
                {signaturePackage?.status === 'SIGNED' && <option value="signed_contract">Executed signed contract</option>}
              </select>
              <input type="file" onChange={e => setFile(e.target.files?.[0] || null)} style={{ flex: 1, fontSize: '12px' }} />
              <button type="submit" disabled={uploading || !file} style={btn('primary')}>{uploading ? 'Uploading…' : 'Upload'}</button>
            </div>
          </form>
          {signaturePackage?.status === 'SIGNED' && <div style={{ marginBottom: '12px', background: '#ecfdf5', color: '#166534', border: '1px solid #86efac', borderRadius: '7px', padding: '9px', fontSize: '11px' }}>Signature recorded. Upload the executed signed contract above to complete the repository record.</div>}
          {documents.length === 0 ? (
            <div style={{ fontSize: '12px', color: '#94a3b8' }}>No documents uploaded for this contract.</div>
          ) : (
            documents.map(d => (
              <div key={d.id} className="contract-workspace__document" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 10px', borderRadius: '6px', border: '1px solid #e2e8f0', marginBottom: '6px', background: '#f8fafc' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <FileText size={14} color="#7c3aed" />
                  <div>
                    <div style={{ fontSize: '13px', fontWeight: 600, color: '#0f172a' }}>{d.title}</div>
                    <div style={{ fontSize: '11px', color: '#64748b' }}>{d.doc_type} · {d.version_count || 1} version(s)</div>
                  </div>
                </div>
                <span style={{ fontSize: '11px', color: '#64748b' }}>{new Date(d.created_at).toLocaleDateString()}</span>
                <button
                  onClick={() => downloadAuthenticated(`/api/v1/documents/${d.id}/download`, headers, d.title)}
                  style={btn('outline')}
                  title="Download latest version"
                >
                  <Download size={14} /> Download
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Versions + AI review + clauses */}
      <div className="contract-workspace__analysis" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '24px' }}>
        <div>
          <h3 style={{ fontSize: '15px', margin: '0 0 14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <History size={16} color="#7c3aed" /> Versions
          </h3>
          {versions.length === 0 ? (
            <div style={{ fontSize: '12px', color: '#94a3b8' }}>No versions yet.</div>
          ) : (
            versions.map(v => (
              <div key={v.id} style={{ ...docBox(), display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: '13px', color: '#0f172a' }}>v{v.version_number}{v.is_active ? ' (active)' : ''}</div>
                  <div style={{ fontSize: '11px', color: '#64748b' }}>{new Date(v.created_at).toLocaleString()}</div>
                </div>
                {v.content && <div style={{ fontSize: '11px', color: '#7c3aed', fontWeight: 600 }}>{v.content.length.toLocaleString()} chars</div>}
              </div>
            ))
          )}
        </div>

        <div>
          <h3 style={{ fontSize: '15px', margin: '0 0 14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <AlertTriangle size={16} color="#d97706" /> AI Review
          </h3>
          {!review ? (
            <div style={{ fontSize: '12px', color: '#94a3b8' }}>Run "AI Review" to analyze the active version's content.</div>
          ) : (
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
                <span style={pill(review.overall_risk_level)}>{review.overall_risk_level}</span>
                <span style={{ fontSize: '12px', color: '#64748b' }}>provider {review.provider} · v{review.version_number}</span>
              </div>
              {review.warnings && review.warnings.length > 0 && (
                <div style={{ fontSize: '11px', color: '#92400e', background: '#fef3c7', padding: '6px 10px', borderRadius: '6px', marginBottom: '10px' }}>
                  The LLM reviewer was unavailable (rate limit or outage). Showing deterministic rules findings instead. Retry shortly or check <code>ECLMS_LLM_API_URL</code> / <code>ECLMS_LLM_API_KEY</code>.
                </div>
              )}
              {(review.findings || []).length === 0 ? (
                <div style={{ fontSize: '12px', color: '#94a3b8' }}>No findings.</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '280px', overflowY: 'auto' }}>
                  {(review.findings || []).map((f: ReviewFinding, i: number) => (
                    <div key={i} style={{ padding: '10px', borderRadius: '8px', border: '1px solid #e2e8f0', borderLeft: '4px solid ' + riskSt(f.severity).color, background: '#f8fafc' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                        <span style={{ fontWeight: 600, fontSize: '12px', color: '#0f172a' }}>{f.title}</span>
                        <span style={pill(f.severity)}>{f.severity}</span>
                      </div>
                      <div style={{ fontSize: '11px', color: '#64748b' }}>{f.message}</div>
                      {f.suggestion && <div style={{ fontSize: '11px', color: '#166534', marginTop: '4px' }}>→ {f.suggestion}</div>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div>
          <h3 style={{ fontSize: '15px', margin: '0 0 14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <FileSearch size={16} color="#7c3aed" /> Clause Analysis
          </h3>
          {!clauses ? (
            <div style={{ fontSize: '12px', color: '#94a3b8' }}>Run "Analyze Clauses" to parse typed clauses from the text.</div>
          ) : (
            <div>
              {(clauses.missing_recommended_types || []).length > 0 && (
                <div style={{ marginBottom: '10px', fontSize: '12px' }}>
                  <span style={{ fontWeight: 600, color: '#92400e' }}>Missing:</span>{' '}
                  {(clauses.missing_recommended_types || []).map((m: string) => (
                    <span key={m} style={{ background: '#fef3c7', color: '#92400e', padding: '2px 8px', borderRadius: '10px', fontWeight: 600, marginRight: '4px', fontSize: '11px' }}>{m}</span>
                  ))}
                </div>
              )}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '280px', overflowY: 'auto' }}>
                {(clauses.clauses || []).map((cl: ClauseFinding, i: number) => (
                  <div key={i} style={{ padding: '10px', borderRadius: '8px', border: '1px solid #e2e8f0', background: '#f8fafc' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                      <span style={{ fontWeight: 600, fontSize: '12px', color: '#0f172a' }}>{cl.title}</span>
                      <span style={pill(cl.risk_level)}>{cl.risk_level}</span>
                    </div>
                    <div style={{ fontSize: '11px', color: '#64748b' }}>{cl.analysis_notes}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <div style={{ marginTop: '24px', borderTop: '1px solid #e2e8f0', paddingTop: '18px' }}>
        <h3 style={{ fontSize: '15px', margin: '0 0 12px' }}>Review feedback and manager merge</h3>
        {feedback.length === 0 ? <div style={{ fontSize: '12px', color: '#94a3b8' }}>No legal or financial feedback has been submitted.</div> : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {feedback.map(item => <div key={item.id} style={{ border: '1px solid #e2e8f0', borderRadius: '8px', padding: '10px', background: item.status === 'OPEN' ? '#fff' : '#f8fafc' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px' }}><strong>{item.reviewer_role} · {item.kind}</strong><span style={pill(item.status)}>{item.status}</span></div>
              <div style={{ fontSize: '12px', color: '#475569', margin: '6px 0' }}>{item.body}</div>
              {item.proposed_text && <pre style={{ whiteSpace: 'pre-wrap', fontSize: '11px', background: '#f1f5f9', padding: '8px', borderRadius: '5px' }}>{item.proposed_text}</pre>}
              {item.status === 'OPEN' && <div style={{ display: 'flex', gap: '6px' }}>
                {item.kind === 'SUGGESTION' && <button onClick={() => { setMergeTarget(item); setMergeContent(item.proposed_text || ''); }} style={btn('primary')}>Merge as new version</button>}
                <button onClick={() => decideFeedback(item, 'ACCEPTED')} style={btn('outline')}>Accept</button>
                <button onClick={() => decideFeedback(item, 'REJECTED')} style={btn('ghost')}>Reject</button>
              </div>}
            </div>)}
          </div>
        )}
        {mergeTarget && <form onSubmit={mergeFeedback} style={{ marginTop: '14px', padding: '12px', background: '#f5f3ff', borderRadius: '8px' }}>
          <strong style={{ fontSize: '13px' }}>Review the official version before publishing</strong>
          <textarea value={mergeContent} onChange={e => setMergeContent(e.target.value)} rows={8} required style={{ ...input(), margin: '10px 0', fontFamily: 'monospace', fontSize: '12px' }} />
          <div style={{ display: 'flex', gap: '8px' }}><button type="submit" style={btn('primary')}>Publish new official version</button><button type="button" onClick={() => setMergeTarget(null)} style={btn('ghost')}>Cancel</button></div>
        </form>}
      </div>
    </div>
  );
}

const btn = (kind: string, pad?: string): React.CSSProperties => {
  const base: React.CSSProperties = { border: 'none', padding: pad || '6px 12px', borderRadius: '6px', fontWeight: 600, fontSize: '13px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' };
  switch (kind) {
    case 'primary': return { ...base, background: '#7c3aed', color: '#fff' };
    case 'outline': return { ...base, background: '#fff', color: '#334155', border: '1px solid #cbd5e1' };
    case 'ghost': return { ...base, background: 'none', color: '#64748b' };
    default: return { ...base, background: '#fff', color: '#334155' };
  }
};
const pill = (s: string) => ({ padding: '3px 10px', borderRadius: '12px', fontSize: '11px', fontWeight: 700, ...stateSt(s) });
const input = (): React.CSSProperties => ({ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box' });
const label = (): React.CSSProperties => ({ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' });
const banner = (bg: string, color: string): React.CSSProperties => ({ background: bg, color, padding: '10px', borderRadius: '6px', marginBottom: '16px', fontSize: '14px', display: 'flex', alignItems: 'center', gap: '8px' });
const emptyBox = (): React.CSSProperties => ({ background: '#fff', padding: '40px', textAlign: 'center', borderRadius: '10px', border: '1px solid #e2e8f0', color: '#64748b' });
const kv = (): React.CSSProperties => ({ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid #f1f5f9', fontSize: '13px' });
const docBox = (): React.CSSProperties => ({ padding: '10px 12px', borderRadius: '6px', border: '1px solid #e2e8f0', background: '#f8fafc', marginBottom: '6px' });
