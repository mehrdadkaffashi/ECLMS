import { describe, expect, it } from 'vitest';
import { sanitizeRichHtml } from '../components/richTextUtils';

describe('sanitizeRichHtml', () => {
  it('removes script and style elements together with their contents', () => {
    const clean = sanitizeRichHtml('<script>alert("xss")</script><style>body{display:none}</style><p>Safe <b>text</b></p>');
    expect(clean).not.toContain('script');
    expect(clean).not.toContain('alert');
    expect(clean).not.toContain('style');
    expect(clean).not.toContain('display:none');
    expect(clean).toContain('Safe');
    expect(clean).toContain('<b>text</b>');
  });

  it('strips inline event handlers and javascript URLs', () => {
    const clean = sanitizeRichHtml('<p onclick="alert(1)">Hello</p><img src="javascript:alert(2)" alt="bad">');
    expect(clean).not.toContain('onclick');
    expect(clean).not.toContain('javascript:');
    expect(clean).toContain('Hello');
  });
});
