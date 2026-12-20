import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronRight, LockKeyhole, Shield, UserPlus } from 'lucide-react';
import { api } from '../api';
import { useApp } from '../context/AppContext';
import { toast } from '../toast';
import type { RoleDefinition, User } from '../types/api';

type AccessLevel = 'VIEW' | 'REVIEW' | 'EDIT' | 'APPROVE' | 'SIGN';
type SubjectType = 'USER' | 'ROLE';
type Node = { id?: string; title?: string; name?: string; body?: string; children?: Node[]; governance?: { control_mode?: string } };
type Grant = { id: string; user_id: string; access_level: AccessLevel; user?: User };
type Scope = { id: string; subject_type: SubjectType; subject_id: string; scope: { article_ids?: string[]; control_mode?: string; can_publish?: boolean } };

const levels: AccessLevel[] = ['REVIEW', 'EDIT', 'APPROVE', 'SIGN'];

function flatten(nodes: Node[], depth = 0): Array<Node & { depth: number; key: string }> {
  return nodes.flatMap((node, index) => {
    const key = String(node.id || `${depth}-${index}`);
    return [{ ...node, depth, key }, ...flatten(node.children || [], depth + 1)];
  });
}

function legacyStructure(content?: string | null): Node[] {
  if (!content?.trim()) return [];
  const lines = content.split(/\r?\n/);
  const nodes: Node[] = [];
  let current: Node | null = null;
  for (const line of lines) {
    const match = line.trim().match(/^(?:article|art\.?|ماده)\s*([\d۰-۹]+)?\s*[-:.]?\s*(.*)$/i);
    if (match) {
      current = { id: `legacy-article-${nodes.length + 1}`, title: match[2] || `Article ${match[1] || nodes.length + 1}`, body: '', children: [] } as Node;
      nodes.push(current);
    } else if (current) {
      current.body = `${current.body || ''}${current.body ? '\n' : ''}${line}`;
    }
  }
  return nodes.length ? nodes : [{ id: 'legacy-contract-text', title: 'Contract text', body: content, children: [] } as Node];
}

export default function ContractAccessPanel({ contractId }: { contractId: string }) {
  const { headers, users, roleOptions, can } = useApp();
  const [grants, setGrants] = useState<Grant[]>([]);
  const [scopes, setScopes] = useState<Scope[]>([]);
  const [structure, setStructure] = useState<Node[]>([]);
  const [userId, setUserId] = useState('');
  const [actions, setActions] = useState<AccessLevel[]>([]);
  const [reason, setReason] = useState('');
  const [subjectType, setSubjectType] = useState<SubjectType>('USER');
  const [subjectId, setSubjectId] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const flat = useMemo(() => flatten(structure), [structure]);
  const visibleFlat = useMemo(() => {
    let collapsedDepth: number | null = null;
    return flat.filter((node) => {
      if (collapsedDepth !== null && node.depth > collapsedDepth) return false;
      collapsedDepth = null;
      if (node.children?.length && expanded[node.key] === false) collapsedDepth = node.depth;
      return true;
    });
  }, [flat, expanded]);

  const canManage = can('user.manage');

  const load = useCallback(async () => {
    if (!canManage) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [access, scopeData, versions] = await Promise.all([
        api<{ items: Grant[] }>(`/api/v1/contracts/${contractId}/access`, {}, headers),
        api<{ items: Scope[] }>(`/api/v1/contracts/${contractId}/edit-scopes`, {}, headers),
        api<{ items: Array<{ structure?: Node[]; content?: string | null; is_active?: boolean }> }>(`/api/v1/contracts/${contractId}/versions`, {}, headers),
      ]);
      setGrants(access.items || []);
      setScopes(scopeData.items || []);
      const active = (versions.items || []).find((item) => item.is_active) || versions.items?.at(-1);
      setStructure(active?.structure?.length ? active.structure : legacyStructure(active?.content));
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Unable to load access settings'); }
    finally { setLoading(false); }
  }, [canManage, contractId, headers]);
  useEffect(() => {
    if (canManage) void load();
    else setLoading(false);
  }, [canManage, load]);

  const grant = async () => {
    if (!userId || actions.length === 0) return toast.error('Select a person and at least one action');
    setBusy(true);
    try {
      await Promise.all(actions.map((access_level) => api(`/api/v1/contracts/${contractId}/access`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user_id: userId, access_level, reason }) }, headers)));
      toast.success('Permissions granted'); setActions([]); setReason(''); await load();
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Unable to grant permissions'); }
    finally { setBusy(false); }
  };

  const saveScope = async () => {
    if (!subjectId || selectedIds.length === 0) return toast.error('Choose a user or role and at least one article');
    setBusy(true);
    try {
      await api(`/api/v1/contracts/${contractId}/edit-scopes`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subject_type: subjectType, subject_id: subjectId, scope: { can_edit: true, can_publish: false, control_mode: 'PROPOSE_CHANGE', article_ids: selectedIds } }) }, headers);
      toast.success('Exact edit scope saved'); await load();
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Unable to save edit scope'); }
    finally { setBusy(false); }
  };

  const toggle = (id: string) => setSelectedIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  useEffect(() => {
    const current = scopes.find((scope) => scope.subject_type === subjectType && scope.subject_id === subjectId);
    setSelectedIds(current?.scope.article_ids || []);
  }, [subjectType, subjectId, scopes]);
  const selectedName = (scope: Scope) => scope.subject_type === 'USER' ? users.find((item) => item.id === scope.subject_id)?.full_name || scope.subject_id : roleOptions.find((item) => item.id === scope.subject_id)?.name || scope.subject_id;
  if (!canManage) return null;

  return <section className="panel access-panel">
    <h3><Shield size={18} /> Access &amp; sharing</h3>
    <p className="muted">General permissions and narrow, article-level edit scopes are managed separately.</p>
    {loading && <p className="muted">Loading access settings…</p>}
    <div className="access-row">
      <select value={userId} onChange={(event) => setUserId(event.target.value)}><option value="">Select a user</option>{users.map((user) => <option key={user.id} value={user.id}>{user.full_name} · {user.email}</option>)}</select>
      <div className="permission-picker">{levels.map((level) => <label key={level}><input type="checkbox" checked={actions.includes(level)} onChange={() => setActions((current) => current.includes(level) ? current.filter((item) => item !== level) : [...current, level])} /> {level}</label>)}</div>
      <input value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Reason (optional)" />
      <button onClick={() => void grant()} disabled={busy}><UserPlus size={15} /> Grant</button>
    </div>
    <div className="grant-list">{grants.map((grantItem) => <span key={grantItem.id}>{grantItem.user?.full_name || users.find((user) => user.id === grantItem.user_id)?.full_name || grantItem.user_id} · {grantItem.access_level}</span>)}</div>

    <div className="scope-card">
      <h4><LockKeyhole size={17} /> Exact article edit scope</h4>
      <p className="muted">Choose the person or role, then select only the articles they may propose changes to. Official publishing remains manager-controlled.</p>
      <div className="access-row"><select value={subjectType} onChange={(event) => { setSubjectType(event.target.value as SubjectType); setSubjectId(''); }}><option value="USER">Specific user</option><option value="ROLE">Role</option></select>{subjectType === 'USER' ? <select value={subjectId} onChange={(event) => setSubjectId(event.target.value)}><option value="">Select a user</option>{users.map((user) => <option key={user.id} value={user.id}>{user.full_name}</option>)}</select> : <select value={subjectId} onChange={(event) => setSubjectId(event.target.value)}><option value="">Select a role</option>{roleOptions.map((role: RoleDefinition) => <option key={role.id} value={role.id}>{role.name}</option>)}</select>}<button onClick={() => void saveScope()} disabled={busy || !selectedIds.length}><Check size={15} /> Save scope</button></div>
      {flat.length > 0 && <div className="scope-actions"><button type="button" onClick={() => setSelectedIds(flat.map((node) => node.id || node.key))}>Select all articles</button><button type="button" onClick={() => setSelectedIds([])}>Clear selection</button><span className="muted">{selectedIds.length} selected</span></div>}
      <div className="scope-tree">{flat.length ? visibleFlat.map((node) => <label key={node.key} style={{ paddingLeft: `${node.depth * 20}px` }}><button type="button" aria-label="Toggle article" onClick={() => setExpanded((current) => ({ ...current, [node.key]: current[node.key] !== false ? false : true }))}>{node.children?.length ? (expanded[node.key] !== false ? <ChevronDown size={15} /> : <ChevronRight size={15} />) : <span style={{ width: 15 }} />}</button><input type="checkbox" checked={selectedIds.includes(node.id || node.key)} onChange={() => toggle(node.id || node.key)} /><span>{node.title || node.name || 'Untitled article'}</span>{node.governance?.control_mode === 'READ_ONLY' && <small>read-only</small>}</label>) : <p className="muted">No structured articles are available yet.</p>}</div>
      {scopes.length > 0 && <div className="saved-scopes"><strong>Saved scopes</strong>{scopes.map((scope) => <div key={scope.id}>{selectedName(scope)} · {scope.subject_type.toLowerCase()} · {scope.scope.article_ids?.length || 0} articles · proposal-only</div>)}</div>}
    </div>
  </section>;
}
