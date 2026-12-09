import { useEffect, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Info, XCircle } from 'lucide-react';
import { settle, snapshot, subscribe } from '../utils/dialogs';

/** Renders the dialogs queued by appAlert / appConfirm (utils/dialogs.ts), one at a time. */
const TONE = {
  info:    { Icon: Info,          ring: 'bg-blue-50 text-[#1B3A6B]' },
  warning: { Icon: AlertTriangle, ring: 'bg-amber-50 text-amber-600' },
  error:   { Icon: XCircle,       ring: 'bg-red-50 text-red-600' },
} as const;

export default function DialogHost() {
  const items = useSyncExternalStore(subscribe, snapshot);
  const current = items[0];
  const okRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!current) return;
    okRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); settle(current.id, current.kind === 'alert'); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [current]);

  if (!current) return null;
  const { Icon, ring } = TONE[current.tone];
  const cancel = () => settle(current.id, current.kind === 'alert');

  return createPortal(
    <div className="fixed inset-0 flex items-center justify-center p-3 sm:p-4" style={{ zIndex: 10000 }}>
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={cancel} />
      <div role="alertdialog" aria-modal="true" aria-labelledby="app-dialog-title"
        className="relative bg-white rounded-2xl shadow-2xl w-full max-w-md" dir="rtl">
        <div className="px-6 pt-6 pb-5 flex gap-4">
          <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${ring}`}>
            <Icon size={20} />
          </div>
          <div className="min-w-0 pt-1">
            <h2 id="app-dialog-title" className="text-base font-bold text-slate-800">{current.title}</h2>
            <p className="text-sm text-slate-600 mt-1.5 leading-relaxed whitespace-pre-line break-words">{current.message}</p>
          </div>
        </div>
        <div className="flex gap-2 px-6 pb-5">
          <button ref={okRef} type="button" onClick={() => settle(current.id, true)}
            className={`flex-1 py-2.5 rounded-xl font-semibold text-sm text-white transition-colors ${current.danger
              ? 'bg-red-600 hover:bg-red-700' : 'bg-[#1B3A6B] hover:bg-[#15306a]'}`}>
            {current.confirmLabel}
          </button>
          {current.kind === 'confirm' && (
            <button type="button" onClick={cancel}
              className="px-5 py-2.5 border border-slate-200 rounded-xl text-sm text-slate-600 hover:bg-slate-50">
              {current.cancelLabel}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
