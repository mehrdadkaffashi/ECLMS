import { useTranslation } from 'react-i18next';
import { useApp } from '../../context/AppContext';
import SettingsModal from '../../components/SettingsModal';

export default function IntelligencePanel() {
  const { t } = useTranslation();
  const { headers, settingsOpen, openSettings, closeSettings } = useApp();
  return (
    <div>
      <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '24px' }}>
        <h3 style={{ margin: '0 0 6px', fontSize: '16px' }}>{t('page.admin.intelligence.title')}</h3>
        <p style={{ color: '#64748b', fontSize: '13px', margin: '0 0 18px' }}>
          {t('page.admin.intelligence.desc')}
        </p>
        <button
          type="button"
          onClick={openSettings}
          style={{ background: '#7c3aed', color: '#fff', border: 'none', borderRadius: '7px', padding: '10px 16px', fontWeight: 700, fontSize: '13px', cursor: 'pointer' }}
        >
          {t('page.admin.intelligence.openLlmConfig')}
        </button>
      </div>
      <SettingsModal isOpen={settingsOpen} onClose={closeSettings} headers={headers} />
    </div>
  );
}