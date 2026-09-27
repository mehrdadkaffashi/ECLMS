import { useEffect, useState } from 'react';
import { FileText, Upload } from 'lucide-react';
import { api } from '../../api';
import { toast } from '../../toast';
import type { ContractTemplate, WordTemplate } from '../../types/api';

interface Props {
  headers: Record<string, string>;
}

const CONTRACT_TYPES = ['GENERAL', 'SERVICE', 'PURCHASE', 'CONSTRUCTION', 'CONSULTING', 'MAINTENANCE'];

export default function WordTemplatesPanel({ headers }: Props) {
  const [contractTemplates, setContractTemplates] = useState<ContractTemplate[]>([]);
  const [wordTemplates, setWordTemplates] = useState<WordTemplate[]>([]);
  const [templateName, setTemplateName] = useState('');
  const [templateType, setTemplateType] = useState('GENERAL');
  const [templateDescription, setTemplateDescription] = useState('');
  const [templateFile, setTemplateFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    try {
      const data = await api<{ items: ContractTemplate[] }>('/api/v1/contracts/templates', {}, headers);
      setContractTemplates(data.items || []);
      const word = (data.items || []).flatMap(t => (t as ContractTemplate & { word_templates?: WordTemplate[] }).word_templates || []);
      setWordTemplates(word);
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    load();
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [headers]);

  const uploadWordTemplate = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!templateFile || !templateName) return;
    setSaving(true);
    try {
      const form = new FormData();
      form.append('file', templateFile);
      form.append('name', templateName);
      form.append('contract_type', templateType);
      form.append('description', templateDescription);
      const data = await api<WordTemplate>('/api/v1/contracts/templates/upload', {
        method: 'POST',
        // FormData must set its own multipart boundary — never merge Content-Type.
        headers: { Authorization: headers.Authorization ?? '' },
        body: form,
      }, headers);
      setWordTemplates([data, ...wordTemplates]);
      setTemplateName('');
      setTemplateDescription('');
      setTemplateFile(null);
      toast.success('Word template uploaded');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Template upload failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 380px', gap: '24px' }}>
      <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '20px' }}>
        <h3 style={{ margin: '0 0 4px', fontSize: '16px' }}>Word document templates</h3>
        <p style={{ color: '#64748b', fontSize: '12px', margin: '0 0 16px' }}>
          Upload organization letterheads and contract-type templates. The active Word template is used during DOCX export; the built-in organization template is used when no custom template has been uploaded.
        </p>

        <div style={{ display: 'grid', gap: '8px' }}>
          <div style={{ padding: '10px 12px', background: '#f0fdf4', borderRadius: '8px', fontSize: '12px' }}>
            <strong>Built-in organization template</strong>
            <span style={{ color: '#166534', marginLeft: '8px' }}>Available for DOCX export</span>
          </div>
          {wordTemplates.map(item => (
            <div key={item.id} style={{ padding: '10px 12px', background: '#f8fafc', borderRadius: '8px', fontSize: '12px' }}>
              <strong>{item.name}</strong>
              <span style={{ color: '#64748b', marginLeft: '8px' }}>{item.contract_type} · {item.file_name}</span>
              <div style={{ color: '#64748b', marginTop: '3px' }}>{item.description || 'No description'}</div>
            </div>
          ))}
          {wordTemplates.length === 0 && (
            <div style={{ color: '#94a3b8', fontSize: '12px', textAlign: 'center', padding: '12px' }}>No custom Word templates uploaded yet.</div>
          )}
        </div>

        <h3 style={{ margin: '24px 0 10px', fontSize: '15px' }}>Contract template library</h3>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          {contractTemplates.map(t => (
            <span key={t.key} style={{ background: '#f1f5f9', color: '#334155', borderRadius: '999px', padding: '5px 10px', fontSize: '11px', fontWeight: 700 }}>
              {t.name} <span style={{ color: '#7c3aed' }}>· {t.contract_type}</span>
            </span>
          ))}
        </div>
      </div>

      <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '20px' }}>
        <h3 style={{ margin: '0 0 14px', fontSize: '15px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <FileText size={16} color="#7c3aed" /> Upload a Word template
        </h3>
        <form onSubmit={uploadWordTemplate} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <label style={{ fontSize: '11px', color: '#475569', fontWeight: 600 }}>
            Template name
            <input
              value={templateName}
              onChange={e => setTemplateName(e.target.value)}
              required
              placeholder="Organization letterhead"
              style={{ display: 'block', width: '100%', marginTop: 4, padding: 8, border: '1px solid #cbd5e1', borderRadius: 6, boxSizing: 'border-box' }}
            />
          </label>
          <label style={{ fontSize: '11px', color: '#475569', fontWeight: 600 }}>
            Contract type
            <select
              value={templateType}
              onChange={e => setTemplateType(e.target.value)}
              style={{ display: 'block', width: '100%', marginTop: 4, padding: 8, border: '1px solid #cbd5e1', borderRadius: 6, background: '#fff' }}
            >
              {CONTRACT_TYPES.map(type => <option key={type}>{type}</option>)}
            </select>
          </label>
          <label style={{ fontSize: '11px', color: '#475569', fontWeight: 600 }}>
            Description
            <input
              value={templateDescription}
              onChange={e => setTemplateDescription(e.target.value)}
              placeholder="A4 letterhead and signature layout"
              style={{ display: 'block', width: '100%', marginTop: 4, padding: 8, border: '1px solid #cbd5e1', borderRadius: 6, boxSizing: 'border-box' }}
            />
          </label>
          <label style={{ fontSize: '11px', color: '#475569', fontWeight: 600 }}>
            DOCX file
            <input
              type="file"
              accept=".docx"
              onChange={e => setTemplateFile(e.target.files?.[0] || null)}
              required
              style={{ display: 'block', width: '100%', marginTop: 7, fontSize: 11 }}
            />
          </label>
          <button
            type="submit"
            disabled={saving}
            style={{ background: '#0f766e', color: '#fff', border: 'none', borderRadius: '7px', padding: '9px 14px', fontWeight: 700, fontSize: '12px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '7px' }}
          >
            <Upload size={14} /> {saving ? 'Uploading…' : 'Upload Word template'}
          </button>
        </form>
      </div>
    </div>
  );
}