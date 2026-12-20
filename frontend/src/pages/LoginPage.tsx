import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, Shield } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useDirection } from '../hooks/useDirection';
import { useTheme } from '../hooks/useTheme';
import LanguageSwitcher from '../components/LanguageSwitcher';
import { api } from '../api';

export default function LoginPage() {
  const { t } = useTranslation();
  useDirection();
  useTheme();
  const { login } = useApp();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    setSubmitting(true);
    try {
      const data = await api<{ access_token: string }>('/api/v1/identity/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      login(data.access_token);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : t('login.loginFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', minHeight: '100svh', background: 'var(--color-bg)', width: '100%', padding: '20px', position: 'relative' }}>
      <div style={{ position: 'absolute', top: '20px', insetInlineEnd: '20px' }}>
        <LanguageSwitcher />
      </div>
      <div style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', padding: '36px', borderRadius: 'var(--radius-lg)', boxShadow: 'var(--shadow-md)', width: '400px', maxWidth: '100%', textAlign: 'start' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '24px' }}>
          <div style={{ display: 'grid', placeItems: 'center', width: '40px', height: '40px', borderRadius: '10px', background: 'var(--color-accent)', color: 'var(--color-accent-fg)', flexShrink: 0 }}>
            <Shield size={22} />
          </div>
          <div>
            <h2 style={{ margin: 0, fontSize: '20px', color: 'var(--color-text-strong)' }}>{t('app.title')}</h2>
            <p style={{ fontSize: '12.5px', color: 'var(--color-text-muted)', marginTop: '2px' }}>{t('app.subtitle')}</p>
          </div>
        </div>
        {loginError && (
          <div role="alert" style={{ background: 'var(--color-danger-bg)', color: 'var(--color-danger-fg)', padding: '10px 12px', borderRadius: 'var(--radius-sm)', marginBottom: '16px', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <AlertCircle size={16} /> {loginError}
          </div>
        )}
        <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div>
            <label htmlFor="username" style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: 'var(--color-text)', marginBottom: '6px' }}>{t('login.username')}</label>
            <input
              id="username"
              type="text"
              value={username}
              onChange={e => setUsername(e.target.value)}
              autoComplete="username"
              required
              style={{ width: '100%', padding: '10px 12px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--color-border-strong)', fontSize: '14px' }}
            />
          </div>
          <div>
            <label htmlFor="password" style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: 'var(--color-text)', marginBottom: '6px' }}>{t('login.password')}</label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              autoComplete="current-password"
              required
              style={{ width: '100%', padding: '10px 12px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--color-border-strong)', fontSize: '14px' }}
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            style={{ background: 'var(--color-accent)', color: 'var(--color-accent-fg)', border: 'none', padding: '11px', borderRadius: 'var(--radius-sm)', fontWeight: 600, fontSize: '14px', cursor: submitting ? 'wait' : 'pointer', marginTop: '6px', opacity: submitting ? 0.8 : 1 }}
          >
            {t('login.signIn')}
          </button>
        </form>
      </div>
    </div>
  );
}
