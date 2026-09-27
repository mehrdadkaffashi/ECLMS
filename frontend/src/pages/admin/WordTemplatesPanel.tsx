import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FileText, Upload } from 'lucide-react';
import { api } from '../../api';
import { toast } from '../../toast';
import type { ContractTemplate, WordTemplate } from '../../types/api';

interface Props {
  headers: Record<string, string>;
}

const CONTRACT_TYPES = ['GENERAL', 'SERVICE', 'PURCHASE', 'CONSTRUCTION', 'CONSULTING', 'MAINTENANCE'];

export default function WordTemplatesPanel({ headers }: Props) {
  const { t } = useTranslation();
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
        <h3 style={{ margin: '0 0 4px', fontSize: '16px' }}>{t('page.admin.templates.title')}</h3>
        <p style={{ color: '#64748b', fontSize: '12px', margin: '0 0 16px' }}>
          {t('page.admin.templates.desc')}
        </p>

        <div style={{ display: 'grid', gap: '8px' }}>
          <div style={{ padding: '10px 12px', background: '#f0fdf4', borderRadius: '8px', fontSize: '12px' }}>
            <strong>{t('page.admin.templates.builtInTemplate')}</strong>
            <span style={{ color: '#166534', marginLeft: '8px' }}>{t('page.admin.templates.availableForExport')}</span>
          </div>
          {wordTemplates.map(item => (
            <div key={item.id} style={{ padding: '10px 12px', background: '#f8fafc', borderRadius: '8px', fontSize: '12px' }}>
              <strong>{item.name}</strong>
              <span style={{ color: '#64748b', marginLeft: '8px' }}>{item.contract_type} · {item.file_name}</span>
              <div style={{ color: '#64748b', marginTop: '3px' }}>{item.description || t('page.admin.templates.noDescription')}</div>
            </div>
          ))}
          {wordTemplates.length === 0 && (
            <div style={{ color: '#94a3b8', fontSize: '12px', textAlign: 'center', padding: '12px' }}>{t('page.admin.templates.noTemplates')}</div>
          )}
        </div>

        <h3 style={{ margin: '24px 0 10px', fontSize: '15px' }}>{t('page.admin.templates.contractTemplateLibrary')}</h3>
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
          <FileText size={16} color="#7c3aed" /> {t('page.admin.templates.uploadTemplate')}
        </h3>
        <form onSubmit={uploadWordTemplate} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <label style={{ fontSize: '11px', color: '#475569', fontWeight: 600 }}>
            {t('page.admin.templates.templateName')}
            <input
              value={templateName}
              onChange={e => setTemplateName(e.target.value)}
              required
              placeholder={t('page.admin.templates.templateNamePlaceholder')}
              style={{ display: 'block', width: '100%', marginTop: 4, padding: 8, border: '1px solid #cbd5e1', borderRadius: 6, boxSizing: 'border-box' }}
            />
          </label>
          <label style={{ fontSize: '11px', color: '#475569', fontWeight: 600 }}>
            {t('page.admin.templates.contractType')}
            <select
              value={templateType}
              onChange={e => setTemplateType(e.target.value)}
              style={{ display: 'block', width: '100%', marginTop: 4, padding: 8, border: '1px solid #cbd5e1', borderRadius: 6, background: '#fff' }}
            >
              {CONTRACT_TYPES.map(type => <option key={type}>{type}</option>)}
            </select>
          </label>
          <label style={{ fontSize: '11px', color: '#475569', fontWeight: 600 }}>
            {t('page.admin.templates.description')}
            <input
              value={templateDescription}
              onChange={e => setTemplateDescription(e.target.value)}
              placeholder={t('page.admin.templates.descriptionPlaceholder')}
              style={{ display: 'block', width: '100%', marginTop: 4, padding: 8, border: '1px solid #cbd5e1', borderRadius: 6, boxSizing: 'border-box' }}
            />
          </label>
          <label style={{ fontSize: '11px', color: '#475569', fontWeight: 600 }}>
            {t('page.admin.templates.docxFile')}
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
            <Upload size={14} /> {saving ? t('page.admin.templates.uploading') : t('page.admin.templates.uploadWordTemplate')}
          </button>
        </form>
      </div>
    </div>
  );
}