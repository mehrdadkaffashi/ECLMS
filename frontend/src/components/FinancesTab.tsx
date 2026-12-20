import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, RefreshCw, X, CheckCircle2, AlertCircle, Download, Search } from 'lucide-react';
import { api } from '../api';
import { exportCsv } from '../utils/csv';
import { formatLocaleDate } from '../utils/date';

interface Props {
  headers: Record<string, string>;
  contracts?: { id: string; title: string }[];
}

interface Commitment {
  id: string;
  contract_id: string;
  description: string;
  amount: number;
  currency: string;
  status: string;
  created_at?: string;
}

interface Payment {
  id: string;
  commitment_id: string;
  amount: number;
  due_date: string;
  status: string;
  paid_at?: string;
  created_at?: string;
}

const st = (s: string) => {
  switch (s) {
    case 'PAID': return { bg: '#dcfce7', color: '#166534' };
    case 'SCHEDULED': return { bg: '#dbeafe', color: '#1e40af' };
    case 'OVERDUE': return { bg: '#fee2e2', color: '#991b1b' };
    case 'CANCELLED': return { bg: '#f1f5f9', color: '#475569' };
    case 'OPEN': return { bg: '#dbeafe', color: '#1e40af' };
    default: return { bg: '#f1f5f9', color: '#475569' };
  }
};

export default function FinancesTab({ headers, contracts = [] }: Props) {
  const { i18n } = useTranslation();
  const [commitments, setCommitments] = useState<Commitment[]>([]);
  const [payments, setPayments] = useState<Record<string, Payment[]>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('IRR');
  const [contractId, setContractId] = useState('');

  const [pAmount, setPAmount] = useState('');
  const [pDueDate, setPDueDate] = useState('');
  const [pTarget, setPTarget] = useState<string | null>(null);
  const [filterText, setFilterText] = useState('');



  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      const data = await api<{ items: Commitment[] }>('/api/v1/finances/commitments', {}, headers);
      setCommitments(data.items || []);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to load commitments');
    } finally {
      setLoading(false);
    }
  }, [headers]);

  useEffect(() => { void load(); }, [load]);

  const loadPayments = async (cid: string) => {
    try {
      const d = await api<{ items: Payment[] }>(`/api/v1/finances/commitments/${cid}/payments`, {}, headers);
      setPayments(prev => ({ ...prev, [cid]: d.items || [] }));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to load payments');
    }
  };

  const toggle = (cid: string) => {
    const next = !expanded[cid];
    setExpanded(prev => ({ ...prev, [cid]: next }));
    if (next) loadPayments(cid);
  };

  const createCommitment = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setMsg('');
    if (!contractId) return setError('Select a contract');
    try {
      await api<unknown>('/api/v1/finances/commitments', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ contract_id: contractId, description, amount: Number(amount), currency }),
      }, headers);
      setDescription(''); setAmount(''); setContractId('');
      setMsg('Commitment created');
      load(true);
    } catch (e: unknown) { setError(e instanceof Error ? e.message : 'Unable to create commitment'); }
  };

  const createPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pTarget) return;
    setError(''); setMsg('');
    try {
      await api<unknown>(`/api/v1/finances/commitments/${pTarget}/payments`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount: Number(pAmount), due_date: new Date(pDueDate).toISOString() }),
      }, headers);
      setPAmount(''); setPDueDate(''); setPTarget(null);
      setMsg('Payment scheduled');
      loadPayments(pTarget);
      load(true);
    } catch (e: unknown) { setError(e instanceof Error ? e.message : 'Unable to schedule payment'); }
  };

  const act = async (action: string, id: string, msgText: string) => {
    setError(''); setMsg('');
    try {
      await api<unknown>(`/api/v1/finances/payments/${id}/${action}`, { method: 'POST' }, headers);
      setMsg(msgText);
      load(true);
      Object.keys(payments).forEach(cid => {
        if (payments[cid]?.some(p => p.id === id)) loadPayments(cid);
      });
    } catch (e: unknown) { setError(e instanceof Error ? e.message : 'Unable to update payment'); }
  };

  const sweep = async () => {
    setError(''); setMsg('');
    try {
      const d = await api<{ overdue: number }>('/api/v1/finances/sweep-overdue', { method: 'POST' }, headers);
      setMsg(`Marked ${d.overdue} overdue payment(s)`);
      load(true);
    } catch (e: unknown) { setError(e instanceof Error ? e.message : 'Unable to sweep overdue payments'); }
  };

  const contractTitle = (id: string) => contracts.find(c => c.id === id)?.title || id.slice(0, 8);

  const visible = commitments.filter(c => {
    const q = filterText.toLowerCase();
    return !q || c.description.toLowerCase().includes(q) || c.status.toLowerCase().includes(q) || contractTitle(c.contract_id).toLowerCase().includes(q);
  });

  const currencyTotals = useMemo(() => {
    const totals = new Map<string, number>();
    for (const c of visible) {
      if (c.status === 'CANCELLED') continue;
      const code = (c.currency || 'IRR').toUpperCase();
      totals.set(code, (totals.get(code) || 0) + (Number(c.amount) || 0));
    }
    return [...totals.entries()];
  }, [visible]);

  const exportCommitments = () => {
    exportCsv(
      'finances-commitments.csv',
      ['Contract', 'Description', 'Amount', 'Currency', 'Status'],
      visible.map(c => [contractTitle(c.contract_id), c.description, c.amount, c.currency, c.status]),
    );
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
        <div>
          <h2 style={{ fontSize: '18px', margin: 0 }}>Financial Commitments & Payments</h2>
          <p style={{ fontSize: '13px', color: '#64748b', margin: '4px 0 0' }}>Track commitments, payment schedules, and mark installments paid.</p>
        </div>
        <div style={{ display: 'flex', gap: '10px' }}>
          <button onClick={sweep} style={btn('outline')}>Sweep Overdue</button>
          <button onClick={exportCommitments} style={btn('outline')}><Download size={14} /> Export CSV</button>
          <button onClick={() => load()} style={btn('outline')}><RefreshCw size={14} /> Refresh</button>
        </div>
      </div>

      <div style={{ display: 'flex', gap: '10px', alignItems: 'center', marginBottom: '16px' }}>
        <Search size={14} color="#64748b" />
        <input
          type="text"
          placeholder="Filter by description, status, or contract…"
          value={filterText}
          onChange={e => setFilterText(e.target.value)}
          style={{ ...input(), maxWidth: '360px' }}
        />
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

      {error && <div style={banner('#fee2e2', '#991b1b')}><AlertCircle size={16} /> {error}</div>}
      {msg && <div style={banner('#dcfce7', '#166534')}><CheckCircle2 size={16} /> {msg}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 380px', gap: '32px' }}>
        <div>
          {loading ? (
            <div style={emptyBox()}>Loading commitments…</div>
          ) : visible.length === 0 ? (
            <div style={emptyBox()}>No commitments{filterText ? ' match your filter' : ''}. Create one using the form.</div>
          ) : (
            visible.map(c => {
              const ps = payments[c.id] ?? [];
              return (
              <div key={c.id} style={card()}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
                  <div style={{ minWidth: 0 }}>
                    <button
                      type="button"
                      aria-label={`Toggle commitment ${c.description}`}
                      aria-expanded={Boolean(expanded[c.id])}
                      style={{ border: 0, padding: 0, background: 'transparent', textAlign: 'start', fontWeight: 600, color: '#0f172a', fontSize: '14px', cursor: 'pointer' }}
                      onClick={() => toggle(c.id)}
                    >
                      {c.description}
                    </button>
                    <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                      Contract: <a href={`#/contracts/${c.contract_id}/post-award`} style={{ color: 'var(--color-accent)', textDecoration: 'none', fontWeight: 600 }}>{contractTitle(c.contract_id)}</a>
                    </div>
                  </div>
                  <div style={{ textAlign: 'end', flexShrink: 0 }}>
                    <div style={{ fontSize: '16px', fontWeight: 700, color: '#0f172a' }}>{c.currency} {Number(c.amount).toLocaleString()}</div>
                    <span style={pill(c.status)}>{c.status}</span>
                  </div>
                </div>

                {expanded[c.id] && (
                  <div style={{ marginTop: '16px', borderTop: '1px solid #f1f5f9', paddingTop: '14px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                      <h4 style={{ margin: 0, fontSize: '13px', color: '#334155' }}>Payment Schedule</h4>
                      <button onClick={() => setPTarget(c.id)} style={btn('solid')}><Plus size={14} /> Add Payment</button>
                    </div>
                    {pTarget === c.id && (
                      <form onSubmit={createPayment} style={{ display: 'flex', gap: '8px', marginBottom: '10px' }}>
                        <input type="number" step="0.01" placeholder="Amount" value={pAmount} onChange={e => setPAmount(e.target.value)} required style={input()} />
                        <input type="date" value={pDueDate} onChange={e => setPDueDate(e.target.value)} required style={input()} />
                        <button type="submit" style={btn('primary')}>Add</button>
                        <button type="button" onClick={() => setPTarget(null)} style={btn('ghost')}><X size={14} /></button>
                      </form>
                    )}
                    {ps.length === 0 ? (
                      <div style={{ fontSize: '12px', color: '#94a3b8' }}>No payment installments for this commitment.</div>
                    ) : (
                      ps.map((p: Payment) => (
                        <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 10px', borderRadius: '6px', border: '1px solid #e2e8f0', marginBottom: '6px', background: '#f8fafc' }}>
                          <div>
                            <span style={{ fontWeight: 600, fontSize: '13px' }}>{c.currency} {Number(p.amount).toLocaleString()}</span>
                            <span style={{ color: '#64748b', fontSize: '12px', marginInlineStart: '8px' }}>due {formatLocaleDate(p.due_date, i18n.language)}</span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <span style={pill(p.status)}>{p.status}</span>
                            {p.status === 'SCHEDULED' && (
                              <button onClick={() => act('pay', p.id, 'Payment marked paid')} style={btn('ok')}><CheckCircle2 size={14} /> Pay</button>
                            )}
                            {(p.status === 'SCHEDULED' || p.status === 'OVERDUE') && (
                              <button onClick={() => act('cancel', p.id, 'Payment cancelled')} style={btn('danger')}><X size={14} /> Cancel</button>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
              );
            })
          )}
        </div>

        <div>
          <div style={{ ...card(), padding: '24px' }}>
            <h3 style={{ fontSize: '16px', margin: '0 0 16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Plus size={18} color="#7c3aed" /> New Commitment
            </h3>
            <form onSubmit={createCommitment} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={label()}>Contract
                  <select value={contractId} onChange={e => setContractId(e.target.value)} style={{ ...input(), display: 'block', background: '#fff', marginTop: '4px' }}>
                    <option value="">— Select contract —</option>
                    {contracts.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
                  </select>
                </label>
              </div>
              <div>
                <label style={label()}>Description
                  <input type="text" value={description} onChange={e => setDescription(e.target.value)} required placeholder="e.g. Annual license fee" style={{ ...input(), display: 'block', marginTop: '4px' }} />
                </label>
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <div style={{ flex: 2 }}>
                  <label style={label()}>Amount
                    <input type="number" step="0.01" min="0.01" value={amount} onChange={e => setAmount(e.target.value)} required style={{ ...input(), display: 'block', marginTop: '4px' }} />
                  </label>
                </div>
                <div style={{ flex: 1 }}>
                  <label style={label()}>Currency
                    <select value={currency} onChange={e => setCurrency(e.target.value)} style={{ ...input(), display: 'block', background: '#fff', marginTop: '4px' }}>
                      <option>IRR</option><option>IRT</option><option>USD</option><option>EUR</option><option>AED</option><option>GBP</option>
                    </select>
                  </label>
                </div>
              </div>
              <button type="submit" style={btn('primary', '10px')}>Create Commitment</button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}

const btn = (kind: string, pad?: string): React.CSSProperties => {
  const base: React.CSSProperties = { border: 'none', padding: pad || '6px 12px', borderRadius: '6px', fontWeight: 600, fontSize: '13px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' };
  switch (kind) {
    case 'primary': return { ...base, background: '#7c3aed', color: '#fff' };
    case 'solid': return { ...base, background: '#7c3aed', color: '#fff' };
    case 'outline': return { ...base, background: '#fff', color: '#334155', border: '1px solid #cbd5e1' };
    case 'ghost': return { ...base, background: 'none', color: '#64748b' };
    case 'ok': return { ...base, background: '#16a34a', color: '#fff' };
    case 'danger': return { ...base, background: '#f1f5f9', color: '#dc2626', border: '1px solid #cbd5e1' };
    default: return { ...base, background: '#fff', color: '#334155' };
  }
};
const pill = (s: string) => ({ padding: '3px 10px', borderRadius: '12px', fontSize: '11px', fontWeight: 700, ...st(s) });
const input = (): React.CSSProperties => ({ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box' });
const label = (): React.CSSProperties => ({ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' });
const banner = (bg: string, color: string): React.CSSProperties => ({ background: bg, color, padding: '10px', borderRadius: '6px', marginBottom: '16px', fontSize: '14px', display: 'flex', alignItems: 'center', gap: '8px' });
const emptyBox = (): React.CSSProperties => ({ background: '#fff', padding: '40px', textAlign: 'center', borderRadius: '10px', border: '1px solid #e2e8f0', color: '#64748b' });
const card = (): React.CSSProperties => ({ background: '#fff', padding: '16px 18px', borderRadius: '10px', border: '1px solid #e2e8f0', marginBottom: '12px', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' });
