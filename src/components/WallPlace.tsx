import { useState } from 'react';
import { deleteField, doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from '../firebase';
import { appError } from '../utils/dialogs';
import { inp, lbl } from './formStyles';

/** synagogues/{id}/wallSubs/{memorialId} — who pays for a name on the screen's wall. Admins only. */
export interface WallSub { payer: string; monthlyAgorot: number; until: string }

export const dateKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const shortDate = (key: string) => key.split('-').reverse().join('/');

/** `months` after the later of today and the date the place already runs to. */
function extend(until: string, months: number) {
  const today = dateKey(new Date());
  const [y, m, d] = (until > today ? until : today).split('-').map(Number);
  const next = new Date(y, m - 1 + months, d, 12);
  // 31 January and a month is the end of February, not March.
  if (next.getDate() !== d) next.setDate(0);
  return dateKey(next);
}

/** The usual monthly price of each frame, in shekels; the gabbai may type another. */
const PRICE = { small: 100, big: 300 };

export default function WallPlace({ synagogueId, memorialId, sub, big: wasBig, text: wasText, onDone }: {
  synagogueId: string; memorialId: string; sub?: WallSub; big?: boolean; text?: string; onDone: () => void;
}) {
  const [text, setText] = useState(wasText ?? '');
  const [big, setBig] = useState(!!wasBig);
  const [payer, setPayer] = useState(sub?.payer ?? '');
  const [price, setPrice] = useState(String(sub ? sub.monthlyAgorot / 100 : PRICE.small));
  /** Changing the frame changes a usual price, and leaves one the gabbai typed. */
  const choose = (next: boolean) => {
    if (price === String(PRICE[big ? 'big' : 'small'])) setPrice(String(PRICE[next ? 'big' : 'small']));
    setBig(next);
  };
  const [until, setUntil] = useState(sub?.until ?? '');
  const [saving, setSaving] = useState(false);
  const agorot = Math.round(Number(price) * 100);
  const ready = !!payer.trim() && !!until && agorot >= 0 && Number.isFinite(agorot);

  /** The public entry holds only the date; the payer and the price stay with the admins. */
  async function write(keep: boolean) {
    setSaving(true);
    const batch = writeBatch(db);
    const memorial = doc(db, 'synagogues', synagogueId, 'memorials', memorialId);
    const paid = doc(db, 'synagogues', synagogueId, 'wallSubs', memorialId);
    batch.update(memorial, { wallUntil: keep ? until : deleteField(), wallBig: keep && big ? true : deleteField(), wallText: keep && big && text.trim() ? text.trim() : deleteField(), updatedAt: serverTimestamp() });
    if (keep) batch.set(paid, { payer: payer.trim(), monthlyAgorot: agorot, until, updatedAt: serverTimestamp() });
    else batch.delete(paid);
    try {
      await batch.commit();
      onDone();
    } catch (e) {
      appError(e, 'השמירה נכשלה');
      setSaving(false);
    }
  }

  return (
    <form className="mt-3 border-t border-slate-100 pt-3 space-y-3" onSubmit={(e) => { e.preventDefault(); if (ready && !saving) void write(true); }}>
      <fieldset>
        <legend className={lbl}>גודל המסגרת</legend>
        <div className="mt-1 flex gap-2">
          {([[false, 'רגילה'], [true, 'גדולה (כמו 4 רגילות)']] as const).map(([value, text]) => (
            <button key={text} type="button" aria-pressed={big === value} onClick={() => choose(value)}
              className={`rounded-lg border px-3 min-h-9 text-xs font-semibold ${big === value ? 'border-[#1B3A6B] bg-[#1B3A6B] text-white' : 'border-slate-200 text-slate-600'}`}>{text}</button>
          ))}
        </div>
      </fieldset>
      {big && (
        <label className={lbl}>כמה מילים מהמשפחה (עד שתי שורות)
          <textarea className={`${inp} mt-1 resize-none`} rows={2} maxLength={80} value={text}
            onChange={(e) => setText(e.target.value.split('\n').slice(0, 2).join('\n'))} placeholder={'לדוגמה: איש חסד ואוהב תורה\nמאת ילדיו ונכדיו'} />
        </label>
      )}
      <div className="grid gap-3 sm:grid-cols-[1fr_7rem]">
        <label className={lbl}>שם התורם
          <input className={`${inp} mt-1`} value={payer} maxLength={60} onChange={(e) => setPayer(e.target.value)} placeholder="לדוגמה: משפחת לוי" />
        </label>
        <label className={lbl}>₪ לחודש
          <input className={`${inp} mt-1`} type="number" min={0} max={100000} value={price} onChange={(e) => setPrice(e.target.value)} />
        </label>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className={lbl}>בתוקף עד
          <input className={`${inp} mt-1 !w-40`} type="date" value={until} onChange={(e) => setUntil(e.target.value)} />
        </label>
        {([[1, 'עוד חודש'], [3, 'עוד 3 חודשים'], [12, 'עוד שנה']] as const).map(([months, text]) => (
          <button key={months} type="button" onClick={() => setUntil(extend(until, months))}
            className="rounded-full border border-slate-200 px-3 min-h-9 text-xs font-semibold text-slate-600 hover:border-[#1B3A6B]">{text}</button>
        ))}
      </div>
      <div className="flex gap-2">
        <button type="submit" disabled={!ready || saving} className="rounded-lg bg-[#1B3A6B] px-4 min-h-9 text-xs font-semibold text-white disabled:opacity-40">שמירה</button>
        <button type="button" onClick={onDone} className="rounded-lg border border-slate-200 px-4 min-h-9 text-xs text-slate-600">ביטול</button>
        {sub && <button type="button" disabled={saving} onClick={() => { void write(false); }} className="mr-auto text-xs font-semibold text-red-600 hover:underline">הסרה מהלוח</button>}
      </div>
    </form>
  );
}
