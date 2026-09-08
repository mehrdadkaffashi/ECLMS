import { useEffect, useState } from 'react';
import { dismissToast, subscribeToasts } from '../toast';
import type { ToastItem, ToastKind } from '../toast';

const colors: Record<ToastKind, { bg: string; fg: string; border: string }> = {
  success: { bg: '#dcfce7', fg: '#166534', border: '#86efac' },
  error: { bg: '#fee2e2', fg: '#991b1b', border: '#fca5a5' },
  info: { bg: '#e0f2fe', fg: '#0c4a6e', border: '#7dd3fc' },
};

/** Fixed bottom-end toast stack. Mount once near the app root. */
export default function Toaster() {
  const [visible, setVisible] = useState<ToastItem[]>([]);

  useEffect(() => subscribeToasts(setVisible), []);

  return (
    <div
      aria-live="polite"
      style={{ position: 'fixed', bottom: '20px', insetInlineEnd: '20px', zIndex: 2000, display: 'flex', flexDirection: 'column', gap: '8px', maxWidth: 'min(420px, 90vw)' }}
    >
      {visible.map(t => {
        const c = colors[t.kind];
        return (
          <div
            key={t.id}
            role={t.kind === 'error' ? 'alert' : 'status'}
            style={{ background: c.bg, color: c.fg, border: `1px solid ${c.border}`, borderRadius: '8px', padding: '10px 12px', fontSize: '13px', display: 'flex', alignItems: 'flex-start', gap: '8px', boxShadow: '0 8px 24px rgba(0,0,0,0.15)' }}
          >
            <span style={{ flex: 1 }}>{t.message}</span>
            <button
              onClick={() => dismissToast(t.id)}
              aria-label="Dismiss notification"
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: c.fg, fontSize: '14px', lineHeight: 1, padding: '0 0 0 4px' }}
            >×</button>
          </div>
        );
      })}
    </div>
  );
}
