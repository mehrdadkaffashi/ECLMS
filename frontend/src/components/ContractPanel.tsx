import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle, ArrowLeft, CheckCircle2, Eye, FileSearch, FileText, GitBranch,
  LayoutList, MessageSquare, Paperclip, PenTool, Save, ShieldAlert, ShieldCheck, X,
} from 'lucide-react';
import { api, ApiError, raw } from '../api';
import { downloadAuthenticated } from '../download';
import { useApp } from '../context/AppContext';
import { formatLocaleDate } from '../utils/date';
import { Card, StatusBadge } from './ui';
import type { BadgeTone } from './ui';
import ContractStructureEditor from './ContractStructureEditor';
import type { ContractNode } from './ContractStructureEditor';
import { sanitizeRichHtml } from './richTextUtils';
import ContractAccessPanel from './ContractAccessPanel';
import ContractAnalysisGrid from './ContractAnalysisGrid';
import ContractDocumentsSection from './ContractDocumentsSection';
import ContractFeedbackSection, { type ContractFeedbackItem } from './ContractFeedbackSection';
import ContractLifecycleTree, { type WorkspaceTabKey } from './ContractLifecycleTree';
import ContractVersionDiffPanel from './ContractVersionDiffPanel';

interface Props {
  contractId: string;
  initialTab?: string;
  onTabChange?: (tab: WorkspaceTabKey) => void;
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

interface Version {
  id: string;
  version_number: number;
  title: string;
  counterparty: string;
  content: string | null;
  structure?: ContractNode[] | null;
  is_active: boolean;
  created_at: string;
}

interface DocumentItem {
  id: string;
  contract_id: string;
  doc_type: string;
  title: string;
  created_at: string;
  version_count?: number;
}

interface WorkflowSummary {
  id: string;
  contract_id: string;
  status: string;
  definition_id?: string;
  current_step?: string;
  current_step_role?: string;
  steps: { name: string; status: string; assigned_role: string }[];
}

interface Obligation {
  id: string;
  description: string;
  due_date: string;
  status: string;
}

interface SignatureRecipient {
  name: string;
  email: string;
  role: string;
  recipient_type: 'SIGNER' | 'APPROVER' | 'WITNESS' | 'CC';
  organization_role: string;
  order: number;
}

interface ReviewFinding { severity: string; title: string; message: string; suggestion?: string; }
interface ReviewResult { overall_risk_level: string; provider: string; version_number: number; warnings?: string[]; findings?: ReviewFinding[]; }
interface ClauseFinding { title: string; risk_level: string; analysis_notes: string; }
interface ClauseResult { missing_recommended_types?: string[]; clauses?: ClauseFinding[]; }

const VALID_TABS: WorkspaceTabKey[] = ['overview', 'document', 'review', 'workflow', 'signature', 'post-award', 'attachments'];
const LIFECYCLE_STATES = ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'EXECUTED', 'ACTIVE'];
const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
const ALLOWED_DOCUMENT_TYPES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/msword',
  'image/png',
  'image/jpeg',
  'text/plain',
]);

const stateTone = (s: string): BadgeTone => {
  switch (s) {
    case 'APPROVED': case 'EXECUTED': case 'ACTIVE': return 'success';
    case 'REJECTED': case 'TERMINATED': return 'danger';
    case 'SUBMITTED': case 'UNDER_REVIEW': case 'PAUSED': return 'warning';
    case 'RUNNING': return 'info';
    default: return 'neutral';
  }
};

const expiryStatus = (date?: string | null) => {
  if (!date) return null;
  const days = Math.ceil((new Date(date).getTime() - Date.now()) / 86400000);
  return days < 0
    ? { label: `Expired ${Math.abs(days)} day(s) ago`, tone: 'danger' as BadgeTone }
    : { label: `Expires in ${days} day(s)`, tone: (days <= 30 ? 'warning' : 'success') as BadgeTone };
};

const errorMessage = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);

export default function ContractPanel({ contractId, initialTab, onTabChange, headers, onClose, onUpdated }: Props) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { startWorkflow } = useApp();

  const resolvedInitialTab: WorkspaceTabKey = VALID_TABS.includes(initialTab as WorkspaceTabKey)
    ? (initialTab as WorkspaceTabKey)
    : 'overview';
  const [activeTab, setActiveTab] = useState<WorkspaceTabKey>(resolvedInitialTab);

  useEffect(() => {
    if (initialTab && VALID_TABS.includes(initialTab as WorkspaceTabKey)) {
      setActiveTab(initialTab as WorkspaceTabKey);
    }
  }, [initialTab]);

  const selectTab = (tab: WorkspaceTabKey) => {
    setActiveTab(tab);
    onTabChange?.(tab);
  };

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
  const [effectiveDate, setEffectiveDate] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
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
  const [reviewProvider, setReviewProvider] = useState('default');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<ContractFeedbackItem[]>([]);
  const [obligations, setObligations] = useState<Obligation[]>([]);
  const [mergeContent, setMergeContent] = useState('');
  const [mergeTarget, setMergeTarget] = useState<ContractFeedbackItem | null>(null);
  const [exporting, setExporting] = useState('');
  const [pdfPreviewUrl, setPdfPreviewUrl] = useState('');
  const [signaturePackage, setSignaturePackage] = useState<{ package_id: string; version_number: number; status: string; signers: SignatureRecipient[] } | null>(null);
  const [signatureRecipients, setSignatureRecipients] = useState<SignatureRecipient[]>([
    { name: '', email: '', role: 'Signer', recipient_type: 'SIGNER', organization_role: 'AUTHORIZED_REPRESENTATIVE', order: 1 },
  ]);
  const [sendingReview, setSendingReview] = useState(false);
  const [wetInkFile, setWetInkFile] = useState<File | null>(null);
  const [wetInkNotes, setWetInkNotes] = useState('');
  const [recordingWetInk, setRecordingWetInk] = useState(false);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError('');
    try {
      const options = { signal };
      const d = await api<ContractDetail>(`/api/v1/contracts/${contractId}`, options, headers);
      setDetail(d);
      const v = await api<{ items: Version[] }>(`/api/v1/contracts/${contractId}/versions`, options, headers);
      setVersions(v.items || []);
      const [docsRes, wfRes, feedbackRes, obRes, sigRes] = await Promise.allSettled([
        api<{ items: DocumentItem[] }>(`/api/v1/documents/contract/${contractId}`, options, headers),
        api<{ workflow: WorkflowSummary | null }>(`/api/v1/contracts/${contractId}/workflow`, options, headers),
        api<{ items: ContractFeedbackItem[] }>(`/api/v1/contracts/${contractId}/feedback`, options, headers),
        api<{ items: Obligation[] }>(`/api/v1/obligations?contract_id=${encodeURIComponent(contractId)}&limit=200`, options, headers),
        api<{ package_id: string; version_number: number; status: string; signers: SignatureRecipient[] }>(`/api/v1/contracts/${contractId}/signature-package`, options, headers),
      ]);
      setDocuments(docsRes.status === 'fulfilled' ? (docsRes.value.items || []) : []);
      setWorkflow(wfRes.status === 'fulfilled' ? (wfRes.value.workflow || null) : null);
      setFeedback(feedbackRes.status === 'fulfilled' ? (feedbackRes.value.items || []) : []);
      setObligations(obRes.status === 'fulfilled' ? (obRes.value.items || []) : []);
      setSignaturePackage(sigRes.status === 'fulfilled' ? sigRes.value : null);
    } catch (e: unknown) {
      if (!signal?.aborted) setError(errorMessage(e, 'Unable to load contract'));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [contractId, headers]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    void api<{ max_mb: number }>('/api/v1/documents/upload-policy', {}, headers)
      .then(policy => setMaxDocumentBytes(policy.max_mb * 1024 * 1024))
      .catch(() => undefined);
  }, [headers]);

  useEffect(() => () => {
    if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl);
  }, [pdfPreviewUrl]);

  const startEdit = () => {
    if (!detail) return;
    setTitle(detail.title);
    setRef(detail.reference_number);
    setCounterparty(detail.counterparty);
    setTags((detail.tags || []).join(', '));
    setEffectiveDate(detail.effective_date ? detail.effective_date.slice(0, 10) : '');
    setExpiryDate(detail.expiry_date ? detail.expiry_date.slice(0, 10) : '');
    const active = versions.find(v => v.is_active);
    setContent(active?.content || '');
    setStructure(active?.structure || (active?.content ? [{ id: `legacy-${Date.now()}`, title: 'Contract text', body: active.content, children: [], notes: [] }] : []));
    setEditing(true);
    selectTab('document');
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setMsg('');
    try {
      const activeVersionId = versions.find(version => version.is_active)?.id || detail?.current_version_id;
      const payload: Record<string, unknown> = {
        title,
        reference_number: ref,
        counterparty,
        tags: tags.split(',').map(tag => tag.trim()).filter(Boolean),
        structure,
        expected_version_id: activeVersionId,
      };
      if (effectiveDate) payload.effective_date = `${effectiveDate}T00:00:00Z`;
      if (expiryDate) payload.expiry_date = `${expiryDate}T00:00:00Z`;
      if (!structure.length && content) payload.content = content;
      await api(`/api/v1/contracts/${contractId}`, {
        method: 'PATCH',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }, headers);
      setMsg('Contract updated (new immutable version created)');
      setEditing(false);
      await load();
      onUpdated?.();
    } catch (e: unknown) {
      if (e instanceof ApiError && e.status === 409) setConflictOpen(true);
      setError(errorMessage(e, 'Unable to save contract'));
    }
  };

  const decideFeedback = async (item: ContractFeedbackItem, status: 'ACCEPTED' | 'REJECTED') => {
    setError(''); setMsg('');
    try {
      await api<unknown>(`/api/v1/contracts/feedback/${item.id}/decision`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      }, headers);
      setMsg(`Feedback ${status.toLowerCase()}`);
      await load();
    } catch (e: unknown) {
      if (e instanceof ApiError && e.status === 409) { setConflictOpen(true); await load(); }
      setError(errorMessage(e, 'Save failed'));
    }
  };

  const mergeFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mergeTarget) return;
    setError(''); setMsg('');
    try {
      await api<unknown>(`/api/v1/contracts/${contractId}/feedback/${mergeTarget.id}/merge`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ new_content: mergeContent }),
      }, headers);
      setMergeTarget(null); setMergeContent('');
      setMsg('Accepted feedback merged into a new official version');
      await load();
      onUpdated?.();
    } catch (e: unknown) { setError(errorMessage(e, 'Unable to merge feedback')); }
  };

  const exportContract = async (format: 'docx' | 'pdf') => {
    setExporting(format); setError('');
    try {
      await downloadAuthenticated(`/api/v1/contracts/${contractId}/export?format=${format}`, headers, `${detail?.reference_number || 'contract'}.${format}`);
      setMsg(`${format.toUpperCase()} export downloaded`);
    } catch (e: unknown) { setError(errorMessage(e, 'Export failed')); }
    finally { setExporting(''); }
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

  const createRenewal = async () => {
    setError(''); setMsg('');
    try {
      await api(`/api/v1/contracts/${contractId}/renewal`, { method: 'POST' }, headers);
      setMsg('Renewal draft created and linked to this contract');
      onUpdated?.();
    } catch (e: unknown) { setError(errorMessage(e, 'Unable to create renewal draft')); }
  };

  const createAmendment = async () => {
    setError(''); setMsg('');
    try {
      const created = await api<{ id: string; reference_number?: string }>(`/api/v1/contracts/${contractId}/amendment`, { method: 'POST' }, headers);
      setMsg(`Amendment draft ${created.reference_number || ''} created (original stays immutable)`);
      onUpdated?.();
    } catch (e: unknown) { setError(errorMessage(e, 'Unable to create amendment draft')); }
  };

  const sendForReview = async () => {
    setSendingReview(true); setError('');
    try {
      await api(`/api/v1/contracts/${contractId}/review-assignments`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }, headers);
      setMsg('Legal and Finance review assignments created');
      await load();
      selectTab('review');
    } catch (e: unknown) { setError(errorMessage(e, 'Unable to send contract for review')); }
    finally { setSendingReview(false); }
  };

  const prepareSignaturePackage = async () => {
    setError(''); setMsg('');
    try {
      const recipients = signatureRecipients.map(item => ({ ...item, name: item.name.trim(), email: item.email.trim(), role: item.role.trim() }));
      if (!recipients.some(item => item.recipient_type === 'SIGNER' && item.name && item.email)) {
        setError('Add at least one Signer with a name and email before preparing the packet');
        return;
      }
      if (recipients.some(item => !item.name || !item.email)) {
        setError('Complete or remove every recipient row before preparing the packet');
        return;
      }
      const packageInfo = await api<{ package_id: string; version_number: number; status: string; signers: SignatureRecipient[] }>(
        `/api/v1/contracts/${contractId}/signature-package`,
        { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ signers: recipients }) },
        headers,
      );
      setSignaturePackage(packageInfo);
      setMsg(`Signature package v${packageInfo.version_number} is ready for handoff`);
    } catch (e: unknown) { setError(errorMessage(e, 'Unable to prepare signature package')); }
  };

  const updateSignatureStatus = async (status: string) => {
    try {
      const updated = await api<typeof signaturePackage>(
        `/api/v1/contracts/${contractId}/signature-package`,
        { method: 'PATCH', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) },
        headers,
      );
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

  const recordWetInkSignature = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wetInkFile) return setError('Choose a signed PDF file');
    setRecordingWetInk(true); setError(''); setMsg('');
    try {
      const fd = new FormData();
      fd.append('file', wetInkFile);
      if (wetInkNotes.trim()) fd.append('notes', wetInkNotes.trim());
      const res = await api<{ package: NonNullable<typeof signaturePackage>; state: string }>(
        `/api/v1/contracts/${contractId}/signature/wet-ink`,
        { method: 'POST', body: fd },
        headers,
      );
      setSignaturePackage(res.package);
      setWetInkFile(null);
      setWetInkNotes('');
      setMsg(`Wet-ink signature recorded (contract state: ${res.state})`);
      await load();
      onUpdated?.();
    } catch (err: unknown) {
      setError(errorMessage(err, 'Unable to record wet-ink signature'));
    } finally {
      setRecordingWetInk(false);
    }
  };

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
    return (
      <div className="contract-workspace__state" style={emptyBox()}>
        {loading ? (
          <>
            <div className="contract-workspace__spinner" />
            <strong>{t('common.loading')}</strong>
          </>
        ) : (
          <>
            <AlertCircle size={28} color="#dc2626" />
            <strong>We couldn’t open this contract</strong>
            <span>{error || 'The contract may have been removed or you may not have access.'}</span>
            <button type="button" onClick={() => void load()} style={btn('primary')}>Try again</button>
          </>
        )}
      </div>
    );
  }

  const lifecycleIndex = LIFECYCLE_STATES.indexOf(detail.state);
  const lifecycleProgress = lifecycleIndex >= 0 ? ((lifecycleIndex + 1) / LIFECYCLE_STATES.length) * 100 : 0;
  const activeVersion = versions.find(v => v.is_active) || versions[versions.length - 1];
  const openFeedbackCount = feedback.filter(item => item.status === 'OPEN').length;
  const expiry = expiryStatus(detail.expiry_date);

  const tabs: Array<{ key: WorkspaceTabKey; label: string; icon: typeof LayoutList; count?: number }> = [
    { key: 'overview', label: t('workspace.tabs.overview'), icon: LayoutList },
    { key: 'document', label: t('workspace.tabs.document'), icon: FileText, count: versions.length },
    { key: 'review', label: t('workspace.tabs.review'), icon: MessageSquare, count: openFeedbackCount || undefined },
    { key: 'workflow', label: t('workspace.tabs.workflow'), icon: GitBranch },
    { key: 'signature', label: t('workspace.tabs.signature'), icon: PenTool },
    { key: 'post-award', label: t('workspace.tabs.postAward'), icon: ShieldCheck, count: obligations.length || undefined },
    { key: 'attachments', label: t('workspace.tabs.attachments'), icon: Paperclip, count: documents.length || undefined },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', paddingBottom: '14px', borderBottom: '1px solid var(--color-border)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
            <button type="button" className="topbar-btn" onClick={onClose}>
              <ArrowLeft size={15} /> {t('common.back')}
            </button>
            <div style={{ minWidth: 0 }}>
              <h2 style={{ fontSize: '18px', color: 'var(--color-text-strong)', margin: 0 }}>{detail.title}</h2>
              <div style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>
                {detail.reference_number} · {detail.counterparty}
                {detail.expiry_date && <> · {formatLocaleDate(detail.expiry_date, i18n.language, 'yyyy/MM/dd')}</>}
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
            {expiry && <StatusBadge tone={expiry.tone}>{expiry.label}</StatusBadge>}
            <StatusBadge tone={stateTone(detail.state)}>{detail.state}</StatusBadge>
            <button type="button" onClick={startEdit} style={btn('primary')}>
              <Save size={14} /> {t('common.edit')}
            </button>
          </div>
        </div>

        <div className="contract-workspace__lifecycle" style={{ marginTop: '18px', marginBottom: '12px' }} aria-label={`Contract lifecycle: ${detail.state}`}>
          <div className="contract-workspace__lifecycle-line"><span style={{ width: `${lifecycleProgress}%` }} /></div>
          {LIFECYCLE_STATES.map((state, index) => (
            <div key={state} className={`contract-workspace__lifecycle-step ${index <= lifecycleIndex ? 'is-complete' : ''} ${state === detail.state ? 'is-current' : ''}`}>
              <span>{index <= lifecycleIndex ? '✓' : index + 1}</span>
              <small>{state.replace('_', ' ')}</small>
            </div>
          ))}
        </div>

        <div role="tablist" aria-label="Contract workspace sections" style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', paddingTop: '12px', borderTop: '1px solid var(--color-border)' }}>
          {tabs.map(tab => {
            const Icon = tab.icon;
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => selectTab(tab.key)}
                className="topbar-btn"
                style={{
                  borderRadius: '8px',
                  background: active ? 'var(--color-accent-soft)' : 'transparent',
                  borderColor: active ? 'var(--color-accent-border)' : 'transparent',
                  color: active ? 'var(--color-accent)' : 'var(--color-text-muted)',
                  fontWeight: active ? 600 : 500,
                }}
              >
                <Icon size={14} />
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span style={{ fontSize: '10.5px', padding: '1px 6px', borderRadius: '999px', background: 'var(--color-surface-subtle)', color: 'var(--color-text-muted)' }}>
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </Card>

      {error && <div role="alert" style={banner('var(--color-danger-bg)', 'var(--color-danger-fg)')}><AlertCircle size={16} /> {error}</div>}
      {msg && <div style={banner('var(--color-success-bg)', 'var(--color-success-fg)')}><CheckCircle2 size={16} /> {msg}</div>}

      {activeTab === 'overview' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.2fr) minmax(280px, 0.8fr)', gap: '16px', alignItems: 'start' }}>
          <Card>
            <h3 style={{ fontSize: '15px', marginBottom: '12px' }}>{t('workspace.tabs.overview')}</h3>
            <div style={kv()}><span>Title</span><strong>{detail.title}</strong></div>
            <div style={kv()}><span>Reference</span><strong>{detail.reference_number}</strong></div>
            <div style={kv()}><span>Counterparty</span><strong>{detail.counterparty}</strong></div>
            <div style={kv()}><span>State</span><StatusBadge tone={stateTone(detail.state)}>{detail.state}</StatusBadge></div>
            <div style={kv()}><span>Effective date</span><strong>{formatLocaleDate(detail.effective_date, i18n.language, 'yyyy/MM/dd')}</strong></div>
            <div style={kv()}><span>Expiry date</span><strong>{formatLocaleDate(detail.expiry_date, i18n.language, 'yyyy/MM/dd')}</strong></div>
            <div style={kv()}>
              <span>Tags</span>
              <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                {(detail.tags || []).length ? detail.tags!.map(tag => <StatusBadge key={tag} tone="accent">{tag}</StatusBadge>) : <strong>—</strong>}
              </div>
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '16px' }}>
              <button type="button" onClick={sendForReview} disabled={sendingReview || !!workflow} style={btn('outline')}>
                {sendingReview ? 'Sending…' : workflow ? 'Review / workflow active' : 'Send for Legal & Finance review'}
              </button>
              {detail.state === 'DRAFT' && !workflow && (
                <button type="button" onClick={() => void startWorkflow(contractId)} style={btn('primary')}>
                  <GitBranch size={14} /> {t('workflows.startWorkflow')}
                </button>
              )}
              {workflow && (
                <button type="button" onClick={() => navigate(`/workflows/${workflow.id}`)} style={btn('outline')}>
                  <GitBranch size={14} /> {t('page.contracts.viewWorkflow')}
                </button>
              )}
              {detail.expiry_date && (
                <button type="button" onClick={() => void createRenewal()} style={btn('outline')}>
                  Create renewal draft
                </button>
              )}
              {['EXECUTED', 'ACTIVE', 'AMENDED'].includes(detail.state) && (
                <button type="button" onClick={() => void createAmendment()} style={btn('outline')}>
                  Create amendment
                </button>
              )}
            </div>
          </Card>

          <ContractLifecycleTree
            state={detail.state}
            versionCount={versions.length}
            feedbackOpenCount={openFeedbackCount}
            feedbackTotalCount={feedback.length}
            workflowStatus={workflow?.status}
            signatureStatus={signaturePackage?.status}
            obligationCount={obligations.length}
            documentCount={documents.length}
            onSelectTab={selectTab}
          />
        </div>
      )}

      {activeTab === 'document' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <Card>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', gap: '10px', flexWrap: 'wrap' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '15px' }}>Official contract content</h3>
                <span style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>
                  {activeVersion ? `Version ${activeVersion.version_number} · immutable official version` : 'No content yet'}
                </span>
              </div>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                {!editing && <button type="button" onClick={startEdit} style={btn('primary')}><Save size={14} /> Edit / add content</button>}
                <button type="button" onClick={() => void exportContract('docx')} disabled={!!exporting} style={btn('outline')}>{exporting === 'docx' ? 'Exporting…' : 'Export Word'}</button>
                <button type="button" onClick={() => void previewPdf()} disabled={!!exporting} style={btn('outline')}><Eye size={14} /> {exporting === 'preview' ? 'Preparing…' : 'Preview PDF'}</button>
                <button type="button" onClick={() => void exportContract('pdf')} disabled={!!exporting} style={btn('outline')}>{exporting === 'pdf' ? 'Exporting…' : 'Export PDF'}</button>
              </div>
            </div>

            {editing ? (
              <form onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {conflictOpen && activeVersion && (
                  <div style={{ border: '1px solid #fca5a5', background: 'var(--color-warning-bg)', borderRadius: '8px', padding: '12px' }}>
                    <strong style={{ color: 'var(--color-warning-fg)', fontSize: '13px' }}>This contract changed while you were editing.</strong>
                    <button type="button" onClick={() => { setConflictOpen(false); startEdit(); }} style={{ marginInlineStart: '12px', ...btn('primary') }}>Reload latest version</button>
                  </div>
                )}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
                  <label style={label()}>Title <input value={title} onChange={e => setTitle(e.target.value)} required style={{ ...input(), marginTop: '4px' }} /></label>
                  <label style={label()}>Reference Number <input value={ref} onChange={e => setRef(e.target.value)} required style={{ ...input(), marginTop: '4px' }} /></label>
                  <label style={label()}>Counterparty <input value={counterparty} onChange={e => setCounterparty(e.target.value)} required style={{ ...input(), marginTop: '4px' }} /></label>
                  <label style={label()}>Tags <input value={tags} onChange={e => setTags(e.target.value)} placeholder="construction, priority, 2026" style={{ ...input(), marginTop: '4px' }} /></label>
                  <label style={label()}>Effective Date <input type="date" value={effectiveDate} onChange={e => setEffectiveDate(e.target.value)} style={{ ...input(), marginTop: '4px' }} /></label>
                  <label style={label()}>Expiry Date <input type="date" value={expiryDate} onChange={e => setExpiryDate(e.target.value)} style={{ ...input(), marginTop: '4px' }} /></label>
                </div>
                <ContractStructureEditor value={structure} onChange={setStructure} contractId={contractId} headers={headers} versions={versions} reviewProvider={reviewProvider} onVersionCreated={load} />
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button type="submit" style={btn('primary')}>Save (new version)</button>
                  <button type="button" onClick={() => setEditing(false)} style={btn('ghost')}>Cancel</button>
                </div>
              </form>
            ) : activeVersion?.content ? (
              <div style={{ maxHeight: '420px', overflow: 'auto', fontSize: '13.5px', lineHeight: 1.65, color: 'var(--color-text)', background: 'var(--color-bg)', border: '1px solid var(--color-border)', borderRadius: '8px', padding: '16px' }} dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(activeVersion.content) }} />
            ) : (
              <div style={{ color: 'var(--color-text-muted)', background: 'var(--color-bg)', border: '1px solid var(--color-border)', borderRadius: '8px', padding: '16px' }}>
                This contract has no document content yet. Click “Edit / add content” to create the first official version.
              </div>
            )}

            {pdfPreviewUrl && (
              <div style={{ marginTop: '14px', border: '1px solid var(--color-border)', borderRadius: '8px', overflow: 'hidden' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', background: 'var(--color-surface-subtle)', borderBottom: '1px solid var(--color-border)' }}>
                  <strong style={{ fontSize: '12px' }}>PDF preview</strong>
                  <button type="button" onClick={() => { URL.revokeObjectURL(pdfPreviewUrl); setPdfPreviewUrl(''); }} style={{ ...btn('ghost'), padding: '4px 7px' }}><X size={14} /> Close</button>
                </div>
                <iframe title="Contract PDF preview" src={pdfPreviewUrl} style={{ width: '100%', height: '600px', border: 0 }} />
              </div>
            )}
          </Card>

          <ContractVersionDiffPanel contractId={contractId} versions={versions} headers={headers} />
        </div>
      )}

      {activeTab === 'review' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <Card>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
              <button type="button" onClick={sendForReview} disabled={sendingReview || !!workflow} style={btn('outline')}>
                {sendingReview ? 'Sending…' : workflow ? 'Review / workflow active' : 'Send for Legal & Finance review'}
              </button>
              <select value={reviewProvider} onChange={e => setReviewProvider(e.target.value)} style={{ ...input(), width: 'auto' }}>
                <option value="default">Configured reviewer</option>
                <option value="rules">Rules reviewer</option>
                <option value="llm">LLM reviewer</option>
              </select>
              <button type="button" onClick={() => void runReview()} disabled={reviewing} style={btn('primary')}>
                <ShieldAlert size={14} /> {reviewing ? 'Reviewing…' : 'AI Review'}
              </button>
              <button type="button" onClick={() => void runClauses()} disabled={analyzing} style={btn('outline')}>
                <FileSearch size={14} /> {analyzing ? 'Analyzing…' : 'Analyze Clauses'}
              </button>
            </div>
          </Card>
          <ContractAnalysisGrid versions={versions} review={review} clauses={clauses} />
          <ContractFeedbackSection
            feedback={feedback}
            mergeTarget={mergeTarget}
            mergeContent={mergeContent}
            setMergeTarget={setMergeTarget}
            setMergeContent={setMergeContent}
            onDecide={decideFeedback}
            onMerge={mergeFeedback}
          />
        </div>
      )}

      {activeTab === 'workflow' && (
        <Card>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginBottom: '14px' }}>
            <div>
              <h3 style={{ fontSize: '15px', margin: 0 }}>{t('workspace.tabs.workflow')}</h3>
              <p style={{ fontSize: '12px', color: 'var(--color-text-muted)', marginTop: '3px' }}>
                {workflow ? `${workflow.definition_id || 'workflow'} · ${workflow.current_step || 'In progress'}` : 'No workflow started for this contract yet.'}
              </p>
            </div>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              {workflow ? (
                <>
                  <StatusBadge tone={stateTone(workflow.status)}>{workflow.status}</StatusBadge>
                  <button type="button" onClick={() => navigate(`/workflows/${workflow.id}`)} style={btn('primary')}>
                    <GitBranch size={14} /> {t('page.contracts.viewWorkflow')}
                  </button>
                </>
              ) : (
                <button type="button" onClick={() => void startWorkflow(contractId)} style={btn('primary')}>
                  <GitBranch size={14} /> {t('workflows.startWorkflow')}
                </button>
              )}
            </div>
          </div>
          {workflow && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {workflow.steps.map((step, idx) => (
                <div key={`${step.name}-${idx}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', borderRadius: '8px', border: '1px solid var(--color-border)', background: 'var(--color-bg)' }}>
                  <div>
                    <strong style={{ fontSize: '13px', color: 'var(--color-text-strong)' }}>{idx + 1}. {step.name}</strong>
                    <div style={{ fontSize: '11.5px', color: 'var(--color-text-muted)' }}>{step.assigned_role}</div>
                  </div>
                  <StatusBadge tone={stateTone(step.status)}>{step.status}</StatusBadge>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {activeTab === 'signature' && (
        <Card>
          <h3 style={{ fontSize: '15px', marginBottom: '6px' }}>{t('workspace.tabs.signature')}</h3>
          <p style={{ color: 'var(--color-text-muted)', fontSize: '12px', marginBottom: '12px' }}>
            Use Signer for people who apply a signature. Legal and finance may be Approvers unless your authority matrix makes them signers.
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '12px' }}>
            {signatureRecipients.map((recipient, index) => (
              <div key={index} style={{ display: 'grid', gridTemplateColumns: '20px repeat(4, minmax(120px, 1fr)) auto', gap: '8px', alignItems: 'center' }}>
                <span style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>{index + 1}</span>
                <input value={recipient.name} onChange={e => setSignatureRecipients(items => items.map((item, i) => i === index ? { ...item, name: e.target.value } : item))} placeholder="Full name" style={input()} />
                <input value={recipient.email} onChange={e => setSignatureRecipients(items => items.map((item, i) => i === index ? { ...item, email: e.target.value } : item))} placeholder="Email" type="email" style={input()} />
                <select value={recipient.recipient_type} onChange={e => setSignatureRecipients(items => items.map((item, i) => i === index ? { ...item, recipient_type: e.target.value as SignatureRecipient['recipient_type'], role: e.target.value === 'SIGNER' ? 'Signer' : e.target.value === 'APPROVER' ? 'Approver' : e.target.value === 'WITNESS' ? 'Witness' : 'Copy recipient' } : item))} style={input()}>
                  <option value="SIGNER">Signer</option>
                  <option value="APPROVER">Approver</option>
                  <option value="WITNESS">Witness</option>
                  <option value="CC">Copy recipient</option>
                </select>
                <select value={recipient.organization_role} onChange={e => setSignatureRecipients(items => items.map((item, i) => i === index ? { ...item, organization_role: e.target.value } : item))} style={input()}>
                  <option value="LEGAL_COUNSEL">Legal Counsel</option>
                  <option value="FINANCE_CONTROLLER">Finance Controller</option>
                  <option value="DEPUTY_DEVELOPMENT">Deputy for Development</option>
                  <option value="MINISTRY_HEAD">Ministry Head</option>
                  <option value="CEO">Chief Executive Officer</option>
                  <option value="AUTHORIZED_REPRESENTATIVE">Authorized Representative</option>
                  <option value="EXTERNAL_COUNTERPARTY">External Counterparty</option>
                </select>
                <button type="button" onClick={() => setSignatureRecipients(items => items.length > 1 ? items.filter((_, i) => i !== index).map((item, i) => ({ ...item, order: i + 1 })) : items)} style={btn('outline')}>Remove</button>
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button type="button" onClick={() => setSignatureRecipients(items => [...items, { name: '', email: '', role: 'Signer', recipient_type: 'SIGNER', organization_role: 'AUTHORIZED_REPRESENTATIVE', order: items.length + 1 }])} style={btn('outline')}>+ Add participant</button>
            <button type="button" onClick={() => void prepareSignaturePackage()} style={btn('outline')}><CheckCircle2 size={14} /> Prepare signature package</button>
            {signaturePackage?.status === 'READY_FOR_SIGNATURE' && (
              <button type="button" onClick={() => void sendSignaturePackage()} style={btn('primary')}><CheckCircle2 size={14} /> Send for e-signature</button>
            )}
          </div>
          {signaturePackage && (
            <div style={{ marginTop: '14px', background: 'var(--color-success-bg)', color: 'var(--color-success-fg)', border: '1px solid var(--color-border)', borderRadius: '8px', padding: '12px', fontSize: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <strong>E-signature packet · {signaturePackage.package_id} · v{signaturePackage.version_number}</strong>
                <select value={signaturePackage.status} onChange={e => void updateSignatureStatus(e.target.value)} style={{ marginInlineStart: 'auto', fontSize: '11.5px', border: '1px solid var(--color-border-strong)', borderRadius: '5px', padding: '4px' }}>
                  {['READY_FOR_SIGNATURE', 'SENT', 'VIEWED', 'SIGNED', 'DECLINED', 'VOIDED'].map(status => <option key={status} value={status}>{status.replaceAll('_', ' ')}</option>)}
                </select>
              </div>
              <div style={{ marginTop: '6px' }}>
                {signaturePackage.signers.map((item, index) => (
                  <div key={`${item.email}-${index}`}>{index + 1}. {item.name} · {item.role} · {item.organization_role.replaceAll('_', ' ')}</div>
                ))}
              </div>
            </div>
          )}
          <form onSubmit={(e) => void recordWetInkSignature(e)} style={{ marginTop: '16px', padding: '14px', borderRadius: '8px', border: '1px solid var(--color-border)', background: 'var(--color-bg)', display: 'grid', gap: '10px' }}>
            <div>
              <strong style={{ fontSize: '13px' }}>Wet-Ink Signed PDF Execution</strong>
              <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'var(--color-text-muted)' }}>
                Upload a countersigned physical scan (.pdf) to lock signature evidence and transition approved contracts to ACTIVE.
              </p>
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
              <input type="file" accept=".pdf,application/pdf" onChange={e => setWetInkFile(e.target.files?.[0] || null)} />
              <input value={wetInkNotes} onChange={e => setWetInkNotes(e.target.value)} placeholder="Signatory / archive notes (optional)" style={{ ...input(), flex: '1 1 200px' }} />
              <button type="submit" disabled={recordingWetInk || !wetInkFile} style={btn('primary')}>
                {recordingWetInk ? 'Recording…' : 'Record Wet-Ink Signature & Execute'}
              </button>
            </div>
          </form>
        </Card>
      )}

      {activeTab === 'post-award' && (
        <Card>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginBottom: '12px' }}>
            <h3 style={{ fontSize: '15px', margin: 0 }}>{t('workspace.tabs.postAward')}</h3>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button type="button" onClick={() => navigate('/obligations')} style={btn('outline')}>Open Obligations</button>
              <button type="button" onClick={() => navigate('/guarantees')} style={btn('outline')}>Open Guarantees</button>
              <button type="button" onClick={() => navigate('/finances')} style={btn('outline')}>Open Finances</button>
              {detail.expiry_date && (
                <button type="button" onClick={() => void createRenewal()} style={btn('primary')}>Create renewal draft</button>
              )}
              {['EXECUTED', 'ACTIVE', 'AMENDED'].includes(detail.state) && (
                <button type="button" onClick={() => void createAmendment()} style={btn('outline')}>Create amendment</button>
              )}
            </div>
          </div>
          {obligations.length === 0 ? (
            <div style={{ color: 'var(--color-text-muted)', fontSize: '13px', padding: '16px 0' }}>
              No obligations have been recorded for this contract yet.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {obligations.map(item => (
                <div key={item.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', padding: '10px 12px', borderRadius: '8px', border: '1px solid var(--color-border)', background: 'var(--color-bg)' }}>
                  <span style={{ fontSize: '13px', color: 'var(--color-text-strong)' }}>{item.description}</span>
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center', whiteSpace: 'nowrap' }}>
                    <span style={{ fontSize: '11.5px', color: 'var(--color-text-muted)' }}>{formatLocaleDate(item.due_date, i18n.language, 'yyyy/MM/dd')}</span>
                    <StatusBadge tone={item.status === 'OVERDUE' ? 'danger' : item.status === 'COMPLETED' ? 'success' : 'neutral'}>{item.status}</StatusBadge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {activeTab === 'attachments' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <ContractDocumentsSection
            documents={documents}
            headers={headers}
            docType={docType}
            setDocType={setDocType}
            file={file}
            setFile={setFile}
            uploading={uploading}
            isSigned={signaturePackage?.status === 'SIGNED'}
            onUpload={uploadDoc}
          />
          <ContractAccessPanel contractId={contractId} />
        </div>
      )}
    </div>
  );
}

const btn = (kind: string, pad?: string): React.CSSProperties => {
  const base: React.CSSProperties = { border: 'none', padding: pad || '7px 12px', borderRadius: '8px', fontWeight: 600, fontSize: '12.5px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' };
  switch (kind) {
    case 'primary': return { ...base, background: 'var(--color-accent)', color: 'var(--color-accent-fg)' };
    case 'outline': return { ...base, background: 'var(--color-surface)', color: 'var(--color-text)', border: '1px solid var(--color-border-strong)' };
    case 'ghost': return { ...base, background: 'none', color: 'var(--color-text-muted)' };
    default: return { ...base, background: 'var(--color-surface)', color: 'var(--color-text)' };
  }
};
const input = (): React.CSSProperties => ({ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--color-border-strong)', fontSize: '13px' });
const label = (): React.CSSProperties => ({ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--color-text-muted)' });
const banner = (bg: string, color: string): React.CSSProperties => ({ background: bg, color, padding: '10px 14px', borderRadius: '8px', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '8px' });
const emptyBox = (): React.CSSProperties => ({ background: 'var(--color-surface)', padding: '40px', textAlign: 'center', borderRadius: '12px', border: '1px solid var(--color-border)', color: 'var(--color-text-muted)' });
const kv = (): React.CSSProperties => ({ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', padding: '9px 0', borderBottom: '1px solid var(--color-border)', fontSize: '13px' });
