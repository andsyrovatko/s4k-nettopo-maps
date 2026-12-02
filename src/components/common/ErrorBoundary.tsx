import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw, LogOut, Map } from 'lucide-react';

interface Props {
  children: ReactNode;
  fallbackTitle?: string;
  isCanvasOnly?: boolean;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  declare props: Props;
  declare state: State;

  constructor(props: Props) {
    super(props);
    this.state = {
      hasError: false,
      error: null
    };
  }

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('ErrorBoundary caught an unhandled error:', error, errorInfo);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleResetMap = () => {
    try {
      localStorage.clear();
    } catch {}
    try {
      sessionStorage.clear();
    } catch {}
    window.location.reload();
  };

  private handleLogout = () => {
    localStorage.removeItem('nettopo_token');
    localStorage.removeItem('nettopo_active_map_id');
    window.location.reload();
  };

  public render() {
    if (this.state.hasError) {
      if (this.props.isCanvasOnly) {
        return (
          <div className="flex-1 flex flex-col items-center justify-center p-8 bg-slate-100 dark:bg-slate-900 text-slate-800 dark:text-slate-200 text-center">
            <div className="max-w-md w-full bg-white dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700/80 rounded-2xl p-6 shadow-xl flex flex-col items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-500">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-bold text-base text-slate-900 dark:text-white mb-1">
                  {this.props.fallbackTitle || 'Помилка завантаження карти'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Виникла помилка під час рендерингу карти. Спробуйте оновити сторінку або обрати іншу карту зі списку ліворуч.
                </p>
              </div>

              {this.state.error && (
                <div className="w-full text-left bg-slate-50 dark:bg-slate-950 p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-[11px] font-mono text-rose-500 dark:text-rose-400 overflow-x-auto max-h-24">
                  {this.state.error.message || String(this.state.error)}
                </div>
              )}

              <div className="flex items-center gap-2 w-full pt-1">
                <button
                  type="button"
                  onClick={this.handleResetMap}
                  className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Map className="w-3.5 h-3.5" />
                  <span>Скинути карту</span>
                </button>
                <button
                  type="button"
                  onClick={this.handleReload}
                  className="flex items-center justify-center gap-1.5 py-2 px-3 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-medium transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Оновити</span>
                </button>
              </div>
            </div>
          </div>
        );
      }

      return (
        <div className="min-h-screen w-full bg-[#0f172a] text-slate-100 flex flex-col items-center justify-center p-6 text-center select-none">
          <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-2xl flex flex-col items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-500 shadow-lg shadow-rose-500/10">
              <AlertTriangle className="w-7 h-7" />
            </div>

            <div>
              <h2 className="text-lg font-bold text-white mb-1.5">
                {this.props.fallbackTitle || 'Помилка додатку'}
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                Під час роботи інтерфейсу виникла помилка. Ви можете перезавантажити сторінку, скинути кеш або виконати повторний вхід.
              </p>
            </div>

            {this.state.error && (
              <div className="w-full text-left bg-slate-950 p-3 rounded-lg border border-slate-800 text-[11px] font-mono text-rose-400 overflow-x-auto max-h-32">
                {this.state.error.message || String(this.state.error)}
              </div>
            )}

            <div className="flex flex-col gap-2 w-full pt-2">
              <button
                type="button"
                onClick={this.handleResetMap}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold shadow-md shadow-indigo-600/25 transition-all cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Очистити кеш карти і перезавантажити</span>
              </button>

              <button
                type="button"
                onClick={this.handleLogout}
                className="w-full flex items-center justify-center gap-2 py-2 px-4 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-medium border border-slate-700/60 transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Вийти з акаунта</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
