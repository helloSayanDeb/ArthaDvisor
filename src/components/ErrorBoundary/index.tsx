'use client';

import { Component, type ReactNode } from 'react';
import { AlertTriangle, Refresh } from 'reicon-react';
import { Reicon } from '@/components/icons/Reicon';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}
interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  render() {
    const { error } = this.state;
    if (error) {
      return (
        this.props.fallback ?? (
          <div className="flex flex-col items-center justify-center min-h-[320px] gap-4 p-8 text-center">
            <div className="w-12 h-12 rounded-full bg-[var(--ad-blue-soft)] text-[var(--ad-blue)] flex items-center justify-center">
              <Reicon icon={AlertTriangle} size={24} />
            </div>
            <div>
              <p className="font-semibold mb-1">Something went wrong</p>
              <p className="text-sm text-[var(--ad-graphite)] mb-4 max-w-xs">{error.message}</p>
              <button
                type="button"
                onClick={() => this.setState({ error: null })}
                className="artha-btn-outline text-sm"
              >
                <Reicon icon={Refresh} size={15} />
                Try again
              </button>
            </div>
          </div>
        )
      );
    }
    return this.props.children;
  }
}
