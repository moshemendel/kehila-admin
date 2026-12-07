import { useCallback, useRef, useState } from 'react';
import { Languages } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import Modal from './Modal';
import TranslationsEditor, { type TranslatableCollection } from './TranslationsEditor';

/** Row action that opens one document's translations. Dev team and super admins only. */
export default function TranslationsButton({ collectionName, docId, name }: {
  collectionName: TranslatableCollection;
  docId: string;
  name: string;
}) {
  const { appUser } = useAuth();
  const roles = appUser?.roles ?? (appUser?.role ? [appUser.role] : []);
  const [open, setOpen] = useState(false);
  const dirty = useRef(false);
  const setDirty = useCallback((value: boolean) => { dirty.current = value; }, []);
  const close = useCallback(() => {
    if (dirty.current && !window.confirm('שינויים שלא נשמרו יאבדו. לסגור?')) return;
    dirty.current = false;
    setOpen(false);
  }, []);

  if (!roles.includes('super_admin') && !roles.includes('dev')) return null;

  return (
    // The modal is a portal, but React events still bubble to the table row.
    <span onClick={e => e.stopPropagation()}>
      <button onClick={() => setOpen(true)} title="תרגומים"
        className="p-1.5 rounded-lg hover:bg-blue-50 text-slate-400 hover:text-blue-600">
        <Languages size={14} />
      </button>
      <Modal open={open} title={`תרגומים · ${name}`} size="xl" onClose={close}>
        <TranslationsEditor collectionName={collectionName} docId={docId} onDirtyChange={setDirty} />
      </Modal>
    </span>
  );
}
