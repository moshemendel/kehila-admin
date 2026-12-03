/**
 * The console's own alert and confirm, in place of the browser's.
 *
 * window.alert/confirm show "localhost:5173 says" in the browser's chrome, in
 * the browser's language and layout, and cannot say which button does what.
 * These are promise-based so a call site reads the same as before:
 *
 *   if (!(await appConfirm({ title: 'מחיקת משתמש', message: '…', confirmLabel: 'מחיקה', danger: true }))) return;
 *   appAlert(e instanceof Error ? e.message : 'שגיאה בשמירה', { tone: 'error' });
 *
 * <DialogHost /> (components/DialogHost.tsx) is mounted once, in main.tsx. Dialogs queue: a second call
 * while one is open waits its turn rather than replacing it.
 */

export type Tone = 'info' | 'error' | 'warning';

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Red confirm button, for deletes and other changes that cannot be undone. */
  danger?: boolean;
}

export interface AlertOptions {
  title?: string;
  tone?: Tone;
  okLabel?: string;
}

export interface Pending {
  id: number;
  kind: 'alert' | 'confirm';
  title: string;
  message: string;
  tone: Tone;
  confirmLabel: string;
  cancelLabel: string;
  danger: boolean;
  resolve: (ok: boolean) => void;
}

let queue: Pending[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());

function push(p: Omit<Pending, 'id'>) {
  queue = [...queue, { ...p, id: nextId++ }];
  emit();
}

export function settle(id: number, ok: boolean) {
  const p = queue.find(q => q.id === id);
  queue = queue.filter(q => q.id !== id);
  emit();
  p?.resolve(ok);
}

export function appConfirm(opts: ConfirmOptions | string): Promise<boolean> {
  const o = typeof opts === 'string' ? { message: opts } : opts;
  return new Promise(resolve => push({
    kind: 'confirm',
    title: o.title ?? 'אישור פעולה',
    message: o.message,
    tone: o.danger ? 'warning' : 'info',
    confirmLabel: o.confirmLabel ?? 'אישור',
    cancelLabel: o.cancelLabel ?? 'ביטול',
    danger: !!o.danger,
    resolve,
  }));
}

export function appAlert(message: string, opts: AlertOptions = {}): Promise<void> {
  const tone = opts.tone ?? 'info';
  return new Promise(resolve => push({
    kind: 'alert',
    title: opts.title ?? (tone === 'error' ? 'משהו השתבש' : 'שימו לב'),
    message,
    tone,
    confirmLabel: opts.okLabel ?? 'הבנתי',
    cancelLabel: '',
    danger: false,
    resolve: () => resolve(),
  }));
}

/** Shorthand for a caught error: its message, or the fallback. */
export function appError(e: unknown, fallback: string): Promise<void> {
  const msg = e instanceof Error ? e.message
    : (e && typeof e === 'object' && 'message' in e && typeof e.message === 'string') ? e.message
    : fallback;
  return appAlert(msg || fallback, { tone: 'error' });
}

export const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const snapshot = () => queue;
