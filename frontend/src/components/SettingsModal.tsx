import { useEffect, useState } from 'react';
import { Settings2, X, AlertCircle, CheckCircle2, Plus, Trash2 } from 'lucide-react';
import { api } from '../api';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  headers: Record<string, string>;
}

interface LlmProfile {
  name: string;
  llm_api_url: string;
  llm_api_key_set: boolean;
  llm_api_key_hint?: string | null;
  llm_model: string;
  llm_timeout_seconds: number;
}

interface BackendLlmSettings {
  active_llm_profile: string | null;
  llm_profiles: LlmProfile[];
}

interface DraftProfile {
  name: string;
  llm_api_url: string;
  llm_api_key: string;
  llm_model: string;
  llm_timeout_seconds: number;
}

const emptyDraft = (): DraftProfile => ({
  name: '',
  llm_api_url: '',
  llm_api_key: '',
  llm_model: 'gpt-4o-mini',
  llm_timeout_seconds: 30,
});

const fieldStyle: React.CSSProperties = {
  width: '100%',
  padding: '9px 10px',
  borderRadius: '6px',
  border: '1px solid #cbd5e1',
  fontSize: '13px',
  boxSizing: 'border-box',
  background: '#fff',
  color: '#1f2937',
};
const labelStyle: React.CSSProperties = {
  display: 'block',
  marginBottom: '6px',
  fontSize: '13px',
  fontWeight: 600,
  color: '#475569',
};

/**
 * LLM Configuration — manage multiple named provider profiles
 * (endpoint + key + model), pick which one is active, and switch between
 * them.  Keys are write-only: the backend only ever returns masked hints,
 * and the store lives in gitignored `var/storage/.llm-settings.json`.
 */
export default function SettingsModal({ isOpen, onClose, headers }: Props) {
  const [profiles, setProfiles] = useState<LlmProfile[]>([]);
  const [activeProfile, setActiveProfile] = useState<string | null>(null);
  const [draft, setDraft] = useState<DraftProfile>(emptyDraft());
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [confirmingRemove, setConfirmingRemove] = useState<string | null>(null);
  const [testing, setTesting] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ target: string; ok: boolean; latency_ms?: number; error?: string } | null>(null);

  const inputId = (suffix: string) => `llm-${suffix}`;

  const loadSettings = async () => {
    setError('');
    try {
      const s = await api<BackendLlmSettings>('/api/v1/config/llm-settings', {}, headers);
      setProfiles(s.llm_profiles || []);
      setActiveProfile(s.active_llm_profile);
      setDraft(emptyDraft());
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  useEffect(() => {
    if (isOpen) loadSettings();
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const switchProfile = async (name: string) => {
    setSaving(true);
    setError('');
    setMsg('');
    try {
      await api<unknown>('/api/v1/config/llm-settings', {
        method: 'PATCH',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ active_llm_profile: name }),
      }, headers);
      setActiveProfile(name);
      setMsg(`Active profile switched to "${name}"`);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const addProfile = async () => {
    setSaving(true);
    setError('');
    setMsg('');
    try {
      const next = profiles.map(p => ({
        name: p.name,
        llm_api_url: p.llm_api_url,
        llm_model: p.llm_model,
        llm_timeout_seconds: p.llm_timeout_seconds,
      }));
      next.push({
        name: draft.name.trim(),
        llm_api_url: draft.llm_api_url.trim(),
        llm_model: draft.llm_model.trim(),
        llm_timeout_seconds: draft.llm_timeout_seconds,
        ...(draft.llm_api_key ? { llm_api_key: draft.llm_api_key } : {}),
      });
      await api<unknown>('/api/v1/config/llm-settings', {
        method: 'PATCH',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ profiles: next, active_llm_profile: draft.name.trim() || undefined }),
      }, headers);
      setMsg(`Profile "${draft.name.trim()}" saved and activated`);
      setDraft(emptyDraft());
      await loadSettings();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const testConnection = async (target: string, body: Record<string, unknown>) => {
    setTesting(target);
    setTestResult(null);
    setError('');
    try {
      const r = await api<{ ok: boolean; latency_ms?: number; error?: string; model?: string }>(
        '/api/v1/config/llm-test-connection',
        { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
        headers,
      );
      setTestResult({ target, ok: r.ok, latency_ms: r.latency_ms, error: r.error });
    } catch (e: unknown) {
      setTestResult({ target, ok: false, error: e instanceof Error ? e.message : String(e) });
    } finally {
      setTesting(null);
    }
  };

  const testDraft = () => testConnection('draft', {
    llm_api_url: draft.llm_api_url.trim(),
    llm_api_key: draft.llm_api_key || undefined,
    llm_model: draft.llm_model.trim() || undefined,
    llm_timeout_seconds: draft.llm_timeout_seconds,
  });

  const testProfile = (name: string) => testConnection(`profile:${name}`, { profile_name: name });

  const removeProfile = async (name: string) => {
    setSaving(true);
    setError('');
    setMsg('');
    try {
      const remaining = profiles
        .filter(p => p.name !== name)
        .map(p => ({
          name: p.name,
          llm_api_url: p.llm_api_url,
          llm_model: p.llm_model,
          llm_timeout_seconds: p.llm_timeout_seconds,
        }));
      await api<unknown>('/api/v1/config/llm-settings', {
        method: 'PATCH',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ profiles: remaining }),
      }, headers);
      setMsg(`Profile "${name}" removed`);
      setConfirmingRemove(null);
      await loadSettings();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
      <div style={{ background: '#fff', borderRadius: '12px', padding: '24px', width: '94%', maxWidth: '680px', maxHeight: '90vh', overflow: 'auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Settings2 size={20} color='#7c3aed' /> <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 600 }}>LLM Configuration</h3>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer' }} aria-label="Close settings"><X size={18} color='#64748b' /></button>
        </div>

        {error && (<div style={{ background: '#fee2e2', color: '#991b1b', padding: '12px', borderRadius: '8px', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}><AlertCircle size={16} /> {error}</div>)}
        {msg && (<div style={{ background: '#dcfce7', color: '#166534', padding: '12px', borderRadius: '8px', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}><CheckCircle2 size={16} /> {msg}</div>)}
        {testResult && (
          <div style={{ background: testResult.ok ? '#dcfce7' : '#fee2e2', color: testResult.ok ? '#166534' : '#991b1b', padding: '12px', borderRadius: '8px', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            {testResult.ok ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
            <span>
              Connection test for <strong>{testResult.target.startsWith('profile:') ? testResult.target.slice(8) : 'unsaved draft'}</strong>:&nbsp;
              {testResult.ok ? `reachable${testResult.latency_ms !== undefined ? ` (${testResult.latency_ms} ms)` : ''}` : testResult.error}
            </span>
          </div>
        )}

        {/* Saved profiles */}
        <div style={{ marginBottom: '22px' }}>
          <div style={{ fontSize: '14px', fontWeight: 700, color: '#0f172a', marginBottom: '10px' }}>Saved reviewer profiles</div>
          {profiles.length === 0 ? (
            <div style={{ fontSize: '12px', color: '#64748b', padding: '14px', background: '#f8fafc', borderRadius: '8px', border: '1px dashed #cbd5e1' }}>
              No LLM profiles yet. Add one below.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {profiles.map(p => (
                <div key={p.name} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 12px', border: p.name === activeProfile ? '1px solid #7c3aed' : '1px solid #e2e8f0', borderRadius: '8px', background: p.name === activeProfile ? '#f5f3ff' : '#fff' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: '13px', color: '#0f172a' }}>{p.name}</strong>
                      {p.name === activeProfile && <span style={{ background: '#7c3aed', color: '#fff', fontSize: '10px', padding: '2px 8px', borderRadius: '999px', fontWeight: 700 }}>ACTIVE</span>}
                    </div>
                    <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '3px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {p.llm_api_url} · {p.llm_model} · {p.llm_api_key_set ? `key ${p.llm_api_key_hint}` : 'no key'}
                    </div>
                  </div>
                  <button
                    onClick={() => testProfile(p.name)}
                    disabled={saving || testing !== null}
                    style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', color: '#475569', cursor: 'pointer', fontSize: '12px', fontWeight: 600, whiteSpace: 'nowrap' }}
                  >{testing === `profile:${p.name}` ? 'Testing…' : 'Test'}</button>
                  {p.name !== activeProfile && (
                    <button
                      onClick={() => switchProfile(p.name)}
                      disabled={saving}
                      style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid #7c3aed', background: '#fff', color: '#7c3aed', cursor: 'pointer', fontSize: '12px', fontWeight: 600, whiteSpace: 'nowrap' }}
                    >Use</button>
                  )}
                  {confirmingRemove === p.name ? (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      <span style={{ fontSize: '11px', color: '#b91c1c', fontWeight: 600 }}>Remove?</span>
                      <button
                        onClick={() => removeProfile(p.name)}
                        disabled={saving}
                        style={{ padding: '5px 8px', borderRadius: '6px', border: '1px solid #b91c1c', background: '#b91c1c', color: '#fff', cursor: 'pointer', fontSize: '11px', fontWeight: 600 }}
                      >Yes</button>
                      <button
                        onClick={() => setConfirmingRemove(null)}
                        disabled={saving}
                        style={{ padding: '5px 8px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', color: '#475569', cursor: 'pointer', fontSize: '11px' }}
                      >No</button>
                    </span>
                  ) : (
                    <button
                      onClick={() => setConfirmingRemove(p.name)}
                      disabled={saving}
                      aria-label={`Remove profile ${p.name}`}
                      style={{ display: 'grid', placeItems: 'center', width: '30px', height: '30px', borderRadius: '6px', border: '1px solid #e2e8f0', background: '#fff', cursor: 'pointer', color: '#b91c1c' }}
                    ><Trash2 size={14} /></button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Add / edit profile */}
        <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: '18px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '14px', fontWeight: 700, color: '#0f172a', marginBottom: '12px' }}>
            <Plus size={15} color='#7c3aed' /> Add a new reviewer profile
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
            <div>
              <label htmlFor={inputId('name')} style={labelStyle}>Profile name</label>
              <input id={inputId('name')} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. openai, deepseek, local-ollama" style={fieldStyle} />
            </div>
            <div>
              <label htmlFor={inputId('model')} style={labelStyle}>Model</label>
              <input id={inputId('model')} value={draft.llm_model} onChange={e => setDraft({ ...draft, llm_model: e.target.value })} placeholder="gpt-4o-mini" style={fieldStyle} />
            </div>
          </div>
          <div style={{ marginTop: '14px' }}>
            <label htmlFor={inputId('url')} style={labelStyle}>API URL</label>
            <input id={inputId('url')} value={draft.llm_api_url} onChange={e => setDraft({ ...draft, llm_api_url: e.target.value })} placeholder="https://api.openai.com/v1 (OpenAI-compatible; end with /v1 or /chat/completions)" style={fieldStyle} />
            <div style={{ marginTop: '5px', fontSize: '11.5px', color: '#64748b' }}>An OpenAI-compatible chat-completions endpoint.</div>
          </div>
          <div style={{ marginTop: '14px' }}>
            <label htmlFor={inputId('key')} style={labelStyle}>API Key</label>
            <input id={inputId('key')} type='password' autoComplete='new-password' value={draft.llm_api_key} onChange={e => setDraft({ ...draft, llm_api_key: e.target.value })} placeholder='sk-... (write-only; never returned or committed)' style={fieldStyle} />
            <div style={{ marginTop: '5px', fontSize: '11.5px', color: '#64748b' }}>
              Stored in gitignored <code>var/storage/.llm-settings.json</code> — never in the repo. Editing an existing profile keeps the old key if blank.
            </div>
          </div>
          <div style={{ marginTop: '14px' }}>
            <label htmlFor={inputId('timeout')} style={labelStyle}>Timeout (seconds)</label>
            <input id={inputId('timeout')} type='number' min={1} max={300} value={draft.llm_timeout_seconds} onChange={e => setDraft({ ...draft, llm_timeout_seconds: parseInt(e.target.value) || 30 })} style={{ ...fieldStyle, width: '160px' }} />
          </div>
          <div style={{ display: 'flex', gap: '10px', marginTop: '18px', justifyContent: 'flex-end' }}>
            <button onClick={onClose} disabled={saving} style={{ padding: '9px 16px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer', fontSize: '13px', color: '#334155' }}>Cancel</button>
            <button
              onClick={testDraft}
              disabled={saving || testing !== null || !draft.llm_api_url.trim()}
              style={{ padding: '9px 16px', borderRadius: '6px', border: '1px solid #7c3aed', background: '#fff', color: '#7c3aed', cursor: 'pointer', fontSize: '13px', fontWeight: 600 }}
            >{testing === 'draft' ? 'Testing…' : 'Test connection'}</button>
            <button
              onClick={addProfile}
              disabled={saving || !draft.name.trim() || !draft.llm_api_url.trim()}
              style={{ padding: '9px 16px', borderRadius: '6px', background: '#7c3aed', color: '#fff', border: 'none', cursor: saving || !draft.name.trim() || !draft.llm_api_url.trim() ? 'not-allowed' : 'pointer', fontSize: '13px', fontWeight: 600 }}
            >{saving ? 'Saving...' : 'Save profile'}</button>
          </div>
        </div>
      </div>
    </div>
  );
}