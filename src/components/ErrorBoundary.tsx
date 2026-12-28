import React from 'react';
import { AlertTriangle, Copy, RotateCcw, Trash2 } from 'lucide-react';
import { clearAllPersistedState } from '../services/persistence';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  copied: boolean;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  private copyTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null, copied: false };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { hasError: true, error };
  }

  override componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('EQzer uncaught render error:', error, info.componentStack);
  }

  override componentWillUnmount(): void {
    if (this.copyTimer !== null) {
      clearTimeout(this.copyTimer);
      this.copyTimer = null;
    }
  }

  private handleCopyReport = async () => {
    const report = [
      'EQzer Crash Report',
      `Time: ${new Date().toISOString()}`,
      `Error: ${this.state.error?.message ?? 'Unknown error'}`,
      this.state.error?.stack ?? '',
    ].join('\n');
    try {
      await navigator.clipboard.writeText(report);
      this.setState({ copied: true });
      if (this.copyTimer !== null) clearTimeout(this.copyTimer);
      this.copyTimer = setTimeout(() => {
        this.copyTimer = null;
        this.setState({ copied: false });
      }, 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  private handleResetAndReload = () => {
    clearAllPersistedState();
    window.location.reload();
  };

  override render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-screen items-center justify-center bg-chassis p-6 text-ink-primary">
        <div role="alert" className="panel-plate w-full max-w-lg rounded-xl p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="rounded-lg bg-[var(--status-danger-bg)] p-2.5 text-[var(--status-danger)]">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <h1 className="text-base font-semibold">EQzer encountered an unexpected error</h1>
              <p className="text-sm text-ink-secondary">
                Your Windows audio service is unaffected. You can reload the interface or reset
                saved local preferences if settings became corrupted.
              </p>
            </div>
          </div>

          {this.state.error && (
            <pre className="max-h-40 overflow-auto rounded-lg bg-well p-3 font-mono-num text-xs text-ink-secondary">
              {this.state.error.message}
              {this.state.error.stack ? `\n\n${this.state.error.stack}` : ''}
            </pre>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-spruce px-3.5 py-2 text-xs font-semibold text-white hover:bg-spruce-hover"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reload EQzer
            </button>
            <button
              type="button"
              onClick={this.handleCopyReport}
              className="inline-flex items-center gap-1.5 rounded-lg border border-hairline bg-panel px-3 py-2 text-xs font-medium text-ink-primary hover:bg-well"
            >
              <Copy className="h-3.5 w-3.5" />
              {this.state.copied ? 'Report Copied' : 'Copy Crash Report'}
            </button>
            <button
              type="button"
              onClick={this.handleResetAndReload}
              className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs font-medium text-[var(--status-danger)] hover:opacity-90"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Reset Local Settings
            </button>
          </div>
        </div>
      </div>
    );
  }
}
