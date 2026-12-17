import { render, screen, fireEvent } from '@testing-library/react';
import { vi, describe, it, expect } from 'vitest';
import ContractDocumentsSection from '../components/ContractDocumentsSection';

vi.mock('../download', () => ({ downloadAuthenticated: vi.fn() }));
import { downloadAuthenticated } from '../download';

describe('ContractDocumentsSection', () => {
  it('renders empty state and signed banner when contract is signed', () => {
    render(
      <ContractDocumentsSection
        documents={[]}
        headers={{ Authorization: 'Bearer tok' }}
        docType="attachment"
        setDocType={vi.fn()}
        file={null}
        setFile={vi.fn()}
        uploading={false}
        isSigned={true}
        onUpload={vi.fn()}
      />,
    );
    expect(screen.getByText(/No documents uploaded/i)).toBeInTheDocument();
    expect(screen.getByText(/Signature recorded/i)).toBeInTheDocument();
  });

  it('renders document rows and triggers authenticated download', () => {
    render(
      <ContractDocumentsSection
        documents={[
          {
            id: 'doc-1',
            contract_id: 'c-1',
            doc_type: 'contract',
            title: 'MasterAgreement.pdf',
            created_at: '2026-09-18T10:00:00Z',
            version_count: 2,
          },
        ]}
        headers={{ Authorization: 'Bearer tok' }}
        docType="attachment"
        setDocType={vi.fn()}
        file={null}
        setFile={vi.fn()}
        uploading={false}
        isSigned={false}
        onUpload={vi.fn()}
      />,
    );

    expect(screen.getByText('MasterAgreement.pdf')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Download/i }));
    expect(downloadAuthenticated).toHaveBeenCalledWith(
      '/api/v1/documents/doc-1/download',
      { Authorization: 'Bearer tok' },
      'MasterAgreement.pdf',
    );
  });
});
