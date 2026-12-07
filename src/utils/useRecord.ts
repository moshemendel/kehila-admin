/**
 * One Firestore document edited across several tabs.
 *
 * There is a single form for the whole page; each tab names the stored fields it
 * owns and saves only those the user actually changed. "Changed" is measured by
 * running the stored document through the same form → payload path, so a save
 * never adds or rewrites a field just because the form normalises it. The
 * security rules judge a save by the fields it touches and refuse all of it for
 * one the role may not write.
 */
import { useCallback, useEffect, useState } from 'react';
import { deleteField, doc, getDoc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';

const stable = (v: unknown): string => JSON.stringify(v, (_k, x) =>
  x && typeof x === 'object' && !Array.isArray(x)
    ? Object.fromEntries(Object.entries(x as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
    : x) ?? '';

export function useRecord<T extends { id: string }, F>(
  collectionName: string,
  id: string,
  toForm: (record: T) => F,
  toPayload: (form: F) => Record<string, unknown>,
) {
  const [record, setRecord] = useState<T | null>(null);
  const [form, setForm] = useState<F | null>(null);
  const [missing, setMissing] = useState(false);
  const fetchRecord = useCallback(async () => {
    const snap = await getDoc(doc(db, collectionName, id));
    return snap.exists() ? ({ ...snap.data(), id: snap.id } as T) : null;
  }, [collectionName, id]);

  useEffect(() => {
    let live = true;
    fetchRecord().then(r => {
      if (!live) return;
      if (!r) { setMissing(true); return; }
      setRecord(r);
      setForm(toForm(r));
    }).catch(() => { if (live) setMissing(true); });
    return () => { live = false; };
  }, [fetchRecord]); // eslint-disable-line react-hooks/exhaustive-deps -- toForm is a module-level function

  const changes = (keys: string[]) => {
    if (!record || !form) return {};
    const before = toPayload(toForm(record));
    const after = toPayload(form);
    return Object.fromEntries(keys
      .filter(k => stable(before[k]) !== stable(after[k]))
      .map(k => [k, after[k]]));
  };

  const dirty = (keys: string[]) => Object.keys(changes(keys)).length > 0;

  /** Writes the tab's changed fields; `extra` is written along with them. */
  const save = async (keys: string[], extra: Record<string, unknown> = {}) => {
    const patch = { ...changes(keys), ...extra };
    if (Object.keys(patch).length === 0) return;
    await updateDoc(doc(db, collectionName, id), {
      ...Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v === undefined ? deleteField() : v])),
      updatedAt: serverTimestamp(),
    });
    // Only the stored copy is refreshed: the other tabs keep what is typed in them.
    const fresh = await fetchRecord();
    if (fresh) setRecord(fresh);
  };

  const update = (patch: Partial<F>) => setForm(f => (f ? { ...f, ...patch } : f));

  return { record, form, update, dirty, save, missing };
}

/** Asks the browser to warn before a reload or close that would lose edits. */
export function useUnloadWarning(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [active]);
}
