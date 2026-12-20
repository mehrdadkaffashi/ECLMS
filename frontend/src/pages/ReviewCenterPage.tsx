import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CheckCircle2, ChevronDown, ChevronRight, Clock3, Filter, Highlighter,
  MessageSquare, RefreshCw, UserCheck, UserPlus,
} from 'lucide-react';
import { api } from '../api';
import { Card, EmptyState, PageHeader, StatusBadge } from '../components/ui';
import { toast } from '../toast';
import { useApp } from '../context/AppContext';

interface Assignment {
  id: string;
  contract_id: string;
  contract_title: string;
  reference_number: string;
  version_id: string;
  reviewer_role: string;
  assignee_id?: string;
  status: string;
  due_at?: string;
  sla_state?: string;
}

interface DirectoryUser {
  id: string;
  username: string;
  full_name: string;
  roles: string[];
}

interface ArticleNode {
  id?: string;
  title?: string;
  body?: string;
  children?: ArticleNode[];
}

interface Version {
  id: string;
  structure?: ArticleNode[];
  content?: string | null;
}

const flatten = (nodes: ArticleNode[], depth = 0): Array<ArticleNode & { depth: number; key: string }> =>
  nodes.flatMap((node, index) => [
    { ...node, depth, key: String(node.id || `${depth}-${index}`) },
    ...flatten(node.children || [], depth + 1),
  ]);

export default function ReviewCenterPage() {
  const { t } = useTranslation();
  const { headers, user } = useApp();

  const [items, setItems] = useState<Assignment[]>([]);
  const [directory, setDirectory] = useState<DirectoryUser[]>([]);
  const [role, setRole] = useState('');
  const [status, setStatus] = useState('OPEN');
  const [selected, setSelected] = useState<Assignment | null>(null);
  const [structure, setStructure] = useState<ArticleNode[]>([]);
  const [articleId, setArticleId] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [kind, setKind] = useState('COMMENT');
  const [body, setBody] = useState('');
  const [excerpt, setExcerpt] = useState('');
  const [proposed, setProposed] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [acting, setActing] = useState<string | null>(null);

  const [delegateTarget, setDelegateTarget] = useState<Assignment | null>(null);
  const [delegateSearch, setDelegateSearch] = useState('');
  const [delegateUserId, setDelegateUserId] = useState('');
  const [delegating, setDelegating] = useState(false);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError('');
    try {
      const query = role ? `?role=${encodeURIComponent(role)}` : '';
      const [data, dirData] = await Promise.all([
        api<{ items: Assignment[] }>(`/api/v1/contracts/review-queue${query}`, { signal }, headers),
        api<{ items: DirectoryUser[] }>('/api/v1/identity/directory', { signal }, headers).catch(() => ({ items: [] })),
      ]);
      if (!signal?.aborted) {
        setItems(data.items || []);
        setDirectory(dirData.items || []);
      }
    } catch (e) {
      if (!signal?.aborted) setError(e instanceof Error ? e.message : t('common.error'));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [headers, role, t]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const due = (item: Assignment) => {
    if (!item.due_at) return t('reviewCenter.noSla');
    const h = Math.round((new Date(item.due_at).getTime() - Date.now()) / 3600000);
    if (h < 0) return t('reviewCenter.overdue', { hours: Math.abs(h) });
    if (h < 24) return t('reviewCenter.hoursRemaining', { hours: h });
    return t('reviewCenter.daysRemaining', { days: Math.ceil(h / 24) });
  };

  const visible = useMemo(() => items.filter(item => status === 'ALL' || item.status === status), [items, status]);
  const nodes = useMemo(() => flatten(structure), [structure]);

  const filteredDirectory = useMemo(() => {
    const q = delegateSearch.trim().toLowerCase();
    return directory.filter(person => {
      if (person.id === user?.id) return false;
      if (!q) return true;
      return (
        person.full_name.toLowerCase().includes(q)
        || person.username.toLowerCase().includes(q)
        || person.roles.some(r => r.toLowerCase().includes(q))
      );
    });
  }, [directory, delegateSearch, user?.id]);

  const open = async (item: Assignment) => {
    setSelected(item);
    setBody('');
    setExcerpt('');
    setProposed('');
    try {
      const result = await api<{ items: Version[] }>(`/api/v1/contracts/${item.contract_id}/versions`, {}, headers);
      const version = result.items.find(v => v.id === item.version_id) || result.items.at(-1);
      const next = version?.structure?.length
        ? version.structure
        : [{ id: 'contract-text', title: t('reviewCenter.articlesLabel'), body: version?.content || '', children: [] }];
      setStructure(next);
      setArticleId(next[0]?.id || '');
    } catch {
      setStructure([]);
    }
  };

  const claim = async (item: Assignment) => {
    setActing(item.id);
    try {
      await api(`/api/v1/contracts/review-assignments/${item.id}/claim`, { method: 'POST' }, headers);
      toast.success(t('reviewCenter.claimed'));
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('common.error'));
    } finally {
      setActing(null);
    }
  };

  const confirmDelegate = async () => {
    if (!delegateTarget || !delegateUserId) return;
    setDelegating(true);
    try {
      await api(
        `/api/v1/contracts/review-assignments/${delegateTarget.id}/delegate`,
        { method: 'POST', body: JSON.stringify({ assignee_id: delegateUserId }) },
        headers,
      );
      toast.success(t('reviewCenter.delegated'));
      setDelegateTarget(null);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('common.error'));
    } finally {
      setDelegating(false);
    }
  };

  const captureSelection = () => {
    const picked = window.getSelection()?.toString().trim() || '';
    if (!picked) {
      toast.info(t('reviewCenter.noTextSelected'));
      return;
    }
    setExcerpt(picked);
  };

  const submit = async () => {
    if (!selected || !articleId || !body.trim()) return;
    const article = nodes.find(n => n.id === articleId);
    const context = `[Article: ${article?.title || articleId}]${excerpt.trim() ? `\n[Selected text/excerpt: ${excerpt.trim()}]` : ''}\n\n${body.trim()}`;
    try {
      await api(
        `/api/v1/contracts/${selected.contract_id}/feedback`,
        {
          method: 'POST',
          body: JSON.stringify({
            version_id: selected.version_id,
            reviewer_role: selected.reviewer_role,
            kind,
            body: context,
            proposed_text: proposed || undefined,
            assignment_id: selected.id,
          }),
        },
        headers,
      );
      toast.success(t('reviewCenter.submitted'));
      setSelected(null);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('common.error'));
    }
  };

  const renderTree = (list: ArticleNode[], depth = 0): React.ReactNode =>
    list.map((node, index) => {
      const key = String(node.id || `${depth}-${index}`);
      const isOpen = expanded[key] !== false;
      const hasChildren = Boolean(node.children?.length);
      const isSelected = articleId === (node.id || key);
      return (
        <div key={key}>
          <button
            type="button"
            onClick={() => {
              setArticleId(node.id || key);
              if (hasChildren) setExpanded(x => ({ ...x, [key]: !isOpen }));
            }}
            aria-expanded={hasChildren ? isOpen : undefined}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              width: '100%',
              marginBottom: 4,
              padding: '7px 10px',
              paddingInlineStart: 8 + depth * 14,
              textAlign: 'start',
              borderRadius: 7,
              border: `1px solid ${isSelected ? 'var(--color-accent)' : 'var(--color-border)'}`,
              background: isSelected ? 'var(--color-accent-soft)' : 'var(--color-surface)',
              color: isSelected ? 'var(--color-accent)' : 'var(--color-text)',
              fontSize: 12,
              cursor: 'pointer',
            }}
          >
            {hasChildren ? (isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />) : <span style={{ width: 14 }} />}
            <span>{node.title || t('reviewCenter.untitledArticle')}</span>
          </button>
          {hasChildren && isOpen && renderTree(node.children || [], depth + 1)}
        </div>
      );
    });

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <PageHeader
        title={t('reviewCenter.title')}
        subtitle={t('reviewCenter.subtitle')}
        actions={
          <button type="button" onClick={() => void load()} className="ui-btn ui-btn--ghost">
            <RefreshCw size={14} />
            <span>{t('common.refresh')}</span>
          </button>
        }
      />

      <Card>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <Filter size={15} color="var(--color-text-secondary)" />
          <select value={role} onChange={e => setRole(e.target.value)} style={{ border: '1px solid var(--color-border)', borderRadius: 7, padding: '7px 10px', background: 'var(--color-surface)', color: 'var(--color-text)' }}>
            <option value="">{t('reviewCenter.allRoles')}</option>
            <option value="LEGAL">{t('reviewCenter.roleLegal')}</option>
            <option value="FINANCE">{t('reviewCenter.roleFinance')}</option>
            <option value="TECHNICAL_REVIEWER">{t('reviewCenter.roleTechnical')}</option>
            <option value="COMPLIANCE">{t('reviewCenter.roleCompliance')}</option>
          </select>
          <select value={status} onChange={e => setStatus(e.target.value)} style={{ border: '1px solid var(--color-border)', borderRadius: 7, padding: '7px 10px', background: 'var(--color-surface)', color: 'var(--color-text)' }}>
            <option value="OPEN">{t('reviewCenter.statusOpen')}</option>
            <option value="SUBMITTED">{t('reviewCenter.statusSubmitted')}</option>
            <option value="ALL">{t('reviewCenter.statusAll')}</option>
          </select>
        </div>
      </Card>

      {error && (
        <div role="alert" style={{ background: 'var(--color-danger-bg)', color: 'var(--color-danger-fg)', padding: '10px 14px', borderRadius: 8 }}>
          {error}
        </div>
      )}

      {loading && !items.length ? (
        <Card>
          <div style={{ textAlign: 'center', color: 'var(--color-text-muted)', padding: 24 }}>{t('reviewCenter.loading')}</div>
        </Card>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: selected ? 'minmax(0, 1fr) minmax(420px, 1.05fr)' : '1fr', gap: 14, alignItems: 'start' }}>
          <section style={{ display: 'grid', gap: 10 }}>
            {visible.length === 0 ? (
              <Card>
                <EmptyState icon={<CheckCircle2 size={28} />} title={t('reviewCenter.empty')} />
              </Card>
            ) : (
              visible.map(item => (
                <Card key={item.id}>
                  <article style={{ display: 'grid', gap: 8 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, flexWrap: 'wrap' }}>
                      <div>
                        <strong>{item.contract_title}</strong>
                        <div style={{ color: 'var(--color-text-secondary)', fontSize: 12, marginTop: 2, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span>{item.reference_number}</span>
                          <span>·</span>
                          <span>{item.reviewer_role}</span>
                          <span>·</span>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Clock3 size={12} /> {due(item)}</span>
                        </div>
                      </div>
                      <StatusBadge tone={item.status === 'SUBMITTED' ? 'success' : 'info'}>{item.status}</StatusBadge>
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
                      {!item.assignee_id && (
                        <button type="button" className="ui-btn ui-btn--ghost" disabled={acting === item.id} onClick={() => void claim(item)}>
                          <UserCheck size={13} />
                          <span>{t('reviewCenter.claim')}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="ui-btn ui-btn--ghost"
                        onClick={() => { setDelegateTarget(item); setDelegateSearch(''); setDelegateUserId(''); }}
                      >
                        <UserPlus size={13} />
                        <span>{t('reviewCenter.delegate')}</span>
                      </button>
                      <button type="button" className="ui-btn ui-btn--primary" onClick={() => void open(item)}>
                        <MessageSquare size={13} />
                        <span>{t('reviewCenter.openWorkspace')}</span>
                      </button>
                    </div>
                  </article>
                </Card>
              ))
            )}
          </section>

          {selected && (
            <Card>
              <aside style={{ display: 'grid', gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <h3 style={{ margin: 0 }}>{t('reviewCenter.workspaceTitle')}</h3>
                    <p style={{ color: 'var(--color-text-secondary)', fontSize: 12, margin: '2px 0 0' }}>{selected.contract_title} · {selected.reviewer_role}</p>
                  </div>
                  <button type="button" className="ui-btn ui-btn--ghost" onClick={() => setSelected(null)}>{t('common.close')}</button>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(140px, 180px) 1fr', gap: 12 }}>
                  <nav aria-label={t('reviewCenter.articlesLabel')} style={{ maxHeight: 380, overflowY: 'auto' }}>
                    {renderTree(structure)}
                  </nav>
                  <div style={{ display: 'grid', gap: 10 }}>
                    <div
                      style={{
                        minHeight: 90,
                        maxHeight: 200,
                        overflowY: 'auto',
                        padding: 10,
                        background: 'var(--color-bg)',
                        border: '1px solid var(--color-border)',
                        borderRadius: 7,
                        whiteSpace: 'pre-wrap',
                        fontSize: 12,
                        userSelect: 'text',
                      }}
                    >
                      {nodes.find(n => n.id === articleId)?.body || t('reviewCenter.selectArticle')}
                    </div>
                    <div>
                      <button type="button" className="ui-btn ui-btn--ghost" onClick={captureSelection}>
                        <Highlighter size={13} />
                        <span>{t('reviewCenter.useSelection')}</span>
                      </button>
                    </div>
                    <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
                      <span>{t('reviewCenter.reviewType')}</span>
                      <select value={kind} onChange={e => setKind(e.target.value)}>
                        <option value="COMMENT">{t('reviewCenter.kindComment')}</option>
                        <option value="SUGGESTION">{t('reviewCenter.kindSuggestion')}</option>
                        <option value="REJECTION">{t('reviewCenter.kindRejection')}</option>
                      </select>
                    </label>
                    <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
                      <span>{t('reviewCenter.anchoredExcerpt')}</span>
                      <textarea rows={2} value={excerpt} onChange={e => setExcerpt(e.target.value)} placeholder={t('reviewCenter.excerptPlaceholder')} />
                    </label>
                    <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
                      <span>{t('reviewCenter.comment')}</span>
                      <textarea rows={3} value={body} onChange={e => setBody(e.target.value)} placeholder={t('reviewCenter.commentPlaceholder')} />
                    </label>
                    {kind === 'SUGGESTION' && (
                      <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
                        <span>{t('reviewCenter.proposedWording')}</span>
                        <textarea rows={3} value={proposed} onChange={e => setProposed(e.target.value)} />
                      </label>
                    )}
                    <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                      <button type="button" className="ui-btn ui-btn--primary" onClick={() => void submit()} disabled={!articleId || !body.trim()}>
                        {t('reviewCenter.submit')}
                      </button>
                    </div>
                  </div>
                </div>
              </aside>
            </Card>
          )}
        </div>
      )}

      {delegateTarget && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, zIndex: 60 }}>
          <dialog open aria-label={t('reviewCenter.delegateTitle', { reference: delegateTarget.reference_number })} style={{ position: 'static', margin: 0, width: 'min(440px, 100%)', borderRadius: 12, border: '1px solid var(--color-border)', background: 'var(--color-surface)', color: 'var(--color-text)', padding: 20, display: 'grid', gap: 12 }}>
            <h3 style={{ margin: 0 }}>{t('reviewCenter.delegateTitle', { reference: delegateTarget.reference_number })}</h3>
            <input
              value={delegateSearch}
              onChange={e => setDelegateSearch(e.target.value)}
              placeholder={t('reviewCenter.delegateSearch')}
              style={{ border: '1px solid var(--color-border)', borderRadius: 7, padding: '8px 10px', background: 'var(--color-surface)', color: 'var(--color-text)' }}
            />
            <div style={{ maxHeight: 180, overflowY: 'auto', display: 'grid', gap: 4 }}>
              {filteredDirectory.map(person => {
                const picked = delegateUserId === person.id;
                return (
                  <button
                    key={person.id}
                    type="button"
                    onClick={() => setDelegateUserId(person.id)}
                    style={{
                      textAlign: 'start',
                      padding: '8px 10px',
                      borderRadius: 7,
                      border: `1px solid ${picked ? 'var(--color-accent)' : 'var(--color-border)'}`,
                      background: picked ? 'var(--color-accent-soft)' : 'var(--color-surface)',
                      color: 'var(--color-text)',
                      cursor: 'pointer',
                    }}
                  >
                    <strong>{person.full_name}</strong>{' '}
                    <small style={{ color: 'var(--color-text-secondary)' }}>({person.username} · {person.roles.join(', ')})</small>
                  </button>
                );
              })}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="ui-btn ui-btn--ghost" onClick={() => setDelegateTarget(null)}>{t('common.cancel')}</button>
              <button type="button" className="ui-btn ui-btn--primary" disabled={!delegateUserId || delegating} onClick={() => void confirmDelegate()}>
                {t('reviewCenter.delegateConfirm')}
              </button>
            </div>
          </dialog>
        </div>
      )}
    </div>
  );
}
