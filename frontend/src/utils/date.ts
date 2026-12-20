import { format } from 'date-fns';
import { format as formatJalaliDate, getDate as getJalaliDate, getHours as getJalaliHours, getMinutes as getJalaliMinutes, getMonth as getJalaliMonth, getYear as getJalaliYearValue } from 'date-fns-jalali';
import { useTranslation } from 'react-i18next';

export function formatLocaleDate(date: string | Date | null | undefined, language = 'en', pattern?: string): string {
  if (!date) return '—';
  const d = typeof date === 'string' ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return '—';
  if (language.startsWith('fa')) {
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      timeZone: 'Asia/Tehran',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      ...(pattern && pattern.includes('HH') ? { hour: '2-digit', minute: '2-digit', hour12: false } : {}),
    }).format(d);
  }
  return format(d, pattern || 'yyyy-MM-dd');
}

export function formatJalali(date: string | Date, pattern?: string): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  return formatJalaliDate(d, pattern || 'yyyy/MM/dd HH:mm');
}

export function formatGregorian(date: string | Date, pattern?: string): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  return format(d, pattern || 'PPpp');
}

export function useLocaleDate(date: string | Date, pattern?: string): string {
  const { i18n } = useTranslation();
  const lng = i18n.language;
  if (lng === 'fa') return formatJalali(date, pattern);
  return formatGregorian(date, pattern);
}

export function toJalali(date: string | Date): { year: number; month: number; day: number; hour: number; minute: number } {
  const d = typeof date === 'string' ? new Date(date) : date;
  return {
    year: getJalaliYearValue(d),
    month: getJalaliMonth(d) + 1,
    day: getJalaliDate(d),
    hour: getJalaliHours(d),
    minute: getJalaliMinutes(d),
  };
}

export function getJalaliYear(): number {
  return getJalaliYearValue(new Date());
}

export function isJalaliLeapYear(year: number): boolean {
  return monthLength(year, 12) === 30;
}

export function monthLength(year: number, month: number): number {
  if (month <= 6) return 31;
  if (month <= 11) return 30;
  return isJalaliLeapYear(year) ? 30 : 29;
}