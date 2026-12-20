import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export default class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  override componentDidCatch(_error: Error, _info: ErrorInfo) {
    void _error;
    void _info;
  }

  override render() {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback;
      return (
        <div style={{
          background: '#fff',
          border: '1px solid #fecaca',
          borderRadius: '12px',
          padding: '24px',
          margin: '24px',
          color: '#991b1b',
        }}>
          <h3 style={{ margin: '0 0 8px', fontSize: '16px' }}>Something went wrong</h3>
          <p style={{ margin: '0 0 12px', fontSize: '13px', color: '#64748b' }}>
            An unexpected error occurred. Please retry or contact your administrator.
          </p>
          <div style={{ display: 'flex', gap: '8px' }}>
          <button
            onClick={() => this.setState({ hasError: false, error: null })}
            style={{
              background: '#4338ca',
              color: '#fff',
              border: 'none',
              borderRadius: '6px',
              padding: '7px 14px',
              cursor: 'pointer',
              fontSize: '13px',
              fontWeight: 600,
            }}
          >
            Try again
          </button>
          <button
            onClick={() => { this.setState({ hasError: false, error: null }); window.location.assign('/#/contracts'); }}
            style={{ background: '#fff', color: '#4338ca', border: '1px solid #c7d2fe', borderRadius: '6px', padding: '7px 14px', cursor: 'pointer', fontSize: '13px', fontWeight: 600 }}
          >
            Back to Contracts
          </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
