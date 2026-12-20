export function initialRichHtml(value: string): string {
  if (!value) return '';
  if (/<\/?(p|div|br|strong|b|em|i|u|ul|ol|table|img)\b/i.test(value)) return value;
  return value.split('\n').map(line => `<p>${line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') || '<br>'}</p>`).join('');
}

export function sanitizeRichHtml(value: string): string {
  const html = initialRichHtml(value);
  if (typeof DOMParser === 'undefined') return html;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  // Remove dangerous/executable containers together with their children FIRST
  // so unwrapping non-allowed tags below cannot leave script/style text behind.
  doc.querySelectorAll('script,style,iframe,object,embed,form,svg,math,template').forEach(node => node.remove());
  const allowedTags = new Set(['P', 'BR', 'STRONG', 'B', 'EM', 'I', 'U', 'UL', 'OL', 'LI', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD', 'IMG', 'H1', 'H2', 'H3', 'DIV', 'SPAN']);
  const allowedAttrs = new Set(['alt', 'title', 'colspan', 'rowspan', 'dir']);
  doc.querySelectorAll('*').forEach(node => {
    // DOMParser creates a complete document. Never replace its root elements;
    // browsers reject replacing <html> with "Only one element on document allowed".
    if (node === doc.documentElement || node === doc.body) return;
    if (!allowedTags.has(node.tagName)) {
      const parent = node.parentNode;
      if (!parent) return;
      while (node.firstChild) parent.insertBefore(node.firstChild, node);
      parent.removeChild(node);
      return;
    }
    [...node.attributes].forEach(attribute => {
      const name = attribute.name.toLowerCase();
      const attrValue = attribute.value.trim();
      const safeImage = node.tagName === 'IMG' && name === 'src' && /^data:image\/(png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i.test(attrValue) && attrValue.length <= 2_800_000;
      if (!allowedAttrs.has(name) && !safeImage) node.removeAttribute(attribute.name);
    });
  });
  return doc.body.innerHTML;
}
