import React from 'react';
import { Download, FileText, Upload } from 'lucide-react';
import { downloadAuthenticated } from '../download';

export interface ContractDocumentItem {
  id: string;
  contract_id: string;
  doc_type: string;
  title: string;
  created_at: string;
  version_count?: number;
}

interface Props {
  documents: ContractDocumentItem[];
  headers: Record<string, string>;
  docType: string;
  setDocType: (value: string) => void;
  file: File | null;
  setFile: (file: File | null) => void;
  uploading: boolean;
  isSigned: boolean;
  onUpload: (e: React.FormEvent) => void;
}

const primaryBtn: React.CSSProperties = {
  border: 'none',
  padding: '6px 12px',
  borderRadius: '6px',
  fontWeight: 600,
  fontSize: '13px',
  cursor: 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  background: '#7c3aed',
  color: '#fff',
};

const outlineBtn: React.CSSProperties = {
  padding: '6px 12px',
  borderRadius: '6px',
  fontWeight: 600,
  fontSize: '13px',
  cursor: 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  background: '#fff',
  color: '#334155',
  border: '1px solid #cbd5e1',
};

export default function ContractDocumentsSection({
  documents,
  headers,
  docType,
  setDocType,
  file,
  setFile,
  uploading,
  isSigned,
  onUpload,
}: Props) {
  return (
    <div>
      <h3 style={{ fontSize: '15px', margin: '0 0 14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
        <Upload size={16} color="#7c3aed" /> Documents ({documents.length})
      </h3>
      <form onSubmit={onUpload} style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '14px' }}>
        <div className="contract-workspace__upload" style={{ display: 'flex', gap: '8px' }}>
          <select
            aria-label="Document type"
            value={docType}
            onChange={e => setDocType(e.target.value)}
            style={{ width: '160px', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', background: '#fff', boxSizing: 'border-box' }}
          >
            <option value="attachment">Attachment</option>
            <option value="contract">Contract</option>
            <option value="amendment">Amendment</option>
            {isSigned && <option value="signed_contract">Executed signed contract</option>}
          </select>
          <input
            aria-label="Upload contract file"
            type="file"
            onChange={e => setFile(e.target.files?.[0] || null)}
            style={{ flex: 1, fontSize: '12px' }}
          />
          <button type="submit" disabled={uploading || !file} style={primaryBtn}>
            {uploading ? 'Uploading…' : 'Upload'}
          </button>
        </div>
      </form>
      {isSigned && (
        <div style={{ marginBottom: '12px', background: '#ecfdf5', color: '#166534', border: '1px solid #86efac', borderRadius: '7px', padding: '9px', fontSize: '11px' }}>
          Signature recorded. Upload the executed signed contract above to complete the repository record.
        </div>
      )}
      {documents.length === 0 ? (
        <div style={{ fontSize: '12px', color: '#94a3b8' }}>No documents uploaded for this contract.</div>
      ) : (
        documents.map(d => (
          <div
            key={d.id}
            className="contract-workspace__document"
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 10px', borderRadius: '6px', border: '1px solid #e2e8f0', marginBottom: '6px', background: '#f8fafc' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <FileText size={14} color="#7c3aed" />
              <div>
                <div style={{ fontSize: '13px', fontWeight: 600, color: '#0f172a' }}>{d.title}</div>
                <div style={{ fontSize: '11px', color: '#64748b' }}>
                  {d.doc_type} · {d.version_count || 1} version(s)
                </div>
              </div>
            </div>
            <span style={{ fontSize: '11px', color: '#64748b' }}>{new Date(d.created_at).toLocaleDateString()}</span>
            <button
              onClick={() => downloadAuthenticated(`/api/v1/documents/${d.id}/download`, headers, d.title)}
              style={outlineBtn}
              title="Download latest version"
            >
              <Download size={14} /> Download
            </button>
          </div>
        ))
      )}
    </div>
  );
}
