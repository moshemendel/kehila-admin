import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Printer } from 'lucide-react';
import { toPng } from 'html-to-image';
import DeathDatePicker, { type DeathDate } from '../booklet/DeathDatePicker';
import Sheet, { useFit, type Notice } from './NoticeSheet';

const input = 'w-full border border-slate-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#1B3A6B]/30';
const card = 'border border-slate-200 rounded-2xl p-4 bg-white';
const chip = (on: boolean) =>
  `px-3 py-1.5 rounded-xl text-sm border ${on ? 'bg-[#1B3A6B] text-white border-[#1B3A6B]' : 'bg-white text-slate-600 border-slate-200'}`;
const label = 'block text-xs text-slate-500 mb-1';

const EMPTY_DATE: DeathDate = { date: '', afterSunset: false };
const TITLES = { m: ['הרב', 'הרה״ג', 'הר״ר', 'מר'], f: ['מרת', 'הגב׳', 'הרבנית'] };
const SUFFIXES = { m: ['ז״ל', 'זצ״ל', 'זצוק״ל'], f: ['ע״ה', 'תבדל״א'] };

const toIso = (d: Date) =>
  [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');

function TimeSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [h, m] = value ? value.split(':') : ['', ''];
  const cls = 'border border-slate-200 rounded-xl px-3 py-2 text-sm bg-white cursor-pointer hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#1B3A6B]/30';
  const set = (hh: string, mm: string) => onChange(hh ? `${hh}:${mm || '00'}` : '');
  return (
    <div className="flex items-center gap-2" dir="ltr">
      <select aria-label="דקות" className={cls} value={m ?? ''} onChange={(e) => set(h, e.target.value)}>
        {!m && <option value="" disabled>דק׳</option>}
        {Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0')).map((x) => <option key={x}>{x}</option>)}
      </select>
      <span className="text-slate-400">:</span>
      <select aria-label="שעה" className={cls} value={h ?? ''} onChange={(e) => set(e.target.value, m)}>
        {!h && <option value="" disabled>שעה</option>}
        {Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0')).map((x) => <option key={x}>{x}</option>)}
      </select>
      {value && <button type="button" className="text-xs text-slate-400 hover:text-slate-600" onClick={() => onChange('')}>נקה</button>}
    </div>
  );
}

export interface NoticeBuilderProps { cityName: string; logoUrl: string | null }

export default function NoticeBuilder({ cityName, logoUrl }: NoticeBuilderProps) {
  const [n, setN] = useState<Notice>({
    bsd: true, gender: 'm', title: '', name: '', suffix: 'ז״ל', parent: '', extra: '', age: '',
    death: EMPTY_DATE, funeral: EMPTY_DATE, funeralTime: '', funeralPlace: '',
    shivaAddress: '', shivaHours: '', shivaPrayers: '', phone: '', mourners: '',
    signature: cityName ? `המועצה הדתית ${cityName}` : '', emblem: !!logoUrl, credit: true,
  });
  const [size, setSize] = useState<'a4' | 'a3'>('a4');
  const [funeralKey, setFuneralKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const capture = useRef<HTMLDivElement>(null);
  const set = (p: Partial<Notice>) => setN((x) => ({ ...x, ...p }));
  const { fit, measurer } = useFit(n, logoUrl);
  const ready = n.name.trim() !== '';

  const setGender = (gender: 'm' | 'f') =>
    set({ gender, suffix: SUFFIXES[gender][0], title: TITLES[gender].includes(n.title) ? '' : n.title });
  const funeralOn = (days: number) => {
    const d = new Date(); d.setDate(d.getDate() + days);
    set({ funeral: { date: toIso(d), afterSunset: false } });
    setFuneralKey((k) => k + 1);
  };

  const print = () => {
    const title = document.title;
    document.title = `מודעת אבל - ${n.name.trim()}`;
    window.addEventListener('afterprint', () => { document.title = title; }, { once: true });
    window.print();
  };

  const png = async () => {
    const el = capture.current?.firstElementChild as HTMLElement | null;
    if (!el) return;
    setBusy(true);
    try {
      await document.fonts.ready;
      const url = await toPng(el, { pixelRatio: 3, cacheBust: true });
      const a = document.createElement('a');
      a.href = url;
      a.download = `מודעת אבל - ${n.name.trim()}.png`;
      a.click();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8" dir="rtl">
      <h1 className="text-2xl font-bold text-slate-800 mb-1">מודעת אבל</h1>
      <p className="text-slate-500 text-sm mb-6">ממלאים את הפרטים, רואים את המודעה כפי שתודפס, ומדפיסים או שומרים כתמונה לשיתוף. הפרטים אינם נשמרים.</p>

      <div className="flex flex-col xl:flex-row gap-6 items-start">
        <div className="w-full xl:w-[26rem] shrink-0 space-y-4">
          <div className={card}>
            <div className="font-bold text-slate-700 mb-3">הנפטר/ת</div>
            <div className="space-y-2">
              <div className="flex gap-2">
                <button type="button" className={chip(n.gender === 'm')} onClick={() => setGender('m')}>איש</button>
                <button type="button" className={chip(n.gender === 'f')} onClick={() => setGender('f')}>אשה</button>
              </div>
              <div>
                <input className={input} placeholder="תואר (לא חובה)" value={n.title} onChange={(e) => set({ title: e.target.value })} />
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {TITLES[n.gender].map((t) => <button key={t} type="button" className={chip(n.title === t)} onClick={() => set({ title: n.title === t ? '' : t })}>{t}</button>)}
                </div>
              </div>
              <input className={input} placeholder="שם מלא" value={n.name} onChange={(e) => set({ name: e.target.value })} />
              <div className="flex flex-wrap gap-1.5 items-center">
                {SUFFIXES[n.gender].map((x) => <button key={x} type="button" className={chip(n.suffix === x)} onClick={() => set({ suffix: n.suffix === x ? '' : x })}>{x}</button>)}
              </div>
              <input className={input} placeholder={n.gender === 'm' ? 'בן של… (למשל: אברהם ז״ל)' : 'בת של… (למשל: יעקב ז״ל)'} value={n.parent} onChange={(e) => set({ parent: e.target.value })} />
              <input className={input} placeholder="שורה נוספת, למשל: בעלה של… ואביהם של… (לא חובה)" value={n.extra} onChange={(e) => set({ extra: e.target.value })} />
              <input className={input} placeholder="גיל (לא חובה)" inputMode="numeric" value={n.age} onChange={(e) => set({ age: e.target.value.replace(/\D/g, '').slice(0, 3) })} />
              <DeathDatePicker value={n.death} onChange={(death) => set({ death })} />
            </div>
          </div>

          <div className={card}>
            <div className="font-bold text-slate-700 mb-3">ההלוויה</div>
            <div className="space-y-2">
              <DeathDatePicker key={funeralKey} label="תאריך" sunset={false} ahead={1} value={n.funeral} onChange={(funeral) => set({ funeral })} />
              <div className="flex gap-2">
                <button type="button" className={chip(false)} onClick={() => funeralOn(0)}>היום</button>
                <button type="button" className={chip(false)} onClick={() => funeralOn(1)}>מחר</button>
              </div>
              <div><span className={label}>שעה</span><TimeSelect value={n.funeralTime} onChange={(funeralTime) => set({ funeralTime })} /></div>
              <input className={input} placeholder="מקום, למשל: בית העלמין… · יציאה מ…" value={n.funeralPlace} onChange={(e) => set({ funeralPlace: e.target.value })} />
            </div>
          </div>

          <div className={card}>
            <div className="font-bold text-slate-700 mb-3">בית האבלים</div>
            <div className="space-y-2">
              <input className={input} placeholder="כתובת" value={n.shivaAddress} onChange={(e) => set({ shivaAddress: e.target.value })} />
              <textarea className={input} rows={2} placeholder="שעות ניחום" value={n.shivaHours} onChange={(e) => set({ shivaHours: e.target.value })} />
              <textarea className={input} rows={3} placeholder={'זמני תפילה, שורה לכל תפילה\nשחרית 07:00\nמנחה וערבית 17:30'} value={n.shivaPrayers} onChange={(e) => set({ shivaPrayers: e.target.value })} />
              <input className={input} dir="ltr" placeholder="טלפון" value={n.phone} onChange={(e) => set({ phone: e.target.value })} />
            </div>
          </div>

          <div className={card}>
            <div className="font-bold text-slate-700 mb-3">המשפחה והחתימה</div>
            <div className="space-y-2">
              <textarea className={input} rows={3} placeholder={'האבלים, שורה לכל קבוצה\nבניו: …\nבנותיו: …'} value={n.mourners} onChange={(e) => set({ mourners: e.target.value })} />
              <input className={input} placeholder="חתימה" value={n.signature} onChange={(e) => set({ signature: e.target.value })} />
              <label className="flex items-center gap-2 text-sm text-slate-600">
                <input type="checkbox" className="accent-[#1B3A6B]" checked={n.bsd} onChange={(e) => set({ bsd: e.target.checked })} />בס״ד בראש המודעה
              </label>
              {logoUrl && (
                <label className="flex items-center gap-2 text-sm text-slate-600">
                  <input type="checkbox" className="accent-[#1B3A6B]" checked={n.emblem} onChange={(e) => set({ emblem: e.target.checked })} />סמל המועצה ליד החתימה
                </label>
              )}
              <label className="flex items-center gap-2 text-sm text-slate-600">
                <input type="checkbox" className="accent-[#1B3A6B]" checked={n.credit} onChange={(e) => set({ credit: e.target.checked })} />שורת קרדיט לקהילה בתחתית
              </label>
            </div>
          </div>

          <div className={card}>
            <div className="font-bold text-slate-700 mb-3">הדפסה</div>
            <div className="flex gap-2 mb-3">
              <button type="button" className={chip(size === 'a4')} onClick={() => setSize('a4')}>A4</button>
              <button type="button" className={chip(size === 'a3')} onClick={() => setSize('a3')}>A3 (לתלייה)</button>
            </div>
            <p className="text-xs text-slate-500 mb-3">בחלון ההדפסה: שוליים "ללא", קנה מידה 100%, וסימון "גרפיקת רקע". אפשר לבחור "שמירה כ-PDF" ולשלוח לדפוס.</p>
            {fit < 0.999 && <p className="text-xs text-amber-700 mb-3">התוכן ארוך, והגופן הוקטן כדי שהכל ייכנס בעמוד אחד.</p>}
            <div className="flex gap-2">
              <button type="button" onClick={print} disabled={!ready}
                className="flex-1 flex items-center justify-center gap-2 bg-[#1B3A6B] text-white rounded-xl py-2.5 text-sm font-bold disabled:opacity-40">
                <Printer size={16} />הדפסה / PDF
              </button>
              <button type="button" onClick={png} disabled={!ready || busy}
                className="flex-1 flex items-center justify-center gap-2 border border-[#1B3A6B] text-[#1B3A6B] rounded-xl py-2.5 text-sm font-bold disabled:opacity-40">
                <Download size={16} />{busy ? 'מכין...' : 'תמונה לשיתוף'}
              </button>
            </div>
            {!ready && <p className="text-xs text-slate-400 mt-2 text-center">יש להזין את שם הנפטר/ת</p>}
          </div>
        </div>

        <div className="flex-1 min-w-0 w-full xl:sticky xl:top-4">
          <div className="font-bold text-slate-700 mb-2">תצוגה מקדימה</div>
          {/* zoom shrinks the real sheet, so the preview cannot differ from the print */}
          <div className="inline-block shadow-md border border-slate-200" style={{ zoom: 0.6 }}>
            <Sheet n={n} a3={false} fit={fit} logo={logoUrl} />
          </div>
        </div>
      </div>

      {measurer}
      <div ref={capture} className="nt-capture"><Sheet n={n} a3={false} fit={fit} logo={logoUrl} /></div>
      {createPortal(
        <div className="nt-print">
          <style>{`@page { size: ${size === 'a3' ? 'A3' : 'A4'} landscape; margin: 0; }`}</style>
          <Sheet n={n} a3={size === 'a3'} fit={fit} logo={logoUrl} />
        </div>,
        document.body,
      )}
    </div>
  );
}
