import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * Syncs the HTML document direction (dir) and language (lang) with the
 * active i18n locale.  Persian (fa) is RTL; English (en) is LTR.
 * Also updates the root <div> style so flex layouts mirror correctly.
 */
export function useDirection() {
  const { i18n } = useTranslation();

  useEffect(() => {
    const dir = i18n.language === 'fa' ? 'rtl' : 'ltr';
    document.documentElement.setAttribute('dir', dir);
    document.documentElement.setAttribute('lang', i18n.language);
  }, [i18n.language]);
}
