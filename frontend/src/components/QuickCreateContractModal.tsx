import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RefreshCw, X } from 'lucide-react';
import { api } from '../api';
import { toast } from '../toast';
import { generateContractReference } from '../utils/contractRef';

interface Props {
  open: boolean;
  headers: Record<string, string>;
  onClose: () => void;
  onCreated: (contractId: string) => void;
}

export default function QuickCreateContractModal({ open, headers, onClose, onCreated }: Props) {
  const { t } = useTranslation();
  const [title, setTitle] = useState('');
  const [referenceNumber, setReferenceNumber] = useState(() => generateContractReference());
  const [counterparty, setCounterparty] = useState('');
  const [effectiveDate, setEffectiveDate] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [tags, setTags] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setReferenceNumber(generateContractReference());
    setError('');
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, open]);

  if (!open) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (effectiveDate && expiryDate && expiryDate < effectiveDate) {
      setError(t('createContract.invalidDates'));
      return;
    }
    setSubmitting(true);
    try {
      const created = await api<{ id: string }>('/api/v1/contracts', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          reference_number: referenceNumber.trim(),
          counterparty: counterparty.trim(),
          effective_date: effectiveDate ? `${effectiveDate}T00:00:00Z` : undefined,
          expiry_date: expiryDate ? `${expiryDate}T00:00:00Z` : undefined,
          tags: tags.split(',').map(item => item.trim()).filter(Boolean),
        }),
      }, headers);
      setTitle('');
      setCounterparty('');
      setEffectiveDate('');
      setExpiryDate('');
      setTags('');
      toast.success(t('createContract.created'));
      onCreated(created.id);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('createContract.failed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="ui-dialog-backdrop"
      role="presentation"
      onClick={event => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <dialog open className="ui-dialog" style={{ maxWidth: '520px' }} aria-labelledby="quick-create-title">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 id="quick-create-title">{t('createContract.quickCreate')}</h3>
          <button type="button" className="topbar-btn topbar-btn--icon" onClick={onClose} aria-label={t('common.close')}>
            <X size={15} />
          </button>
        </div>
        {error && (
          <div role="alert" style={{ padding: '8px 12px', borderRadius: 'var(--radius-sm)', background: 'var(--color-danger-bg)', color: 'var(--color-danger-fg)', fontSize: '12.5px' }}>
            {error}
          </div>
        )}
        <form onSubmit={e => void submit(e)} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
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
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <label style={labelStyle}>
              {t('createContract.effectiveDate')}
              <input type="date" value={effectiveDate} onChange={e => setEffectiveDate(e.target.value)} style={inputStyle} />
            </label>
            <label style={labelStyle}>
              {t('createContract.expiryDate')}
              <input type="date" value={expiryDate} onChange={e => setExpiryDate(e.target.value)} style={inputStyle} />
            </label>
          </div>
          <label style={labelStyle}>
            {t('contracts.tags')}
            <input value={tags} onChange={e => setTags(e.target.value)} placeholder="service, 2026" style={inputStyle} />
          </label>
          <div className="ui-dialog__actions">
            <button type="button" className="topbar-btn" onClick={onClose}>{t('common.cancel')}</button>
            <button type="submit" disabled={submitting} className="topbar-btn" style={{ background: 'var(--color-accent)', borderColor: 'var(--color-accent)', color: '#fff', fontWeight: 600 }}>
              {submitting ? t('common.loading') : t('contracts.createContract')}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}

const labelStyle: React.CSSProperties = { display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--color-text-muted)' };
const inputStyle: React.CSSProperties = { display: 'block', width: '100%', marginTop: '4px', padding: '8px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--color-border-strong)', fontSize: '13px' };
