import { useCallback, useEffect, useState } from 'react';
import { Lock, Plus, Trash2 } from 'lucide-react';
import { api } from '../../api';
import { toast } from '../../toast';

interface ClauseItem {
  id: string;
  title: string;
  category: string;
  body: string;
  is_mandatory: boolean;
  is_locked: boolean;
}

const CATEGORIES = ['LEGAL', 'FINANCE', 'OPERATIONAL', 'COMPLIANCE', 'DATA_PROTECTION', 'RISK', 'COMMERCIAL'];

export default function ClausesPanel({ headers }: { headers: Record<string, string> }) {
  const [items, setItems] = useState<ClauseItem[]>([]);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('LEGAL');
  const [body, setBody] = useState('');
  const [isMandatory, setIsMandatory] = useState(false);
  const [isLocked, setIsLocked] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api<{ items: ClauseItem[] }>('/api/v1/contracts/clauses', {}, headers);
      setItems(res.items || []);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Unable to load clauses');
    }
  }, [headers]);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api('/api/v1/contracts/clauses', {
        method: 'POST',
        body: JSON.stringify({ title, category, body, is_mandatory: isMandatory, is_locked: isLocked }),
      }, headers);
      setTitle('');
      setBody('');
      toast.success('Clause added to library');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to add clause');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: string) => {
    try {
      await api(`/api/v1/contracts/clauses/${id}`, { method: 'DELETE' }, headers);
      toast.success('Clause removed');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to remove clause');
    }
  };

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 380px', gap: 20, alignItems: 'start' }}>
      <div style={{ display: 'grid', gap: 10 }}>
        {items.length === 0 ? (
          <div style={{ padding: 28, textAlign: 'center', background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 10, color: 'var(--color-text-muted)' }}>
            No clauses registered yet. Add standard or Legal-locked clauses on the right.
          </div>
        ) : items.map(item => (
          <article key={item.id} style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 10, padding: 14, display: 'grid', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <strong>{item.title}</strong>
                <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 999, background: 'var(--color-accent-soft)', color: 'var(--color-accent)', fontWeight: 700 }}>{item.category}</span>
                {item.is_mandatory && <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 999, background: 'var(--color-warning-bg)', color: 'var(--color-warning-fg)', fontWeight: 700 }}>MANDATORY</span>}
                {item.is_locked && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 11, padding: '2px 8px', borderRadius: 999, background: 'var(--color-danger-bg)', color: 'var(--color-danger-fg)', fontWeight: 700 }}><Lock size={11} /> LOCKED</span>}
              </div>
              <button type="button" className="ui-btn ui-btn--ghost" onClick={() => void remove(item.id)} aria-label={`Delete ${item.title}`}>
                <Trash2 size={14} />
              </button>
            </div>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--color-text-secondary)', whiteSpace: 'pre-wrap' }}>{item.body}</p>
          </article>
        ))}
      </div>

      <form onSubmit={create} style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 10, padding: 18, display: 'grid', gap: 10 }}>
        <h3 style={{ margin: 0, fontSize: 15 }}>Add Standard Clause</h3>
        <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
          <span>Title</span>
          <input required value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Governing Law & Jurisdiction" />
        </label>
        <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
          <span>Category</span>
          <select value={category} onChange={e => setCategory(e.target.value)}>
            {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
          <span>Clause text</span>
          <textarea required rows={4} value={body} onChange={e => setBody(e.target.value)} />
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
          <input type="checkbox" checked={isMandatory} onChange={e => setIsMandatory(e.target.checked)} />
          <span>Mandatory standard clause</span>
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
          <input type="checkbox" checked={isLocked} onChange={e => setIsLocked(e.target.checked)} />
          <span>Locked for non-Legal users (COMMENT_ONLY)</span>
        </label>
        <button type="submit" disabled={saving} className="ui-btn ui-btn--primary">
          <Plus size={14} /> {saving ? 'Saving…' : 'Save Clause'}
        </button>
      </form>
    </div>
  );
}
