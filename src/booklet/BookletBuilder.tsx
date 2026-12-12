import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Printer, Upload, Trash2 } from 'lucide-react';
import { buildBooklet, partsFor, NUSACH_LABELS, type Deceased, type Liturgy, type Nusach } from './content';
import { bookletPages, officeSheets, useLayout, type Cover, type PrintMode } from './BookletPages';
import { coverFits, coverWarnings } from './cover';

const input = 'w-full border border-slate-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#1B3A6B]/30';
const card = 'border border-slate-200 rounded-2xl p-4 bg-white';
const chip = (on: boolean) =>
  `px-3 py-1.5 rounded-xl text-sm border ${on ? 'bg-[#1B3A6B] text-white border-[#1B3A6B]' : 'bg-white text-slate-600 border-slate-200'}`;

const MODES: { key: PrintMode; label: string; how: string; steps: string[] }[] = [
  {
    key: 'shop', label: 'בית דפוס', how: 'עמודי A5 בודדים עם 3 מ״מ בליד.',
    steps: [
      'בחלון ההדפסה בחרו "שמירה כ-PDF", שוליים "ללא", קנה מידה 100%, וסמנו "גרפיקת רקע".',
      'שלחו את הקובץ לדפוס: A5, כריכת סיכות בצד ימין (ספר עברי), חיתוך 3 מ״מ מכל צד.',
    ],
  },
  {
    key: 'office', label: 'מדפסת משרדית', how: 'חוברת מקופלת: שני עמודים על כל צד של A4.',
    steps: [
      'בחלון ההדפסה: A4 לרוחב, דו-צדדי עם "היפוך בצד הקצר", שוליים "ללא", קנה מידה 100%.',
      'אל תשנו את סדר הדפים. קפלו את הערימה באמצע והדקו בקפל.',
      'מדפסת משרדית משאירה מסגרת לבנה צרה סביב השער.',
    ],
  },
];

export interface BuilderProps {
  council?: Liturgy | null;
  coverUrl: string | null;
  coverBusy: boolean;
  onCoverFile: (file: File) => void;
  onCoverRemove: () => void;
}

export default function BookletBuilder({ council, coverUrl, coverBusy, onCoverFile, onCoverRemove }: BuilderProps) {
  const [deceased, setDeceased] = useState<Deceased>({ name: '', gender: 'm', father: '', mother: '', date: '', afterSunset: false });
  const [nusach, setNusach] = useState<Nusach>('ashkenaz');
  // What is remembered is what differs from the default, so changing the nusach
  // keeps the choice.
  const [toggled, setToggled] = useState<string[]>([]);
  const [mode, setMode] = useState<PrintMode>('shop');
  const [approved, setApproved] = useState(false);
  const [coverInfo, setCoverInfo] = useState<{ url: string; w: number; h: number } | null>(null);
  const [fit, setFit] = useState<Cover['fit'] | null>(null);

  useEffect(() => {
    if (!coverUrl) return;
    const img = new Image();
    img.onload = () => setCoverInfo({ url: coverUrl, w: img.naturalWidth, h: img.naturalHeight });
    img.src = coverUrl;
  }, [coverUrl]);

  const set = (p: Partial<Deceased>) => setDeceased((d) => ({ ...d, ...p }));
  const options = partsFor(nusach, council);
  const chosen = options.filter((o) => o.initially !== toggled.includes(o.key)).map((o) => o.key);
  const booklet = buildBooklet(deceased, nusach, chosen, council);
  const { layout, measurer } = useLayout(booklet.blocks);

  const info = coverInfo && coverInfo.url === coverUrl ? coverInfo : null;
  const coverFit = fit ?? (info && !coverFits(info.w, info.h) ? 'contain' : 'cover');
  const cover: Cover | null = coverUrl ? { url: coverUrl, fit: coverFit } : null;
  const pages = layout ? bookletPages(layout, booklet, deceased, cover, false) : [];
  const printed = !layout ? [] : mode === 'shop'
    ? bookletPages(layout, booklet, deceased, cover, true)
    : officeSheets(pages);

  // Spreads as they are seen when leafing: the cover alone, pairs, the back.
  const spreads: number[][] = [];
  for (let i = 0; i < pages.length; i += i === 0 ? 1 : 2) {
    spreads.push(i === 0 || i === pages.length - 1 ? [i] : [i, i + 1]);
  }

  const missing = !deceased.name.trim() ? 'יש להזין את שם הנפטר'
    : !chosen.length ? 'יש לבחור לפחות קטע אחד'
    : booklet.drafts.length && !approved ? 'יש לאשר את הנוסחים המסומנים' : null;
  const current = MODES.find((m) => m.key === mode)!;

  const print = () => {
    const title = document.title;
    // Becomes the suggested name of the PDF file.
    document.title = `חוברת אזכרה - ${deceased.name.trim()}${mode === 'office' ? ' - הדפסה משרדית' : ''}`;
    window.addEventListener('afterprint', () => { document.title = title; }, { once: true });
    window.print();
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8" dir="rtl">
      <h1 className="text-2xl font-bold text-slate-800 mb-1">חוברת אזכרה</h1>
      <p className="text-slate-500 text-sm mb-6">ממלאים את הפרטים, בודקים בתצוגה המקדימה ומדפיסים. פרטי הנפטר אינם נשמרים.</p>

      <div className="flex flex-col xl:flex-row gap-6 items-start">
        <div className="w-full xl:w-96 shrink-0 space-y-4">
          <div className={card}>
            <div className="font-bold text-slate-700 mb-3">פרטי הנפטר/ת</div>
            <div className="space-y-2">
              <input className={input} placeholder="שם פרטי (בעברית)" value={deceased.name} onChange={(e) => set({ name: e.target.value })} />
              <div className="flex gap-2">
                <button type="button" className={chip(deceased.gender === 'm')} onClick={() => set({ gender: 'm' })}>איש</button>
                <button type="button" className={chip(deceased.gender === 'f')} onClick={() => set({ gender: 'f' })}>אשה</button>
              </div>
              <input className={input} placeholder="שם האב" value={deceased.father} onChange={(e) => set({ father: e.target.value })} />
              <input className={input} placeholder="שם האם" value={deceased.mother} onChange={(e) => set({ mother: e.target.value })} />
              <label className="block text-xs text-slate-500">תאריך פטירה
                <input type="date" className={input} value={deceased.date} onChange={(e) => set({ date: e.target.value })} />
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-600">
                <input type="checkbox" checked={deceased.afterSunset} onChange={(e) => set({ afterSunset: e.target.checked })} />
                הפטירה אחרי השקיעה
              </label>
              <p className="text-xs text-slate-400">אותיות הלימוד נלקחות מהשם הפרטי. באל מלא נכתב שם האב, ובהשכבה (עדות המזרח) שם האם.</p>
            </div>
          </div>

          <div className={card}>
            <div className="font-bold text-slate-700 mb-3">נוסח וקטעי לימוד</div>
            <div className="flex gap-2 mb-3">
              {NUSACH_LABELS.map(([k, l]) => (
                <button key={k} type="button" className={chip(nusach === k)} onClick={() => { setNusach(k); setApproved(false); }}>{l}</button>
              ))}
            </div>
            {options.map((o) => (
              <label key={o.key} className="flex items-center gap-2 text-sm text-slate-700 py-1">
                <input type="checkbox" checked={chosen.includes(o.key)}
                  onChange={() => setToggled((t) => (t.includes(o.key) ? t.filter((k) => k !== o.key) : [...t, o.key]))} />
                {o.label}
              </label>
            ))}
          </div>

          <div className={card}>
            <div className="font-bold text-slate-700 mb-1">שער המועצה</div>
            <p className="text-xs text-slate-500 mb-3">PDF או תמונה, בגודל A5 (מומלץ עם 3 מ״מ בליד: 154×216 מ״מ). השער נשמר לחוברות הבאות.</p>
            <div className="flex flex-wrap gap-2">
              <label className={chip(false) + ' cursor-pointer flex items-center gap-2'}>
                <Upload size={15} />
                {coverBusy ? 'מעלה...' : coverUrl ? 'החלפת שער' : 'העלאת שער'}
                <input type="file" hidden disabled={coverBusy} accept="application/pdf,image/png,image/jpeg,image/webp"
                  onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { setFit(null); onCoverFile(f); } }} />
              </label>
              {coverUrl && (
                <button type="button" className={chip(false) + ' flex items-center gap-2'} onClick={onCoverRemove}><Trash2 size={15} />הסרה</button>
              )}
            </div>
            {info && coverWarnings(info.w, info.h).map((w) => <p key={w} className="text-xs text-amber-700 mt-2">{w}</p>)}
            {coverUrl && (
              <div className="flex gap-2 mt-3">
                <button type="button" className={chip(coverFit === 'cover')} onClick={() => setFit('cover')}>מילוי העמוד</button>
                <button type="button" className={chip(coverFit === 'contain')} onClick={() => setFit('contain')}>כל השער</button>
              </div>
            )}
          </div>

          <div className={card}>
            <div className="font-bold text-slate-700 mb-3">איך מדפיסים</div>
            <div className="flex gap-2 mb-2">
              {MODES.map((m) => (
                <button key={m.key} type="button" className={chip(mode === m.key)} onClick={() => setMode(m.key)}>{m.label}</button>
              ))}
            </div>
            <p className="text-sm text-slate-700 mb-2">{current.how}</p>
            <ol className="text-xs text-slate-500 list-decimal pr-4 space-y-1">
              {current.steps.map((s) => <li key={s}>{s}</li>)}
            </ol>
            {layout && (
              <p className="text-sm text-slate-700 mt-3">
                {pages.length} עמודים{mode === 'office' && ` · ${pages.length / 4} דפי A4`}
              </p>
            )}
            {booklet.drafts.length > 0 && (
              <label className="flex items-start gap-2 text-xs text-amber-800 bg-amber-50 rounded-xl p-3 mt-3">
                <input type="checkbox" className="mt-0.5" checked={approved} onChange={(e) => setApproved(e.target.checked)} />
                <span>הנוסחים של {booklet.drafts.join(', ')} טרם אושרו על ידי המועצה. אני מאשר/ת שרב המועצה עבר עליהם.</span>
              </label>
            )}
            <button type="button" onClick={print} disabled={!!missing || !layout}
              className="w-full mt-3 flex items-center justify-center gap-2 bg-[#1B3A6B] text-white rounded-xl py-2.5 text-sm font-bold disabled:opacity-40">
              <Printer size={16} />הדפסה / שמירה כ-PDF
            </button>
            {missing && <p className="text-xs text-slate-400 mt-2 text-center">{missing}</p>}
          </div>
        </div>

        <div className="flex-1 min-w-0 w-full">
          <div className="font-bold text-slate-700 mb-2">תצוגה מקדימה</div>
          {!layout && <div className="text-slate-400 text-sm">מעמד...</div>}
          <div className="flex flex-wrap gap-5">
            {spreads.map((s) => (
              <div key={s[0]}>
                {/* zoom shrinks the real page, so the preview cannot differ from the print */}
                <div className="flex shadow-md border border-slate-200" style={{ zoom: 0.45 }} dir="rtl">
                  {s.map((i) => pages[i])}
                </div>
                <div className="text-center text-xs text-slate-400 mt-1">
                  {s[0] === 0 ? 'שער' : s[0] === pages.length - 1 ? 'גב' : `עמודים ${s[0] + 1}–${s[s.length - 1] + 1}`}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {measurer}
      {createPortal(
        <div className="bk-print">
          <style>{`@page { size: ${mode === 'shop' ? '154mm 216mm' : 'A4 landscape'}; margin: 0; }`}</style>
          {printed}
        </div>,
        document.body,
      )}
    </div>
  );
}
