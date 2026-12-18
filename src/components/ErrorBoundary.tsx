import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    let message = 'An unexpected error occurred while syncing your ledger.';
    if (error instanceof Error) {
      try {
        const parsed = JSON.parse(error.message) as { error?: string; path?: string };
        if (parsed.error) {
          message = parsed.path
            ? `Database sync error at ${parsed.path}: ${parsed.error}`
            : parsed.error;
        }
      } catch {
        message = error.message || message;
      }
    }
    return { hasError: true, message };
  }

  override componentDidCatch(error: unknown): void {
    console.error('PennyPost ErrorBoundary caught error:', error);
  }

  override render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-app-gradient px-6">
          <div className="max-w-md rounded-[6px] border border-red-300 bg-white p-6 text-center shadow-sm dark:border-red-900/60 dark:bg-[#1B1E1C]">
            <h1 className="font-display text-2xl font-semibold text-[#191B1A] dark:text-[#F2EFE9]">
              Something went wrong
            </h1>
            <p className="mt-2 font-mono-tabular text-xs leading-relaxed text-[#191B1A]/65 dark:text-[#F2EFE9]/65">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 inline-flex min-h-[40px] items-center justify-center rounded-[4px] bg-[#23533E] px-4 font-mono-tabular text-xs font-bold text-white hover:bg-[#1A3E2E] transition-colors"
            >
              Reload PennyPost
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
