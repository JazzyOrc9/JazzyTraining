import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let friendly = 'אירעה שגיאה בלתי צפויה בטעינת המסך.';
    try {
      const parsed = JSON.parse(error.message) as { operationType?: string; error?: string };
      if (parsed?.operationType) {
        friendly = 'אירעה שגיאת הרשאות בסנכרון הנתונים מול הענן. ניתן לרענן ולהמשיך בעבודה.';
      }
    } catch {
      if (error.message) {
        friendly = error.message;
      }
    }
    return { hasError: true, message: friendly };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('App ErrorBoundary caught error:', error, info);
  }

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        dir="rtl"
        className="min-h-dvh bg-black text-white flex items-center justify-center p-6"
      >
        <div className="max-w-md w-full bg-[#0e0f12] border border-white/[0.1] rounded-[28px] p-6 sm:p-8 text-right space-y-5">
          <div className="w-12 h-12 rounded-2xl bg-[#ff375f]/15 text-[#ff375f] flex items-center justify-center">
            <AlertTriangle className="w-6 h-6" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-black text-white">משהו השתבש</h1>
            <p className="text-sm text-zinc-400 leading-relaxed">{this.state.message}</p>
          </div>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="min-h-[48px] px-6 py-2.5 rounded-full bg-[#c8ff2e] hover:bg-[#d7ff62] text-black text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            <span>טען מחדש</span>
          </button>
        </div>
      </div>
    );
  }
}
