import React from 'react';
import { AlertTriangle, FileSearch, History } from 'lucide-react';

export interface ContractVersionItem {
  id: string;
  version_number: number;
  content: string | null;
  is_active: boolean;
  created_at: string;
}

export interface ContractReviewFinding {
  severity: string;
  title: string;
  message: string;
  suggestion?: string;
}

export interface ContractReviewResult {
  overall_risk_level: string;
  provider: string;
  version_number: number;
  warnings?: string[];
  findings?: ContractReviewFinding[];
}

export interface ContractClauseFinding {
  title: string;
  risk_level: string;
  analysis_notes: string;
}

export interface ContractClauseResult {
  missing_recommended_types?: string[];
  clauses?: ContractClauseFinding[];
}

interface Props {
  versions: ContractVersionItem[];
  review: ContractReviewResult | null;
  clauses: ContractClauseResult | null;
}

const riskStyle = (level: string): { bg: string; color: string } => {
  switch (level) {
    case 'CRITICAL':
      return { bg: '#fee2e2', color: '#991b1b' };
    case 'HIGH':
      return { bg: '#ffedd5', color: '#9a3412' };
    case 'MEDIUM':
      return { bg: '#fef3c7', color: '#92400e' };
    default:
      return { bg: '#dcfce7', color: '#166534' };
  }
};

const pill = (level: string): React.CSSProperties => {
  const st = riskStyle(level);
  return {
    padding: '3px 10px',
    borderRadius: '12px',
    fontSize: '11px',
    fontWeight: 700,
    background: st.bg,
    color: st.color,
  };
};

const docBox: React.CSSProperties = {
  padding: '10px 12px',
  borderRadius: '6px',
  border: '1px solid #e2e8f0',
  background: '#f8fafc',
  marginBottom: '6px',
};

export default function ContractAnalysisGrid({ versions, review, clauses }: Props) {
  return (
    <div className="contract-workspace__analysis" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '24px' }}>
      <div>
        <h3 style={{ fontSize: '15px', margin: '0 0 14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <History size={16} color="#7c3aed" /> Versions
        </h3>
        {versions.length === 0 ? (
          <div style={{ fontSize: '12px', color: '#94a3b8' }}>No versions yet.</div>
        ) : (
          versions.map(v => (
            <div key={v.id} style={{ ...docBox, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontWeight: 600, fontSize: '13px', color: '#0f172a' }}>
                  v{v.version_number}
                  {v.is_active ? ' (active)' : ''}
                </div>
                <div style={{ fontSize: '11px', color: '#64748b' }}>{new Date(v.created_at).toLocaleString()}</div>
              </div>
              {v.content && (
                <div style={{ fontSize: '11px', color: '#7c3aed', fontWeight: 600 }}>
                  {v.content.length.toLocaleString()} chars
                </div>
              )}
            </div>
          ))
        )}
      </div>

      <div>
        <h3 style={{ fontSize: '15px', margin: '0 0 14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <AlertTriangle size={16} color="#d97706" /> AI Review
        </h3>
        {!review ? (
          <div style={{ fontSize: '12px', color: '#94a3b8' }}>Run &quot;AI Review&quot; to analyze the active version&apos;s content.</div>
        ) : (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
              <span style={pill(review.overall_risk_level)}>{review.overall_risk_level}</span>
              <span style={{ fontSize: '12px', color: '#64748b' }}>
                provider {review.provider} · v{review.version_number}
              </span>
            </div>
            {review.warnings && review.warnings.length > 0 && (
              <div style={{ fontSize: '11px', color: '#92400e', background: '#fef3c7', padding: '6px 10px', borderRadius: '6px', marginBottom: '10px' }}>
                The LLM reviewer was unavailable (rate limit or outage). Showing deterministic rules findings instead. Retry shortly or check <code>ECLMS_LLM_API_URL</code> / <code>ECLMS_LLM_API_KEY</code>.
              </div>
            )}
            {(review.findings || []).length === 0 ? (
              <div style={{ fontSize: '12px', color: '#94a3b8' }}>No findings.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '280px', overflowY: 'auto' }}>
                {(review.findings || []).map((f: ContractReviewFinding, i: number) => (
                  <div key={i} style={{ padding: '10px', borderRadius: '8px', border: '1px solid #e2e8f0', borderLeft: '4px solid ' + riskStyle(f.severity).color, background: '#f8fafc' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                      <span style={{ fontWeight: 600, fontSize: '12px', color: '#0f172a' }}>{f.title}</span>
                      <span style={pill(f.severity)}>{f.severity}</span>
                    </div>
                    <div style={{ fontSize: '11px', color: '#64748b' }}>{f.message}</div>
                    {f.suggestion && <div style={{ fontSize: '11px', color: '#166534', marginTop: '4px' }}>→ {f.suggestion}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <div>
        <h3 style={{ fontSize: '15px', margin: '0 0 14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <FileSearch size={16} color="#7c3aed" /> Clause Analysis
        </h3>
        {!clauses ? (
          <div style={{ fontSize: '12px', color: '#94a3b8' }}>Run &quot;Analyze Clauses&quot; to parse typed clauses from the text.</div>
        ) : (
          <div>
            {(clauses.missing_recommended_types || []).length > 0 && (
              <div style={{ marginBottom: '10px', fontSize: '12px' }}>
                <span style={{ fontWeight: 600, color: '#92400e' }}>Missing:</span>{' '}
                {(clauses.missing_recommended_types || []).map((m: string) => (
                  <span key={m} style={{ background: '#fef3c7', color: '#92400e', padding: '2px 8px', borderRadius: '10px', fontWeight: 600, marginRight: '4px', fontSize: '11px' }}>
                    {m}
                  </span>
                ))}
              </div>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '280px', overflowY: 'auto' }}>
              {(clauses.clauses || []).map((cl: ContractClauseFinding, i: number) => (
                <div key={i} style={{ padding: '10px', borderRadius: '8px', border: '1px solid #e2e8f0', background: '#f8fafc' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                    <span style={{ fontWeight: 600, fontSize: '12px', color: '#0f172a' }}>{cl.title}</span>
                    <span style={pill(cl.risk_level)}>{cl.risk_level}</span>
                  </div>
                  <div style={{ fontSize: '11px', color: '#64748b' }}>{cl.analysis_notes}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
