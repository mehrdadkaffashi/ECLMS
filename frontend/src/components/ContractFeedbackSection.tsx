import React from 'react';

export interface ContractFeedbackItem {
  id: string;
  version_id: string;
  reviewer_id: string;
  reviewer_role: string;
  kind: string;
  body: string;
  proposed_text?: string | null;
  status: string;
  created_at: string;
}

interface Props {
  feedback: ContractFeedbackItem[];
  mergeTarget: ContractFeedbackItem | null;
  mergeContent: string;
  setMergeTarget: (item: ContractFeedbackItem | null) => void;
  setMergeContent: (value: string) => void;
  onDecide: (item: ContractFeedbackItem, status: 'ACCEPTED' | 'REJECTED') => void;
  onMerge: (e: React.FormEvent) => void;
}

const pillStyle = (status: string): React.CSSProperties => {
  const colors =
    status === 'ACCEPTED'
      ? { background: '#dcfce7', color: '#166534' }
      : status === 'REJECTED'
        ? { background: '#fee2e2', color: '#991b1b' }
        : { background: '#fef3c7', color: '#92400e' };
  return { padding: '3px 10px', borderRadius: '12px', fontSize: '11px', fontWeight: 700, ...colors };
};

const btnStyle = (kind: 'primary' | 'outline' | 'ghost'): React.CSSProperties => {
  const base: React.CSSProperties = {
    border: 'none',
    padding: '6px 12px',
    borderRadius: '6px',
    fontWeight: 600,
    fontSize: '13px',
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
  };
  if (kind === 'primary') return { ...base, background: '#7c3aed', color: '#fff' };
  if (kind === 'outline') return { ...base, background: '#fff', color: '#334155', border: '1px solid #cbd5e1' };
  return { ...base, background: 'none', color: '#64748b' };
};

export default function ContractFeedbackSection({
  feedback,
  mergeTarget,
  mergeContent,
  setMergeTarget,
  setMergeContent,
  onDecide,
  onMerge,
}: Props) {
  return (
    <div style={{ marginTop: '24px', borderTop: '1px solid #e2e8f0', paddingTop: '18px' }}>
      <h3 style={{ fontSize: '15px', margin: '0 0 12px' }}>Review feedback and manager merge</h3>
      {feedback.length === 0 ? (
        <div style={{ fontSize: '12px', color: '#94a3b8' }}>No legal or financial feedback has been submitted.</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {feedback.map(item => (
            <div key={item.id} style={{ border: '1px solid #e2e8f0', borderRadius: '8px', padding: '10px', background: item.status === 'OPEN' ? '#fff' : '#f8fafc' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px' }}>
                <strong>
                  {item.reviewer_role} · {item.kind}
                </strong>
                <span style={pillStyle(item.status)}>{item.status}</span>
              </div>
              <div style={{ fontSize: '12px', color: '#475569', margin: '6px 0' }}>{item.body}</div>
              {item.proposed_text && (
                <pre style={{ whiteSpace: 'pre-wrap', fontSize: '11px', background: '#f1f5f9', padding: '8px', borderRadius: '5px' }}>
                  {item.proposed_text}
                </pre>
              )}
              {item.status === 'OPEN' && (
                <div style={{ display: 'flex', gap: '6px' }}>
                  {item.kind === 'SUGGESTION' && (
                    <button
                      onClick={() => {
                        setMergeTarget(item);
                        setMergeContent(item.proposed_text || '');
                      }}
                      style={btnStyle('primary')}
                    >
                      Merge as new version
                    </button>
                  )}
                  <button onClick={() => onDecide(item, 'ACCEPTED')} style={btnStyle('outline')}>
                    Accept
                  </button>
                  <button onClick={() => onDecide(item, 'REJECTED')} style={btnStyle('ghost')}>
                    Reject
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {mergeTarget && (
        <form onSubmit={onMerge} style={{ marginTop: '14px', padding: '12px', background: '#f5f3ff', borderRadius: '8px' }}>
          <strong style={{ fontSize: '13px' }}>Review the official version before publishing</strong>
          <textarea
            aria-label="Merged contract content"
            value={mergeContent}
            onChange={e => setMergeContent(e.target.value)}
            rows={8}
            required
            style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', boxSizing: 'border-box', margin: '10px 0', fontFamily: 'monospace', fontSize: '12px' }}
          />
          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="submit" style={btnStyle('primary')}>
              Publish new official version
            </button>
            <button type="button" onClick={() => setMergeTarget(null)} style={btnStyle('ghost')}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
