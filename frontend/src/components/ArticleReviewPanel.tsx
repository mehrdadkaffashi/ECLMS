import React, { useMemo, useState } from 'react';
import { X, CheckCircle2, Eye, ShieldAlert, Sparkles, MessageCircleQuestion } from 'lucide-react';
import DiffView from './DiffView';
import { diffWords, diffStats, stripHtml } from '../utils/textDiff';

export interface ArticleFinding {
  category: string;
  severity: string;
  title: string;
  message: string;
  suggestion: string;
  provider: string;
}

export interface ReviewDecision {
  finding: ArticleFinding;
  /** Caller-provided proposed replacement text (suggestion or full rewrite). */
  replaceWith?: string;
}

interface Props {
  articleTitle: string;
  articleBody: string;
  versionNumber: number | null;
  provider: string;
  overallRisk: string;
  findings: ArticleFinding[];
  loading: boolean;
  /** Finding currently expanded for diff preview; apply is gated on this. */
  previewedIndex: number | null;
  onPreview: (index: number | null) => void;
  onApply: (decision: ReviewDecision) => void;
  onApplyAll: () => void;
  onReject: (index: number) => void;
  onClose: () => void;
  applying: boolean;
  error?: string;
  warnings?: string[];
  clarifying?: boolean;
  clarifyQuestions?: string[];
  clarifyError?: string;
  onClarify?: () => void;
  onReReview?: (answers: string[]) => void;
}

const riskStyle = (s: string) => {
  switch (s) {
    case 'CRITICAL': return { bg: '#fee2e2', color: '#991b1b' };
    case 'HIGH': return { bg: '#ffedd5', color: '#9a3412' };
    case 'MEDIUM': return { bg: '#fef3c7', color: '#92400e' };
    default: return { bg: '#dcfce7', color: '#166534' };
  }
};

const smallBtn: React.CSSProperties = {
  border: '1px solid #cbd5e1',
  background: '#fff',
  borderRadius: 5,
  padding: '4px 8px',
  cursor: 'pointer',
  fontSize: 11,
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  fontWeight: 600,
  color: '#334155',
};

/**
 * The white AI review panel for a single article.
 *
 * Opening side (left in RTL, right in LTR) and the mobile bottom-sheet
 * presentation are controlled by CSS in index.css via `.ai-review-panel`.
 *
 * Apply is only enabled after the user expands the exact diff preview
 * for that finding ("Apply" gates on `previewedIndex === i`).
 */
export default function ArticleReviewPanel({
  articleTitle,
  articleBody,
  versionNumber,
  provider,
  overallRisk,
  findings,
  loading,
  previewedIndex,
  onPreview,
  onApply,
  onApplyAll,
  onReject,
  onClose,
  applying,
  error,
  warnings = [],
  clarifying = false,
  clarifyQuestions = [],
  clarifyError = '',
  onClarify,
  onReReview,
}: Props) {
  const plainBody = useMemo(() => stripHtml(articleBody), [articleBody]);
  const safeFindings = findings.filter(f => f.suggestion && f.severity !== 'CRITICAL');
  const [draftAnswers, setDraftAnswers] = useState<string[]>([]);

  const titleId = 'ai-review-panel-title';
  const clearProps = Boolean(onClarify);

  return (
    <aside
      className="ai-review-panel"
      aria-labelledby={titleId}
    >
      <header className="ai-review-panel__header">
        <div>
          <div id={titleId} className="ai-review-panel__title">
            <Sparkles size={15} color="#7c3aed" aria-hidden />
            AI Review — {articleTitle}
          </div>
          <div className="ai-review-panel__meta">
            <span
              className="ai-review-panel__risk"
              style={{ ...riskStyle(overallRisk) }}
            >
              {overallRisk} risk
            </span>
            <span>v{versionNumber ?? '—'} · provider {provider}</span>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="ai-review-panel__close"
          aria-label="Close AI review panel"
        >
          <X size={15} />
        </button>
      </header>

      <div className="ai-review-panel__body">
        {loading && (
          <div className="ai-review-panel__empty">
            <ShieldAlert size={26} color="#7c3aed" aria-hidden />
            Analyzing this article in the context of the full contract…
          </div>
        )}

        {!loading && error && (
          <div className="ai-review-panel__empty" role="alert">
            {error}
          </div>
        )}

        {!loading && warnings.length > 0 && (
          <div className="ai-review-panel__warn">
            The LLM reviewer was unavailable (rate limit or outage). These findings come from the deterministic rules engine.
          </div>
        )}

        {!loading && clearProps && (
          <ClarifySection
            clarifying={clarifying}
            questions={clarifyQuestions}
            error={clarifyError}
            provider={provider}
            onClarify={onClarify}
            onReReview={onReReview}
            draftAnswers={draftAnswers}
            setDraftAnswers={setDraftAnswers}
          />
        )}

        {!loading && !error && findings.length === 0 && (
          <div className="ai-review-panel__empty">
            <CheckCircle2 size={26} color="#16a34a" aria-hidden />
            No issues found in this article.
          </div>
        )}

        {!loading && !error && findings.map((f, i) => {
          const previewing = previewedIndex === i;
          const replacement = f.suggestion;
          const segments = previewing
            ? diffWords(plainBody, stripHtml(replacement))
            : [];
          const stats = previewing ? diffStats(segments) : null;
          return (
            <article key={`${f.title}-${i}`} className="ai-review-panel__finding">
              <header className="ai-review-panel__finding-head">
                <span className="ai-review-panel__finding-title">{f.title}</span>
                <span className="ai-review-panel__severity" style={{ ...riskStyle(f.severity) }}>
                  {f.severity}
                </span>
              </header>
              <p className="ai-review-panel__finding-message">{f.message}</p>

              {f.suggestion && (
                <div className="ai-review-panel__suggestion">
                  <div className="ai-review-panel__suggestion-label">Suggested text</div>
                  <div className="ai-review-panel__suggestion-text">{f.suggestion}</div>

                  <div className="ai-review-panel__actions">
                    <button
                      type="button"
                      onClick={() => onPreview(previewing ? null : i)}
                      style={smallBtn}
                      aria-expanded={previewing}
                    >
                      <Eye size={11} /> {previewing ? 'Hide diff' : 'Preview changes'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onApply({ finding: f, replaceWith: replacement })}
                      disabled={!previewing || applying}
                      title={previewing ? undefined : 'View the diff preview first — the original text is never overwritten without review'}
                      style={{
                        ...smallBtn,
                        background: previewing ? '#7c3aed' : '#f1f5f9',
                        color: previewing ? '#fff' : '#94a3b8',
                        borderColor: previewing ? '#7c3aed' : '#e2e8f0',
                        cursor: previewing ? 'pointer' : 'not-allowed',
                      }}
                    >
                      <CheckCircle2 size={11} /> Apply suggestion
                    </button>
                    <button
                      type="button"
                      onClick={() => onReject(i)}
                      style={smallBtn}
                      aria-label={`Reject finding ${f.title}`}
                    >
                      Reject
                    </button>
                  </div>

                  {previewing && (
                    <div className="ai-review-panel__diff">
                      <div className="ai-review-panel__diff-head">
                        Exact diff — original never changes until you confirm a new version
                        {stats && (
                          <span>
                            {' '}({stats.added} added, {stats.removed} removed)
                          </span>
                        )}
                      </div>
                      <DiffView segments={segments} dense />
                    </div>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>

      {!loading && safeFindings.length > 0 && (
        <footer className="ai-review-panel__footer">
          <div className="ai-review-panel__footer-note">
            Creates one new immutable version (e.g. v{(versionNumber ?? 0) + 1}); the current version stays untouched.
          </div>
          <button
            type="button"
            className="ai-review-panel__apply-all"
            onClick={onApplyAll}
            disabled={applying}
            title="Apply every LOW/MEDIUM/HIGH suggestion as one new version"
          >
            <CheckCircle2 size={12} /> Apply all safe suggestions ({safeFindings.length})
          </button>
        </footer>
      )}
    </aside>
  );
}

function ClarifySection({ clarifying, questions, error, provider, onClarify, onReReview, draftAnswers, setDraftAnswers }: {
  clarifying: boolean;
  questions: string[];
  error: string;
  provider: string;
  onClarify?: () => void;
  onReReview?: (answers: string[]) => void;
  draftAnswers: string[];
  setDraftAnswers: (a: string[]) => void;
}) {
  const [submitting, setSubmitting] = useState(false);

  if (clarifying) {
    return (
      <div className="ai-review-panel__empty">
        <MessageCircleQuestion size={24} color="#7c3aed" aria-hidden />
        Asking the author clarifying questions to resolve ambiguity...
      </div>
    );
  }

  if (error) {
    return (
      <div className="ai-review-panel__clarify is-error" role="alert">
        {error}
      </div>
    );
  }

  if (questions.length === 0) {
    if (provider === 'llm' || !onClarify) return null;
    return (
      <div className="ai-review-panel__clarify">
        <button type="button" className="ai-review-panel__clarify-btn" onClick={onClarify} disabled={!onClarify}>
          <MessageCircleQuestion size={12} /> Ask the author clarifying questions
        </button>
        <div className="ai-review-panel__clarify-note">Only the LLM reviewer can ask questions; the rules engine returns direct suggestions.</div>
      </div>
    );
  }

  return (
    <div className="ai-review-panel__clarify">
      <div className="ai-review-panel__clarify-label">
        <MessageCircleQuestion size={12} aria-hidden /> The author should answer these so the AI can rewrite unambiguously:
      </div>
      {questions.map((q, i) => (
        <div key={`${q}-${i}`} className="ai-review-panel__clarify-q">
          <div className="ai-review-panel__clarify-q-text">{i + 1}. {q}</div>
          <textarea
            aria-label={`Answer ${i + 1}`}
            value={draftAnswers[i] || ''}
            onChange={e => {
              const next = [...draftAnswers];
              next[i] = e.target.value;
              setDraftAnswers(next);
            }}
            className="ai-review-panel__clarify-answer"
            rows={2}
            placeholder="Your answer..."
          />
        </div>
      ))}
      <button
        type="button"
        className="ai-review-panel__clarify-btn is-primary"
        disabled={submitting || !onReReview}
        onClick={() => {
          setSubmitting(true);
          onReReview?.(draftAnswers);
          setTimeout(() => setSubmitting(false), 800);
        }}
      >
        Re-run review with answers
      </button>
    </div>
  );
}
