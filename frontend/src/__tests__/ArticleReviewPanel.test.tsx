import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import ArticleReviewPanel from '../components/ArticleReviewPanel';

const baseProps = {
  articleTitle: 'Article 1 — Payment Terms',
  articleBody: 'Payment is due within 30 days.',
  versionNumber: 1,
  overallRisk: 'MEDIUM',
  findings: [],
  loading: false,
  previewedIndex: null,
  onPreview: vi.fn(),
  onApply: vi.fn(),
  onApplyAll: vi.fn(),
  onReject: vi.fn(),
  onClose: vi.fn(),
  applying: false,
  onClarify: vi.fn(),
};

describe('ArticleReviewPanel', () => {
  it('shows clarifying questions action when provider is llm', () => {
    render(<ArticleReviewPanel {...baseProps} provider="llm" />);
    expect(screen.getByRole('button', { name: /Ask the author clarifying questions/i })).toBeInTheDocument();
  });

  it('hides clarifying questions action when provider is rules', () => {
    render(<ArticleReviewPanel {...baseProps} provider="rules" />);
    expect(screen.queryByRole('button', { name: /Ask the author clarifying questions/i })).not.toBeInTheDocument();
  });
});
