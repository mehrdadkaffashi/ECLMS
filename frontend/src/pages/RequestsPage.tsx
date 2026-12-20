import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { Download, ExternalLink, FilePlus2, FileText, RefreshCw } from 'lucide-react';
import { api, raw } from '../api';
import { Card, EmptyState, PageHeader, StatusBadge } from '../components/ui';
import type { BadgeTone } from '../components/ui';
import { useApp } from '../context/AppContext';
import { toast } from '../toast';
import type { ContractRequest } from '../types/api';
import { formatLocaleDate } from '../utils/date';

type FilterTab = 'ALL' | 'MINE' | 'SUBMITTED' | 'IN_TRIAGE' | 'CONVERTED' | 'CLOSED';

const CURRENCIES = ['IRR', 'IRT', 'USD', 'EUR', 'AED', 'GBP'];
const URGENCIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'];
const CONTRACT_TYPES = ['GENERAL', 'SERVICE', 'PROCUREMENT', 'NDA', 'LEASE', 'CONSTRUCTION', 'SOFTWARE'];

function statusTone(status: string): BadgeTone {
  switch (status) {
    case 'CONVERTED':
      return 'success';
    case 'IN_TRIAGE':
      return 'info';
    case 'RETURNED':
      return 'warning';
    case 'REJECTED':
      return 'danger';
    default:
      return 'accent';
  }
}

function urgencyTone(urgency: string): BadgeTone {
  switch (urgency) {
    case 'URGENT':
      return 'danger';
    case 'HIGH':
      return 'warning';
    case 'LOW':
      return 'neutral';
    default:
      return 'info';
  }
}

export default function RequestsPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { headers, can, refreshContracts } = useApp();

  const [items, setItems] = useState<ContractRequest[]>([]);
  const [canTriage, setCanTriage] = useState<boolean>(can('contract_request.triage') || can('user.manage'));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<FilterTab>('ALL');

  const [createOpen, setCreateOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [title, setTitle] = useState('');
  const [counterparty, setCounterparty] = useState('');
  const [department, setDepartment] = useState('');
  const [contractType, setContractType] = useState('GENERAL');
  const [estimatedValue, setEstimatedValue] = useState('');
  const [currency, setCurrency] = useState('IRR');
  const [effectiveDate, setEffectiveDate] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [urgency, setUrgency] = useState('NORMAL');
  const [justification, setJustification] = useState('');
  const [file, setFile] = useState<File | null>(null);

  const [activeRequest, setActiveRequest] = useState<ContractRequest | null>(null);
  const [triageNotes, setTriageNotes] = useState('');
  const [refOverride, setRefOverride] = useState('');
  const [triaging, setTriaging] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = tab === 'MINE' ? '?mine=true' : '';
      const data = await api<{ items: ContractRequest[]; total: number; can_triage: boolean }>(
        `/api/v1/contracts/requests${qs}`,
        {},
        headers,
      );
      setItems(data.items || []);
      setCanTriage(Boolean(data.can_triage));
    } catch (e) {
      setError(e instanceof Error ? e.message : t('common.error'));
    } finally {
      setLoading(false);
    }
  }, [headers, tab, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    if (tab === 'ALL' || tab === 'MINE') return items;
    if (tab === 'CLOSED') return items.filter(item => item.status === 'RETURNED' || item.status === 'REJECTED');
    return items.filter(item => item.status === tab);
  }, [items, tab]);

  const resetForm = () => {
    setTitle('');
    setCounterparty('');
    setDepartment('');
    setContractType('GENERAL');
    setEstimatedValue('');
    setCurrency('IRR');
    setEffectiveDate('');
    setExpiryDate('');
    setUrgency('NORMAL');
    setJustification('');
    setFile(null);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    try {
      const form = new FormData();
      form.append('title', title.trim());
      form.append('counterparty', counterparty.trim());
      form.append('department', department.trim());
      form.append('contract_type', contractType);
      form.append('estimated_value', estimatedValue.trim());
      form.append('currency', currency);
      form.append('desired_effective_date', effectiveDate);
      form.append('desired_expiry_date', expiryDate);
      form.append('urgency', urgency);
      form.append('justification', justification.trim());
      if (file) form.append('file', file);
      const created = await api<ContractRequest>('/api/v1/contracts/requests', { method: 'POST', body: form }, headers);
      toast.success(t('requests.submittedSuccess', { number: created.request_number }));
      resetForm();
      setCreateOpen(false);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('common.error'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownload = async (item: ContractRequest) => {
    try {
      const res = await raw(`/api/v1/contracts/requests/${item.id}/attachment`, {}, headers);
      if (!res.ok) throw new Error(t('common.error'));
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = item.attachment_name || `${item.request_number}.docx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('common.error'));
    }
  };

  const openTriage = (item: ContractRequest) => {
    setActiveRequest(item);
    setTriageNotes(item.triage_notes || '');
    setRefOverride('');
  };

  const handleTriage = async (status: 'IN_TRIAGE' | 'RETURNED' | 'REJECTED') => {
    if (!activeRequest) return;
    setTriaging(true);
    try {
      const updated = await api<ContractRequest>(
        `/api/v1/contracts/requests/${activeRequest.id}/triage`,
        {
          method: 'POST',
          body: JSON.stringify({ status, triage_notes: triageNotes }),
        },
        headers,
      );
      toast.success(t('requests.triageUpdated', { number: updated.request_number }));
      setActiveRequest(null);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('common.error'));
    } finally {
      setTriaging(false);
    }
  };

  const handleConvert = async () => {
    if (!activeRequest) return;
    setTriaging(true);
    try {
      const res = await api<{ request: ContractRequest; contract: { id: string; reference_number: string } }>(
        `/api/v1/contracts/requests/${activeRequest.id}/convert`,
        {
          method: 'POST',
          body: JSON.stringify({
            reference_number: refOverride.trim() || null,
            triage_notes: triageNotes.trim() || null,
          }),
        },
        headers,
      );
      toast.success(
        t('requests.convertedSuccess', {
          reference: res.contract.reference_number,
          number: res.request.request_number,
        }),
      );
      setActiveRequest(null);
      await Promise.all([load(), can('contract.read') ? refreshContracts() : Promise.resolve()]);
      if (can('contract.read')) navigate(`/contracts/${res.contract.id}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('common.error'));
    } finally {
      setTriaging(false);
    }
  };

  const tabs: Array<{ key: FilterTab; label: string }> = [
    { key: 'ALL', label: t('requests.tabAll') },
    ...(canTriage ? [{ key: 'MINE' as FilterTab, label: t('requests.tabMine') }] : []),
    { key: 'SUBMITTED', label: t('requests.tabSubmitted') },
    { key: 'IN_TRIAGE', label: t('requests.tabInTriage') },
    { key: 'CONVERTED', label: t('requests.tabConverted') },
    { key: 'CLOSED', label: t('requests.tabClosed') },
  ];

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <PageHeader
        title={t('requests.title')}
        subtitle={t('requests.subtitle')}
        actions={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" onClick={() => void load()} className="ui-btn ui-btn--ghost">
              <RefreshCw size={15} />
              <span>{t('common.refresh')}</span>
            </button>
            {can('contract_request.create') && (
              <button type="button" onClick={() => setCreateOpen(true)} className="ui-btn ui-btn--primary">
                <FilePlus2 size={15} />
                <span>{t('requests.newRequest')}</span>
              </button>
            )}
          </div>
        }
      />

      <div role="tablist" aria-label={t('requests.title')} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {tabs.map(item => {
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.key)}
              style={{
                padding: '6px 12px',
                borderRadius: 999,
                border: `1px solid ${active ? 'var(--color-accent)' : 'var(--color-border)'}`,
                background: active ? 'var(--color-accent-soft)' : 'var(--color-surface)',
                color: active ? 'var(--color-accent)' : 'var(--color-text-secondary)',
                fontWeight: active ? 600 : 500,
                cursor: 'pointer',
              }}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {error && (
        <Card>
          <div style={{ color: 'var(--color-danger)', fontWeight: 500 }}>{error}</div>
        </Card>
      )}

      <Card>
        {loading ? (
          <div style={{ padding: 24, textAlign: 'center', color: 'var(--color-text-muted)' }}>
            {t('common.loading')}
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<FileText size={28} />}
            title={t('requests.emptyTitle')}
            description={t('requests.emptyDescription')}
            action={
              can('contract_request.create') ? (
                <button type="button" className="ui-btn ui-btn--primary" onClick={() => setCreateOpen(true)}>
                  {t('requests.newRequest')}
                </button>
              ) : undefined
            }
          />
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--color-border)', textAlign: 'start', color: 'var(--color-text-secondary)' }}>
                  <th style={{ padding: '10px 12px' }}>{t('requests.requestNumber')}</th>
                  <th style={{ padding: '10px 12px' }}>{t('requests.titleField')}</th>
                  <th style={{ padding: '10px 12px' }}>{t('requests.counterparty')}</th>
                  <th style={{ padding: '10px 12px' }}>{t('requests.estimatedValue')}</th>
                  <th style={{ padding: '10px 12px' }}>{t('requests.urgency')}</th>
                  <th style={{ padding: '10px 12px' }}>{t('common.status')}</th>
                  <th style={{ padding: '10px 12px' }}>{t('common.created')}</th>
                  <th style={{ padding: '10px 12px' }}>{t('common.action')}</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(item => (
                  <tr key={item.id} style={{ borderBottom: '1px solid var(--color-border)' }}>
                    <td style={{ padding: '10px 12px', fontFamily: 'monospace', whiteSpace: 'nowrap' }}>
                      {item.request_number}
                    </td>
                    <td style={{ padding: '10px 12px', fontWeight: 500 }}>
                      <div>{item.title}</div>
                      {item.department && (
                        <small style={{ color: 'var(--color-text-muted)' }}>{item.department}</small>
                      )}
                    </td>
                    <td style={{ padding: '10px 12px' }}>{item.counterparty}</td>
                    <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>
                      {item.estimated_value !== null
                        ? `${item.estimated_value.toLocaleString()} ${item.currency}`
                        : '—'}
                    </td>
                    <td style={{ padding: '10px 12px' }}>
                      <StatusBadge tone={urgencyTone(item.urgency)}>
                        {t(`requests.urgencies.${item.urgency}`, { defaultValue: item.urgency })}
                      </StatusBadge>
                    </td>
                    <td style={{ padding: '10px 12px' }}>
                      <StatusBadge tone={statusTone(item.status)}>
                        {t(`requests.statuses.${item.status}`, { defaultValue: item.status })}
                      </StatusBadge>
                    </td>
                    <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>
                      {formatLocaleDate(item.created_at, i18n.language)}
                    </td>
                    <td style={{ padding: '10px 12px' }}>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {item.has_attachment && (
                          <button
                            type="button"
                            className="ui-btn ui-btn--ghost"
                            onClick={() => void handleDownload(item)}
                            title={item.attachment_name || t('requests.downloadAttachment')}
                          >
                            <Download size={14} />
                            <span>{t('requests.downloadAttachment')}</span>
                          </button>
                        )}
                        {item.linked_contract_id && can('contract.read') && (
                          <button
                            type="button"
                            className="ui-btn ui-btn--ghost"
                            onClick={() => navigate(`/contracts/${item.linked_contract_id}`)}
                          >
                            <ExternalLink size={14} />
                            <span>{t('requests.openContract')}</span>
                          </button>
                        )}
                        {canTriage && item.status !== 'CONVERTED' && (
                          <button
                            type="button"
                            className="ui-btn ui-btn--primary"
                            onClick={() => openTriage(item)}
                          >
                            {t('requests.triage')}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {createOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.45)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
            zIndex: 60,
          }}
        >
          <dialog
            open
            aria-label={t('requests.newRequest')}
            style={{
              position: 'static',
              margin: 0,
              width: 'min(640px, 100%)',
              maxHeight: '90vh',
              overflowY: 'auto',
              borderRadius: 12,
              border: '1px solid var(--color-border)',
              background: 'var(--color-surface)',
              color: 'var(--color-text)',
              padding: 20,
            }}
          >
            <h2 style={{ margin: '0 0 14px', fontSize: 18 }}>{t('requests.newRequest')}</h2>
            <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 12 }}>
              <label style={{ display: 'grid', gap: 4 }}>
                <span>{t('requests.titleField')} *</span>
                <input required value={title} onChange={e => setTitle(e.target.value)} />
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
                <label style={{ display: 'grid', gap: 4 }}>
                  <span>{t('requests.counterparty')} *</span>
                  <input required value={counterparty} onChange={e => setCounterparty(e.target.value)} />
                </label>
                <label style={{ display: 'grid', gap: 4 }}>
                  <span>{t('requests.department')}</span>
                  <input value={department} onChange={e => setDepartment(e.target.value)} />
                </label>
                <label style={{ display: 'grid', gap: 4 }}>
                  <span>{t('requests.contractType')}</span>
                  <select value={contractType} onChange={e => setContractType(e.target.value)}>
                    {CONTRACT_TYPES.map(ct => <option key={ct} value={ct}>{ct}</option>)}
                  </select>
                </label>
                <label style={{ display: 'grid', gap: 4 }}>
                  <span>{t('requests.urgency')}</span>
                  <select value={urgency} onChange={e => setUrgency(e.target.value)}>
                    {URGENCIES.map(u => (
                      <option key={u} value={u}>{t(`requests.urgencies.${u}`)}</option>
                    ))}
                  </select>
                </label>
                <label style={{ display: 'grid', gap: 4 }}>
                  <span>{t('requests.estimatedValue')}</span>
                  <input type="number" min="0" step="0.01" value={estimatedValue} onChange={e => setEstimatedValue(e.target.value)} />
                </label>
                <label style={{ display: 'grid', gap: 4 }}>
                  <span>{t('requests.currency')}</span>
                  <select value={currency} onChange={e => setCurrency(e.target.value)}>
                    {CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </label>
                <label style={{ display: 'grid', gap: 4 }}>
                  <span>{t('requests.effectiveDate')}</span>
                  <input type="date" value={effectiveDate} onChange={e => setEffectiveDate(e.target.value)} />
                </label>
                <label style={{ display: 'grid', gap: 4 }}>
                  <span>{t('requests.expiryDate')}</span>
                  <input type="date" value={expiryDate} onChange={e => setExpiryDate(e.target.value)} />
                </label>
              </div>
              <label style={{ display: 'grid', gap: 4 }}>
                <span>{t('requests.justification')}</span>
                <textarea rows={3} value={justification} onChange={e => setJustification(e.target.value)} />
              </label>
              <label style={{ display: 'grid', gap: 4 }}>
                <span>{t('requests.attachment')}</span>
                <input
                  type="file"
                  accept=".docx,.pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/pdf"
                  onChange={e => setFile(e.target.files?.[0] || null)}
                />
                <small style={{ color: 'var(--color-text-muted)' }}>{t('requests.attachmentHint')}</small>
              </label>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
                <button type="button" className="ui-btn ui-btn--ghost" onClick={() => setCreateOpen(false)}>
                  {t('common.cancel')}
                </button>
                <button type="submit" className="ui-btn ui-btn--primary" disabled={submitting}>
                  {submitting ? t('requests.submitting') : t('requests.submit')}
                </button>
              </div>
            </form>
          </dialog>
        </div>
      )}

      {activeRequest && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.45)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
            zIndex: 60,
          }}
        >
          <dialog
            open
            aria-label={t('requests.triageTitle', { number: activeRequest.request_number })}
            style={{
              position: 'static',
              margin: 0,
              width: 'min(540px, 100%)',
              borderRadius: 12,
              border: '1px solid var(--color-border)',
              background: 'var(--color-surface)',
              color: 'var(--color-text)',
              padding: 20,
              display: 'grid',
              gap: 12,
            }}
          >
            <h2 style={{ margin: 0, fontSize: 18 }}>
              {t('requests.triageTitle', { number: activeRequest.request_number })}
            </h2>
            <div style={{ fontSize: 14, color: 'var(--color-text-secondary)' }}>
              <strong>{activeRequest.title}</strong> · {activeRequest.counterparty}
            </div>
            {activeRequest.justification && (
              <p style={{ margin: 0, fontSize: 13, color: 'var(--color-text-secondary)' }}>
                {activeRequest.justification}
              </p>
            )}
            <label style={{ display: 'grid', gap: 4 }}>
              <span>{t('requests.triageNotes')}</span>
              <textarea rows={3} value={triageNotes} onChange={e => setTriageNotes(e.target.value)} />
            </label>
            <label style={{ display: 'grid', gap: 4 }}>
              <span>{t('requests.referenceOverride')}</span>
              <input
                value={refOverride}
                onChange={e => setRefOverride(e.target.value)}
                placeholder={`CNT-${new Date().getFullYear()}-${activeRequest.request_number.split('-').pop()}`}
              />
            </label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between', marginTop: 6 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                <button type="button" className="ui-btn ui-btn--ghost" disabled={triaging} onClick={() => void handleTriage('IN_TRIAGE')}>
                  {t('requests.markInTriage')}
                </button>
                <button type="button" className="ui-btn ui-btn--ghost" disabled={triaging} onClick={() => void handleTriage('RETURNED')}>
                  {t('requests.returnRequest')}
                </button>
                <button type="button" className="ui-btn ui-btn--ghost" disabled={triaging} onClick={() => void handleTriage('REJECTED')}>
                  {t('requests.rejectRequest')}
                </button>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="ui-btn ui-btn--ghost" onClick={() => setActiveRequest(null)}>
                  {t('common.close')}
                </button>
                {can('contract.create') && activeRequest.status !== 'REJECTED' && (
                  <button type="button" className="ui-btn ui-btn--primary" disabled={triaging} onClick={() => void handleConvert()}>
                    {triaging ? t('requests.startingContract') : t('requests.startContract')}
                  </button>
                )}
              </div>
            </div>
          </dialog>
        </div>
      )}
    </div>
  );
}
