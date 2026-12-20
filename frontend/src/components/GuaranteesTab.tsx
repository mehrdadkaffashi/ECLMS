import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Download, Plus, RefreshCw, ShieldCheck } from 'lucide-react';
import { api } from '../api';
import { exportCsv } from '../utils/csv';
import { formatLocaleDate } from '../utils/date';

interface Props {
  headers: Record<string, string>;
  contracts: { id: string; title: string }[];
}

interface Guarantee {
  id: string;
  contract_id: string;
  guarantee_type: string;
  direction: string;
  amount: number;
  currency: string;
  issuer: string;
  beneficiary: string;
  serial_number: string;
  valid_from: string;
  expires_on: string;
  state: string;
  warning?: string;
}

const CURRENCIES = ['IRR', 'IRT', 'USD', 'EUR', 'AED', 'GBP'];

export default function GuaranteesTab({ headers, contracts }: Props) {
  const { i18n } = useTranslation();
  const [items, setItems] = useState<Guarantee[]>([]);
  const [warnings, setWarnings] = useState<Guarantee[]>([]);
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [extendTarget, setExtendTarget] = useState<Guarantee | null>(null);
  const [extendDate, setExtendDate] = useState('');
  const [transitioning, setTransitioning] = useState(false);
  const [form, setForm] = useState({
    contract_id: '',
    guarantee_type: 'performance',
    direction: 'RECEIVED',
    amount: '',
    currency: 'IRR',
    issuer: '',
    beneficiary: '',
    serial_number: '',
    valid_from: '',
    expires_on: '',
  });

  const load = useCallback(async () => {
    setError('');
    try {
      const [allRes, warnRes] = await Promise.all([
        api<{ items: Guarantee[] }>('/api/v1/contracts/guarantees', {}, headers),
        api<{ items: Guarantee[] }>('/api/v1/contracts/guarantees/warnings?days=30', {}, headers),
      ]);
      setItems(allRes.items || []);
      setWarnings(warnRes.items || []);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Unable to load guarantees');
    }
  }, [headers]);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMsg('');
    try {
      await api<unknown>(
        `/api/v1/contracts/${form.contract_id}/guarantees`,
        {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...form, amount: Number(form.amount) }),
        },
        headers,
      );
      setMsg('Guarantee registered');
      setOpen(false);
      await load();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Unable to create guarantee');
    }
  };

  const title = (id: string) => contracts.find(c => c.id === id)?.title || id.slice(0, 8);

  const transitionGuarantee = async (guaranteeId: string, newState: 'EXTENDED' | 'RELEASED' | 'CLAIMED', newExpiresOn?: string) => {
    setError('');
    setMsg('');
    setTransitioning(true);
    try {
      await api<unknown>(
        `/api/v1/contracts/guarantees/${guaranteeId}/transition`,
        {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ new_state: newState, new_expires_on: newExpiresOn || null }),
        },
        headers,
      );
      setMsg(`Guarantee marked ${newState}`);
      setExtendTarget(null);
      await load();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Unable to update guarantee');
    } finally {
      setTransitioning(false);
    }
  };

  const currencyTotals = useMemo(() => {
    const totals = new Map<string, number>();
    for (const item of items) {
      if (item.state === 'RELEASED' || item.state === 'EXPIRED') continue;
      const code = (item.currency || 'IRR').toUpperCase();
      totals.set(code, (totals.get(code) || 0) + (Number(item.amount) || 0));
    }
    return [...totals.entries()];
  }, [items]);

  const handleExportCsv = () => {
    exportCsv(
      'guarantees.csv',
      ['Contract', 'Serial Number', 'Type', 'Direction', 'Amount', 'Currency', 'Issuer', 'Beneficiary', 'Valid From', 'Expires On', 'Status'],
      items.map(g => [
        title(g.contract_id),
        g.serial_number,
        g.guarantee_type,
        g.direction,
        g.amount,
        g.currency,
        g.issuer,
        g.beneficiary,
        g.valid_from,
        g.expires_on,
        g.warning || g.state,
      ]),
    );
  };

  const field = (key: keyof typeof form, labelText: string, type = 'text') => (
    <label style={lab}>
      {labelText}
      <input
        type={type}
        value={form[key]}
        onChange={e => setForm({ ...form, [key]: e.target.value })}
        required
        style={fieldInput}
      />
    </label>
  );

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px', gap: '12px', flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ fontSize: '18px', margin: 0 }}>Guarantee Register</h2>
          <p style={{ color: 'var(--color-text-secondary)', fontSize: '13px', margin: '4px 0 0' }}>
            Monitor received guarantees and issued-guarantee release dates.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button type="button" onClick={handleExportCsv} style={btn}><Download size={14} /> Export CSV</button>
          <button type="button" onClick={() => void load()} style={btn}><RefreshCw size={14} /> Refresh</button>
          <button type="button" onClick={() => setOpen(!open)} style={{ ...btn, background: 'var(--color-accent)', color: '#fff', borderColor: 'var(--color-accent)' }}>
            <Plus size={14} /> Register guarantee
          </button>
        </div>
      </div>

      {currencyTotals.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '14px' }}>
          {currencyTotals.map(([code, total]) => (
            <span key={code} style={{ background: 'var(--color-accent-soft)', color: 'var(--color-accent)', padding: '5px 11px', borderRadius: '999px', fontSize: '12px', fontWeight: 700 }}>
              {code}: {total.toLocaleString()}
            </span>
          ))}
        </div>
      )}

      {error && <div role="alert" style={banner('var(--color-danger-bg)', 'var(--color-danger-fg)')}>{error}</div>}
      {msg && <output style={banner('var(--color-success-bg)', 'var(--color-success-fg)')}>{msg}</output>}
      {warnings.length > 0 && (
        <div style={banner('#fef3c7', '#92400e')}>
          <AlertTriangle size={17} />
          <div>
            <strong>{warnings.length} guarantee warning(s)</strong>
            <div style={{ fontSize: '12px' }}>
              {warnings.map(w => `${title(w.contract_id)}: ${w.warning} (${formatLocaleDate(w.expires_on, i18n.language)})`).join(' · ')}
            </div>
          </div>
        </div>
      )}

      {open && (
        <form onSubmit={create} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px', background: 'var(--color-surface)', border: '1px solid var(--color-border)', padding: '16px', borderRadius: '10px', marginBottom: '20px' }}>
          {field('serial_number', 'Serial number')}
          {field('issuer', 'Issuer')}
          {field('beneficiary', 'Beneficiary')}
          {field('amount', 'Amount', 'number')}
          <label style={lab}>
            Currency
            <select value={form.currency} onChange={e => setForm({ ...form, currency: e.target.value })} style={select}>
              {CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          {field('valid_from', 'Valid from', 'date')}
          {field('expires_on', 'Expires on', 'date')}
          <label style={lab}>
            Contract
            <select value={form.contract_id} onChange={e => setForm({ ...form, contract_id: e.target.value })} required style={select}>
              <option value="">Select contract</option>
              {contracts.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
          </label>
          <label style={lab}>
            Type
            <select value={form.guarantee_type} onChange={e => setForm({ ...form, guarantee_type: e.target.value })} style={select}>
              <option>bid-bond</option>
              <option>advance-payment</option>
              <option>performance</option>
              <option>insurance</option>
            </select>
          </label>
          <label style={lab}>
            Direction
            <select value={form.direction} onChange={e => setForm({ ...form, direction: e.target.value })} style={select}>
              <option>RECEIVED</option>
              <option>ISSUED</option>
            </select>
          </label>
          <div style={{ display: 'flex', alignItems: 'end' }}>
            <button type="submit" style={{ ...btn, width: '100%', justifyContent: 'center', background: 'var(--color-accent)', color: '#fff', borderColor: 'var(--color-accent)' }}>
              Save guarantee
            </button>
          </div>
        </form>
      )}

      <div style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: '10px', overflow: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
          <thead>
            <tr>
              {['Contract', 'Type', 'Direction', 'Amount', 'Issuer', 'Expires', 'Status', 'Actions'].map(h => (
                <th key={h} style={th}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map(item => (
              <tr key={item.id}>
                <td style={td}>
                  <a href={`#/contracts/${item.contract_id}/post-award`} style={{ color: 'var(--color-accent)', textDecoration: 'none', fontWeight: 600 }}>
                    {title(item.contract_id)}
                  </a>
                </td>
                <td style={td}>{item.guarantee_type}</td>
                <td style={td}>{item.direction}</td>
                <td style={td}>{item.amount.toLocaleString()} {item.currency}</td>
                <td style={td}>{item.issuer}</td>
                <td style={td}>{formatLocaleDate(item.expires_on, i18n.language)}</td>
                <td style={td}>
                  <span style={{ color: item.warning ? '#b45309' : '#166534', fontWeight: 700 }}>
                    {item.warning || item.state}
                  </span>
                </td>
                <td style={td}>
                  {(item.state === 'ACTIVE' || item.state === 'EXTENDED') ? (
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      <button type="button" disabled={transitioning} onClick={() => { setExtendTarget(item); setExtendDate(item.expires_on); }} style={btn}>Extend</button>
                      <button type="button" disabled={transitioning} onClick={() => void transitionGuarantee(item.id, 'RELEASED')} style={btn}>Release</button>
                      <button type="button" disabled={transitioning} onClick={() => void transitionGuarantee(item.id, 'CLAIMED')} style={{ ...btn, color: 'var(--color-danger)' }}>Claim</button>
                    </div>
                  ) : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {items.length === 0 && (
          <div style={{ padding: '30px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
            No guarantees registered.
          </div>
        )}
      </div>
      <div style={{ marginTop: '18px', color: 'var(--color-text-secondary)', fontSize: '12px' }}>
        <ShieldCheck size={14} style={{ verticalAlign: 'middle' }} /> Warning data is refreshed whenever this dashboard opens or refreshes.
      </div>
      {extendTarget && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, zIndex: 60 }}>
          <dialog open aria-label="Extend guarantee" style={{ position: 'static', margin: 0, width: 'min(380px, 100%)', borderRadius: 12, border: '1px solid var(--color-border)', background: 'var(--color-surface)', color: 'var(--color-text)', padding: 20, display: 'grid', gap: 12 }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>Extend Guarantee ({extendTarget.serial_number})</h3>
            <label style={lab}>
              New expiry date
              <input type="date" value={extendDate} min={extendTarget.expires_on} onChange={e => setExtendDate(e.target.value)} style={fieldInput} />
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" style={btn} onClick={() => setExtendTarget(null)}>Cancel</button>
              <button type="button" disabled={!extendDate || transitioning} style={{ ...btn, background: 'var(--color-accent)', color: '#fff', borderColor: 'var(--color-accent)' }} onClick={() => void transitionGuarantee(extendTarget.id, 'EXTENDED', extendDate)}>Confirm Extension</button>
            </div>
          </dialog>
        </div>
      )}
    </div>
  );
}

const btn: React.CSSProperties = {
  display: 'inline-flex',
  gap: '6px',
  alignItems: 'center',
  border: '1px solid var(--color-border)',
  background: 'var(--color-surface)',
  color: 'var(--color-text)',
  borderRadius: '6px',
  padding: '7px 11px',
  cursor: 'pointer',
  fontWeight: 600,
};
const lab: React.CSSProperties = { fontSize: '12px', fontWeight: 600, color: 'var(--color-text-secondary)' };
const fieldInput: React.CSSProperties = {
  display: 'block',
  width: '100%',
  boxSizing: 'border-box',
  marginTop: '4px',
  padding: '8px',
  border: '1px solid var(--color-border)',
  borderRadius: '6px',
  background: 'var(--color-surface)',
  color: 'var(--color-text)',
};
const select: React.CSSProperties = {
  display: 'block',
  width: '100%',
  marginTop: '4px',
  padding: '8px',
  border: '1px solid var(--color-border)',
  borderRadius: '6px',
  background: 'var(--color-surface)',
  color: 'var(--color-text)',
};
const th: React.CSSProperties = {
  textAlign: 'start',
  padding: '11px',
  borderBottom: '1px solid var(--color-border)',
  color: 'var(--color-text-secondary)',
};
const td: React.CSSProperties = {
  padding: '11px',
  borderBottom: '1px solid var(--color-border)',
};
const banner = (background: string, color: string): React.CSSProperties => ({
  display: 'flex',
  gap: '8px',
  alignItems: 'center',
  padding: '10px',
  marginBottom: '14px',
  borderRadius: '7px',
  background,
  color,
});
