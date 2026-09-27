import { useState } from 'react';
import { UserPlus } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api } from '../api';
import type { RoleDefinition, User } from '../types/api';

export default function UsersPage() {
  const { headers, users, refreshUsers, roleOptions } = useApp();

  const [newUsername, setNewUsername] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState('CONTRACT_MANAGER');

  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [userEditName, setUserEditName] = useState('');
  const [userEditEmail, setUserEditEmail] = useState('');
  const [userEditRole, setUserEditRole] = useState('VIEWER');
  const [userResetPassword, setUserResetPassword] = useState('');
  const [userMessage, setUserMessage] = useState('');
  const [confirmDeactivateId, setConfirmDeactivateId] = useState<string | null>(null);

  const fallbackRoles: RoleDefinition[] = [
    { id: 'CONTRACT_MANAGER', name: 'CONTRACT_MANAGER' },
    { id: 'ADMIN', name: 'ADMIN' },
    { id: 'VIEWER', name: 'VIEWER' },
    { id: 'LEGAL', name: 'LEGAL' },
    { id: 'FINANCE', name: 'FINANCE' },
    { id: 'CONTRACT_ADVISOR', name: 'CONTRACT_ADVISOR' },
  ];

  const roleList = roleOptions.length ? roleOptions : fallbackRoles;

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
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
    } catch (e) {
      setUserMessage(e instanceof Error ? e.message : 'User creation failed');
    }
  };

  const selectUserForEdit = (u: User) => {
    setSelectedUserId(u.id);
    setUserEditName(u.full_name);
    setUserEditEmail(u.email);
    setUserEditRole(u.roles?.[0] || 'VIEWER');
    setUserResetPassword('');
    setUserMessage('');
  };

  const handleUserAction = async (path: string, options: RequestInit, message: string) => {
    try {
      await api<unknown>(path, { ...options, headers }, headers);
      await refreshUsers();
      setUserMessage(message);
    } catch (e) {
      setUserMessage(e instanceof Error ? e.message : 'User action failed');
    }
  };

  const saveUserProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUserId) return;
    await handleUserAction(
      `/api/v1/identity/users/${selectedUserId}`,
      { method: 'PATCH', body: JSON.stringify({ full_name: userEditName, email: userEditEmail }) },
      'User details saved.',
    );
  };

  const saveUserRole = async () => {
    if (!selectedUserId) return;
    await handleUserAction(
      `/api/v1/identity/users/${selectedUserId}/roles`,
      { method: 'PUT', body: JSON.stringify({ roles: [userEditRole] }) },
      'Role updated.',
    );
  };

  const resetSelectedPassword = async () => {
    if (!selectedUserId || userResetPassword.length < 8) {
      setUserMessage('Password must be at least 8 characters.');
      return;
    }
    await handleUserAction(
      `/api/v1/identity/users/${selectedUserId}/password`,
      { method: 'POST', body: JSON.stringify({ password: userResetPassword }) },
      'Password replaced.',
    );
    setUserResetPassword('');
  };

  const setSelectedStatus = async (userId: string, isActive: boolean) => {
    await handleUserAction(
      `/api/v1/identity/users/${userId}/status`,
      { method: 'POST', body: JSON.stringify({ is_active: isActive }) },
      isActive ? 'User restored.' : 'User deactivated.',
    );
    setConfirmDeactivateId(null);
  };

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 380px', gap: '32px' }}>
      <div>
        <h2 style={{ fontSize: '18px', marginBottom: '8px' }}>Organization Users & Roles</h2>
        <p style={{ color: '#64748b', fontSize: '13px', marginTop: 0 }}>
          Administrators can edit identity details, replace passwords, change roles, and deactivate or restore accounts. Deactivation preserves contract and audit history.
        </p>
        {userMessage && <div style={{ background: '#ecfdf5', color: '#166534', padding: '10px 12px', borderRadius: '6px', marginBottom: '12px', fontSize: '13px' }}>{userMessage}</div>}
        <div style={{ background: '#fff', borderRadius: '10px', border: '1px solid #e2e8f0', overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px', textAlign: 'left' }}>
            <thead>
              <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569', fontSize: '12px', textTransform: 'uppercase' }}>
                <th style={{ padding: '12px 16px' }}>Full Name / Username</th>
                <th style={{ padding: '12px 16px' }}>Email</th>
                <th style={{ padding: '12px 16px' }}>Assigned Roles</th>
                <th style={{ padding: '12px 16px' }}>Status</th>
                <th style={{ padding: '12px 16px' }}>Actions</th>
                <th style={{ padding: '12px 16px' }}>User ID</th>
              </tr>
            </thead>
            <tbody>
              {users.map(u => (
                <tr key={u.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                  <td style={{ padding: '14px 16px' }}>
                    <div style={{ fontWeight: 600, color: '#0f172a' }}>{u.full_name}</div>
                    <div style={{ fontSize: '12px', color: '#64748b' }}>{u.username}</div>
                  </td>
                  <td style={{ padding: '14px 16px', color: '#334155' }}>{u.email}</td>
                  <td style={{ padding: '14px 16px' }}>
                    {u.roles?.map(r => (
                      <span key={r} style={{ background: '#e0e7ff', color: '#3730a3', fontSize: '11px', padding: '2px 8px', borderRadius: '10px', fontWeight: 600, marginRight: '4px' }}>
                        {r}
                      </span>
                    ))}
                  </td>
                  <td style={{ padding: '14px 16px', color: u.is_active === false ? '#b91c1c' : '#166534', fontWeight: 600 }}>{u.is_active === false ? 'Inactive' : 'Active'}</td>
                  <td style={{ padding: '14px 16px', whiteSpace: 'nowrap' }}>
                    <button type="button" onClick={() => selectUserForEdit(u)} style={{ marginRight: '6px', border: '1px solid #cbd5e1', background: '#fff', padding: '6px 9px', borderRadius: '5px', cursor: 'pointer' }}>Manage</button>
                    {u.is_active === false ? (
                      <button type="button" onClick={() => { selectUserForEdit(u); setSelectedStatus(u.id, true); }} style={{ border: '1px solid #86efac', background: '#f0fdf4', color: '#166534', padding: '6px 9px', borderRadius: '5px', cursor: 'pointer' }}>Restore</button>
                    ) : confirmDeactivateId === u.id ? (
                      <>
                        <button type="button" onClick={() => { selectUserForEdit(u); setSelectedStatus(u.id, false); }} style={{ border: '1px solid #fca5a5', background: '#fef2f2', color: '#b91c1c', padding: '6px 9px', borderRadius: '5px', cursor: 'pointer' }}>Confirm</button>
                        <button type="button" onClick={() => setConfirmDeactivateId(null)} style={{ marginLeft: '4px', border: 0, background: 'transparent', cursor: 'pointer' }}>Cancel</button>
                      </>
                    ) : (
                      <button type="button" onClick={() => setConfirmDeactivateId(u.id)} style={{ border: '1px solid #fecaca', background: '#fff', color: '#b91c1c', padding: '6px 9px', borderRadius: '5px', cursor: 'pointer' }}>Deactivate</button>
                    )}
                  </td>
                  <td style={{ padding: '14px 16px' }}>
                    <code style={{ fontSize: '11px', background: '#f1f5f9', padding: '2px 6px', borderRadius: '4px' }}>{u.id}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {selectedUserId && (
          <div style={{ background: '#fff', padding: '20px', borderRadius: '10px', border: '1px solid #ddd6fe', marginTop: '16px' }}>
            <h3 style={{ margin: '0 0 14px', fontSize: '16px' }}>Manage selected user</h3>
            <form onSubmit={saveUserProfile} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: '10px', alignItems: 'end' }}>
              <label style={{ fontSize: '12px', fontWeight: 600 }}>Full name<input value={userEditName} onChange={e => setUserEditName(e.target.value)} required style={{ display: 'block', width: '100%', marginTop: 4, padding: '8px', boxSizing: 'border-box' }} /></label>
              <label style={{ fontSize: '12px', fontWeight: 600 }}>Email<input type="email" value={userEditEmail} onChange={e => setUserEditEmail(e.target.value)} required style={{ display: 'block', width: '100%', marginTop: 4, padding: '8px', boxSizing: 'border-box' }} /></label>
              <button type="submit" style={{ background: '#4f46e5', color: '#fff', border: 0, padding: '9px 12px', borderRadius: '5px', cursor: 'pointer' }}>Save details</button>
            </form>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: '10px', alignItems: 'end', marginTop: '14px' }}>
              <label style={{ fontSize: '12px', fontWeight: 600 }}>Role
                <select value={userEditRole} onChange={e => setUserEditRole(e.target.value)} style={{ display: 'block', width: '100%', marginTop: 4, padding: '8px' }}>
                  {roleList.map(r => <option key={r.name} value={r.name}>{r.name}</option>)}
                </select>
              </label>
              <label style={{ fontSize: '12px', fontWeight: 600 }}>New password<input type="password" value={userResetPassword} onChange={e => setUserResetPassword(e.target.value)} placeholder="At least 8 characters" style={{ display: 'block', width: '100%', marginTop: 4, padding: '8px', boxSizing: 'border-box' }} /></label>
              <div>
                <button type="button" onClick={saveUserRole} style={{ background: '#0f766e', color: '#fff', border: 0, padding: '9px 12px', borderRadius: '5px', cursor: 'pointer', marginRight: '5px' }}>Save role</button>
                <button type="button" onClick={resetSelectedPassword} style={{ background: '#7c3aed', color: '#fff', border: 0, padding: '9px 12px', borderRadius: '5px', cursor: 'pointer' }}>Replace password</button>
              </div>
            </div>
          </div>
        )}
      </div>

      <div>
        <div style={{ background: '#fff', padding: '24px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
          <h3 style={{ fontSize: '16px', margin: '0 0 16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <UserPlus size={18} color="#7c3aed" /> Provision User
          </h3>
          <form onSubmit={handleCreateUser} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Username
                <input type="text" value={newUsername} onChange={e => setNewUsername(e.target.value)} required placeholder="e.g. jmanager" style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', marginTop: '4px' }} />
              </label>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Email
                <input type="email" value={newEmail} onChange={e => setNewEmail(e.target.value)} required placeholder="user@eclms.local" style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', marginTop: '4px' }} />
              </label>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Full Name
                <input type="text" value={newFullName} onChange={e => setNewFullName(e.target.value)} required placeholder="Jane Manager" style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', marginTop: '4px' }} />
              </label>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Password
                <input type="password" value={newPassword} onChange={e => setNewPassword(e.target.value)} required style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', marginTop: '4px' }} />
              </label>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Role
                <select value={newRole} onChange={e => setNewRole(e.target.value)} style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', background: '#fff', marginTop: '4px' }}>
                  {roleList.map(r => <option key={r.name} value={r.name}>{r.name}</option>)}
                </select>
              </label>
            </div>
            <button type="submit" style={{ background: '#7c3aed', color: '#fff', border: 'none', padding: '10px', borderRadius: '6px', fontWeight: 600, fontSize: '14px', cursor: 'pointer', marginTop: '6px' }}>
              Create User
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}