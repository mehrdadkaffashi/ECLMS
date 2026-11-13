import React from 'react';
import { ArrowRight, Brain, CheckCircle2, Plug, Settings2, Shield, Users } from 'lucide-react';
import { toast } from '../toast';
import { api } from '../api';

interface Props {
  headers: Record<string, string>;
  user: { full_name: string; organization_id: string; roles?: string[] } | null;
  users: Array<{ id: string; full_name: string; roles?: string[] }>;
  onNavigate: (tab: string) => void;
  onOpenSettings: () => void;
}
interface Permission { code: string; description: string; enabled: boolean; }
interface WordTemplate { id: string; name: string; contract_type: string; file_name: string; description?: string | null; }

const card: React.CSSProperties = { background: '#fff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '18px' };
const button: React.CSSProperties = { border: 'none', borderRadius: '7px', padding: '9px 12px', fontWeight: 700, fontSize: '12px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '7px' };

export default function AdminCenterTab({ user, users, headers, onNavigate, onOpenSettings }: Props) {
  const roles = user?.roles || [];
  const [role, setRole] = React.useState('CONTRACT_MANAGER');
  const [permissions, setPermissions] = React.useState<Permission[]>([]);
  const [saving, setSaving] = React.useState(false);
  const [selectedUser, setSelectedUser] = React.useState('');
  const [userPermissions, setUserPermissions] = React.useState<Permission[]>([]);
  const [wordTemplates, setWordTemplates] = React.useState<WordTemplate[]>([]);
  const [templateName, setTemplateName] = React.useState('');
  const [templateType, setTemplateType] = React.useState('GENERAL');
  const [templateDescription, setTemplateDescription] = React.useState('');
  const [templateFile, setTemplateFile] = React.useState<File | null>(null);
  const [templateSaving, setTemplateSaving] = React.useState(false);
  React.useEffect(() => { void api<{ permissions: string[]; all_permissions: Omit<Permission, 'enabled'>[] }>(`/api/v1/identity/roles/${role}/permissions`, {}, headers).then(data => { const enabled = new Set(data.permissions); setPermissions((data.all_permissions || []).map((p) => ({ ...p, enabled: enabled.has(p.code) }))); }).catch(error => toast.error(error instanceof Error ? error.message : 'Could not load permissions')); }, [role, headers]);
  React.useEffect(() => { void api<{ word_templates: WordTemplate[] }>('/api/v1/contracts/templates', {}, headers).then(data => setWordTemplates(data.word_templates || [])).catch(error => toast.error(error instanceof Error ? error.message : 'Could not load templates')); }, [headers]);
  const savePermissions = async () => { setSaving(true); try { await api(`/api/v1/identity/roles/${role}/permissions`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ permissions: permissions.filter(p => p.enabled).map(p => p.code) }) }, headers); toast.success('Permissions saved'); } catch (error) { toast.error(error instanceof Error ? error.message : 'Could not save permissions'); } finally { setSaving(false); } };
  const loadUserPermissions = async (userId: string) => { setSelectedUser(userId); if (!userId) return; try { const data = await api<{ effective: string[]; all_permissions: Omit<Permission, 'enabled'>[] }>(`/api/v1/identity/users/${userId}/permissions`, {}, headers); const enabled = new Set(data.effective); setUserPermissions((data.all_permissions || []).map((p) => ({ ...p, enabled: enabled.has(p.code) }))); } catch (error) { toast.error(error instanceof Error ? error.message : 'Could not load user permissions'); } };
  const saveUserPermissions = async () => { if (!selectedUser) return; setSaving(true); try { await api(`/api/v1/identity/users/${selectedUser}/permissions`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ permissions: Object.fromEntries(userPermissions.map(p => [p.code, p.enabled])) }) }, headers); toast.success('User permissions saved'); } catch (error) { toast.error(error instanceof Error ? error.message : 'Could not save user permissions'); } finally { setSaving(false); } };
  const uploadWordTemplate = async (event: React.FormEvent) => { event.preventDefault(); if (!templateFile || !templateName) return; setTemplateSaving(true); const form = new FormData(); form.append('file', templateFile); form.append('name', templateName); form.append('contract_type', templateType); form.append('description', templateDescription); try { const data = await api<WordTemplate>('/api/v1/contracts/templates/upload', { method: 'POST', body: form }, headers); setWordTemplates([data, ...wordTemplates]); setTemplateName(''); setTemplateDescription(''); setTemplateFile(null); toast.success('Word template uploaded'); } catch (error) { toast.error(error instanceof Error ? error.message : 'Template upload failed'); } finally { setTemplateSaving(false); } };
  return (
    <div>
      <section style={{ background: 'linear-gradient(135deg, #0f172a, #334155)', color: '#fff', borderRadius: '16px', padding: '26px 28px', marginBottom: '18px' }}>
        <div style={{ fontSize: '11px', letterSpacing: '.08em', textTransform: 'uppercase', opacity: .7, fontWeight: 700 }}>Administration</div>
        <h2 style={{ margin: '8px 0 6px', fontSize: '24px' }}>Keep the workspace governed and ready.</h2>
        <p style={{ margin: 0, color: '#cbd5e1', fontSize: '13px', maxWidth: '650px' }}>Manage access, intelligence settings, and connected systems from one operational control surface.</p>
      </section>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '14px', marginBottom: '18px' }}>
        <section style={card}><Users size={20} color="#4f46e5" /><div style={{ color: '#64748b', fontSize: '12px', marginTop: '14px' }}>Organization users</div><strong style={{ display: 'block', fontSize: '25px', marginTop: '3px' }}>{users.length}</strong><button onClick={() => onNavigate('users')} style={{ ...button, marginTop: '13px', background: '#eef2ff', color: '#4338ca' }}>Manage access <ArrowRight size={13} /></button></section>
        <section style={card}><Brain size={20} color="#7c3aed" /><div style={{ color: '#64748b', fontSize: '12px', marginTop: '14px' }}>AI review configuration</div><strong style={{ display: 'block', fontSize: '16px', marginTop: '7px' }}>Workspace intelligence</strong><button onClick={onOpenSettings} style={{ ...button, marginTop: '13px', background: '#f5f3ff', color: '#6d28d9' }}>Open settings <Settings2 size={13} /></button></section>
        <section style={card}><Plug size={20} color="#0891b2" /><div style={{ color: '#64748b', fontSize: '12px', marginTop: '14px' }}>Data connections</div><strong style={{ display: 'block', fontSize: '16px', marginTop: '7px' }}>ERP and accounting</strong><button onClick={() => onNavigate('integrations')} style={{ ...button, marginTop: '13px', background: '#ecfeff', color: '#0e7490' }}>Configure mappings <ArrowRight size={13} /></button></section>
      </div>
      <section style={card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '20px', alignItems: 'start' }}><div><h3 style={{ margin: 0, fontSize: '15px' }}>Your administrative scope</h3><p style={{ color: '#64748b', fontSize: '12px', margin: '5px 0 0' }}>{user?.full_name || 'Current user'} · organization {user?.organization_id || '—'}</p></div><Shield size={20} color="#64748b" /></div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '18px' }}>{roles.length ? roles.map(role => <span key={role} style={{ background: '#f1f5f9', color: '#334155', borderRadius: '999px', padding: '6px 10px', fontSize: '11px', fontWeight: 700 }}>{role}</span>) : <span style={{ background: '#f1f5f9', color: '#334155', borderRadius: '999px', padding: '6px 10px', fontSize: '11px', fontWeight: 700 }}>Authenticated administrator</span>}</div>
        <div style={{ display: 'flex', gap: '9px', alignItems: 'center', marginTop: '20px', paddingTop: '16px', borderTop: '1px solid #f1f5f9', color: '#166534', fontSize: '12px' }}><CheckCircle2 size={15} /> Configuration changes are scoped to the authenticated workspace.</div>
      </section>
      <section style={{ ...card, marginTop: '18px' }}>
        <h3 style={{ margin: 0, fontSize: '15px' }}>Contract Manager permissions</h3>
        <p style={{ color: '#64748b', fontSize: '12px' }}>Enable or disable each capability. Changes apply to users with this role.</p>
        <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '12px' }}>Role
          <select value={role} onChange={e => setRole(e.target.value)} style={{ display: 'block', padding: '8px', borderRadius: '6px', border: '1px solid #cbd5e1', marginTop: '4px' }}><option>CONTRACT_MANAGER</option><option>VIEWER</option></select>
        </label>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px' }}>{permissions.map(permission => <label key={permission.code} style={{ display: 'flex', gap: '8px', alignItems: 'start', padding: '8px', background: '#f8fafc', borderRadius: '6px', fontSize: '12px' }}><input type="checkbox" aria-label={permission.code} checked={permission.enabled} onChange={e => setPermissions(permissions.map(p => p.code === permission.code ? { ...p, enabled: e.target.checked } : p))} /><span><strong>{permission.code}</strong><br /><span style={{ color: '#64748b' }}>{permission.description}</span></span></label>)}</div>
        <button onClick={savePermissions} disabled={saving} style={{ ...button, marginTop: '14px', background: '#4338ca', color: '#fff' }}>{saving ? 'Saving…' : 'Save permissions'}</button>
      </section>
      <section style={{ ...card, marginTop: '18px' }}>
        <h3 style={{ margin: 0, fontSize: '15px' }}>Word document templates</h3>
        <p style={{ color: '#64748b', fontSize: '12px' }}>Upload organization letterheads and contract-type templates. The active Word template is used during DOCX export; the built-in organization template is used when no custom template has been uploaded.</p>
        <form onSubmit={uploadWordTemplate} style={{ display: 'grid', gridTemplateColumns: '1fr 160px', gap: '8px', alignItems: 'end' }}>
          <label style={{ fontSize: '11px', color: '#475569' }}>Template name<input value={templateName} onChange={e => setTemplateName(e.target.value)} required placeholder="Organization letterhead" style={{ display: 'block', width: '100%', marginTop: 4, padding: 8, border: '1px solid #cbd5e1', borderRadius: 6, boxSizing: 'border-box' }} /></label>
          <label style={{ fontSize: '11px', color: '#475569' }}>Contract type<select value={templateType} onChange={e => setTemplateType(e.target.value)} style={{ display: 'block', width: '100%', marginTop: 4, padding: 8, border: '1px solid #cbd5e1', borderRadius: 6 }}><option>GENERAL</option><option>SERVICE</option><option>PURCHASE</option><option>CONSTRUCTION</option><option>CONSULTING</option><option>MAINTENANCE</option></select></label>
          <label style={{ fontSize: '11px', color: '#475569' }}>Description<input value={templateDescription} onChange={e => setTemplateDescription(e.target.value)} placeholder="A4 letterhead and signature layout" style={{ display: 'block', width: '100%', marginTop: 4, padding: 8, border: '1px solid #cbd5e1', borderRadius: 6, boxSizing: 'border-box' }} /></label>
          <label style={{ fontSize: '11px', color: '#475569' }}>DOCX file<input type="file" accept=".docx" onChange={e => setTemplateFile(e.target.files?.[0] || null)} required style={{ display: 'block', width: '100%', marginTop: 7, fontSize: 11 }} /></label>
          <button type="submit" disabled={templateSaving} style={{ ...button, background: '#0f766e', color: '#fff', justifySelf: 'start' }}>{templateSaving ? 'Uploading…' : 'Upload Word template'}</button>
        </form>
        <div style={{ marginTop: 14, display: 'grid', gap: 7 }}>
          <div style={{ padding: 9, background: '#f0fdf4', borderRadius: 6, fontSize: 12 }}><strong>Built-in organization template</strong><span style={{ color: '#166534', marginLeft: 8 }}>Available for DOCX export</span></div>
          {wordTemplates.map(item => <div key={item.id} style={{ padding: 9, background: '#f8fafc', borderRadius: 6, fontSize: 12 }}><strong>{item.name}</strong><span style={{ color: '#64748b', marginLeft: 8 }}>{item.contract_type} · {item.file_name}</span><div style={{ color: '#64748b', marginTop: 3 }}>{item.description || 'No description'}</div></div>)}
        </div>
      </section>
      <section style={{ ...card, marginTop: '18px' }}>
        <h3 style={{ margin: 0, fontSize: '15px' }}>Individual permission overrides</h3>
        <p style={{ color: '#64748b', fontSize: '12px' }}>Use this for exceptions such as Manager 2. These settings override the person’s role defaults.</p>
        <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '12px' }}>Person
          <select value={selectedUser} onChange={e => loadUserPermissions(e.target.value)} style={{ display: 'block', padding: '8px', borderRadius: '6px', border: '1px solid #cbd5e1', marginTop: '4px' }}><option value="">Select a person</option>{users.map(person => <option key={person.id} value={person.id}>{person.full_name} · {(person.roles || []).join(', ')}</option>)}</select>
        </label>
        {selectedUser && <><div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px' }}>{userPermissions.map(permission => <label key={permission.code} style={{ display: 'flex', gap: '8px', alignItems: 'start', padding: '8px', background: '#f8fafc', borderRadius: '6px', fontSize: '12px' }}><input type="checkbox" aria-label={permission.code} checked={permission.enabled} onChange={e => setUserPermissions(userPermissions.map(p => p.code === permission.code ? { ...p, enabled: e.target.checked } : p))} /><span><strong>{permission.code}</strong><br /><span style={{ color: '#64748b' }}>{permission.description}</span></span></label>)}</div><button onClick={saveUserPermissions} disabled={saving} style={{ ...button, marginTop: '14px', background: '#0f766e', color: '#fff' }}>{saving ? 'Saving…' : 'Save individual overrides'}</button></>}
      </section>
    </div>
  );
}
