import { useApp } from '../../context/AppContext';
import SystemHealthTab from '../../components/SystemHealthTab';
import { useEffect, useState } from 'react';
import { api } from '../../api';
import { toast } from '../../toast';

export default function SystemHealthPanel() {
  const { headers } = useApp();
  const [maxMb, setMaxMb] = useState(10);
  const [saving, setSaving] = useState(false);
  useEffect(() => { void api<{ max_mb: number }>('/api/v1/documents/upload-policy', {}, headers).then(data => setMaxMb(data.max_mb)).catch(() => undefined); }, [headers]);
  const save = async () => { setSaving(true); try { await api('/api/v1/documents/upload-policy', { method: 'PATCH', body: JSON.stringify({ max_mb: maxMb }) }, headers); toast.success('Upload policy updated'); } catch (error) { toast.error(error instanceof Error ? error.message : 'Could not update upload policy'); } finally { setSaving(false); } };
  return <><SystemHealthTab headers={headers} /><section style={{ marginTop: '18px', background: '#fff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '18px' }}><h3 style={{ margin: 0, fontSize: '15px' }}>Document upload policy</h3><p style={{ color: '#64748b', fontSize: '12px' }}>Set the maximum attachment size for this running environment. Allowed file types remain restricted to safe document and image formats.</p><label style={{ display: 'block', fontSize: '12px', fontWeight: 700, maxWidth: '260px' }}>Maximum file size (MB)<input type="number" min={1} max={100} value={maxMb} onChange={event => setMaxMb(Math.max(1, Math.min(100, Number(event.target.value) || 1)))} style={{ display: 'block', width: '100%', marginTop: '5px', padding: '8px', border: '1px solid #cbd5e1', borderRadius: '7px', boxSizing: 'border-box' }} /></label><button type="button" disabled={saving} onClick={() => void save()} style={{ marginTop: '13px', border: 0, borderRadius: '7px', padding: '9px 13px', background: '#7c3aed', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>{saving ? 'Saving…' : 'Save upload limit'}</button></section></>;
}
