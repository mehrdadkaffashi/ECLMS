import React, { useEffect, useRef, useState } from 'react';
import { AlignCenter, AlignLeft, AlignRight, Bold, ImagePlus, Italic, List, ListOrdered, Table2, Underline } from 'lucide-react';
import { sanitizeRichHtml } from './richTextUtils';

interface Props {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  minHeight?: number;
}

const button: React.CSSProperties = { border: '1px solid #cbd5e1', background: '#fff', borderRadius: 4, padding: '4px 6px', cursor: 'pointer', fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 3 };

export default function RichTextEditor({ value, onChange, placeholder, minHeight = 96 }: Props) {
  const editor = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const lastEmittedRef = useRef<string | null>(null);

  const emitChange = () => {
    const html = editor.current?.innerHTML || '';
    lastEmittedRef.current = html;
    onChange(html);
  };

  useEffect(() => {
    if (!editor.current) return;
    // Skip re-injecting HTML triggered by the user's own keystrokes so the caret
    // does not jump to offset 0 while typing.
    if (value === lastEmittedRef.current) return;
    const clean = sanitizeRichHtml(value);
    if (editor.current.innerHTML !== clean) editor.current.innerHTML = clean;
    lastEmittedRef.current = value;
  }, [value]);

  const command = (name: string, commandValue?: string) => {
    editor.current?.focus();
    document.execCommand(name, false, commandValue);
    emitChange();
  };

  const setDirection = (direction: 'ltr' | 'rtl') => {
    editor.current?.focus();
    const selection = window.getSelection();
    const node = selection?.anchorNode;
    const element = node instanceof Element ? node : node?.parentElement;
    const block = element?.closest('p,div,li,h1,h2,h3') as HTMLElement | null;
    if (block && editor.current?.contains(block)) block.dir = direction;
    else if (editor.current) editor.current.dir = direction;
    emitChange();
  };

  const [tablePickerOpen, setTablePickerOpen] = useState(false);
  const [tableRows, setTableRows] = useState('3');
  const [tableColumns, setTableColumns] = useState('3');

  const insertTable = () => {
    const rows = Math.max(1, Math.min(12, Number(tableRows) || 3));
    const columns = Math.max(1, Math.min(8, Number(tableColumns) || 3));
    const cells = Array.from({ length: columns }, () => '<td style="border:1px solid #94a3b8;padding:6px;min-width:70px">Cell</td>').join('');
    const table = `<table style="border-collapse:collapse;width:100%;margin:8px 0"><tbody>${Array.from({ length: rows }, () => `<tr>${cells}</tr>`).join('')}</tbody></table><p><br></p>`;
    command('insertHTML', table);
    setTablePickerOpen(false);
  };

  const addImage = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => command('insertImage', String(reader.result));
    reader.readAsDataURL(file);
    event.target.value = '';
  };

  return <div style={{ border: '1px solid #cbd5e1', borderRadius: 6, overflow: 'hidden', background: '#fff' }}>
    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', padding: 5, background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
      <button type="button" title="Bold" onMouseDown={e => e.preventDefault()} onClick={() => command('bold')} style={button}><Bold size={13} /></button>
      <button type="button" title="Italic" onMouseDown={e => e.preventDefault()} onClick={() => command('italic')} style={button}><Italic size={13} /></button>
      <button type="button" title="Underline" onMouseDown={e => e.preventDefault()} onClick={() => command('underline')} style={button}><Underline size={13} /></button>
      <label title="Text color" style={{ ...button, padding: '2px 5px' }}>A <input type="color" defaultValue="#1f2937" onChange={e => command('foreColor', e.target.value)} style={{ width: 18, height: 18, border: 0, padding: 0 }} /></label>
      <span style={{ borderLeft: '1px solid #cbd5e1', margin: '0 2px' }} />
      <button type="button" title="Align left" onMouseDown={e => e.preventDefault()} onClick={() => command('justifyLeft')} style={button}><AlignLeft size={13} /></button>
      <button type="button" title="Align center" onMouseDown={e => e.preventDefault()} onClick={() => command('justifyCenter')} style={button}><AlignCenter size={13} /></button>
      <button type="button" title="Align right" onMouseDown={e => e.preventDefault()} onClick={() => command('justifyRight')} style={button}><AlignRight size={13} /></button>
      <button type="button" title="Left-to-right" onClick={() => setDirection('ltr')} style={button}>LTR</button>
      <button type="button" title="Right-to-left" onClick={() => setDirection('rtl')} style={button}>RTL</button>
      <span style={{ borderLeft: '1px solid #cbd5e1', margin: '0 2px' }} />
      <button type="button" title="Bulleted list" onClick={() => command('insertUnorderedList')} style={button}><List size={13} /></button>
      <button type="button" title="Numbered list" onClick={() => command('insertOrderedList')} style={button}><ListOrdered size={13} /></button>
      <button type="button" title="Insert table" aria-label="Insert table" aria-expanded={tablePickerOpen} onClick={() => setTablePickerOpen(v => !v)} style={button}><Table2 size={13} /></button>
      <button type="button" title="Add image" onClick={() => fileInput.current?.click()} style={button}><ImagePlus size={13} /></button>
      <input ref={fileInput} type="file" accept="image/*" onChange={addImage} style={{ display: 'none' }} />
    </div>
    {tablePickerOpen && (
      <div style={{ display: 'flex', gap: 8, alignItems: 'end', padding: 8, background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
        <label htmlFor="rte-rows" style={{ fontSize: 11, fontWeight: 600, color: '#475569' }}>Rows
          <input id="rte-rows" type="number" min={1} max={12} value={tableRows} onChange={e => setTableRows(e.target.value)} style={{ display: 'block', width: 64, marginTop: 4, padding: '4px 6px', border: '1px solid #cbd5e1', borderRadius: 4, fontSize: 12 }} />
        </label>
        <label htmlFor="rte-cols" style={{ fontSize: 11, fontWeight: 600, color: '#475569' }}>Columns
          <input id="rte-cols" type="number" min={1} max={8} value={tableColumns} onChange={e => setTableColumns(e.target.value)} style={{ display: 'block', width: 64, marginTop: 4, padding: '4px 6px', border: '1px solid #cbd5e1', borderRadius: 4, fontSize: 12 }} />
        </label>
        <button type="button" onClick={insertTable} style={{ ...button, background: '#7c3aed', color: '#fff', border: 'none' }}>Insert</button>
        <button type="button" onClick={() => setTablePickerOpen(false)} style={button}>Cancel</button>
      </div>
    )}
    <div ref={editor} contentEditable suppressContentEditableWarning aria-label={placeholder || 'Rich contract text'} aria-multiline="true" onInput={emitChange} onBlur={() => { const clean = sanitizeRichHtml(editor.current?.innerHTML || ''); if (editor.current && editor.current.innerHTML !== clean) editor.current.innerHTML = clean; emitChange(); }} data-placeholder={placeholder || 'Write contract text…'} style={{ minHeight, padding: 10, outline: 'none', fontSize: 13, lineHeight: 1.55, direction: 'ltr' }} />
  </div>;
}
