import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyRound, UserPlus } from 'lucide-react';
import { api } from '../../api';
import { useApp } from '../../context/AppContext';
import { toast } from '../../toast';
import type { RoleDefinition, User } from '../../types/api';

interface Props {
  headers: Record<string, string>;
}

const ROLES = [
  'ADMIN',
  'EXECUTIVE_AUTHORITY',
  'CONTRACT_MANAGER',
  'CONTRACT_ADVISOR',
  'LEGAL',
  'FINANCE',
  'CONTRACT_REQUESTER',
  'TECHNICAL_REVIEWER',
  'COMPLIANCE',
  'AUDITOR',
  'VIEWER',
];

export default function UsersPanel({ headers }: Props) {
  const { t } = useTranslation();
  const { users, roleOptions, refreshUsers } = useApp();

  const [newUsername, setNewUsername] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState('CONTRACT_MANAGER');

  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editRoles, setEditRoles] = useState<string[]>(['VIEWER']);
  const [resetPassword, setResetPassword] = useState('');
  const [confirmDeactivateId, setConfirmDeactivateId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const roleList: RoleDefinition[] = roleOptions.length
    ? roleOptions
    : ROLES.map(name => ({ id: name, name }));

  const selected = users.find(u => u.id === selectedUserId) || null;

  const createUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api<unknown>('/api/v1/identity/users', {
        method: 'POST',
        headers,
        body: JSON.stringify({ username: newUsername, email: newEmail, full_name: newFullName, password: newPassword, role: newRole }),
      }, headers);
      setNewUsername('');
      setNewEmail('');
      setNewFullName('');
      setNewPassword('');
      await refreshUsers();
      toast.success('User created successfully');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'User creation failed');
    } finally {
      setBusy(false);
    }
  };

  const selectUser = (u: User) => {
    setSelectedUserId(u.id);
    setEditName(u.full_name);
    setEditEmail(u.email);
    setEditRoles(u.roles?.length ? [...u.roles] : ['VIEWER']);
    setResetPassword('');
  };

  const toggleRole = (roleName: string) => {
    setEditRoles(prev => {
      if (prev.includes(roleName)) {
        return prev.length > 1 ? prev.filter(r => r !== roleName) : prev;
      }
      return [...prev, roleName];
    });
  };

  const act = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      await refreshUsers();
      toast.success(label);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Action failed');
    } finally {
      setBusy(false);
    }
  };

  const saveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUserId) return;
    act('User details saved', () =>
      api<unknown>(`/api/v1/identity/users/${selectedUserId}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ full_name: editName, email: editEmail }),
      }, headers),
    );
  };

  const saveRole = () => {
    if (!selectedUserId || editRoles.length === 0) return;
    act('Roles updated', () =>
      api<unknown>(`/api/v1/identity/users/${selectedUserId}/roles`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({ roles: editRoles }),
      }, headers),
    );
  };

  const replacePassword = () => {
    if (!selectedUserId) return;
    if (resetPassword.length < 8) {
      toast.error('Password must be at least 8 characters.');
      return;
    }
    act('Password replaced', () =>
      api<unknown>(`/api/v1/identity/users/${selectedUserId}/password`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ password: resetPassword }),
      }, headers),
    );
    setResetPassword('');
  };

  const setStatus = (userId: string, isActive: boolean) => {
    act(isActive ? 'User restored' : 'User deactivated', () =>
      api<unknown>(`/api/v1/identity/users/${userId}/status`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ is_active: isActive }),
      }, headers),
    );
    setConfirmDeactivateId(null);
  };

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 380px', gap: '24px' }}>
      <div>
        <h3 style={{ fontSize: '15px', margin: '0 0 4px' }}>{t('page.admin.users.userLifecycle')}</h3>
        <p style={{ color: '#64748b', fontSize: '12px', margin: '0 0 14px' }}>
          {t('page.admin.users.userLifecycleDesc')}
        </p>
        <div style={{ background: '#fff', borderRadius: '10px', border: '1px solid #e2e8f0', overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', textAlign: 'left' }}>
            <thead>
              <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569', fontSize: '11px', textTransform: 'uppercase' }}>
                <th scope="col" style={{ padding: '10px 14px' }}>{t('page.admin.users.name')}</th>
                <th scope="col" style={{ padding: '10px 14px' }}>{t('page.admin.users.roles')}</th>
                <th scope="col" style={{ padding: '10px 14px' }}>{t('page.admin.users.status')}</th>
                <th scope="col" style={{ padding: '10px 14px' }}>{t('page.admin.users.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {users.map(u => (
                <tr key={u.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                  <td style={{ padding: '12px 14px' }}>
                    <div style={{ fontWeight: 600, color: '#0f172a' }}>{u.full_name}</div>
                    <div style={{ fontSize: '11px', color: '#64748b' }}>{u.username} · {u.email}</div>
                  </td>
                  <td style={{ padding: '12px 14px' }}>
                    {u.roles?.map(r => (
                      <span key={r} style={{ background: '#e0e7ff', color: '#3730a3', fontSize: '10px', padding: '2px 7px', borderRadius: '10px', fontWeight: 700, marginRight: '4px' }}>{r}</span>
                    ))}
                  </td>
                  <td style={{ padding: '12px 14px', color: u.is_active === false ? '#b91c1c' : '#166534', fontWeight: 700, fontSize: '12px' }}>{u.is_active === false ? 'Inactive' : 'Active'}</td>
                  <td style={{ padding: '12px 14px', whiteSpace: 'nowrap' }}>
                    <button type="button" onClick={() => selectUser(u)} style={{ marginRight: '6px', border: '1px solid #cbd5e1', background: '#fff', padding: '5px 9px', borderRadius: '5px', cursor: 'pointer', fontSize: '12px' }}>{t('page.admin.users.manage')}</button>
                    {u.is_active === false ? (
                      <button type="button" onClick={() => setStatus(u.id, true)} style={{ border: '1px solid #86efac', background: '#f0fdf4', color: '#166534', padding: '5px 9px', borderRadius: '5px', cursor: 'pointer', fontSize: '12px' }}>{t('page.admin.users.restore')}</button>
                    ) : confirmDeactivateId === u.id ? (
                      <>
                        <button type="button" onClick={() => setStatus(u.id, false)} style={{ border: '1px solid #fca5a5', background: '#fef2f2', color: '#b91c1c', padding: '5px 9px', borderRadius: '5px', cursor: 'pointer', fontSize: '12px' }}>{t('page.admin.users.confirm')}</button>
                        <button type="button" onClick={() => setConfirmDeactivateId(null)} style={{ marginLeft: '4px', border: 0, background: 'transparent', cursor: 'pointer', fontSize: '12px' }}>{t('page.admin.users.cancel')}</button>
                      </>
                    ) : (
                      <button type="button" onClick={() => setConfirmDeactivateId(u.id)} style={{ border: '1px solid #fecaca', background: '#fff', color: '#b91c1c', padding: '5px 9px', borderRadius: '5px', cursor: 'pointer', fontSize: '12px' }}>{t('page.admin.users.deactivate')}</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {selected && (
          <div style={{ background: '#fff', padding: '18px', borderRadius: '10px', border: '1px solid #ddd6fe', marginTop: '14px' }}>
            <h4 style={{ margin: '0 0 12px', fontSize: '14px' }}>Manage {selected.full_name}</h4>
            <form onSubmit={saveProfile} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: '10px', alignItems: 'end' }}>
              <label style={{ fontSize: '11px', fontWeight: 600, color: '#475569' }}>{t('page.admin.users.fullName')}
                <input value={editName} onChange={e => setEditName(e.target.value)} required style={{ display: 'block', width: '100%', marginTop: 4, padding: '8px', boxSizing: 'border-box', border: '1px solid #cbd5e1', borderRadius: '6px' }} />
              </label>
              <label style={{ fontSize: '11px', fontWeight: 600, color: '#475569' }}>{t('page.admin.users.email')}
                <input type="email" value={editEmail} onChange={e => setEditEmail(e.target.value)} required style={{ display: 'block', width: '100%', marginTop: 4, padding: '8px', boxSizing: 'border-box', border: '1px solid #cbd5e1', borderRadius: '6px' }} />
              </label>
              <button type="submit" disabled={busy} style={{ background: '#4338ca', color: '#fff', border: 0, padding: '9px 12px', borderRadius: '5px', cursor: 'pointer', fontSize: '12px', fontWeight: 700 }}>{t('page.admin.users.saveDetails')}</button>
            </form>
            <div style={{ display: 'grid', gap: '12px', marginTop: '12px' }}>
              <fieldset style={{ border: '1px solid var(--color-border)', borderRadius: '8px', padding: '10px 12px', margin: 0 }}>
                <legend style={{ fontSize: '11px', fontWeight: 600, color: '#475569', padding: '0 4px' }}>{t('page.admin.users.roles')}</legend>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 14px' }}>
                  {roleList.map(r => (
                    <label key={r.name} style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '12px', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={editRoles.includes(r.name)}
                        onChange={() => toggleRole(r.name)}
                      />
                      <span>{r.name}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '10px', alignItems: 'end' }}>
                <label style={{ fontSize: '11px', fontWeight: 600, color: '#475569' }}>New password
                  <input type="password" value={resetPassword} onChange={e => setResetPassword(e.target.value)} placeholder={t('page.admin.users.newPasswordPlaceholder')} style={{ display: 'block', width: '100%', marginTop: 4, padding: '8px', boxSizing: 'border-box', border: '1px solid #cbd5e1', borderRadius: '6px' }} />
                </label>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <button type="button" onClick={saveRole} disabled={busy} style={{ background: '#0f766e', color: '#fff', border: 0, padding: '9px 12px', borderRadius: '5px', cursor: 'pointer', fontSize: '12px', fontWeight: 700 }}>{t('page.admin.users.saveRole')}</button>
                  <button type="button" onClick={replacePassword} disabled={busy} style={{ background: '#7c3aed', color: '#fff', border: 0, padding: '9px 12px', borderRadius: '5px', cursor: 'pointer', fontSize: '12px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '6px' }}><KeyRound size={13} /> Replace</button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      <div style={{ background: '#fff', padding: '20px', borderRadius: '12px', border: '1px solid #e2e8f0' }}>
        <h3 style={{ fontSize: '15px', margin: '0 0 14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <UserPlus size={16} color="#7c3aed" /> {t('page.admin.users.provisionUser')}
        </h3>
        <form onSubmit={createUser} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <label style={{ fontSize: '11px', fontWeight: 600, color: '#475569' }}>{t('page.admin.users.username')}
            <input type="text" value={newUsername} onChange={e => setNewUsername(e.target.value)} required placeholder="e.g. jmanager" style={{ display: 'block', width: '100%', marginTop: 4, padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box' }} />
          </label>
          <label style={{ fontSize: '11px', fontWeight: 600, color: '#475569' }}>{t('page.admin.users.email')}
            <input type="email" value={newEmail} onChange={e => setNewEmail(e.target.value)} required placeholder="user@eclms.local" style={{ display: 'block', width: '100%', marginTop: 4, padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box' }} />
          </label>
          <label style={{ fontSize: '11px', fontWeight: 600, color: '#475569' }}>{t('page.admin.users.fullName')}
            <input type="text" value={newFullName} onChange={e => setNewFullName(e.target.value)} required placeholder="Jane Manager" style={{ display: 'block', width: '100%', marginTop: 4, padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box' }} />
          </label>
          <label style={{ fontSize: '11px', fontWeight: 600, color: '#475569' }}>{t('page.admin.users.password')}
            <input type="password" value={newPassword} onChange={e => setNewPassword(e.target.value)} required style={{ display: 'block', width: '100%', marginTop: 4, padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box' }} />
          </label>
          <label style={{ fontSize: '11px', fontWeight: 600, color: '#475569' }}>{t('page.admin.users.role')}
            <select value={newRole} onChange={e => setNewRole(e.target.value)} style={{ display: 'block', width: '100%', marginTop: 4, padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', background: '#fff' }}>
              {roleList.map(r => <option key={r.name} value={r.name}>{r.name}</option>)}
            </select>
          </label>
          <button type="submit" disabled={busy} style={{ background: '#7c3aed', color: '#fff', border: 'none', padding: '10px', borderRadius: '6px', fontWeight: 700, fontSize: '13px', cursor: 'pointer' }}>
            {t('page.admin.users.createUser')}
          </button>
        </form>
      </div>
    </div>
  );
}