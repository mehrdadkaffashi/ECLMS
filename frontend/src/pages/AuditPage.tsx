import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { api } from '../api';
import { useApp } from '../context/AppContext';
import { downloadAuthenticated } from '../download';
import { toast } from '../toast';
import type { AuditItem } from '../types/api';

interface AuditIntegrityResult {
  checked: number;
  legacy_unhashed: number;
  hash_mismatches: number;
  valid: boolean;
}

const PAGE_SIZE = 50;

export default function AuditPage() {
  const { t } = useTranslation();
  const { token, headers, auditLogs, refreshAudit } = useApp();
  const [integrity, setIntegrity] = useState<AuditIntegrityResult | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [page, setPage] = useState(0);
  const [pagedLogs, setPagedLogs] = useState<AuditItem[] | null>(null);
  const [loadingPage, setLoadingPage] = useState(false);

  const displayedLogs = page === 0 && pagedLogs === null ? auditLogs : (pagedLogs ?? []);

  useEffect(() => {
    if (page === 0) {
      setPagedLogs(null);
      return;
    }
    let cancelled = false;
    setLoadingPage(true);
    api<{ items: AuditItem[] }>(`/api/v1/audit?limit=${PAGE_SIZE}&offset=${page * PAGE_SIZE}`, {}, headers)
      .then(res => {
        if (!cancelled) setPagedLogs(res.items || []);
      })
      .catch(e => {
        if (!cancelled) toast.error(e instanceof Error ? e.message : t('page.audit.integrityError'));
      })
      .finally(() => {
        if (!cancelled) setLoadingPage(false);
      });
    return () => {
      cancelled = true;
    };
  }, [page, headers, t]);

  const handleVerifyIntegrity = async () => {
    setVerifying(true);
    try {
      const result = await api<AuditIntegrityResult>('/api/v1/audit/integrity', {}, headers);
      setIntegrity(result);
      if (result.valid) {
        toast.success(t('page.audit.integrityValidToast', { count: result.checked }));
      } else {
        toast.error(t('page.audit.integrityInvalidToast', { count: result.hash_mismatches }));
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : t('page.audit.integrityError');
      toast.error(msg);
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', gap: '12px', flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ fontSize: '18px', margin: 0 }}>{t('page.audit.title')}</h2>
          <p style={{ fontSize: '13px', color: '#64748b', margin: '4px 0 0' }}>{t('page.audit.subtitle')}</p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button
            onClick={handleVerifyIntegrity}
            disabled={verifying}
            style={{ background: '#0f766e', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: '6px', cursor: verifying ? 'not-allowed' : 'pointer', opacity: verifying ? 0.7 : 1, display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 600 }}
          >
            <ShieldCheck size={14} /> {verifying ? t('page.audit.verifyingIntegrity') : t('page.audit.verifyIntegrity')}
          </button>
          <button
            onClick={() => {
              setPage(0);
              refreshAudit();
            }}
            style={{ background: 'none', border: '1px solid #cbd5e1', padding: '6px 10px', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}
          >
            <RefreshCw size={14} /> {t('common.refresh')}
          </button>
          <button
            onClick={() => downloadAuthenticated('/api/v1/audit/export.csv?limit=500', { Authorization: `Bearer ${token}` }, `audit_export_${Date.now()}.csv`)}
            style={{ background: 'none', border: '1px solid #cbd5e1', padding: '6px 10px', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}
          >
            <Download size={14} /> {t('page.audit.exportCsv')}
          </button>
        </div>
      </div>

      {integrity && (
        <output
          style={{
            marginBottom: '16px',
            padding: '12px 16px',
            borderRadius: '8px',
            border: `1px solid ${integrity.valid ? '#86efac' : '#fca5a5'}`,
            background: integrity.valid ? '#f0fdf4' : '#fef2f2',
            color: integrity.valid ? '#166534' : '#991b1b',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '12px',
            fontSize: '13px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 600 }}>
            {integrity.valid ? <ShieldCheck size={16} /> : <ShieldAlert size={16} />}
            <span>{integrity.valid ? t('page.audit.integrityValid') : t('page.audit.integrityInvalid')}</span>
          </div>
          <div style={{ display: 'flex', gap: '16px', fontSize: '12px' }}>
            <span>{t('page.audit.checkedCount')}: <strong>{integrity.checked}</strong></span>
            <span>{t('page.audit.mismatchesCount')}: <strong>{integrity.hash_mismatches}</strong></span>
            <span>{t('page.audit.legacyCount')}: <strong>{integrity.legacy_unhashed}</strong></span>
          </div>
        </output>
      )}

      <div style={{ background: '#fff', borderRadius: '10px', border: '1px solid #e2e8f0', overflow: 'hidden' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', textAlign: 'left' }}>
          <thead>
            <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569' }}>
              <th scope="col" style={{ padding: '12px 16px' }}>{t('page.audit.timestamp')}</th>
              <th scope="col" style={{ padding: '12px 16px' }}>{t('page.audit.eventType')}</th>
              <th scope="col" style={{ padding: '12px 16px' }}>{t('page.audit.module')}</th>
              <th scope="col" style={{ padding: '12px 16px' }}>{t('page.audit.entity')}</th>
              <th scope="col" style={{ padding: '12px 16px' }}>{t('page.audit.actor')}</th>
            </tr>
          </thead>
          <tbody>
            {displayedLogs.length === 0 ? (
              <tr>
                <td colSpan={5} style={{ padding: '32px', textAlign: 'center', color: '#94a3b8' }}>
                  {loadingPage ? t('common.loading') : t('page.audit.noRecords')}
                </td>
              </tr>
            ) : displayedLogs.map(a => (
              <tr key={a.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                <td style={{ padding: '12px 16px', color: '#64748b', whiteSpace: 'nowrap' }}>{new Date(a.created_at).toLocaleString()}</td>
                <td style={{ padding: '12px 16px' }}><code style={{ background: '#f1f5f9', padding: '2px 6px', borderRadius: '4px', color: '#7c3aed', fontWeight: 600 }}>{a.event_type}</code></td>
                <td style={{ padding: '12px 16px', color: '#334155' }}>{a.source_module}</td>
                <td style={{ padding: '12px 16px', color: '#475569' }}>{a.entity_type ? `${a.entity_type}: ${a.entity_id}` : '-'}</td>
                <td style={{ padding: '12px 16px', color: '#64748b', fontFamily: 'monospace' }}>{a.actor_id || t('page.audit.system')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '12px', fontSize: '13px', color: '#64748b' }}>
        <span>{t('page.audit.pageIndicator', { page: page + 1 })}</span>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            onClick={() => setPage(p => Math.max(0, p - 1))}
            disabled={page === 0 || loadingPage}
            style={{ background: '#fff', border: '1px solid #cbd5e1', padding: '5px 10px', borderRadius: '6px', cursor: page === 0 ? 'not-allowed' : 'pointer', opacity: page === 0 ? 0.5 : 1, display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '12px' }}
          >
            <ChevronLeft size={14} /> {t('page.audit.previousPage')}
          </button>
          <button
            onClick={() => setPage(p => p + 1)}
            disabled={displayedLogs.length < PAGE_SIZE || loadingPage}
            style={{ background: '#fff', border: '1px solid #cbd5e1', padding: '5px 10px', borderRadius: '6px', cursor: displayedLogs.length < PAGE_SIZE ? 'not-allowed' : 'pointer', opacity: displayedLogs.length < PAGE_SIZE ? 0.5 : 1, display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '12px' }}
          >
            {t('page.audit.nextPage')} <ChevronRight size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}
