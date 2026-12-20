import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, FileText, RefreshCw, Save, Trash2, Upload } from 'lucide-react';
import { api } from '../api';
import { useApp } from '../context/AppContext';
import { toast } from '../toast';
import { Card, PageHeader } from '../components/ui';
import { generateContractReference } from '../utils/contractRef';
import ContractStructureEditor from '../components/ContractStructureEditor';
import type { ContractNode } from '../components/ContractStructureEditor';

type EntryMode = 'template' | 'blank' | 'upload';

const DRAFT_KEY = 'eclms-new-contract-draft';
const DRAFT_HISTORY_KEY = 'eclms-new-contract-draft-history';

interface SavedDraft {
  mode: EntryMode;
  templateKey: string;
  fieldValues: Record<string, string>;
  title: string;
  referenceNumber: string;
  counterparty: string;
  department: string;
  effectiveDate: string;
  expiryDate: string;
  tags: string;
  structure: ContractNode[];
  savedAt: string;
}

function readDraft(): SavedDraft | null {
  try {
    const raw = window.localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedDraft>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      mode: parsed.mode === 'blank' || parsed.mode === 'upload' ? parsed.mode : 'template',
      templateKey: parsed.templateKey || '',
      fieldValues: parsed.fieldValues && typeof parsed.fieldValues === 'object' ? parsed.fieldValues : {},
      title: parsed.title || '',
      referenceNumber: parsed.referenceNumber || generateContractReference(),
      counterparty: parsed.counterparty || '',
      department: parsed.department || '',
      effectiveDate: parsed.effectiveDate || '',
      expiryDate: parsed.expiryDate || '',
      tags: parsed.tags || '',
      structure: Array.isArray(parsed.structure) ? parsed.structure : [],
      savedAt: parsed.savedAt || '',
    };
  } catch {
    return null;
  }
}

function archiveDraft(draft: SavedDraft): void {
  try {
    const existingRaw = window.localStorage.getItem(DRAFT_HISTORY_KEY);
    const existing = existingRaw ? (JSON.parse(existingRaw) as SavedDraft[]) : [];
    const next = [draft, ...(Array.isArray(existing) ? existing : [])].slice(0, 10);
    window.localStorage.setItem(DRAFT_HISTORY_KEY, JSON.stringify(next));
    window.localStorage.removeItem(DRAFT_KEY);
  } catch {
    // Ignore storage errors.
  }
}

export default function NewContractPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { headers, templates, refreshContracts } = useApp();

  const [savedDraftBanner, setSavedDraftBanner] = useState<SavedDraft | null>(() => readDraft());
  const [mode, setMode] = useState<EntryMode>('template');
  const [templateKey, setTemplateKey] = useState(templates[0]?.key || '');
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [title, setTitle] = useState('');
  const [referenceNumber, setReferenceNumber] = useState(() => generateContractReference());
  const [counterparty, setCounterparty] = useState('');
  const [department, setDepartment] = useState('');
  const [effectiveDate, setEffectiveDate] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [tags, setTags] = useState('');
  const [structure, setStructure] = useState<ContractNode[]>([]);
  const [libraryClauses, setLibraryClauses] = useState<Array<{ id: string; title: string; category: string; body: string; is_locked: boolean }>>([]);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!templateKey && templates.length > 0 && templates[0]) {
      setTemplateKey(templates[0].key);
    }
  }, [templateKey, templates]);

  useEffect(() => {
    if (mode !== 'blank' || libraryClauses.length > 0) return;
    void api<{ items: Array<{ id: string; title: string; category: string; body: string; is_locked: boolean }> }>('/api/v1/contracts/clauses', {}, headers)
      .then(res => setLibraryClauses(res.items || []))
      .catch(() => undefined);
  }, [mode, headers, libraryClauses.length]);

  const insertLibraryClause = (clause: { id: string; title: string; category: string; body: string; is_locked: boolean }) => {
    setStructure(prev => [
      ...prev,
      {
        id: `clause-${clause.id}-${Date.now()}`,
        title: clause.title,
        body: clause.body,
        notes: [],
        children: [],
        governance: {
          classifications: [clause.category],
          control_mode: clause.is_locked ? 'COMMENT_ONLY' : 'PROPOSE_CHANGE',
        },
      },
    ]);
  };

  const selectedTemplate = templates.find(item => item.key === templateKey) || templates[0] || null;

  const buildCurrentDraft = (): SavedDraft => ({
    mode,
    templateKey: selectedTemplate?.key || templateKey,
    fieldValues,
    title,
    referenceNumber,
    counterparty,
    department,
    effectiveDate,
    expiryDate,
    tags,
    structure,
    savedAt: new Date().toISOString(),
  });

  const persistDraft = (notify = false) => {
    const draft = buildCurrentDraft();
    try {
      window.localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
      setLastSavedAt(new Date(draft.savedAt).toLocaleTimeString());
      if (notify) toast.success(t('createContract.draftSaved'));
    } catch {
      // Ignore storage quota errors.
    }
  };

  useEffect(() => {
    if (!title && !counterparty && !structure.length && !Object.keys(fieldValues).length) return;
    const timer = window.setTimeout(() => {
      persistDraft(false);
    }, 1200);
    return () => window.clearTimeout(timer);
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, templateKey, fieldValues, title, referenceNumber, counterparty, department, effectiveDate, expiryDate, tags, structure]);

  const resumeDraft = () => {
    if (!savedDraftBanner) return;
    setMode(savedDraftBanner.mode);
    setTemplateKey(savedDraftBanner.templateKey);
    setFieldValues(savedDraftBanner.fieldValues);
    setTitle(savedDraftBanner.title);
    setReferenceNumber(savedDraftBanner.referenceNumber);
    setCounterparty(savedDraftBanner.counterparty);
    setDepartment(savedDraftBanner.department);
    setEffectiveDate(savedDraftBanner.effectiveDate);
    setExpiryDate(savedDraftBanner.expiryDate);
    setTags(savedDraftBanner.tags);
    setStructure(savedDraftBanner.structure);
    setSavedDraftBanner(null);
  };

  const discardDraft = () => {
    try { window.localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
    setSavedDraftBanner(null);
    setLastSavedAt('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!title.trim() || !counterparty.trim()) {
      setError(t('createContract.requiredFields'));
      return;
    }
    if (effectiveDate && expiryDate && expiryDate < effectiveDate) {
      setError(t('createContract.invalidDates'));
      return;
    }
    if (mode === 'upload' && !uploadFile) {
      setError(t('createContract.chooseFile'));
      return;
    }
    setSubmitting(true);
    try {
      const parsedTags = tags.split(',').map(item => item.trim()).filter(Boolean);
      const effectiveIso = effectiveDate ? `${effectiveDate}T00:00:00Z` : undefined;
      const expiryIso = expiryDate ? `${expiryDate}T00:00:00Z` : undefined;

      let created: { id: string };
      if (mode === 'template' && selectedTemplate) {
        const mergedFields: Record<string, string> = { ...fieldValues };
        if (department.trim() && !mergedFields.department) mergedFields.department = department.trim();
        if (effectiveDate && !mergedFields.effective_date) mergedFields.effective_date = effectiveDate;
        if (expiryDate && !mergedFields.expiry_date) mergedFields.expiry_date = expiryDate;
        created = await api<{ id: string }>('/api/v1/contracts/from-template', {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            template_key: selectedTemplate.key,
            title: title.trim(),
            reference_number: referenceNumber.trim(),
            counterparty: counterparty.trim(),
            field_values: mergedFields,
            tags: parsedTags,
            effective_date: effectiveIso,
            expiry_date: expiryIso,
          }),
        }, headers);
      } else {
        created = await api<{ id: string }>('/api/v1/contracts', {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: title.trim(),
            reference_number: referenceNumber.trim(),
            counterparty: counterparty.trim(),
            tags: parsedTags,
            effective_date: effectiveIso,
            expiry_date: expiryIso,
            structure: mode === 'blank' && structure.length ? structure : undefined,
          }),
        }, headers);
      }

      if (mode === 'upload' && uploadFile) {
        const fd = new FormData();
        fd.append('contract_id', created.id);
        fd.append('file', uploadFile);
        fd.append('doc_type', 'official_contract');
        await api('/api/v1/documents/upload', { method: 'POST', body: fd }, headers);
      }

      archiveDraft(buildCurrentDraft());
      await refreshContracts();
      toast.success(t('createContract.created'));
      navigate(`/contracts/${created.id}`);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t('createContract.failed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', maxWidth: '1040px', margin: '0 auto' }}>
      <PageHeader
        title={t('contracts.newContract')}
        subtitle={t('createContract.subtitle')}
        actions={
          <>
            {lastSavedAt && (
              <span style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>
                {t('createContract.autoSaved', { time: lastSavedAt })}
              </span>
            )}
            <button type="button" className="topbar-btn" onClick={() => persistDraft(true)}>
              <Save size={14} /> {t('createContract.saveDraft')}
            </button>
            <button type="button" className="topbar-btn" onClick={() => navigate('/contracts')}>
              <ArrowLeft size={14} /> {t('common.back')}
            </button>
          </>
        }
      />

      {savedDraftBanner && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
            padding: '12px 16px',
            borderRadius: 'var(--radius-md)',
            background: 'var(--color-accent-soft)',
            border: '1px solid var(--color-accent-border)',
            fontSize: '13px',
          }}
        >
          <span style={{ color: 'var(--color-text-strong)' }}>
            {t('createContract.resumeBanner', { title: savedDraftBanner.title || savedDraftBanner.referenceNumber })}
          </span>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="button" className="topbar-btn" onClick={resumeDraft} style={{ background: 'var(--color-accent)', borderColor: 'var(--color-accent)', color: '#fff' }}>
              {t('createContract.resumeDraft')}
            </button>
            <button type="button" className="topbar-btn" onClick={discardDraft}>
              <Trash2 size={14} /> {t('createContract.discardDraft')}
            </button>
          </div>
        </div>
      )}

      {error && (
        <div role="alert" style={{ padding: '10px 14px', borderRadius: 'var(--radius-md)', background: 'var(--color-danger-bg)', color: 'var(--color-danger-fg)', fontSize: '13px' }}>
          {error}
        </div>
      )}

      <Card>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' }}>
          {([
            ['template', t('createContract.modeTemplate'), FileText],
            ['blank', t('createContract.modeBlank'), Save],
            ['upload', t('createContract.modeUpload'), Upload],
          ] as const).map(([key, label, Icon]) => {
            const active = mode === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setMode(key)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '14px',
                  borderRadius: 'var(--radius-md)',
                  border: active ? '2px solid var(--color-accent)' : '1px solid var(--color-border)',
                  background: active ? 'var(--color-accent-soft)' : 'var(--color-bg)',
                  color: active ? 'var(--color-accent)' : 'var(--color-text)',
                  fontWeight: active ? 700 : 600,
                  cursor: 'pointer',
                  textAlign: 'start',
                }}
              >
                <Icon size={18} />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </Card>

      <form onSubmit={(e) => void handleSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <Card>
          <h3 style={{ fontSize: '15px', marginBottom: '14px' }}>{t('createContract.coreDetails')}</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '14px' }}>
            <label style={labelStyle}>
              {t('contracts.title')} *
              <input value={title} onChange={e => setTitle(e.target.value)} required style={inputStyle} />
            </label>
            <label style={labelStyle}>
              {t('contracts.referenceNumber')}
              <span style={{ display: 'flex', gap: '6px', marginTop: '4px' }}>
                <input value={referenceNumber} onChange={e => setReferenceNumber(e.target.value)} required style={{ ...inputStyle, marginTop: 0, flex: 1, fontFamily: 'var(--font-mono)' }} />
                <button type="button" className="topbar-btn topbar-btn--icon" onClick={() => setReferenceNumber(generateContractReference())} aria-label="Regenerate reference">
                  <RefreshCw size={14} />
                </button>
              </span>
            </label>
            <label style={labelStyle}>
              {t('contracts.counterparty')} *
              <input value={counterparty} onChange={e => setCounterparty(e.target.value)} required style={inputStyle} />
            </label>
            <label style={labelStyle}>
              {t('createContract.department')}
              <input value={department} onChange={e => setDepartment(e.target.value)} style={inputStyle} />
            </label>
            <label style={labelStyle}>
              {t('createContract.effectiveDate')}
              <input type="date" value={effectiveDate} onChange={e => setEffectiveDate(e.target.value)} style={inputStyle} />
            </label>
            <label style={labelStyle}>
              {t('createContract.expiryDate')}
              <input type="date" value={expiryDate} onChange={e => setExpiryDate(e.target.value)} style={inputStyle} />
            </label>
            <label style={{ ...labelStyle, gridColumn: '1 / -1' }}>
              {t('contracts.tags')}
              <input value={tags} onChange={e => setTags(e.target.value)} placeholder="service, 2026, priority" style={inputStyle} />
            </label>
          </div>
        </Card>

        {mode === 'template' && selectedTemplate && (
          <Card>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginBottom: '14px' }}>
              <h3 style={{ fontSize: '15px', margin: 0 }}>{t('createContract.templateSection')}</h3>
              <select value={selectedTemplate.key} onChange={e => { setTemplateKey(e.target.value); setFieldValues({}); }} style={{ ...inputStyle, width: 'auto', marginTop: 0 }}>
                {templates.map(item => <option key={item.key} value={item.key}>{item.name} · {item.contract_type}</option>)}
              </select>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '12px' }}>
              {(selectedTemplate.fields || []).map(field => (
                <label key={field.key} style={labelStyle}>
                  {field.label}{field.required ? ' *' : ''}
                  <input
                    type={field.field_type === 'date' ? 'date' : field.field_type === 'number' ? 'number' : 'text'}
                    required={Boolean(field.required)}
                    value={fieldValues[field.key] || ''}
                    onChange={e => setFieldValues(prev => ({ ...prev, [field.key]: e.target.value }))}
                    style={inputStyle}
                  />
                </label>
              ))}
            </div>
          </Card>
        )}

        {mode === 'blank' && (
          <Card>
            <h3 style={{ fontSize: '15px', marginBottom: '12px' }}>{t('createContract.structureSection')}</h3>
            {libraryClauses.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '12px' }}>
                {libraryClauses.map(c => (
                  <button
                    key={c.id}
                    type="button"
                    className="ui-btn ui-btn--ghost"
                    onClick={() => insertLibraryClause(c)}
                    title={c.is_locked ? 'Locked Legal clause (COMMENT_ONLY)' : c.category}
                  >
                    + {c.title}{c.is_locked ? ' 🔒' : ''}
                  </button>
                ))}
              </div>
            )}
            <ContractStructureEditor value={structure} onChange={setStructure} />
          </Card>
        )}

        {mode === 'upload' && (
          <Card>
            <h3 style={{ fontSize: '15px', marginBottom: '10px' }}>{t('createContract.uploadSection')}</h3>
            <input
              type="file"
              accept=".pdf,.doc,.docx"
              onChange={e => setUploadFile(e.target.files?.[0] || null)}
              required
            />
            {uploadFile && (
              <div style={{ marginTop: '8px', fontSize: '12.5px', color: 'var(--color-text-muted)' }}>
                {uploadFile.name} · {Math.round(uploadFile.size / 1024)} KB
              </div>
            )}
          </Card>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
          <button type="button" className="topbar-btn" onClick={() => navigate('/contracts')}>
            {t('common.cancel')}
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="topbar-btn"
            style={{ background: 'var(--color-accent)', borderColor: 'var(--color-accent)', color: '#fff', fontWeight: 600, paddingInline: '18px' }}
          >
            {submitting ? t('common.loading') : t('contracts.createContract')}
          </button>
        </div>
      </form>
    </div>
  );
}

const labelStyle: React.CSSProperties = { display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--color-text-muted)' };
const inputStyle: React.CSSProperties = { display: 'block', width: '100%', marginTop: '4px', padding: '8px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--color-border-strong)', fontSize: '13px' };
