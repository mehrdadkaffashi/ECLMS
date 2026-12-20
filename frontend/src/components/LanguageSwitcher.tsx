import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Globe } from 'lucide-react';

export default function LanguageSwitcher() {
  const { i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const current = i18n.language;

  const toggle = (lng: string) => {
    i18n.changeLanguage(lng);
    setOpen(false);
  };

  return (
    <div style={{ position: 'relative' }}>
      <button
        onClick={() => setOpen(v => !v)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          padding: '6px 10px',
          borderRadius: '6px',
          border: '1px solid #e2e8f0',
          background: '#fff',
          cursor: 'pointer',
          fontSize: '12px',
          fontWeight: 600,
          color: '#334155',
        }}
        aria-label="Switch language"
      >
        <Globe size={14} color="#64748b" />
        {current === 'fa' ? 'فارسی' : 'English'}
      </button>
      {open && (
        <>
          <button
            type="button"
            aria-label="Close language menu"
            style={{ position: 'fixed', inset: 0, zIndex: 40, background: 'transparent', border: 'none', padding: 0, cursor: 'default' }}
            onClick={() => setOpen(false)}
          />
          <div
            style={{
              position: 'absolute',
              top: '100%',
              right: current === 'fa' ? 'auto' : 0,
              left: current === 'fa' ? 0 : 'auto',
              marginTop: '4px',
              background: '#fff',
              border: '1px solid #e2e8f0',
              borderRadius: '8px',
              boxShadow: '0 4px 12px rgba(0,0,0,0.1)',
              zIndex: 50,
              overflow: 'hidden',
              minWidth: '120px',
            }}
          >
            {(['en', 'fa'] as const).map(lng => (
              <button
                key={lng}
                onClick={() => toggle(lng)}
                style={{
                  display: 'block',
                  width: '100%',
                  padding: '8px 14px',
                  border: 'none',
                  background: lng === current ? '#f1f5f9' : 'transparent',
                  cursor: 'pointer',
                  fontSize: '13px',
                  fontWeight: lng === current ? 700 : 500,
                  color: lng === current ? '#4338ca' : '#334155',
                  textAlign: lng === 'fa' ? 'right' : 'left',
                  direction: lng === 'fa' ? 'rtl' : 'ltr',
                }}
              >
                {lng === 'fa' ? 'فارسی' : 'English'}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
