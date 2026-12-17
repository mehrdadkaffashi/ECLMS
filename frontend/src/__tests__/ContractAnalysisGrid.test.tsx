import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import ContractAnalysisGrid from '../components/ContractAnalysisGrid';

describe('ContractAnalysisGrid', () => {
  it('renders empty states when versions, review, and clauses are absent', () => {
    render(<ContractAnalysisGrid versions={[]} review={null} clauses={null} />);
    expect(screen.getByText('No versions yet.')).toBeInTheDocument();
    expect(screen.getByText(/Run "AI Review"/i)).toBeInTheDocument();
    expect(screen.getByText(/Run "Analyze Clauses"/i)).toBeInTheDocument();
  });

  it('renders version history, AI review findings with warning banner, and clause analysis', () => {
    render(
      <ContractAnalysisGrid
        versions={[
          { id: 'v1', version_number: 1, content: 'Hello world', is_active: false, created_at: '2026-09-01T10:00:00Z' },
          { id: 'v2', version_number: 2, content: 'Updated master terms', is_active: true, created_at: '2026-09-10T10:00:00Z' },
        ]}
        review={{
          overall_risk_level: 'HIGH',
          provider: 'rules',
          version_number: 2,
          warnings: ['fallback'],
          findings: [
            {
              severity: 'HIGH',
              title: 'Uncapped Liability',
              message: 'No cap on consequential damages.',
              suggestion: 'Cap liability at 12 months of fees.',
            },
          ],
        }}
        clauses={{
          missing_recommended_types: ['GOVERNING_LAW'],
          clauses: [
            {
              title: 'Termination for Convenience',
              risk_level: 'MEDIUM',
              analysis_notes: 'Requires 30-day written notice.',
            },
          ],
        }}
      />,
    );

    expect(screen.getByText('v2 (active)')).toBeInTheDocument();
    expect(screen.getByText('Uncapped Liability')).toBeInTheDocument();
    expect(screen.getByText(/Cap liability at 12 months/i)).toBeInTheDocument();
    expect(screen.getByText(/LLM reviewer was unavailable/i)).toBeInTheDocument();
    expect(screen.getByText('GOVERNING_LAW')).toBeInTheDocument();
    expect(screen.getByText('Termination for Convenience')).toBeInTheDocument();
  });
});
