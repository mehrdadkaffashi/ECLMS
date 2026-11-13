import React, { useMemo, useState } from 'react';
import { ShieldAlert, History, ChevronUp, Sparkles } from 'lucide-react';
import RichTextEditor from './RichTextEditor';
import { api } from '../api';
import ArticleReviewPanel from './ArticleReviewPanel';
import type { ArticleFinding, ReviewDecision } from './ArticleReviewPanel';
import DiffView from './DiffView';
import { diffWords, stripHtml } from '../utils/textDiff';

export interface ContractNode {
  id: string;
  title: string;
  body: string;
  children: ContractNode[];
  notes: string[];
  number?: string;
  governance?: { classifications?: string[]; control_mode?: string; review_roles?: string[]; approver_roles?: string[]; is_confidential?: boolean; is_mandatory?: boolean };
}

export interface VersionSummary {
  id: string;
  version_number: number;
  content: string | null;
  structure?: ContractNode[] | null;
  is_active: boolean;
  created_at: string;
  ai_metadata?: {
    applied_by: string;
    reason: string;
    base_version_number: number | null;
    suggestions: { finding_title: string; severity: string; article_id: string | null }[];
  } | null;
}

interface ArticleReviewResult {
  contract_id: string;
  version_number: number | null;
  provider: string;
  overall_risk_level: string;
  high_or_critical_count: number;
  findings: ArticleFinding[];
  warnings?: string[];
}

interface Props {
  value: ContractNode[];
  onChange: (value: ContractNode[]) => void;
  contractId?: string;
  headers?: Record<string, string>;
  versions?: VersionSummary[];
  reviewProvider?: string;
  onVersionCreated?: () => void;
}

const id = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const blank = (): ContractNode => ({ id: id(), title: 'New article title', body: '', children: [], notes: [] });

function update(nodes: ContractNode[], nodeId: string, fn: (node: ContractNode) => ContractNode): ContractNode[] {
  return nodes.map(node => node.id === nodeId ? fn(node) : { ...node, children: update(node.children, nodeId, fn) });
}

function remove(nodes: ContractNode[], nodeId: string): ContractNode[] {
  return nodes.filter(node => node.id !== nodeId).map(node => ({ ...node, children: remove(node.children, nodeId) }));
}

function insertSibling(nodes: ContractNode[], nodeId: string, before: boolean): ContractNode[] {
  const result: ContractNode[] = [];
  for (const node of nodes) {
    if (node.id === nodeId && before) result.push(blank());
    result.push({ ...node, children: insertSibling(node.children, nodeId, before) });
    if (node.id === nodeId && !before) result.push(blank());
  }
  return result;
}

/** Locate an article anywhere in the tree. */
function findNode(nodes: ContractNode[], nodeId: string): ContractNode | null {
  for (const node of nodes) {
    if (node.id === nodeId) return node;
    const hit = findNode(node.children, nodeId);
    if (hit) return hit;
  }
  return null;
}

const input: React.CSSProperties = { width: '100%', boxSizing: 'border-box', border: '1px solid #cbd5e1', borderRadius: 5, padding: '6px 8px', fontFamily: 'inherit', fontSize: 12 };
const action: React.CSSProperties = { border: '1px solid #cbd5e1', background: '#fff', borderRadius: 5, padding: '4px 7px', cursor: 'pointer', fontSize: 11 };

function count(nodes: ContractNode[]): { articles: number; notes: number } {
  return nodes.reduce((sum, node) => { const child = count(node.children); return { articles: sum.articles + 1 + child.articles, notes: sum.notes + node.notes.length + child.notes }; }, { articles: 0, notes: 0 });
}

export default function ContractStructureEditor({ value, onChange, contractId, headers, versions, reviewProvider, onVersionCreated }: Props) {
  const totals = count(value);

  // Review state — the reviewed node id is kept until the panel closes so
  // Apply/Reject always reference the correct article.
  const [reviewedId, setReviewedId] = useState<string | null>(null);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const [reviewResult, setReviewResult] = useState<ArticleReviewResult | null>(null);
  const [previewedIndex, setPreviewedIndex] = useState<number | null>(null);
  const [applying, setApplying] = useState(false);
  const [clarifying, setClarifying] = useState(false);
  const [clarifyQuestions, setClarifyQuestions] = useState<string[]>([]);
  const [clarifyError, setClarifyError] = useState('');

  // Advanced per-article before/after diff state.
  const [advancedId, setAdvancedId] = useState<string | null>(null);

  const reviewedNode = useMemo(
    () => (reviewedId ? findNode(value, reviewedId) : null),
    [value, reviewedId],
  );
  const advancedNode = useMemo(
    () => (advancedId ? findNode(value, advancedId) : null),
    [value, advancedId],
  );

  const reviewArticle = async (node: ContractNode) => {
    if (!contractId || !headers) return;
    setReviewedId(node.id);
    setReviewLoading(true);
    setReviewError('');
    setReviewResult(null);
    setPreviewedIndex(null);
    setClarifyQuestions([]);
    setClarifyError('');
    try {
      const params = reviewProvider && reviewProvider !== 'default' ? `?provider=${encodeURIComponent(reviewProvider)}` : '';
      const r = await api<ArticleReviewResult>(`/api/v1/intelligence/review/${contractId}/article${params}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ article_text: node.body, article_title: node.title }),
      }, headers);
      setReviewResult(r);
    } catch (e) {
      setReviewError(e instanceof Error ? e.message : 'AI review failed');
    } finally {
      setReviewLoading(false);
    }
  };

  const closePanel = () => {
    setReviewedId(null);
    setReviewResult(null);
    setPreviewedIndex(null);
    setReviewError('');
    setClarifyQuestions([]);
    setClarifyError('');
  };

  /** Apply one or more decisions as a SINGLE new immutable version. */
  const applyDecisions = async (decisions: ReviewDecision[]) => {
    if (!contractId || !headers || !reviewedNode || decisions.length === 0) return;
    setApplying(true);
    setReviewError('');
    try {
      const payload = {
        suggestions: decisions.map(d => ({
          original_text: reviewedNode.body,
          suggested_text: d.replaceWith || d.finding.suggestion,
          finding_title: d.finding.title,
          severity: d.finding.severity,
          article_id: reviewedNode.id,
        })),
        reason: `Applied ${decisions.length} AI suggestion(s) on article "${reviewedNode.title}"`,
      };
      const result = await api<{ structure: ContractNode[] | null }>(`/api/v1/intelligence/apply-suggestion/${contractId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }, headers);
      // Sync ONLY the applied article(s) from the new official structure so the
      // AI revision is visible immediately without clobbering unsaved edits in
      // other articles.
      if (result.structure && result.structure.length) {
        const appliedIds = new Set(payload.suggestions.map(s => s.article_id).filter(Boolean));
        const newBodies = new Map<string, string>();
        const collect = (nodes: ContractNode[]) => {
          for (const n of nodes) {
            if (appliedIds.has(n.id)) newBodies.set(n.id, n.body);
            collect(n.children);
          }
        };
        collect(result.structure);
        if (newBodies.size) {
          let next = value;
          for (const [id, body] of newBodies) next = update(next, id, n => ({ ...n, body }));
          onChange(next);
        }
      }
      closePanel();
      if (onVersionCreated) onVersionCreated();
    } catch (e) {
      setReviewError(e instanceof Error ? e.message : 'Applying suggestions failed');
    } finally {
      setApplying(false);
    }
  };

  const onApply = async (decision: ReviewDecision) => {
    await applyDecisions([decision]);
  };

  const onClarify = async () => {
    if (!contractId || !headers || !reviewedNode || clarifying) return;
    setClarifying(true);
    setClarifyError('');
    setClarifyQuestions([]);
    try {
      const params = reviewProvider && reviewProvider !== 'default' ? `?provider=${encodeURIComponent(reviewProvider)}` : '';
      const r = await api<{ questions: string[] }>(`/api/v1/intelligence/review/${contractId}/article/clarify${params}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ article_text: reviewedNode.body, article_title: reviewedNode.title }),
      }, headers);
      setClarifyQuestions(r.questions || []);
    } catch (e) {
      setClarifyError(e instanceof Error ? e.message : 'Clarification failed');
    } finally {
      setClarifying(false);
    }
  };

  const onReject = (index: number) => {
    if (!reviewResult) return;
    const next = reviewResult.findings.filter((_, i) => i !== index);
    setReviewResult({ ...reviewResult, findings: next });
    if (previewedIndex === index) setPreviewedIndex(null);
  };

  const onApplyAllSafe = async () => {
    if (!reviewResult) return;
    const safe = reviewResult.findings.filter(f => f.suggestion && f.severity !== 'CRITICAL');
    await applyDecisions(safe.map(f => ({ finding: f, replaceWith: f.suggestion })));
  };

  const versionsWithAi = useMemo(
    () => (versions || []).filter(v => v.ai_metadata && (v.ai_metadata.suggestions || []).length > 0),
    [versions],
  );

  /** Find the most recent AI-applied version for the given article. */
  const aiOriginForArticle = (articleId: string): VersionSummary | null => {
    for (let i = versionsWithAi.length - 1; i >= 0; i--) {
      const v = versionsWithAi[i];
      if (v && (v.ai_metadata?.suggestions || []).some(s => s.article_id === articleId)) {
        return v;
      }
    }
    return null;
  };

  const render = (nodes: ContractNode[], depth = 0): React.ReactNode => nodes.map((node, index) => (
    <div key={node.id} style={{ marginLeft: depth * 18, borderLeft: depth ? '2px solid #e2e8f0' : 'none', paddingLeft: depth ? 10 : 0, marginTop: 10 }}>
      <div style={{ display: 'flex', gap: 7, alignItems: 'center', marginBottom: 5, flexWrap: 'wrap' }}>
        <strong style={{ color: '#6d28d9', minWidth: 42 }}>{node.number || (depth === 0 ? `${index + 1}` : '')}</strong>
        <input aria-label={`Article ${node.number || index + 1} title`} value={node.title} onChange={e => onChange(update(value, node.id, n => ({ ...n, title: e.target.value })))} style={{ ...input, fontWeight: 600, flex: 1, minWidth: 140 }} />
        {contractId && headers && (
          <div style={{ display: 'flex', gap: 4 }}>
            <button
              type="button"
              disabled={reviewLoading && reviewedId === node.id}
              onClick={() => reviewArticle(node)}
              style={{ ...action, display: 'inline-flex', alignItems: 'center', gap: 3 }}
              aria-label={`Review article ${node.title} with AI`}
            >
              <ShieldAlert size={11} />{reviewLoading && reviewedId === node.id ? 'Reviewing…' : 'Review Article'}
            </button>
            <button
              type="button"
              onClick={() => setAdvancedId(advancedId === node.id ? null : node.id)}
              style={{ ...action, display: 'inline-flex', alignItems: 'center', gap: 3 }}
              aria-label={`Advanced before/after diff for article ${node.title}`}
              aria-expanded={advancedId === node.id}
            >
              <History size={11} /> Advanced
            </button>
          </div>
        )}
      </div>

      {aiOriginForArticle(node.id) && (
        <div
          className="ai-origin-badge"
          title={`AI change recorded in v${aiOriginForArticle(node.id)!.version_number}`}
        >
          <Sparkles size={10} aria-hidden />
          AI change recorded in v{aiOriginForArticle(node.id)!.version_number}
        </div>
      )}

      <RichTextEditor value={node.body} onChange={next => onChange(update(value, node.id, n => ({ ...n, body: next })))} placeholder="Write the article or sub-article text…" />

      {advancedId === node.id && advancedNode && (
        <div className="article-advanced-diff">
          <div className="article-advanced-diff__head">
            <strong>Advanced — before / after AI</strong>
            <span className="article-advanced-diff__hint">
              Green = text after AI use · Red = text before AI use
            </span>
            <button
              type="button"
              onClick={() => setAdvancedId(null)}
              className="article-advanced-diff__close"
              aria-label="Close advanced diff"
            >
              <ChevronUp size={12} />
            </button>
          </div>
          <ArticleAdvancedDiff
            node={advancedNode}
            aiVersion={aiOriginForArticle(node.id) ?? null}
            versions={versions || []}
          />
        </div>
      )}

      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 5 }}>
        <button type="button" onClick={() => onChange(insertSibling(value, node.id, true))} style={action}>+ Article before</button>
        <button type="button" onClick={() => onChange(insertSibling(value, node.id, false))} style={action}>+ Article after</button>
        <button type="button" onClick={() => onChange(update(value, node.id, n => ({ ...n, children: [...n.children, blank()] })))} style={action}>+ Sub-article</button>
        <button type="button" onClick={() => onChange(update(value, node.id, n => ({ ...n, notes: [...n.notes, 'New note'] })))} style={action}>+ Note</button>
        <button type="button" onClick={() => onChange(remove(value, node.id))} style={{ ...action, color: '#b91c1c' }}>Delete</button>
      </div>
      {node.notes.map((note, noteIndex) => <div key={`${node.id}-note-${noteIndex}`} style={{ display: 'flex', gap: 6, marginTop: 6, marginLeft: 18 }}><strong style={{ color: '#92400e', whiteSpace: 'nowrap' }}>Note {noteIndex + 1}</strong><input aria-label={`Note ${noteIndex + 1}`} value={note} onChange={e => onChange(update(value, node.id, n => ({ ...n, notes: n.notes.map((x, i) => i === noteIndex ? e.target.value : x) })))} style={input} /><button type="button" onClick={() => onChange(update(value, node.id, n => ({ ...n, notes: n.notes.filter((_, i) => i !== noteIndex) })))} style={{ ...action, color: '#b91c1c' }}>×</button></div>)}
      {render(node.children, depth + 1)}
    </div>
  ));

  return (
    <div style={{ position: 'relative' }}>
      <section style={{ background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: 8, padding: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 8, flexWrap: 'wrap' }}>
          <div><strong>Articles and Notes</strong><div style={{ fontSize: 11, color: '#64748b', marginTop: 3 }}>Numbers are automatic. Inserting or deleting an item renumbers all following items.</div></div>
          <div style={{ fontSize: 11, color: '#475569', whiteSpace: 'nowrap' }}>Articles: <strong>{totals.articles}</strong> · Notes: <strong>{totals.notes}</strong></div>
        </div>
        <button type="button" onClick={() => onChange([...value, blank()])} style={{ ...action, background: '#7c3aed', color: '#fff', borderColor: '#7c3aed', marginBottom: 4 }}>+ New article</button>
        {value.length ? render(value) : <div style={{ padding: 18, textAlign: 'center', color: '#64748b', fontSize: 12 }}>Add the first article to begin.</div>}
      </section>

      {reviewedNode && (
        <ArticleReviewPanel
          articleTitle={reviewedNode.title}
          articleBody={reviewedNode.body}
          versionNumber={reviewResult?.version_number ?? null}
          provider={reviewResult?.provider ?? ''}
          overallRisk={reviewResult?.overall_risk_level ?? 'LOW'}
          findings={reviewResult?.findings ?? []}
          loading={reviewLoading}
          previewedIndex={previewedIndex}
          onPreview={setPreviewedIndex}
          onApply={onApply}
          onApplyAll={onApplyAllSafe}
          onReject={onReject}
          onClose={closePanel}
          applying={applying}
          error={reviewError}
          warnings={reviewResult?.warnings || []}
          clarifying={clarifying}
          clarifyQuestions={clarifyQuestions}
          clarifyError={clarifyError}
          onClarify={onClarify}
          onReReview={(answers: string[]) => {
            setClarifyQuestions([]);
            setClarifyError('');
            if (reviewedNode && answers.length) {
              setReviewLoading(true);
              setReviewResult(null);
              const merged = `${reviewedNode.body}${answers.map(a => `\nClarification: ${a}`).join('')}`;
              const params = reviewProvider && reviewProvider !== 'default' ? `?provider=${encodeURIComponent(reviewProvider)}` : '';
              api<ArticleReviewResult>(`/api/v1/intelligence/review/${contractId}/article${params}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ article_text: merged, article_title: reviewedNode.title }),
              }, headers).then((r2) => {
                setReviewResult(r2);
                setPreviewedIndex(null);
              }).catch((e) => {
                setReviewError(e instanceof Error ? e.message : 'Re-review failed');
              }).finally(() => setReviewLoading(false));
            }
          }}
        />
      )}
    </div>
  );
}

/**
 * Advanced per-article before/after view.
 *
 * Shows the current (possibly AI-modified) article body against the body
 * from the version that preceded the first AI application on this article,
 * with colour coding and the who/when of the change.
 */
function ArticleAdvancedDiff({ node, aiVersion, versions }: {
  node: ContractNode;
  aiVersion: VersionSummary | null;
  versions: VersionSummary[];
}) {
  const before = useMemo(() => {
    if (!aiVersion) return stripHtml(node.body);
    const idx = versions.findIndex(v => v.id === aiVersion.id);
    const prior = versions[idx - 1] ?? versions[idx];
    const article = prior?.structure ? findNode(prior.structure, node.id) : null;
    return stripHtml(article?.body ?? node.body);
  }, [aiVersion, versions, node]);

  const after = useMemo(() => stripHtml(node.body), [node.body]);
  const segments = useMemo(() => diffWords(before, after), [before, after]);
  const changed = before !== after;

  const appliedBy = aiVersion?.ai_metadata?.applied_by;
  const reason = aiVersion?.ai_metadata?.reason;
  const when = aiVersion ? new Date(aiVersion.created_at).toLocaleString() : '';

  return (
    <div>
      <div className="article-advanced-diff__meta">
        {changed ? (
          <>
            <span className="article-advanced-diff__chip is-ai">AI-assisted change</span>
            {appliedBy && <span>Approved by user {appliedBy.slice(0, 8)}</span>}
            {when && <span>{when}</span>}
            {reason && <span className="article-advanced-diff__reason">“{reason}”</span>}
          </>
        ) : (
          <span className="article-advanced-diff__chip">No AI change recorded for this article</span>
        )}
      </div>
      {changed ? (
        <DiffView segments={segments} />
      ) : (
        <div style={{ fontSize: 12, color: '#475569' }}>{after}</div>
      )}
    </div>
  );
}
