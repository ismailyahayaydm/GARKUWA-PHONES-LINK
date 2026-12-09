import { Component, ErrorInfo, ReactNode } from 'react';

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
    return {
      hasError: true,
      message: error.message || 'An unexpected error occurred.',
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Application boundary caught error:', error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#061024] text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#0C1A36] border border-[#D4AF37]/30 rounded-2xl p-8 text-center">
            <h2 className="font-display text-2xl font-semibold text-[#F5D061] mb-3">
              Unable to load section
            </h2>
            <p className="text-sm text-slate-300 mb-6 leading-relaxed">
              Something interrupted this view. Please refresh the page or contact Garkuwa Phones Links on WhatsApp.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 rounded-lg bg-[#D4AF37] text-[#061024] text-sm font-semibold hover:bg-[#E5C158] transition-colors"
            >
              Reload Storefront
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
