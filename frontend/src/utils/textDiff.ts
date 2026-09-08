/**
 * Word-level diff utilities for the AI review and Advanced diff views.
 *
 * Produces colourable segments (same/add/remove) from two plain-text
 * strings. Long inputs collapse to a single replace segment so the
 * LCS matrix stays bounded.
 */

export interface DiffSegment {
  type: 'same' | 'add' | 'remove';
  text: string;
}

const MAX_TOKENS = 1500;

export function stripHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

function tokenize(text: string): string[] {
  return text.split(/(\s+)/).filter(t => t.length > 0);
}

/**
 * LCS-based word diff. Falls back to a single remove+add pair when
 * either side exceeds MAX_TOKENS tokens.
 */
export function diffWords(before: string, after: string): DiffSegment[] {
  const a = tokenize(before);
  const b = tokenize(after);
  if (a.length > MAX_TOKENS || b.length > MAX_TOKENS) {
    return [
      { type: 'remove', text: before },
      { type: 'add', text: after },
    ];
  }

  // DP table: lcs[i][j] = LCS length of a[i:] and b[j:]
  const n = a.length;
  const m = b.length;
  const lcs: Int32Array[] = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const ai = a[i] as string;
      const bj = b[j] as string;
      lcs[i]![j] = ai === bj ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
    }
  }

  const segments: DiffSegment[] = [];
  const push = (type: DiffSegment['type'], text: string) => {
    const last = segments[segments.length - 1];
    if (last && last.type === type) last.text += text;
    else segments.push({ type, text });
  };

  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    const ai = a[i] as string;
    const bj = b[j] as string;
    if (ai === bj) {
      push('same', ai);
      i++;
      j++;
    } else if (lcs[i + 1]![j]! >= lcs[i]![j + 1]!) {
      push('remove', ai);
      i++;
    } else {
      push('add', bj);
      j++;
    }
  }
  while (i < n) push('remove', a[i++] as string);
  while (j < m) push('add', b[j++] as string);

  return segments.filter(s => s.text.length > 0);
}

export function diffStats(segments: DiffSegment[]): { added: number; removed: number } {
  return segments.reduce(
    (acc, s) => {
      if (s.type === 'add') acc.added += s.text.trim() ? s.text.trim().split(/\s+/).length : 0;
      if (s.type === 'remove') acc.removed += s.text.trim() ? s.text.trim().split(/\s+/).length : 0;
      return acc;
    },
    { added: 0, removed: 0 },
  );
}
