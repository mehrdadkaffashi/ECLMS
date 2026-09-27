import { useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Download,
  FileCheck2,
  Gavel,
  Power,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { api } from '../../api';
import { downloadAuthenticated } from '../../download';
import { toast } from '../../toast';
import type { OffboardingStatus } from '../../types/api';

interface Props {
  headers: Record<string, string>;
  organizationId?: string;
}

const statusPill = (status: string | null) => {
  if (!status) return { background: '#f1f5f9', color: '#475569' };
  if (status === 'purged') return { background: '#fee2e2', color: '#991b1b' };
  if (status === 'archived') return { background: '#e0e7ff', color: '#3730a3' };
  return { background: '#fef3c7', color: '#92400e' };
};

export default function OffboardingPanel({ headers, organizationId }: Props) {
  const [orgId, setOrgId] = useState(organizationId || '');
  const [status, setStatus] = useState<OffboardingStatus | null>(null);
  const [reason, setReason] = useState('');
  const [exportPath, setExportPath] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmPurge, setConfirmPurge] = useState(false);

  const refresh = async () => {
    if (!orgId.trim()) {
      setError('Enter an organization ID first.');
      return;
    }
    setError('');
    try {
      const data = await api<OffboardingStatus>(`/api/v1/identity/organizations/${orgId}/offboarding-status`, {}, headers);
      setStatus(data);
    } catch (e) {
      setStatus(null);
      setError(e instanceof Error ? e.message : 'Failed to load offboarding status');
    }
  };

  const act = async (label: string, fn: () => Promise<unknown>) => {
    setError('');
    setBusy(true);
    try {
      await fn();
      toast.success(`${label} succeeded`);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : `${label} failed`);
    } finally {
      setBusy(false);
    }
  };

  const initiateOffboard = () =>
    act('Offboarding initiated', () =>
      api<unknown>(`/api/v1/identity/organizations/${orgId}/offboard`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ reason: reason.trim() || null }),
      }, headers),
    );

  const completeArchive = () =>
    act('Archive completed', () =>
      api<unknown>(`/api/v1/identity/organizations/${orgId}/archive-complete`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ export_path: exportPath.trim() || `exports/organization_${orgId}.zip` }),
      }, headers),
    );

  const toggleLegalHold = (hold: boolean) =>
    act(hold ? 'Legal hold applied' : 'Legal hold lifted', () =>
      api<unknown>(`/api/v1/identity/organizations/${orgId}/legal-hold`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ hold }),
      }, headers),
    );

  const executePurge = () =>
    act('Purge executed', () =>
      api<unknown>(`/api/v1/identity/organizations/${orgId}/purge`, { method: 'POST' }, headers),
    );

  const exportCsv = () =>
    downloadAuthenticated(`/api/v1/identity/organizations/${orgId}/export`, headers, `organization_${orgId}_export.csv`);

  const offboarded = Boolean(status?.offboarding_status);
  const purged = status?.offboarding_status === 'purged';

  return (
    <div>
      <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '20px', marginBottom: '18px' }}>
        <h3 style={{ margin: '0 0 4px', fontSize: '16px' }}>Tenant offboarding console</h3>
        <p style={{ color: '#64748b', fontSize: '12px', margin: '0 0 16px' }}>
          Initiate offboarding, complete the archive, apply or lift a legal hold, and trigger the retention purge. Every action is recorded in the immutable audit trail.
        </p>

        <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
          <input
            type="text"
            aria-label="Organization ID"
            placeholder="Organization UUID"
            value={orgId}
            onChange={e => setOrgId(e.target.value)}
            style={{ flex: '1 1 280px', padding: '8px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px' }}
          />
          <button
            type="button"
            onClick={refresh}
            style={{ background: '#fff', border: '1px solid #cbd5e1', padding: '8px 14px', borderRadius: '6px', fontSize: '13px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '7px', fontWeight: 600 }}
          >
            <RefreshCw size={14} /> Load status
          </button>
          <button
            type="button"
            onClick={exportCsv}
            disabled={!orgId.trim()}
            style={{ background: '#fff', border: '1px solid #cbd5e1', padding: '8px 14px', borderRadius: '6px', fontSize: '13px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '7px', fontWeight: 600 }}
          >
            <Download size={14} /> Export CSV
          </button>
        </div>
      </div>

      {error && (
        <div style={{ background: '#fee2e2', color: '#991b1b', padding: '12px', borderRadius: '8px', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <AlertTriangle size={16} /> {error}
        </div>
      )}

      {status ? (
        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '20px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid #f1f5f9', paddingBottom: '12px' }}>
            <div>
              <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>ORGANIZATION</div>
              <code style={{ fontSize: '13px', color: '#0f172a' }}>{status.organization_id}</code>
            </div>
            <span style={{ ...statusPill(status.offboarding_status), padding: '5px 12px', borderRadius: '999px', fontSize: '11px', fontWeight: 800 }}>
              {status.offboarding_status || 'ACTIVE'}
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '12px', marginBottom: '20px' }}>
            <Fact label="Offboarded at" value={status.offboarded_at ? new Date(status.offboarded_at).toLocaleString() : '—'} />
            <Fact label="Offboarded by" value={status.offboarded_by || '—'} />
            <Fact label="Reason" value={status.offboarding_reason || '—'} />
            <Fact label="Archive export" value={status.archive_export_path || '—'} />
            <Fact label="Archive completed" value={status.archive_completed_at ? new Date(status.archive_completed_at).toLocaleString() : '—'} />
            <Fact label="Purge scheduled" value={status.purge_scheduled_at ? new Date(status.purge_scheduled_at).toLocaleString() : '—'} />
            <Fact label="Purge executed" value={status.purge_executed_at ? new Date(status.purge_executed_at).toLocaleString() : '—'} />
            <Fact label="Legal hold" value={status.legal_hold ? 'ACTIVE' : 'None'} />
          </div>

          {!offboarded && (
            <div style={{ borderTop: '1px solid #f1f5f9', paddingTop: '16px' }}>
              <h4 style={{ margin: '0 0 10px', fontSize: '14px' }}>1 · Initiate offboarding</h4>
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'flex-end' }}>
                <label style={{ flex: '1 1 260px', fontSize: '12px', fontWeight: 600, color: '#475569' }}>
                  Reason (optional)
                  <input
                    type="text"
                    value={reason}
                    onChange={e => setReason(e.target.value)}
                    placeholder="e.g. Contract ended 2026-09-30"
                    style={{ display: 'block', width: '100%', marginTop: '4px', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box' }}
                  />
                </label>
                <button
                  type="button"
                  onClick={initiateOffboard}
                  disabled={busy}
                  style={{ background: '#d97706', color: '#fff', border: 'none', padding: '9px 14px', borderRadius: '7px', fontWeight: 700, fontSize: '12px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '7px' }}
                >
                  <Power size={14} /> Begin offboarding
                </button>
              </div>
            </div>
          )}

          {offboarded && status.offboarding_status !== 'archived' && !purged && (
            <div style={{ borderTop: '1px solid #f1f5f9', paddingTop: '16px' }}>
              <h4 style={{ margin: '0 0 10px', fontSize: '14px' }}>2 · Complete the archive</h4>
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'flex-end' }}>
                <label style={{ flex: '1 1 260px', fontSize: '12px', fontWeight: 600, color: '#475569' }}>
                  Archive export path
                  <input
                    type="text"
                    value={exportPath}
                    onChange={e => setExportPath(e.target.value)}
                    placeholder="exports/organization_<id>.zip"
                    style={{ display: 'block', width: '100%', marginTop: '4px', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box' }}
                  />
                </label>
                <button
                  type="button"
                  onClick={completeArchive}
                  disabled={busy}
                  style={{ background: '#4338ca', color: '#fff', border: 'none', padding: '9px 14px', borderRadius: '7px', fontWeight: 700, fontSize: '12px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '7px' }}
                >
                  <Archive size={14} /> Mark archive complete
                </button>
              </div>
            </div>
          )}

          {offboarded && !purged && (
            <div style={{ borderTop: '1px solid #f1f5f9', paddingTop: '16px', marginTop: '16px' }}>
              <h4 style={{ margin: '0 0 10px', fontSize: '14px' }}>3 · Retention controls</h4>
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                {status.legal_hold ? (
                  <button
                    type="button"
                    onClick={() => toggleLegalHold(false)}
                    disabled={busy}
                    style={{ background: '#0f766e', color: '#fff', border: 'none', padding: '9px 14px', borderRadius: '7px', fontWeight: 700, fontSize: '12px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '7px' }}
                  >
                    <Gavel size={14} /> Lift legal hold
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => toggleLegalHold(true)}
                    disabled={busy}
                    style={{ background: '#fef3c7', color: '#92400e', border: '1px solid #fde68a', padding: '9px 14px', borderRadius: '7px', fontWeight: 700, fontSize: '12px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '7px' }}
                  >
                    <ShieldAlert size={14} /> Apply legal hold
                  </button>
                )}

                {confirmPurge ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontSize: '11px', color: '#b91c1c', fontWeight: 700 }}>Purge is irreversible. Continue?</span>
                    <button
                      type="button"
                      onClick={() => { executePurge(); setConfirmPurge(false); }}
                      disabled={busy}
                      style={{ background: '#b91c1c', color: '#fff', border: 'none', padding: '9px 14px', borderRadius: '7px', fontWeight: 700, fontSize: '12px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '7px' }}
                    >
                      <Trash2 size={14} /> Confirm purge
                    </button>
                    <button type="button" onClick={() => setConfirmPurge(false)} style={{ background: '#fff', border: '1px solid #cbd5e1', padding: '9px 14px', borderRadius: '7px', fontSize: '12px', cursor: 'pointer' }}>
                      Cancel
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmPurge(true)}
                    disabled={busy || status.legal_hold}
                    title={status.legal_hold ? 'Legal hold blocks the purge' : 'Permanently delete tenant data'}
                    style={{ background: status.legal_hold ? '#e2e8f0' : '#fee2e2', color: '#991b1b', border: '1px solid #fecaca', padding: '9px 14px', borderRadius: '7px', fontWeight: 700, fontSize: '12px', cursor: status.legal_hold ? 'not-allowed' : 'pointer', display: 'inline-flex', alignItems: 'center', gap: '7px' }}
                  >
                    <Trash2 size={14} /> Trigger purge now
                  </button>
                )}
              </div>
              {status.legal_hold && (
                <div style={{ marginTop: '10px', fontSize: '11px', color: '#92400e', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <ShieldAlert size={13} /> A legal hold blocks the purge until it is lifted.
                </div>
              )}
            </div>
          )}

          {purged && (
            <div style={{ marginTop: '16px', background: '#fee2e2', color: '#991b1b', padding: '12px', borderRadius: '8px', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px' }}>
              <FileCheck2 size={16} /> This organization has been purged. The record remains for audit purposes only.
            </div>
          )}
        </div>
      ) : (
        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '40px', textAlign: 'center', color: '#64748b' }}>
          Enter an organization ID and load its status to begin.
        </div>
      )}
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 600 }}>{label}</div>
      <div style={{ fontSize: '13px', color: '#0f172a', marginTop: '2px', wordBreak: 'break-word' }}>{value}</div>
    </div>
  );
}