import { useState } from 'react';
import { GitCompare } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { api } from '../api';
import { diffStats, diffWords, stripHtml } from '../utils/textDiff';
import DiffView from './DiffView';
import { Card, StatusBadge } from './ui';

interface VersionOption {
  id: string;
  version_number: number;
  created_at: string;
  is_active: boolean;
}

interface DiffResponse {
  contract_id: string;
  version_a: { id: string; version_number: number; content: string | null };
  version_b: { id: string; version_number: number; content: string | null };
}

interface Props {
  contractId: string;
  versions: VersionOption[];
  headers: Record<string, string>;
}

/**
 * Version-to-version comparison panel backed by
 * GET /api/v1/intelligence/diff/{contract_id}/{version_a}/{version_b}.
 */
export default function ContractVersionDiffPanel({ contractId, versions, headers }: Props) {
  const { t } = useTranslation();
  const sorted = [...versions].sort((a, b) => a.version_number - b.version_number);
  const defaultB = sorted.at(-1)?.id || '';
  const defaultA = sorted.length >= 2 ? sorted.at(-2)!.id : defaultB;

  const [versionA, setVersionA] = useState(defaultA);
  const [versionB, setVersionB] = useState(defaultB);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<DiffResponse | null>(null);

  if (sorted.length < 2) return null;

  const compare = async () => {
    const idA = versionA || defaultA;
    const idB = versionB || defaultB;
    if (!idA || !idB || idA === idB) {
      setError(t('workspace.diff.pickDifferent'));
      return;
    }
    setLoading(true);
    setError('');
    try {
      const data = await api<DiffResponse>(`/api/v1/intelligence/diff/${contractId}/${idA}/${idB}`, {}, headers);
      setResult(data);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t('workspace.diff.error'));
    } finally {
      setLoading(false);
    }
  };

  const segments = result
    ? diffWords(stripHtml(result.version_a.content || ''), stripHtml(result.version_b.content || ''))
    : [];
  const stats = result ? diffStats(segments) : null;

  return (
    <Card>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginBottom: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <GitCompare size={16} color="var(--color-accent)" />
          <h3 style={{ fontSize: '15px', margin: 0 }}>{t('workspace.diff.title')}</h3>
        </div>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
          <select
            aria-label={t('workspace.diff.baseVersion')}
            value={versionA || defaultA}
            onChange={e => setVersionA(e.target.value)}
            style={{ padding: '6px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--color-border-strong)', fontSize: '12.5px' }}
          >
            {sorted.map(v => (
              <option key={v.id} value={v.id}>v{v.version_number}{v.is_active ? ' ★' : ''}</option>
            ))}
          </select>
          <span style={{ color: 'var(--color-text-muted)', fontSize: '12px' }}>→</span>
          <select
            aria-label={t('workspace.diff.targetVersion')}
            value={versionB || defaultB}
            onChange={e => setVersionB(e.target.value)}
            style={{ padding: '6px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--color-border-strong)', fontSize: '12.5px' }}
          >
            {sorted.map(v => (
              <option key={v.id} value={v.id}>v{v.version_number}{v.is_active ? ' ★' : ''}</option>
            ))}
          </select>
          <button
            type="button"
            className="topbar-btn"
            onClick={() => void compare()}
            disabled={loading}
            style={{ background: 'var(--color-accent)', borderColor: 'var(--color-accent)', color: '#fff', fontWeight: 600 }}
          >
            {loading ? t('common.loading') : t('workspace.diff.compare')}
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" style={{ padding: '8px 12px', borderRadius: 'var(--radius-sm)', background: 'var(--color-danger-bg)', color: 'var(--color-danger-fg)', fontSize: '12.5px', marginBottom: '10px' }}>
          {error}
        </div>
      )}

      {result && stats && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
            <StatusBadge tone="neutral">v{result.version_a.version_number} → v{result.version_b.version_number}</StatusBadge>
            <StatusBadge tone="success">+{stats.added}</StatusBadge>
            <StatusBadge tone="danger">−{stats.removed}</StatusBadge>
          </div>
          <div style={{ padding: '12px', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', background: 'var(--color-bg)', maxHeight: '360px', overflow: 'auto' }}>
            <DiffView segments={segments} />
          </div>
        </div>
      )}
    </Card>
  );
}
