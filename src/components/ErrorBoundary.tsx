import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message };
  }

  public componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Application boundary caught error:', error, info);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#090A0F] text-zinc-100 flex items-center justify-center p-6">
          <div className="vesper-glass max-w-md w-full rounded-3xl p-6 space-y-4 text-center">
            <h1 className="font-display text-xl font-semibold">Something went wrong</h1>
            <p className="text-xs text-zinc-400 break-words">
              Verspor Hi-Fi encountered an unexpected error. You can safely reload the app to recover.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[44px] w-full rounded-full bg-white text-slate-900 font-semibold text-sm hover:bg-zinc-200 transition-colors"
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
