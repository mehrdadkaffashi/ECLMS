import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Lock, Shield } from 'lucide-react';
import { api } from '../../api';
import { toast } from '../../toast';
import type {
  PermissionDefinition,
  RoleDefinition,
  RolePermissionsResponse,
} from '../../types/api';

interface Props {
  headers: Record<string, string>;
}

export default function RolesPanel({ headers }: Props) {
  const { t } = useTranslation();
  const [roles, setRoles] = useState<RoleDefinition[]>([]);
  const [role, setRole] = useState('CONTRACT_MANAGER');
  const [permissions, setPermissions] = useState<Array<PermissionDefinition & { enabled: boolean }>>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadRoles = async () => {
    try {
      const data = await api<{ roles: RoleDefinition[]; permissions: PermissionDefinition[] }>('/api/v1/identity/roles', {}, headers);
      const list = data.roles || [];
      setRoles(list);
      if (list.length && !list.some(r => r.name === role)) setRole(list[0]?.name || 'CONTRACT_MANAGER');
    } catch (e) {
      console.error(e);
    }
  };

  const loadPermissions = async () => {
    setLoading(true);
    try {
      const data = await api<RolePermissionsResponse>(`/api/v1/identity/roles/${role}/permissions`, {}, headers);
      const enabled = new Set(data.permissions || []);
      setPermissions((data.all_permissions || []).map(p => ({ ...p, enabled: enabled.has(p.code) })));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to load role permissions');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRoles();
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [headers]);

  useEffect(() => {
    loadPermissions();
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [role]);

  const savePermissions = async () => {
    setSaving(true);
    try {
      await api<{ role: string; permissions: string[] }>(`/api/v1/identity/roles/${role}/permissions`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({ permissions: permissions.filter(p => p.enabled).map(p => p.code) }),
      }, headers);
      toast.success('Role permissions updated');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to save permissions');
    } finally {
      setSaving(false);
    }
  };

  const isAdmin = role === 'ADMIN';

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '260px 1fr', gap: '24px' }}>
      <div>
        <h3 style={{ fontSize: '15px', margin: '0 0 12px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Shield size={16} color="#7c3aed" /> {t('page.admin.roles.roleCatalog')}
        </h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {roles.map(r => (
            <button
              key={r.name}
              type="button"
              onClick={() => setRole(r.name)}
              style={{
                display: 'block',
                width: '100%',
                textAlign: 'left',
                padding: '10px 12px',
                borderRadius: '8px',
                border: role === r.name ? '1px solid #c4b5fd' : '1px solid #e2e8f0',
                background: role === r.name ? '#f5f3ff' : '#fff',
                cursor: 'pointer',
              }}
            >
              <strong style={{ fontSize: '13px', color: '#0f172a' }}>{r.name}</strong>
              {r.description && <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>{r.description}</div>}
            </button>
          ))}
        </div>
      </div>

      <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '20px' }}>
        <h3 style={{ margin: '0 0 4px', fontSize: '16px' }}>{t('page.admin.roles.rolePermissions', { role })}</h3>
        <p style={{ color: '#64748b', fontSize: '12px', margin: '0 0 16px' }}>
          {t('page.admin.roles.roleDesc')}
        </p>

        {isAdmin && (
          <div style={{ background: '#fef3c7', color: '#92400e', padding: '10px 12px', borderRadius: '8px', marginBottom: '14px', fontSize: '12px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Lock size={15} /> {t('page.admin.roles.adminProtected')}
          </div>
        )}

        {loading ? (
          <div style={{ color: '#64748b', fontSize: '13px' }}>{t('page.admin.roles.loadingPermissions')}</div>
        ) : permissions.length === 0 ? (
          <div style={{ color: '#94a3b8', fontSize: '13px' }}>{t('page.admin.roles.noPermissions')}</div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px' }}>
            {permissions.map(permission => (
              <label
                key={permission.code}
                style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', padding: '8px', background: '#f8fafc', borderRadius: '6px', fontSize: '12px', cursor: isAdmin ? 'not-allowed' : 'pointer' }}
              >
                <input
                  type="checkbox"
                  aria-label={permission.code}
                  checked={permission.enabled}
                  disabled={isAdmin}
                  onChange={e => setPermissions(permissions.map(p => (p.code === permission.code ? { ...p, enabled: e.target.checked } : p)))}
                />
                <span>
                  <strong>{permission.code}</strong>
                  <br />
                  <span style={{ color: '#64748b' }}>{permission.description}</span>
                </span>
              </label>
            ))}
          </div>
        )}

        <button
          onClick={savePermissions}
          disabled={saving || isAdmin}
          style={{ marginTop: '14px', background: isAdmin ? '#cbd5e1' : '#4338ca', color: '#fff', border: 'none', borderRadius: '7px', padding: '9px 14px', fontWeight: 700, fontSize: '12px', cursor: isAdmin ? 'not-allowed' : 'pointer' }}
        >
          {saving ? 'Saving…' : t('page.admin.roles.savePermissions')}
        </button>
      </div>
    </div>
  );
}