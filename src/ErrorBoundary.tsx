import React, { Component, type ReactNode, type ErrorInfo } from 'react';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('ErrorBoundary caught:', error, info);
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return this.props.fallback ?? (
        <div style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#050510',
          color: '#e8e0ff',
          fontFamily: "'Inter', system-ui, sans-serif",
          padding: '2rem',
          textAlign: 'center',
        }}>
          <div>
            <div style={{ fontSize: '1.5rem', marginBottom: '0.5rem', opacity: 0.8 }}>
              Something went wrong
            </div>
            <div style={{ fontSize: '0.875rem', opacity: 0.5 }}>
              Try refreshing the page
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
