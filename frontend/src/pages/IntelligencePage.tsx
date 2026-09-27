import { useState } from 'react';
import { AlertTriangle, Bell, FileSearch, RefreshCw, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useApp } from '../context/AppContext';
import { api } from '../api';
import { toast } from '../toast';
import { riskStyle } from '../theme';
import type {
  AlertItem,
  ClauseAnalysisResult,
  ContractRiskAssessment,
  ExtractedClause,
  OrganizationRiskSummary,
  RiskFactor,
  SearchHit,
} from '../types/api';

export default function IntelligencePage() {
  const { t } = useTranslation();
  const { headers, riskOverview, alerts, refreshIntelligence, openContract } = useApp();

  const [contractRisk, setContractRisk] = useState<ContractRiskAssessment | null>(null);
  const [clauseAnalysis, setClauseAnalysis] = useState<ClauseAnalysisResult | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchHit[]>([]);

  const handleAssessContractRisk = async (contractId: string) => {
    try {
      const data = await api<ContractRiskAssessment>(`/api/v1/intelligence/risk/contracts/${contractId}`, {}, headers);
      setContractRisk(data);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('intelligence.riskAssessmentFailed'));
    }
  };

  const handleAnalyzeClauses = async (contractId: string) => {
    try {
      const data = await api<ClauseAnalysisResult>(`/api/v1/intelligence/clauses/${contractId}`, {}, headers);
      setClauseAnalysis(data);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('intelligence.clauseAnalysisFailed'));
    }
  };

  const handleSemanticSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    try {
      const data = await api<{ results: SearchHit[]; query: string }>(`/api/v1/intelligence/search?q=${encodeURIComponent(searchQuery)}&limit=10`, {}, headers);
      setSearchResults(data.results || []);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('intelligence.searchFailed'));
    }
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
        <div>
          <h2 style={{ fontSize: '18px', margin: 0 }}>{t('page.intelligence.title')}</h2>
          <p style={{ fontSize: '13px', color: '#64748b', margin: '4px 0 0' }}>{t('page.intelligence.subtitle')}</p>
        </div>
        <button onClick={refreshIntelligence} style={{ background: 'none', border: '1px solid #cbd5e1', padding: '6px 10px', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}>
          <RefreshCw size={14} /> {t('page.intelligence.refreshIntelligence')}
        </button>
      </div>

      <RiskOverviewCard riskOverview={riskOverview} onAssess={handleAssessContractRisk} onAnalyze={handleAnalyzeClauses} t={t} />

      {contractRisk && <ContractRiskCard assessment={contractRisk} onDismiss={() => setContractRisk(null)} t={t} />}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px', marginBottom: '24px' }}>
        <div style={{ background: '#fff', padding: '24px', borderRadius: '10px', border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
          <h3 style={{ fontSize: '16px', margin: '0 0 14px', display: 'flex', alignItems: 'center', gap: '8px', color: '#0f172a' }}>
            <FileSearch size={18} color="#7c3aed" /> {t('intelligence.clauseAnalysis')}
          </h3>
          {!clauseAnalysis ? (
            <div style={{ color: '#94a3b8', fontSize: '13px', textAlign: 'center', padding: '24px' }}>
              Select "Analyze Clauses" on a contract above to parse its clauses.
            </div>
          ) : (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#64748b', marginBottom: '12px', background: '#f8fafc', padding: '8px 12px', borderRadius: '6px' }}>
                <span>Version {clauseAnalysis.version_number} — {clauseAnalysis.total_clauses} clauses</span>
                <span>High Risk: <strong style={{ color: clauseAnalysis.high_risk_clauses_count ? '#dc2626' : '#166534' }}>{clauseAnalysis.high_risk_clauses_count}</strong></span>
              </div>
              {clauseAnalysis.note && <div style={{ fontSize: '11px', color: '#94a3b8', marginBottom: '10px' }}>{clauseAnalysis.note}</div>}
              {clauseAnalysis.missing_recommended_types?.length > 0 && (
                <div style={{ marginBottom: '12px', fontSize: '12px' }}>
                  <span style={{ fontWeight: 600, color: '#92400e' }}>Missing recommended clauses:</span>{' '}
                  {clauseAnalysis.missing_recommended_types.map(m => (
                    <span key={m} style={{ background: '#fef3c7', color: '#92400e', padding: '2px 8px', borderRadius: '10px', fontWeight: 600, marginRight: '4px', fontSize: '11px' }}>{m}</span>
                  ))}
                </div>
              )}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '320px', overflowY: 'auto' }}>
                {clauseAnalysis.clauses?.map((cl: ExtractedClause, i: number) => (
                  <div key={i} style={{ padding: '10px 12px', borderRadius: '8px', border: '1px solid #e2e8f0', background: '#f8fafc' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                      <span style={{ fontWeight: 600, fontSize: '12px', color: '#0f172a' }}>{cl.title}</span>
                      <span style={{ padding: '2px 8px', borderRadius: '10px', fontSize: '10px', fontWeight: 700, background: riskStyle(cl.risk_level).bg, color: riskStyle(cl.risk_level).color }}>
                        {cl.risk_level}
                      </span>
                    </div>
                    <div style={{ fontSize: '11px', color: '#64748b' }}>{cl.analysis_notes}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div style={{ background: '#fff', padding: '24px', borderRadius: '10px', border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
          <h3 style={{ fontSize: '16px', margin: '0 0 14px', display: 'flex', alignItems: 'center', gap: '8px', color: '#0f172a' }}>
            <Bell size={18} color="#7c3aed" /> {t('page.intelligence.predictiveAlerts', { count: alerts.length })}
          </h3>
          {alerts.length === 0 ? (
            <div style={{ color: '#94a3b8', fontSize: '13px', textAlign: 'center', padding: '24px' }}>
              {t('page.intelligence.noAlerts')}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '360px', overflowY: 'auto' }}>
              {alerts.map((a: AlertItem, i: number) => (
                <div key={i} style={{ padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0', borderLeft: `4px solid ${riskStyle(a.severity).color}`, background: '#f8fafc' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                    <span style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: riskStyle(a.severity).color }}>
                      {a.alert_type.replace('.', ' · ')}
                    </span>
                    <span style={{ padding: '2px 8px', borderRadius: '10px', fontSize: '10px', fontWeight: 700, background: riskStyle(a.severity).bg, color: riskStyle(a.severity).color }}>{a.severity}</span>
                  </div>
                  <div style={{ fontSize: '13px', color: '#334155' }}>{a.message}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div style={{ background: '#fff', padding: '24px', borderRadius: '10px', border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
        <h3 style={{ fontSize: '16px', margin: '0 0 14px', display: 'flex', alignItems: 'center', gap: '8px', color: '#0f172a' }}>
          <Search size={18} color="#7c3aed" /> {t('intelligence.semanticSearch')}
        </h3>
        <form onSubmit={handleSemanticSearch} style={{ display: 'flex', gap: '10px', marginBottom: '16px' }}>
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder={t('intelligence.searchPlaceholder')}
            style={{ flex: 1, padding: '10px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '14px' }}
          />
          <button type="submit" style={{ background: '#7c3aed', color: '#fff', border: 'none', padding: '10px 18px', borderRadius: '6px', fontWeight: 600, cursor: 'pointer' }}>
            {t('page.intelligence.search')}
          </button>
        </form>
        {searchResults.length === 0 ? (
          <div style={{ color: '#94a3b8', fontSize: '13px', textAlign: 'center', padding: '16px' }}>
            {t('page.intelligence.noSearchResults')}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {searchResults.map((r: SearchHit, i: number) => (
              <button
                key={i}
                type="button"
                onClick={() => openContract(r.contract_id)}
                style={{ display: 'block', width: '100%', textAlign: 'left', padding: '12px 14px', borderRadius: '8px', border: '1px solid #e2e8f0', background: '#f8fafc', cursor: 'pointer' }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                  <span style={{ fontWeight: 600, fontSize: '14px', color: '#0f172a' }}>{r.title}</span>
                  <span style={{ background: '#e0e7ff', color: '#3730a3', fontSize: '11px', padding: '2px 8px', borderRadius: '10px', fontWeight: 700 }}>
                    {t('page.intelligence.matchPercent', { score: (r.similarity_score * 100).toFixed(1) })}
                  </span>
                </div>
                <div style={{ fontSize: '12px', color: '#64748b' }}>{r.snippet}</div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

interface RiskRow {
  contract_id: string;
  title: string;
  state: string;
  overall_score: number;
  risk_level: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  risk_factors_count?: number;
}

function RiskOverviewCard({
  riskOverview,
  onAssess,
  onAnalyze,
  t,
}: {
  riskOverview: OrganizationRiskSummary | null;
  onAssess: (contractId: string) => void;
  onAnalyze: (contractId: string) => void;
  t: (key: string) => string;
}) {
  const rows: RiskRow[] = (riskOverview?.contracts || []).map(c => ({
    contract_id: c.contract_id,
    title: c.title,
    state: '',
    overall_score: c.overall_score,
    risk_level: c.risk_level,
  }));

  return (
    <div style={{ background: '#fff', padding: '24px', borderRadius: '10px', border: '1px solid #e2e8f0', marginBottom: '24px', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid #f1f5f9', paddingBottom: '12px' }}>
        <h3 style={{ fontSize: '16px', margin: 0, display: 'flex', alignItems: 'center', gap: '8px', color: '#0f172a' }}>
          <AlertTriangle size={18} color="#d97706" /> {t('page.intelligence.portfolioRisk')}
        </h3>
        <div style={{ display: 'flex', gap: '20px', fontSize: '14px' }}>
          <span>{t('page.intelligence.contractsAssessed')}: <strong>{riskOverview?.total_contracts_assessed ?? 0}</strong></span>
          <span>{t('page.intelligence.highCritical')}: <strong style={{ color: (riskOverview?.high_or_critical_risk_contracts || 0) > 0 ? '#dc2626' : '#166534' }}>{riskOverview?.high_or_critical_risk_contracts ?? 0}</strong></span>
          <span>{t('page.intelligence.avgScore')}: <strong style={{ color: '#3b82f6' }}>{riskOverview?.average_portfolio_risk_score ?? 0}</strong></span>
        </div>
      </div>

      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', textAlign: 'left' }}>
          <thead>
            <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569', fontSize: '11px', textTransform: 'uppercase' }}>
              <th scope="col" style={{ padding: '10px 12px' }}>Contract</th>
              <th scope="col" style={{ padding: '10px 12px' }}>{t('page.intelligence.score')}</th>
              <th scope="col" style={{ padding: '10px 12px' }}>{t('page.intelligence.riskLevel')}</th>
              <th scope="col" style={{ padding: '10px 12px', textAlign: 'right' }}>{t('page.intelligence.actions')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={4} style={{ padding: '24px', textAlign: 'center', color: '#94a3b8' }}>
                {t('page.intelligence.noContractsToAssess')}
              </td></tr>
            ) : rows.map(c => (
              <tr key={c.contract_id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                <td style={{ padding: '12px', fontWeight: 600, color: '#0f172a' }}>{c.title}</td>
                <td style={{ padding: '12px', fontWeight: 700, color: '#3b82f6' }}>{c.overall_score}</td>
                <td style={{ padding: '12px' }}>
                  <span style={{ padding: '3px 10px', borderRadius: '12px', fontSize: '11px', fontWeight: 700, background: riskStyle(c.risk_level).bg, color: riskStyle(c.risk_level).color }}>
                    {c.risk_level}
                  </span>
                </td>
                <td style={{ padding: '12px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                  <button
                    onClick={() => onAssess(c.contract_id)}
                    style={{ background: '#f1f5f9', color: '#7c3aed', border: '1px solid #e9d5ff', padding: '4px 10px', borderRadius: '6px', fontSize: '11px', fontWeight: 600, cursor: 'pointer', marginRight: '6px' }}
                  >
                    {t('intelligence.assessRisk')}
                  </button>
                  <button
                    onClick={() => onAnalyze(c.contract_id)}
                    style={{ background: '#f1f5f9', color: '#334155', border: '1px solid #cbd5e1', padding: '4px 10px', borderRadius: '6px', fontSize: '11px', fontWeight: 600, cursor: 'pointer' }}
                  >
                    {t('intelligence.analyzeClauses')}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ContractRiskCard({ assessment, onDismiss, t }: { assessment: ContractRiskAssessment; onDismiss: () => void; t: (key: string) => string }) {
  return (
    <div style={{ background: '#fff', padding: '24px', borderRadius: '10px', border: '1px solid #e2e8f0', marginBottom: '24px', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid #f1f5f9', paddingBottom: '12px' }}>
        <h3 style={{ fontSize: '16px', margin: 0, display: 'flex', alignItems: 'center', gap: '8px', color: '#0f172a' }}>
          <AlertTriangle size={18} color="#d97706" /> {t('intelligence.riskAssessment')} — Contract {assessment.entity_id?.slice(0, 8)}
          <span style={{ padding: '3px 10px', borderRadius: '12px', fontSize: '11px', fontWeight: 700, background: riskStyle(assessment.risk_level).bg, color: riskStyle(assessment.risk_level).color }}>
            {assessment.risk_level} · {assessment.overall_score}/100
          </span>
        </h3>
        <button onClick={onDismiss} style={{ background: '#f1f5f9', border: '1px solid #cbd5e1', padding: '4px 10px', borderRadius: '6px', fontSize: '12px', cursor: 'pointer' }}>Dismiss</button>
      </div>
      {assessment.risk_factors?.length === 0 ? (
        <div style={{ color: '#94a3b8', fontSize: '13px' }}>No material risk factors identified for this contract.</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {assessment.risk_factors.map((f: RiskFactor, i: number) => (
            <div key={i} style={{ padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0', borderLeft: `4px solid ${riskStyle(f.severity).color}`, background: '#f8fafc' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                <span style={{ fontWeight: 700, fontSize: '12px', color: '#0f172a' }}>
                  <code style={{ background: '#f1f5f9', padding: '1px 6px', borderRadius: '4px', marginRight: '8px' }}>{f.category}</code>
                  {f.code}
                </span>
                <span style={{ padding: '2px 8px', borderRadius: '10px', fontSize: '10px', fontWeight: 700, background: riskStyle(f.severity).bg, color: riskStyle(f.severity).color }}>
                  {f.severity} · +{f.score_impact}
                </span>
              </div>
              <div style={{ fontSize: '13px', color: '#334155' }}>{f.message}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}