import { X } from 'lucide-react';
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { cn } from '../lib/format';

interface Toast {
  id: number;
  message: string;
  tone: 'info' | 'error';
  link?: { to: string; label: string };
}

type ShowToast = (message: string, options?: { tone?: Toast['tone']; link?: Toast['link'] }) => void;

const ToastContext = createContext<ShowToast>(() => {});

export const useToast = () => useContext(ToastContext);

export function Toaster({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setToasts((current) => current.filter((t) => t.id !== id)), []);

  const show = useCallback<ShowToast>(
    (message, options = {}) => {
      const id = nextId.current++;
      setToasts((current) => [...current.slice(-3), { id, message, tone: options.tone ?? 'info', link: options.link }]);
      setTimeout(() => dismiss(id), 5000);
    },
    [dismiss],
  );

  const value = useMemo(() => show, [show]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex flex-col items-center gap-2 px-4">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={cn(
              'pointer-events-auto flex w-full max-w-sm items-center gap-3 rounded-xl border px-4 py-3 text-sm shadow-xl',
              toast.tone === 'error' ? 'border-rose-500/40 bg-rose-950 text-rose-100' : 'border-ink-600 bg-ink-800 text-zinc-100',
            )}
          >
            <p className="flex-1">{toast.message}</p>
            {toast.link && (
              <Link to={toast.link.to} onClick={() => dismiss(toast.id)} className="font-medium text-violet-300 hover:text-violet-200">
                {toast.link.label}
              </Link>
            )}
            <button onClick={() => dismiss(toast.id)} aria-label="Dismiss" className="text-zinc-400 hover:text-white">
              <X className="size-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
