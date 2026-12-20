import { Activity, CheckCircle2, Download, FileText, GitBranch, RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from '../toast';
import { useApp } from '../context/AppContext';
import { downloadAuthenticated } from '../download';
import { DonutChart, HorizontalBarChart, TrendBarChart } from '../components/Charts';
import type { ReportingOverview } from '../types/api';

export default function ReportingPage() {
  const { t } = useTranslation();
  const { headers, reporting, reportingError, refreshReporting } = useApp();

  const handleDownloadCsv = async () => {
    try {
      await downloadAuthenticated('/api/v1/reporting/export.csv', headers, 'eclms-report.csv');
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : t('page.reporting.loadError'));
    }
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', gap: '12px', flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ fontSize: '18px', margin: 0 }}>{t('page.reporting.title')}</h2>
          <p style={{ fontSize: '13px', color: '#64748b', margin: '4px 0 0' }}>{t('page.reporting.subtitle')}</p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button onClick={refreshReporting} style={{ background: 'none', border: '1px solid #cbd5e1', padding: '6px 10px', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}>
            <RefreshCw size={14} /> {t('page.reporting.refreshAnalytics')}
          </button>
          <button onClick={() => void handleDownloadCsv()} style={{ background: 'var(--color-accent)', color: '#fff', border: 'none', padding: '6px 10px', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 600 }}>
            <Download size={14} /> {t('page.reporting.downloadCsv')}
          </button>
        </div>
      </div>

      {reportingError && (
        <div role="alert" style={{ background: 'var(--color-danger-bg)', color: 'var(--color-danger-fg)', padding: '12px 14px', borderRadius: '8px', marginBottom: '16px', fontSize: '13px' }}>
          {reportingError}
        </div>
      )}

      {!reporting ? (
        <div style={{ background: 'var(--color-surface)', padding: '48px', textAlign: 'center', borderRadius: '10px', border: '1px solid var(--color-border)', color: 'var(--color-text-muted)' }}>
          {reportingError ? t('page.reporting.loadError') : t('page.reporting.loadingReport')}
        </div>
      ) : (
        <>
          <ReportingCharts reporting={reporting} t={t} />
          <ReportingCards reporting={reporting} t={t} />
        </>
      )}
    </div>
  );
}

function ReportingCards({ reporting, t }: { reporting: ReportingOverview; t: (key: string) => string }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '24px' }}>
      <div style={{ background: '#fff', padding: '24px', borderRadius: '10px', border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid #f1f5f9', paddingBottom: '12px' }}>
          <h3 style={{ fontSize: '16px', margin: 0, display: 'flex', alignItems: 'center', gap: '8px', color: '#0f172a' }}>
            <FileText size={18} color="#7c3aed" /> {t('page.reporting.contractAnalytics')}
          </h3>
          <span style={{ fontSize: '20px', fontWeight: 700, color: '#7c3aed' }}>{reporting.contracts?.total_contracts || 0} Total</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '16px', marginBottom: '16px' }}>
          <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>{t('page.reporting.activeContracts')}</div>
            <div style={{ fontSize: '22px', fontWeight: 700, color: '#166534', marginTop: '4px' }}>{reporting.contracts?.active || 0}</div>
          </div>
          <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>{t('page.reporting.avgLifecycle')}</div>
            <div style={{ fontSize: '22px', fontWeight: 700, color: '#3b82f6', marginTop: '4px' }}>{reporting.contracts?.avg_lifecycle_days ?? 'N/A'}</div>
          </div>
        </div>
        <div style={{ fontSize: '13px', fontWeight: 600, color: '#475569', marginBottom: '8px' }}>{t('page.reporting.distributionByState')}</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          {Object.entries(reporting.contracts?.by_state || {}).map(([state, count]) => (
            <span key={state} style={{ background: '#f1f5f9', padding: '4px 10px', borderRadius: '12px', fontSize: '12px', color: '#334155' }}>
              <strong>{state}</strong>: {count as number}
            </span>
          ))}
        </div>
      </div>

      <div style={{ background: '#fff', padding: '24px', borderRadius: '10px', border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid #f1f5f9', paddingBottom: '12px' }}>
          <h3 style={{ fontSize: '16px', margin: 0, display: 'flex', alignItems: 'center', gap: '8px', color: '#0f172a' }}>
            <GitBranch size={18} color="#7c3aed" /> {t('page.reporting.workflowEngine')}
          </h3>
          <span style={{ fontSize: '20px', fontWeight: 700, color: '#7c3aed' }}>{reporting.workflows?.total_workflows || 0} Total</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '16px', marginBottom: '16px' }}>
          <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>{t('page.reporting.avgStepDuration')}</div>
            <div style={{ fontSize: '22px', fontWeight: 700, color: '#3b82f6', marginTop: '4px' }}>{reporting.workflows?.avg_step_days ?? 0} days</div>
          </div>
          <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>{t('page.reporting.approvedRatio')}</div>
            <div style={{ fontSize: '22px', fontWeight: 700, color: '#166534', marginTop: '4px' }}>
              {reporting.workflows?.total_workflows ? Math.round(((reporting.workflows?.by_status?.APPROVED || 0) / reporting.workflows.total_workflows) * 100) : 0}%
            </div>
          </div>
        </div>
        <div style={{ fontSize: '13px', fontWeight: 600, color: '#475569', marginBottom: '8px' }}>{t('page.reporting.statusBreakdown')}</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          {Object.entries(reporting.workflows?.by_status || {}).map(([status, count]) => (
            <span key={status} style={{ background: '#f1f5f9', padding: '4px 10px', borderRadius: '12px', fontSize: '12px', color: '#334155' }}>
              <strong>{status}</strong>: {count as number}
            </span>
          ))}
        </div>
      </div>

      <div style={{ background: '#fff', padding: '24px', borderRadius: '10px', border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid #f1f5f9', paddingBottom: '12px' }}>
          <h3 style={{ fontSize: '16px', margin: 0, display: 'flex', alignItems: 'center', gap: '8px', color: '#0f172a' }}>
            <CheckCircle2 size={18} color="#7c3aed" /> {t('page.reporting.obligationTracking')}
          </h3>
          <span style={{ fontSize: '20px', fontWeight: 700, color: '#7c3aed' }}>{reporting.obligations?.total_obligations || 0} Total</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '16px', marginBottom: '16px' }}>
          <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>{t('page.reporting.overdueObligations')}</div>
            <div style={{ fontSize: '22px', fontWeight: 700, color: reporting.obligations?.overdue ? '#dc2626' : '#166534', marginTop: '4px' }}>
              {reporting.obligations?.overdue || 0}
            </div>
          </div>
          <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>{t('page.reporting.slaCompliance')}</div>
            <div style={{ fontSize: '22px', fontWeight: 700, color: '#3b82f6', marginTop: '4px' }}>
              {reporting.obligations?.sla_compliance_rate !== null && reporting.obligations?.sla_compliance_rate !== undefined ? `${Math.round(reporting.obligations.sla_compliance_rate * 100)}%` : 'N/A'}
            </div>
          </div>
        </div>
        <div style={{ fontSize: '13px', fontWeight: 600, color: '#475569', marginBottom: '8px' }}>{t('page.reporting.obligationStatuses')}</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          {Object.entries(reporting.obligations?.by_status || {}).map(([st, cnt]) => (
            <span key={st} style={{ background: '#f1f5f9', padding: '4px 10px', borderRadius: '12px', fontSize: '12px', color: '#334155' }}>
              <strong>{st}</strong>: {cnt as number}
            </span>
          ))}
        </div>
      </div>

      <div style={{ background: '#fff', padding: '24px', borderRadius: '10px', border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid #f1f5f9', paddingBottom: '12px' }}>
          <h3 style={{ fontSize: '16px', margin: 0, display: 'flex', alignItems: 'center', gap: '8px', color: '#0f172a' }}>
            <Activity size={18} color="#7c3aed" /> {t('page.reporting.financialExposure')}
          </h3>
          <span style={{ fontSize: '18px', fontWeight: 700, color: '#7c3aed' }}>
            {Object.keys(reporting.finances?.by_currency || {}).length === 1
              ? `${Object.keys(reporting.finances?.by_currency || {})[0]} ${(reporting.finances?.total_value || 0).toLocaleString()}`
              : (reporting.finances?.total_value || 0).toLocaleString()}
          </span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px', marginBottom: '16px' }}>
          <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 600 }}>{t('page.reporting.totalPaid')}</div>
            <div style={{ fontSize: '18px', fontWeight: 700, color: '#166534', marginTop: '4px' }}>{(reporting.finances?.paid || 0).toLocaleString()}</div>
          </div>
          <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 600 }}>{t('page.reporting.activeExposure')}</div>
            <div style={{ fontSize: '18px', fontWeight: 700, color: '#d97706', marginTop: '4px' }}>{(reporting.finances?.active_exposure || 0).toLocaleString()}</div>
          </div>
          <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 600 }}>{t('page.reporting.completionRate')}</div>
            <div style={{ fontSize: '18px', fontWeight: 700, color: '#3b82f6', marginTop: '4px' }}>
              {reporting.finances?.payment_completion_rate !== null && reporting.finances?.payment_completion_rate !== undefined ? `${Math.round(reporting.finances.payment_completion_rate * 100)}%` : '0%'}
            </div>
          </div>
        </div>
        {Object.keys(reporting.finances?.by_currency || {}).length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
            {Object.entries(reporting.finances?.by_currency || {}).map(([code, bucket]) => (
              <span key={code} style={{ background: '#f1f5f9', padding: '4px 10px', borderRadius: '12px', fontSize: '12px', color: '#334155' }}>
                <strong>{code}</strong>: {(bucket.active_exposure || 0).toLocaleString()} open / {(bucket.paid || 0).toLocaleString()} paid
              </span>
            ))}
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#64748b', background: '#f8fafc', padding: '8px 12px', borderRadius: '6px' }}>
          <span>{t('page.reporting.scheduledInstallments')}: <strong>{reporting.finances?.total_payments || 0}</strong></span>
          <span>{t('page.reporting.overduePayments')}: <strong style={{ color: reporting.finances?.overdue_payments ? '#dc2626' : '#166534' }}>{reporting.finances?.overdue_payments || 0}</strong></span>
        </div>
      </div>
    </div>
  );
}


function ReportingCharts({ reporting, t }: { reporting: ReportingOverview; t: (key: string) => string }) {
  const contractStateData = Object.entries(reporting.contracts?.by_state || {}).map(([label, value]) => ({
    label,
    value: Number(value) || 0,
  }));
  const financialData = [
    { label: t('page.reporting.paidAmount'), value: Number(reporting.finances?.paid_amount ?? reporting.finances?.paid ?? 0), color: '#059669' },
    { label: t('page.reporting.activeExposure'), value: Number(reporting.finances?.active_exposure ?? 0), color: '#2563eb' },
    { label: t('page.reporting.overdueAmount'), value: Number(reporting.finances?.overdue_amount ?? 0), color: '#dc2626' },
  ];

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '20px', marginBottom: '24px' }}>
      <div style={{ background: '#fff', padding: '20px', borderRadius: '10px', border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
        <h3 style={{ fontSize: '15px', margin: '0 0 14px', color: '#0f172a' }}>{t('page.reporting.distributionByState')}</h3>
        <DonutChart data={contractStateData} title={t('page.reporting.distributionByState')} emptyLabel={t('page.reporting.noChartData')} />
      </div>

      <div style={{ background: '#fff', padding: '20px', borderRadius: '10px', border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
        <h3 style={{ fontSize: '15px', margin: '0 0 14px', color: '#0f172a' }}>{t('page.reporting.financialBreakdown')}</h3>
        <HorizontalBarChart data={financialData} title={t('page.reporting.financialBreakdown')} emptyLabel={t('page.reporting.noChartData')} />
      </div>

      {reporting.trends && reporting.trends.length > 0 && (
        <div style={{ background: '#fff', padding: '20px', borderRadius: '10px', border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.05)', gridColumn: '1 / -1' }}>
          <h3 style={{ fontSize: '15px', margin: '0 0 14px', color: '#0f172a' }}>{t('page.reporting.monthlyTrends')}</h3>
          <TrendBarChart
            trends={reporting.trends}
            title={t('page.reporting.monthlyTrends')}
            emptyLabel={t('page.reporting.noChartData')}
            contractsLabel={t('page.reporting.contractsCreated')}
            obligationsLabel={t('page.reporting.obligationsDue')}
          />
        </div>
      )}
    </div>
  );
}
