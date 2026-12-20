import type { CSSProperties } from 'react';

// Shared design tokens for the ECLMS frontend. All new components should reuse
// these helpers instead of sprinkling raw hex literals. Existing components
// keep their inline values; this is the standard going forwards (roadmap 10.7).

export const colors = {
  brand: '#4f46e5',
  brandDark: '#3730a3',
  brandLight: '#eef2ff',
  border: '#e2e8f0',
  borderStrong: '#cbd5e1',
  text: '#334155',
  textStrong: '#0f172a',
  textMuted: '#64748b',
  textSecondary: '#475569',
  bg: '#f8fafc',
  card: '#ffffff',
  successBg: '#dcfce7',
  successFg: '#166534',
  warningBg: '#fef3c7',
  warningFg: '#92400e',
  dangerBg: '#fee2e2',
  dangerFg: '#991b1b',
  infoBg: '#e0e7ff',
  infoFg: '#3730a3',
} as const;

export const iconColor = (kind: 'brand' | 'muted' | 'success' | 'danger' | 'warning') => {
  switch (kind) {
    case 'brand': return colors.brand;
    case 'success': return colors.successFg;
    case 'danger': return colors.dangerFg;
    case 'warning': return colors.warningFg;
    default: return colors.textMuted;
  }
};

export const card: CSSProperties = { background: colors.card, border: `1px solid ${colors.border}`, borderRadius: '12px', padding: '18px' };

export const btn = (kind: 'primary' | 'outline' | 'success' | 'danger' | 'ghost', pad = '9px 12px'): CSSProperties => {
  const base: CSSProperties = { border: 'none', borderRadius: '7px', padding: pad, fontWeight: 700, fontSize: '12px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '7px' };
  switch (kind) {
    case 'primary': return { ...base, background: colors.brand, color: '#fff' };
    case 'success': return { ...base, background: colors.successFg, color: '#fff' };
    case 'danger': return { ...base, background: colors.dangerBg, color: colors.dangerFg, border: `1px solid #fecaca` };
    case 'ghost': return { ...base, background: 'none', color: colors.textMuted };
    default: return { ...base, background: '#fff', color: colors.text, border: `1px solid ${colors.borderStrong}` };
  }
};

export const pill = (bg: string, fg: string): CSSProperties => ({ background: bg, color: fg, borderRadius: '999px', padding: '6px 10px', fontSize: '11px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '5px' });

export const input: CSSProperties = { width: '100%', padding: '8px 12px', borderRadius: '6px', border: `1px solid ${colors.borderStrong}`, fontSize: '13px', boxSizing: 'border-box', color: colors.text };

export const label: CSSProperties = { display: 'block', fontSize: '12px', fontWeight: 600, color: colors.textMuted, marginBottom: '4px' };

export const banner = (bg: string, fg: string): CSSProperties => ({ display: 'flex', gap: '8px', alignItems: 'center', background: bg, color: fg, padding: '10px 12px', borderRadius: '6px', marginBottom: '16px', fontSize: '14px' });

export const emptyBox: CSSProperties = { background: colors.card, padding: '40px', textAlign: 'center', borderRadius: '10px', border: `1px solid ${colors.border}`, color: colors.textMuted };

export const pageHeader: CSSProperties = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', gap: '16px', flexWrap: 'wrap' };

/** Risk/severity colouring shared by intelligence surfaces. */
export const riskStyle = (level: string) => {
  switch (level) {
    case 'CRITICAL': return { bg: colors.dangerBg, color: colors.dangerFg };
    case 'HIGH': return { bg: '#ffedd5', color: '#9a3412' };
    case 'MEDIUM': return { bg: colors.warningBg, color: colors.warningFg };
    default: return { bg: colors.successBg, color: colors.successFg };
  }
};