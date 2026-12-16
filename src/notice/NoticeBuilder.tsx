import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, Download, Plus, Printer, RotateCcw, Share2, Trash2 } from 'lucide-react';
import { toBlob, toJpeg } from 'html-to-image';
import DeathDatePicker from '../booklet/DeathDatePicker';
import { publishToApp, publishable } from './publish';
import { sendToApp } from './sendToApp';
import Sheet, { useFit, type EditCtx, type Notice } from './NoticeSheet';
import { extraHint,
  CLOSINGS, CLOSING_LABELS, EMPTY_DATE, LEADS, MEMORIAL_CLOSING_LABELS, MEMORIAL_OCCASIONS,
  MAX_LOGOS, type Corner, PRAYER_NAMES, SLOT_NAMES, SUFFIXES, TITLES, TOP, fill, freeSlot, newNotice, newPlace, prayerText,
  type Place, type PrayerChoice, type PrayerRow, type Slot, type FontKey, type FrameKey, type Kind,
} from './model';

const card = 'border border-slate-200 rounded-2xl p-4 bg-white transition-shadow';
const chip = (on: boolean) =>
  `px-3 py-1.5 rounded-xl text-sm border ${on ? 'bg-[#1B3A6B] text-white border-[#1B3A6B]' : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'}`;
const label = 'block text-xs text-slate-500 mb-1';
const select = 'w-full border border-slate-200 rounded-xl px-3 py-2 text-sm bg-white cursor-pointer hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#1B3A6B]/30';
const input = 'w-full border border-slate-200 rounded-xl px-3 py-2 text-sm bg-white hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#1B3A6B]/30';
const DRAFT = 'kehila-notice-draft';
const SHEET_PX = (297 / 25.4) * 96;

const toIso = (d: Date) =>
  [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');

/** A time typed as two small number boxes, hours then minutes. Only digits are
 *  taken, two at most; hours past 23 and minutes past 59 are held at the limit,
 *  and a lone digit is padded when the box is left. */
function TimeSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [h = '', m = ''] = value ? value.split(':') : [];
  const minutes = useRef<HTMLInputElement>(null);
  const hours = useRef<HTMLInputElement>(null);
  const moving = useRef(false);
  const cls = 'w-16 border border-slate-200 rounded-xl px-2 py-2 text-sm text-center bg-white hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#1B3A6B]/30 disabled:opacity-40';
  const digits = (v: string, max: number) => {
    const d = v.replace(/\D/g, '').slice(0, 2);
    return d !== '' && Number(d) > max ? String(max) : d;
  };
  const pad = (v: string) => (v === '' ? v : v.padStart(2, '0'));
  const setHours = (v: string) => {
    const d = digits(v, 23);
    onChange(d ? `${d}:${m}` : '');
    // after the render, so leaving the hours box tidies the new value, not the old one
    if (d.length === 2) setTimeout(() => minutes.current?.focus(), 0);
  };
  // Backspace in empty minutes carries on into the hours.
  const backIntoHours = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Backspace' || m !== '') return;
    e.preventDefault();
    moving.current = true;
    onChange(h.length > 1 ? `${h.slice(0, -1)}:` : '');
    setTimeout(() => {
      const el = hours.current;
      el?.focus();
      el?.setSelectionRange(el.value.length, el.value.length);
      moving.current = false;
    }, 0);
  };
  // Leaving the time pads it and fills empty minutes with 00; moving between the
  // two boxes only pads the box that was left, so the minutes can be typed.
  const tidy = (e: React.FocusEvent<HTMLInputElement>) => {
    if (!h || moving.current) return;
    const within = e.relatedTarget === minutes.current || e.relatedTarget === hours.current;
    onChange(`${pad(h)}:${within ? pad(m) : pad(m) || '00'}`);
  };
  return (
    <div className="flex items-center gap-2" dir="ltr">
      <input ref={hours} aria-label="שעה" inputMode="numeric" autoComplete="off" placeholder="שעה" className={cls} value={h}
        onChange={(e) => setHours(e.target.value)} onBlur={tidy} onFocus={(e) => e.target.select()} />
      <span className="text-slate-400">:</span>
      <input ref={minutes} aria-label="דקות" inputMode="numeric" autoComplete="off" placeholder="דק׳" className={cls} value={m} disabled={!h} onKeyDown={backIntoHours}
        onChange={(e) => onChange(`${h}:${digits(e.target.value, 59)}`)} onBlur={tidy} onFocus={(e) => e.target.select()} />
      {value && <button type="button" className="text-xs text-slate-400 hover:text-slate-600" onClick={() => onChange('')}>נקה</button>}
    </div>
  );
}

/** The time of day, the same control wherever a time is asked for. */
function TimeField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <div><span className={label}>שעה</span><TimeSelect value={value} onChange={onChange} /></div>;
}

interface Sz { size?: number; onSize?: (v: number) => void; /** the line of the notice this control is about */ hk?: string }

/** Text size for one line: a step down, the percentage, a step up. */
function Stepper({ size = 1, onSize }: Sz) {
  if (!onSize) return null;
  const btn = 'w-6 h-6 rounded-lg border border-slate-200 text-xs text-slate-600 hover:border-slate-300';
  return (
    <span className="inline-flex items-center gap-1 text-xs text-slate-500" title="גודל כתב">
      <button type="button" className={btn} onClick={() => onSize(size - 0.1)}>A−</button>
      <span className="w-9 text-center tabular-nums">{Math.round(size * 100)}%</span>
      <button type="button" className={btn} onClick={() => onSize(size + 0.1)}>A+</button>
    </span>
  );
}

function Field({ title, value, onChange, rows, ph, size, onSize, hk }: { title: string; value: string; onChange: (v: string) => void; rows?: number; ph?: string } & Sz) {
  return (
    <label className="block" data-hot={hk}>
      <span className={`${label} flex items-center justify-between`}><span>{title}</span><Stepper size={size} onSize={onSize} /></span>
      {rows
        ? <textarea className={input} rows={rows} value={value} placeholder={ph} onChange={(e) => onChange(e.target.value)} />
        : <input className={input} value={value} placeholder={ph} onChange={(e) => onChange(e.target.value)} />}
    </label>
  );
}

export interface NoticeBuilderProps {
  cityId: string; cityName: string; logoUrl: string | null;
  /** The council's own editor: it adds the council's signature and emblem. Open to everyone without it. */
  council?: boolean;
  /** Set when the app opened the page: where to leave the finished notice for it. */
  draftId?: string;
}

const LOGO_KEY = 'kehila-notice-logo';

export default function NoticeBuilder({ cityId, cityName, logoUrl: councilLogo, council = true, draftId }: NoticeBuilderProps) {
  // The council's editor uses the council's logo; anyone else can upload their own, kept in this browser.
  const [ownLogo, setOwnLogo] = useState<string | null>(() => { try { return localStorage.getItem(LOGO_KEY); } catch { return null; } });
  const logoUrl = council ? councilLogo : ownLogo;
  /** An image file as a small PNG data URI, so it fits in the browser's draft. */
  const readLogo = (file: File | undefined, done: (url: string) => void) => {
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, 600 / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
        done(c.toDataURL('image/png'));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };
  const uploadLogo = (file: File | undefined) => readLogo(file, (url) => {
    try { localStorage.setItem(LOGO_KEY, url); } catch { /* too large to keep: it still works until the page closes */ }
    setOwnLogo(url);
    setN((x) => ({ ...x, emblem: true }));
  });
  const addLogo = (file: File | undefined) => readLogo(file, (src) => setN((x) => {
    const taken = new Set([x.emblem ? x.emblemPos ?? 'tl' : null, ...(x.logos ?? []).map((l) => l.pos)]);
    const pos = (['tr', 'tl', 'br', 'bl'] as const).find((p) => !taken.has(p)) ?? 'tr';
    return { ...x, logos: [...(x.logos ?? []), { id: crypto.randomUUID().slice(0, 8), src, pos }] };
  }));
  const moveLogo = (id: string, pos: Corner) => setN((x) => ({
    ...x,
    logos: (x.logos ?? []).map((l) => (l.id === id ? { ...l, pos } : l)),
    offsets: Object.fromEntries(Object.entries(x.offsets ?? {}).filter(([k]) => k !== `logo:${id}`)),
  }));
  const removeExtra = (id: string) => setN((x) => ({ ...x, logos: (x.logos ?? []).filter((l) => l.id !== id) }));
  const removeLogo = () => { try { localStorage.removeItem(LOGO_KEY); } catch { /* nothing kept */ } setOwnLogo(null); };
  const defaultSign = council ? `המועצה הדתית ${cityName}` : '';
  const [n, setN] = useState<Notice>(() => {
    const fresh = newNotice(logoUrl);
    try {
      const saved = localStorage.getItem(DRAFT);
      if (saved) {
        const d = JSON.parse(saved);
        // Drafts from before the signature could be edited kept '' for "none chosen".
        if (d.signOn === undefined && !d.signature) delete d.signature;
        return { ...fresh, ...d };
      }
    } catch { /* a draft that cannot be read is simply not used */ }
    return fresh;
  });
  const [size, setSize] = useState<'a4' | 'a3'>('a4');
  const [pickerKey, setPickerKey] = useState(0);
  const [busy, setBusy] = useState('');
  const [done, setDone] = useState('');
  const [active, setActive] = useState<string | null>(null);
  const [zoom, setZoom] = useState(0.6);
  const [line, setLine] = useState('');
  // What the form points at, so the notice can frame it: the pointer's, else the one in focus.
  const [hover, setHover] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const hot = hover ?? focused ?? undefined;
  const hotOf = (t: EventTarget | null) => {
    const el = t instanceof HTMLElement ? t : null;
    const key = el?.closest<HTMLElement>('[data-hot]')?.dataset.hot;
    const sec = el?.closest<HTMLElement>('[data-sec]')?.dataset.sec;
    return key ?? (sec ? `sec:${sec}` : null);
  };
  const [otherDay, setOtherDay] = useState(false);
  const [published, setPublished] = useState(0);
  const capture = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const preview = useRef<HTMLDivElement>(null);
  // The side cards by section, filled as they mount; only read from click handlers.
  const [cards] = useState<Record<string, HTMLDivElement | null>>(() => ({}));
  const cardRef = (k: string) => (el: HTMLDivElement | null) => { cards[k] = el; };
  const set = (p: Partial<Notice>) => setN((x) => ({ ...x, ...p }));
  // What the sheet shows: an untouched signature reads as the council's name.
  const view: Notice = { ...n, signature: n.signature ?? defaultSign };
  const { fit, measurer } = useFit(view);
  const ready = n.name.trim() !== '';
  const memorial = n.kind === 'memorial';

  // Keeps the draft, so a closed tab does not lose the notice.
  useEffect(() => {
    const t = setTimeout(() => { try { localStorage.setItem(DRAFT, JSON.stringify(n)); } catch { /* full or blocked */ } }, 400);
    return () => clearTimeout(t);
  }, [n]);

  // The preview fills its column, however wide it is.
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const fitZoom = () => setZoom(Math.max(0.3, Math.min(1.2, (el.clientWidth - 4) / SHEET_PX)));
    fitZoom();
    const ro = new ResizeObserver(fitZoom);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The card a line of the notice belongs to, and which one a click on the notice brings forward.
  const sectionOf = (key: string) =>
    ['top', 'lead', 'closing'].includes(key) ? 'open'
    : ['extra', 'name', 'parent'].includes(key) ? 'death'
    : key === 'funeral' || key === 'fplace' ? 'funeral'
    : key.startsWith('mourners') ? 'mourners'
    : key === 'sign' || key === 'emblem' || key.startsWith('logo:') ? 'council'
    : 'places';
  const show = (section: string, key?: string) => {
    setActive(section);
    const card = cards[section];
    if (!card) return;
    // On a narrow screen the notice stays at the top and would cover whatever is centred,
    // so bring the field itself to just below it.
    const over = preview.current;
    if (over && window.matchMedia('(max-width: 1279px)').matches) {
      // The card from its title, unless that would push the field itself off the screen.
      const field = key ? card.querySelector<HTMLElement>(`[data-hot="${key}"]`) : null;
      const fits = !field || field.getBoundingClientRect().bottom - card.getBoundingClientRect().top <= window.innerHeight - over.offsetHeight - 12;
      const target = fits ? card : field;
      target.style.setProperty('scroll-margin-top', `${over.offsetHeight + 12}px`);
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };
  const ctx: EditCtx = {
    set: (p) => setN((x) => ({ ...x, ...p })),
    focus: (key) => { setLine(key); show(sectionOf(key), key); },
    unit: zoom * (96 / 25.4),
    pick: show,
  };

  const setGender = (gender: 'm' | 'f') =>
    set({ gender, suffix: SUFFIXES[gender][0], title: TITLES[gender].includes(n.title) ? '' : n.title });
  const setKind = (kind: Kind) =>
    setN((x) => ({ ...x, kind, top: TOP[kind], leadIdx: 0, lead: '', closingIdx: 0, closing: '', heads: {} }));
  const dayIso = (days: number) => { const d = new Date(); d.setDate(d.getDate() + days); return toIso(d); };
  const funeralOn = (days: number) => {
    setOtherDay(false);
    set({ funeral: { date: dayIso(days), afterSunset: false } });
    setPickerKey((k) => k + 1);
  };
  const dayMode = otherDay ? 'other' : n.funeral.date === dayIso(0) ? 'today' : n.funeral.date === dayIso(1) ? 'tomorrow' : n.funeral.date ? 'other' : '';
  const LINE_NAMES: Record<string, string> = {
    top: 'כותרת עליונה', lead: 'שורת הפתיחה', extra: 'שורה מעל השם', name: 'השם', parent: 'שם האב',
    funeral: 'שורת ההלוויה', fplace: 'מקום ההלוויה', 'mourners.h': 'כותרת האבלים', 'mourners.t': 'שמות האבלים', closing: 'שורת הסיום', sign: 'החתימה',
  };
  const lineName = LINE_NAMES[line] ?? (line.endsWith('.a') ? 'כתובת בית האבלים' : line.endsWith('.h') ? 'שעות הניחום' : line.endsWith('.p') ? 'זמני התפילה' : '');
  const lineSize = n.sizes?.[line] ?? 1;
  const setLineSize = (key: string, to: number) => {
    const v = Math.round(Math.min(2.5, Math.max(0.4, to)) * 100) / 100;
    setN((x) => {
      const sizes = { ...(x.sizes ?? {}) };
      if (v === 1) delete sizes[key]; else sizes[key] = v;
      return { ...x, sizes };
    });
  };
  const resize = (to: number) => setLineSize(line, to);
  const sz = (key: string): Sz => ({ size: n.sizes?.[key] ?? 1, onSize: (v) => setLineSize(key, v), hk: key });
  const addPlace = () => {
    const id = `p${crypto.randomUUID().slice(0, 8)}`;
    set({ places: [...n.places, newPlace(id, freeSlot(n.places.map((p) => p.slot)))] });
  };
  // A place moved onto an occupied spot swaps with whoever is there.
  const setSlot = (id: string, slot: Slot) => {
    const mine = n.places.find((p) => p.id === id);
    if (!mine) return;
    set({ places: n.places.map((p) => (p.id === id ? { ...p, slot } : p.slot === slot ? { ...p, slot: mine.slot } : p)) });
  };
  const setRows = (id: string, rows: PrayerRow[]) => setPlace(id, { rows, prayers: prayerText(rows) });
  const setPlace = (id: string, patch: Partial<Place>) =>
    set({ places: n.places.map((p) => (p.id === id ? { ...p, ...patch } : p)) });
  const removePlace = (id: string) => set({ places: n.places.filter((p) => p.id !== id) });
  const toPublish = publishable(n);
  const publish = async () => {
    if (!window.confirm(`לפרסם באפליקציה ${toPublish.length} בתי אבלים של ${n.name.trim()}? הם יופיעו מיד בלשונית האבלות.`)) return;
    setBusy('publish');
    try { setPublished(await publishToApp(cityId, n)); }
    catch { window.alert('הפרסום באפליקציה נכשל. הכניסה לקונסולה או ההרשאות לא אפשרו שמירה.'); }
    finally { setBusy(''); }
  };
  const [sent, setSent] = useState(false);
  const send = async () => {
    if (!draftId) return;
    setBusy('send');
    try {
      await sendToApp(draftId, n, async (quality) => {
        const el = capture.current?.firstElementChild as HTMLElement;
        await document.fonts.ready;
        return toJpeg(el, { pixelRatio: 1.5, quality, cacheBust: true, backgroundColor: '#fff' });
      });
      setSent(true);
    } catch {
      window.alert('השליחה לאפליקציה נכשלה. פתחו את המחולל מחדש מתוך האפליקציה ונסו שוב.');
    } finally {
      setBusy('');
    }
  };
  const reset = () => {
    if (!window.confirm('להתחיל מודעה חדשה? הפרטים הנוכחיים יימחקו.')) return;
    setN(newNotice(logoUrl));
    setPublished(0);
    setOtherDay(false);
    setPickerKey((k) => k + 1);
  };

  const fileName = `${memorial ? 'מודעת אזכרה' : 'מודעת אבל'} - ${n.name.trim()}`;
  const print = () => {
    const title = document.title;
    document.title = fileName;
    window.addEventListener('afterprint', () => { document.title = title; }, { once: true });
    window.print();
  };

  const image = async (): Promise<Blob | null> => {
    const el = capture.current?.firstElementChild as HTMLElement | null;
    if (!el) return null;
    await document.fonts.ready;
    return toBlob(el, { pixelRatio: 3, cacheBust: true });
  };
  const run = async (what: string, job: (b: Blob) => Promise<void>) => {
    setBusy(what);
    try {
      const blob = await image();
      if (blob) { await job(blob); setDone(what); setTimeout(() => setDone(''), 2200); }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') window.alert('הפעולה נכשלה. אפשר להשתמש בהדפסה / PDF.');
    } finally {
      setBusy('');
    }
  };
  const download = () => run('download', async (b) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(b);
    a.download = `${fileName}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  });
  const copy = () => run('copy', (b) => navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]));
  const file = (b: Blob) => new File([b], `${fileName}.png`, { type: 'image/png' });
  const share = () => run('share', (b) => navigator.share({ files: [file(b)], title: fileName }));
  const canCopy = typeof ClipboardItem !== 'undefined' && !!navigator.clipboard?.write;
  const canShare = typeof navigator.share === 'function' && typeof navigator.canShare === 'function';

  const leadOptions = LEADS[n.kind];
  const closingLabels = memorial ? MEMORIAL_CLOSING_LABELS : CLOSING_LABELS;
  const ring = (w: string) => (active === w ? ' ring-2 ring-[#1B3A6B] shadow-lg' : '');

  return (
    <div className="p-4 sm:p-6 lg:p-8" dir="rtl">
      <div className="flex items-start justify-between gap-3 mb-1">
        <h1 className="text-2xl font-bold text-slate-800">{memorial ? 'מודעת אזכרה' : 'מודעת אבל'}</h1>
        <button type="button" onClick={reset} className="flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-700">
          <RotateCcw size={14} />מודעה חדשה
        </button>
      </div>
      <p className="hidden sm:block text-slate-500 text-sm mb-6">לחצו על כל טקסט במודעה כדי לערוך אותו במקום. תאריכים, נוסחים ועיצוב נבחרים בצד. הטיוטה נשמרת בדפדפן הזה בלבד.</p>

      <div className="flex flex-col-reverse xl:flex-row gap-6 items-start">
        <div className="w-full xl:w-[22rem] shrink-0 space-y-4"
          onMouseOver={(e) => setHover(hotOf(e.target))} onMouseLeave={() => setHover(null)}
          onFocus={(e) => { setFocused(hotOf(e.target)); const sec = (e.target as HTMLElement).closest<HTMLElement>('[data-sec]')?.dataset.sec; if (sec) setActive(sec); }} onBlur={() => setFocused(null)}>
          <div ref={cardRef('open')} data-sec="open" className={`${card}${ring('open')}`}>
            <div className="flex gap-2 mb-3">
              <button type="button" className={chip(!memorial)} onClick={() => setKind('death')}>מודעת אבל</button>
              <button type="button" className={chip(memorial)} onClick={() => setKind('memorial')}>מודעת אזכרה</button>
            </div>
            <div data-hot="top" className="flex items-center justify-between mb-3"><span className={label + ' !mb-0'}>כותרת עליונה ({n.top})</span><Stepper {...sz('top')} /></div>
            <span data-hot="lead" className={`${label} flex items-center justify-between`}><span>שורת פתיחה</span><Stepper {...sz('lead')} /></span>
            {memorial ? (
              <div className="flex flex-wrap gap-1.5">
                {MEMORIAL_OCCASIONS.map((t, i) => <button key={t} type="button" className={chip(n.leadIdx === i)} onClick={() => set({ leadIdx: i })}>{t}</button>)}
              </div>
            ) : (
              <select data-hot="lead" className={select} value={n.leadIdx} onChange={(e) => set({ leadIdx: Number(e.target.value) })}>
                {n.leadIdx < 0 && <option value={-1}>טקסט שנערך במודעה</option>}
                {leadOptions.map((t, i) => <option key={t} value={i}>{fill(t, n.gender).replace(/ של$/, '')}</option>)}
              </select>
            )}
            <span data-hot="closing" className={`${label} mt-3 flex items-center justify-between`}><label className="flex items-center gap-1.5 cursor-pointer"><input type="checkbox" className="accent-[#1B3A6B]" checked={n.closingOn !== false} onChange={(e) => set({ closingOn: e.target.checked })} />שורת סיום</label>{n.closingOn !== false && <Stepper {...sz('closing')} />}</span>
            {n.closingOn !== false && (
              <select data-hot="closing" className={`${select}`} value={n.closingIdx} onChange={(e) => set({ closingIdx: Number(e.target.value) })}>
                {n.closingIdx < 0 && <option value={-1}>טקסט שנערך במודעה</option>}
                {CLOSINGS[n.kind].map((_, i) => <option key={i} value={i}>{closingLabels[i]}</option>)}
              </select>
            )}
          </div>

          <div ref={cardRef('death')} data-sec="death" className={`${card}${ring('death')}`}>
            <div className="font-bold text-slate-700 mb-3">הנפטר/ת</div>
            <div className="space-y-2">
              <div className="flex gap-2">
                <button type="button" className={chip(n.gender === 'm')} onClick={() => setGender('m')}>איש</button>
                <button type="button" className={chip(n.gender === 'f')} onClick={() => setGender('f')}>אשה</button>
              </div>
              <div>
                <span className={label}>תואר</span>
                <div className="flex flex-wrap gap-1.5">
                  {TITLES[n.gender].map((t) => <button key={t} type="button" className={chip(n.title === t)} onClick={() => set({ title: n.title === t ? '' : t })}>{t}</button>)}
                </div>
              </div>
              <div>
                <span className={label}>אחרי השם</span>
                <div className="flex flex-wrap gap-1.5">
                  {SUFFIXES[n.gender].map((x) => <button key={x} type="button" className={chip(n.suffix === x)} onClick={() => set({ suffix: n.suffix === x ? '' : x })}>{x}</button>)}
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm text-slate-600">
                <input type="checkbox" className="accent-[#1B3A6B]" checked={n.extraOn} onChange={(e) => set({ extraOn: e.target.checked })} />שורה מעל השם ({n.gender === 'f' ? 'אשתי, אמנו…' : 'בעלי, אבינו…'})
              </label>
              {n.extraOn && <Field {...sz('extra')} title="השורה מעל השם" value={n.extra} ph={extraHint(n.gender)} onChange={(extra) => set({ extra })} />}
              <Field {...sz('name')} title="שם הנפטר/ת" value={n.name} onChange={(name) => set({ name })} />
              <Field {...sz('parent')} title="שם האב / אם" value={n.parent} onChange={(parent) => set({ parent })} />
              {memorial && <DeathDatePicker key={`d${pickerKey}`} value={n.death} onChange={(death) => set({ death })} />}
            </div>
          </div>

          <div ref={cardRef('funeral')} data-sec="funeral" className={`${card}${ring('funeral')}`}>
            <div className="font-bold text-slate-700 mb-3">{memorial ? 'מועד האזכרה' : 'ההלוויה'}</div>
            <div className="space-y-2">
                <div className="flex items-center justify-between"><span className={label}>גודל שורת ההלוויה</span><Stepper {...sz('funeral')} /></div>
              {!memorial && (
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" className={chip(dayMode === 'today')} onClick={() => funeralOn(0)}>היום</button>
                  <button type="button" className={chip(dayMode === 'tomorrow')} onClick={() => funeralOn(1)}>מחר</button>
                  <button type="button" className={chip(dayMode === 'other')} onClick={() => setOtherDay(true)}>תאריך אחר</button>
                  {n.funeral.date && <button type="button" className="text-xs text-slate-400 hover:text-slate-600 mr-auto" onClick={() => { setOtherDay(false); set({ funeral: EMPTY_DATE }); setPickerKey((k) => k + 1); }}>נקה</button>}
                </div>
              )}
              {(memorial || dayMode === 'other') && (
                <DeathDatePicker key={`f${pickerKey}`} label="תאריך" sunset={false} ahead={1} value={n.funeral} onChange={(funeral) => set({ funeral })} />
              )}
              <TimeField value={n.funeralTime} onChange={(funeralTime) => set({ funeralTime })} />
              <Field {...sz('fplace')} title="מקום" value={n.funeralPlace} ph="בית העלמין… · יציאה מ…" rows={2} onChange={(funeralPlace) => set({ funeralPlace })} />
              <label className="flex items-center gap-2 text-sm text-slate-600">
                <input type="checkbox" className="accent-[#1B3A6B]" checked={n.placeOwnLine} onChange={(e) => set({ placeOwnLine: e.target.checked })} />המקום בשורה חדשה
              </label>
              {memorial && <Field title="טלפון" value={n.phone} onChange={(phone) => set({ phone })} />}
            </div>
          </div>

          {!memorial && (
            <div ref={cardRef('places')} data-sec="places" className={`${card}${ring('places')}`}>
              <div className="font-bold text-slate-700 mb-1">מיקום השבעה</div>
              <p className="text-xs text-slate-500 mb-3">מועד ההלוויה מופיע במרכז, מתחת לשם. לכל מקום בוחרים אם יופיע מימין, באמצע או משמאל. אפשר למלא כאן או להקליד ישירות על המודעה.</p>
              {n.places.map((p, i) => (
                <div key={p.id} className="border border-slate-200 rounded-xl p-3 mb-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-600">מקום ישיבה {i + 1}</span>
                    {n.places.length > 1 && (
                      <button type="button" aria-label="מחיקה" className="p-1 text-slate-400 hover:text-red-600" onClick={() => removePlace(p.id)}><Trash2 size={15} /></button>
                    )}
                  </div>
                  <div>
                    <span className={label}>מיקום במודעה</span>
                    <div className="flex gap-1.5">
                      {SLOT_NAMES.map((t, slot) => <button key={t} type="button" className={chip(p.slot === slot)} onClick={() => setSlot(p.id, slot as Slot)}>{t}</button>)}
                    </div>
                  </div>
                  <Field {...sz(`${p.id}.a`)} title="כתובת" value={p.address} onChange={(address) => setPlace(p.id, { address })} />
                  <Field {...sz(`${p.id}.h`)} title="שעות ניחום (טווח בכל שורה)" value={p.hours} rows={2} onChange={(hours) => setPlace(p.id, { hours })} />

                  <div className="space-y-2" data-hot={`${p.id}.p`}>
                    <span className={`${label} flex items-center justify-between`}>
                      <label className="flex items-center gap-1.5 cursor-pointer"><input type="checkbox" className="accent-[#1B3A6B]" checked={p.prayersOn !== false} onChange={(e) => setPlace(p.id, { prayersOn: e.target.checked })} />זמני תפילה</label>
                      {p.prayersOn !== false && <Stepper {...sz(`${p.id}.p`)} />}
                    </span>
                    {p.prayersOn !== false && (
                      <>
                        {(p.rows ?? []).map((r, ri) => (
                          <div key={ri} className="border border-slate-200 rounded-xl p-2.5 space-y-2">
                            <div className="flex items-center gap-2">
                              <select aria-label="תפילה" className={select} value={r.kind}
                                onChange={(e) => setRows(p.id, p.rows.map((x, xi) => (xi === ri ? { ...x, kind: e.target.value as PrayerChoice } : x)))}>
                                {(Object.keys(PRAYER_NAMES) as PrayerChoice[]).map((k) => <option key={k} value={k}>{PRAYER_NAMES[k]}</option>)}
                              </select>
                              <button type="button" aria-label="הסרה" className="p-1 text-slate-400 hover:text-red-600" onClick={() => setRows(p.id, p.rows.filter((_, xi) => xi !== ri))}><Trash2 size={15} /></button>
                            </div>
                            <TimeField value={r.time} onChange={(time) => setRows(p.id, p.rows.map((x, xi) => (xi === ri ? { ...x, time } : x)))} />
                          </div>
                        ))}
                        <button type="button" className="flex items-center gap-1 text-xs text-[#1B3A6B] font-bold"
                          onClick={() => setRows(p.id, [...(p.rows ?? []), { kind: (p.rows ?? []).length ? 'mincha' : 'shacharit', time: '' }])}><Plus size={13} />הוספת תפילה</button>
                        <textarea className={input} rows={3} value={p.prayers} placeholder="או להקליד שורה לכל תפילה" onChange={(e) => setPlace(p.id, { prayers: e.target.value })} />
                      </>
                    )}
                  </div>

                  <label className="flex items-center gap-2 text-sm text-slate-600">
                    <input type="checkbox" className="accent-[#1B3A6B]" checked={p.phoneOn} onChange={(e) => setPlace(p.id, { phoneOn: e.target.checked })} />טלפון
                  </label>
                  {p.phoneOn && <Field title="מספר טלפון" value={p.phone} onChange={(phone) => setPlace(p.id, { phone })} />}
                </div>
              ))}
              <button type="button" onClick={addPlace} className="flex items-center gap-1.5 text-sm text-[#1B3A6B] font-bold"><Plus size={15} />הוספת מקום ישיבה</button>
            </div>
          )}

          <div ref={cardRef('mourners')} data-sec="mourners" className={`${card}${ring('mourners')}`}>
            <div className="font-bold text-slate-700 mb-3">האבלים</div>
            <div className="space-y-2">
              <Field {...sz('mourners.h')} title="כותרת" value={n.heads.mourners ?? (memorial ? 'המשפחה' : 'המשפחה האבלה')} onChange={(v) => set({ heads: { ...n.heads, mourners: v } })} />
              <label className="flex items-center gap-2 text-sm text-slate-600">
                <input type="checkbox" className="accent-[#1B3A6B]" checked={n.mournersOn !== false} onChange={(e) => set({ mournersOn: e.target.checked })} />להוסיף תיבת טקסט מתחת לכותרת
              </label>
              {n.mournersOn !== false && (
                <>
                  <Field {...sz('mourners.t')} title="הטקסט" value={n.mourners} rows={3} ph="בניו: דוד, יעקב · בנותיו: שרה, לאה" onChange={(mourners) => set({ mourners })} />
                  <p className="text-xs text-slate-400 -mt-1">אפשר להוסיף טקסט חופשי, כגון: בניו: דוד, יעקב · בנותיו: שרה, לאה</p>
                </>
              )}
              <div>
                <span className={label}>מיקום בתחתית המודעה</span>
                <div className="flex gap-1.5">
                  <button type="button" className={chip(n.mournersSide !== 'left')} onClick={() => set({ mournersSide: 'right' })}>ימין</button>
                  <button type="button" className={chip(n.mournersSide === 'left')} onClick={() => set({ mournersSide: 'left' })}>שמאל</button>
                </div>
              </div>
            </div>
          </div>

          {(
            <div ref={cardRef('council')} data-sec="council" className={`${card}${ring('council')}`}>
              <div className="font-bold text-slate-700 mb-3">חתימה ולוגו</div>
              <div className="space-y-1.5">
                {!council && (
                  <div className="flex items-center gap-2">
                    <label className="cursor-pointer rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50">
                      {ownLogo ? 'החלפת לוגו' : 'העלאת לוגו'}
                      <input type="file" accept="image/*" className="hidden" onChange={(e) => { uploadLogo(e.target.files?.[0]); e.target.value = ''; }} />
                    </label>
                    {ownLogo && <button type="button" className="text-xs text-slate-500 underline" onClick={removeLogo}>הסרה</button>}
                  </div>
                )}
                <div data-hot="sign" className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-sm text-slate-600">
                      <input type="checkbox" className="accent-[#1B3A6B]" checked={n.signOn !== false}
                        onChange={(e) => set({ signOn: e.target.checked })} />חתימה
                    </label>
                    {n.signOn !== false && <Stepper {...sz('sign')} />}
                  </div>
                  {n.signOn !== false && (
                    <input className={input} value={n.signature ?? defaultSign} placeholder={council ? defaultSign : 'שם המוסד או החותמים'}
                      aria-label="טקסט החתימה" onChange={(e) => set({ signature: e.target.value })} />
                  )}
                </div>
                {logoUrl
                  ? (
                    <>
                    <div data-hot="emblem" className="flex items-center justify-between gap-2">
                      <label className="flex items-center gap-2 text-sm text-slate-600">
                        <input type="checkbox" className="accent-[#1B3A6B]" checked={n.emblem} onChange={(e) => set({ emblem: e.target.checked })} />{council ? 'סמל המועצה' : 'הלוגו במודעה'}
                      </label>
                      {n.emblem && <Stepper {...sz('emblem')} />}
                    </div>
                    {n.emblem && n.offsets?.emblem && (
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                        <span>הסמל הוזז ידנית (אפשר גם לגרור אותו)</span>
                        <button type="button" className="text-[#1B3A6B] underline" onClick={() => set({ offsets: Object.fromEntries(Object.entries(n.offsets ?? {}).filter(([k]) => k !== 'emblem')) })}>החזר למקום</button>
                      </div>
                    )}
                    {n.emblem && (
                      <div>
                        <span className={label}>פינת הסמל</span>
                        <div className="grid grid-cols-2 gap-1.5">
                          {([['tr', 'למעלה מימין'], ['tl', 'למעלה משמאל'], ['br', 'למטה מימין'], ['bl', 'למטה משמאל']] as const).map(([k, t]) =>
                            <button key={k} type="button" className={chip((n.emblemPos ?? 'tl') === k)}
                              onClick={() => set({ emblemPos: k, offsets: Object.fromEntries(Object.entries(n.offsets ?? {}).filter(([o]) => o !== 'emblem')) })}>{t}</button>)}
                        </div>
                      </div>
                    )}
                    </>
                  )
                  : council && <p className="text-xs text-slate-400">לא הועלה סמל למועצה.</p>}
                <div className="pt-2 border-t border-slate-100 space-y-2">
                  <span className={label}>לוגואים נוספים (עירייה, שותפים)</span>
                  {(n.logos ?? []).map((l) => (
                    <div key={l.id} data-hot={`logo:${l.id}`} className="flex items-center gap-2">
                      <img src={l.src} alt="" className="w-8 h-8 object-contain shrink-0" />
                      <select className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-600"
                        aria-label="פינת הלוגו" value={l.pos} onChange={(e) => moveLogo(l.id, e.target.value as Corner)}>
                        <option value="tr">למעלה מימין</option><option value="tl">למעלה משמאל</option>
                        <option value="br">למטה מימין</option><option value="bl">למטה משמאל</option>
                      </select>
                      <Stepper {...sz(`logo:${l.id}`)} />
                      <button type="button" aria-label="הסרת הלוגו" className="text-slate-400 hover:text-red-600" onClick={() => removeExtra(l.id)}><Trash2 size={14} /></button>
                    </div>
                  ))}
                  {(n.logos?.length ?? 0) < MAX_LOGOS && (
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50">
                      <Plus size={14} />הוספת לוגו
                      <input type="file" accept="image/*" className="hidden" onChange={(e) => { addLogo(e.target.files?.[0]); e.target.value = ''; }} />
                    </label>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className={card}>
            <div className="font-bold text-slate-700 mb-3">עיצוב</div>
            <span className={label}>גופן</span>
            <div className="flex gap-2 mb-3">
              {([['rubik', 'Rubik'], ['serif', 'סריף (כמו בדפוס)'], ['sans', 'ללא סריף']] as [FontKey, string][]).map(([k, t]) =>
                <button key={k} type="button" className={chip(n.font === k)} onClick={() => set({ font: k })}>{t}</button>)}
            </div>
            <span className={label}>מסגרת</span>
            <div className="flex gap-2 mb-3">
              {([['bold', 'עבה'], ['double', 'כפולה'], ['thin', 'דקה']] as [FrameKey, string][]).map(([k, t]) =>
                <button key={k} type="button" className={chip(n.frame === k)} onClick={() => set({ frame: k })}>{t}</button>)}
            </div>
            <div className="space-y-1.5">
              <label className="flex items-center gap-2 text-sm text-slate-600">
                <input type="checkbox" className="accent-[#1B3A6B]" checked={n.bsd} onChange={(e) => set({ bsd: e.target.checked })} />בס״ד בראש המודעה
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-600">
                <input type="checkbox" className="accent-[#1B3A6B]" checked={n.credit} onChange={(e) => set({ credit: e.target.checked })} />שורת קרדיט לקהילה בתחתית
              </label>
            </div>
          </div>

          {!memorial && !council && draftId && (
            <div className={card}>
              <div className="font-bold text-slate-700 mb-1">פרסום באפליקציה</div>
              <p className="text-xs text-slate-500 mb-3">המודעה והזמנים יועברו לאפליקציה. שם תראו אותם ותאשרו את הפרסום. הכתובת תהיה גלויה לכל משתמשי האפליקציה.</p>
              {sent
                ? <a href="kehila://notice" className="block w-full text-center bg-[#1B3A6B] text-white rounded-xl py-2.5 text-sm font-bold">חזרה לאפליקציה לאישור</a>
                : <button type="button" onClick={send} disabled={!toPublish.length || !!busy}
                    className="w-full bg-[#1B3A6B] text-white rounded-xl py-2.5 text-sm font-bold disabled:opacity-40">
                    {busy === 'send' ? 'מעביר...' : 'המשך לפרסום באפליקציה'}
                  </button>}
              {!toPublish.length && <p className="text-xs text-slate-400 mt-2">נדרשים שם, תאריך הלוויה וכתובת לפחות במקום ישיבה אחד.</p>}
            </div>
          )}

          {!memorial && council && (
            <div className={card}>
              <div className="font-bold text-slate-700 mb-1">פרסום באפליקציה</div>
              <p className="text-xs text-slate-500 mb-3">בחינם. כל מקום ישיבה עם כתובת יופיע באפליקציה כבית אבלים: כתובת, שעות ניחום וזמני התפילה שבחרתם, לשבעה ימים מיום ההלוויה.</p>
              {published > 0
                ? <p className="text-sm text-green-700 flex items-center gap-1.5"><Check size={15} />פורסמו {published} בתי אבלים באפליקציה</p>
                : <button type="button" onClick={publish} disabled={!toPublish.length || !!busy}
                    className="w-full border border-[#1B3A6B] text-[#1B3A6B] rounded-xl py-2 text-sm font-bold disabled:opacity-40">
                    {busy === 'publish' ? 'מפרסם...' : 'פרסום באפליקציה'}
                  </button>}
              {!toPublish.length && <p className="text-xs text-slate-400 mt-2">נדרשים שם, תאריך הלוויה וכתובת לפחות במקום ישיבה אחד.</p>}
            </div>
          )}

          <div className={card}>
            <div className="font-bold text-slate-700 mb-3">הדפסה ושיתוף</div>
            <div className="flex gap-2 mb-3">
              <button type="button" className={chip(size === 'a4')} onClick={() => setSize('a4')}>A4</button>
              <button type="button" className={chip(size === 'a3')} onClick={() => setSize('a3')}>A3 (לתלייה)</button>
            </div>
            <p className="text-xs text-slate-500 mb-3">בחלון ההדפסה: שוליים "ללא", קנה מידה 100%, וסימון "גרפיקת רקע". אפשר לבחור "שמירה כ-PDF" ולשלוח לדפוס.</p>
            {fit < 0.999 && <p className="text-xs text-amber-700 mb-3">התוכן ארוך, והגופן הוקטן כדי שהכל ייכנס בעמוד אחד.</p>}
            <button type="button" onClick={print} disabled={!ready}
              className="w-full flex items-center justify-center gap-2 bg-[#1B3A6B] text-white rounded-xl py-2.5 text-sm font-bold disabled:opacity-40 mb-2">
              <Printer size={16} />הדפסה / PDF
            </button>
            <div className="flex gap-2">
              <button type="button" onClick={download} disabled={!ready || !!busy}
                className="flex-1 flex items-center justify-center gap-1.5 border border-[#1B3A6B] text-[#1B3A6B] rounded-xl py-2 text-sm font-bold disabled:opacity-40">
                {done === 'download' ? <Check size={15} /> : <Download size={15} />}{busy === 'download' ? 'מכין...' : 'תמונה'}
              </button>
              {canCopy && (
                <button type="button" onClick={copy} disabled={!ready || !!busy}
                  className="flex-1 flex items-center justify-center gap-1.5 border border-[#1B3A6B] text-[#1B3A6B] rounded-xl py-2 text-sm font-bold disabled:opacity-40">
                  {done === 'copy' ? <Check size={15} /> : <Copy size={15} />}{done === 'copy' ? 'הועתק' : 'העתקה'}
                </button>
              )}
              {canShare && (
                <button type="button" onClick={share} disabled={!ready || !!busy}
                  className="flex-1 flex items-center justify-center gap-1.5 border border-[#1B3A6B] text-[#1B3A6B] rounded-xl py-2 text-sm font-bold disabled:opacity-40">
                  <Share2 size={15} />שיתוף
                </button>
              )}
            </div>
            {!ready && <p className="text-xs text-slate-400 mt-2 text-center">יש להקליד את שם הנפטר/ת במודעה</p>}
          </div>
        </div>

        <div ref={preview} className="flex-1 min-w-0 w-full sticky top-0 z-20 bg-slate-50 py-1 xl:top-4 xl:py-0 xl:bg-transparent">
          <div className="flex flex-wrap items-center gap-3 mb-2">
            <div className="hidden sm:block font-bold text-slate-700">המודעה: לחצו על טקסט לעריכה, וגררו את ✥ להזזת בלוק בחלק התחתון</div>
            <div className="flex items-center gap-1.5 text-sm text-slate-600 mr-auto">
              {Object.keys(n.offsets ?? {}).length > 0 && <button type="button" className="text-xs text-slate-400 hover:text-slate-600" onClick={() => set({ offsets: {} })}>איפוס מיקומים</button>}
              <span>גודל כתב{lineName ? `: ${lineName}` : ''}</span>
              {/* mouse down is stopped so the line being edited keeps its caret */}
              <button type="button" disabled={!lineName} className={`${chip(false)} px-2.5 disabled:opacity-40`} onMouseDown={(e) => e.preventDefault()} onClick={() => resize(lineSize - 0.1)}>A−</button>
              <span className="w-10 text-center tabular-nums">{Math.round(lineSize * 100)}%</span>
              <button type="button" disabled={!lineName} className={`${chip(false)} px-2.5 disabled:opacity-40`} onMouseDown={(e) => e.preventDefault()} onClick={() => resize(lineSize + 0.1)}>A+</button>
              {lineSize !== 1 && <button type="button" className="text-xs text-slate-400 hover:text-slate-600" onMouseDown={(e) => e.preventDefault()} onClick={() => resize(1)}>איפוס</button>}
            </div>
          </div>
          <div ref={wrap} className="w-full">
            {/* zoom shrinks the real sheet, so the preview cannot differ from the print */}
            <div className="inline-block shadow-md border border-slate-200" style={{ zoom }}>
              <Sheet n={view} a3={false} fit={fit} logo={logoUrl} ctx={ctx} hot={hot} />
            </div>
          </div>
        </div>
      </div>

      {measurer}
      <div ref={capture} className="nt-capture"><Sheet n={view} a3={false} fit={fit} logo={logoUrl} anon /></div>
      {createPortal(
        <div className="nt-print">
          <style>{`@page { size: ${size === 'a3' ? 'A3' : 'A4'} landscape; margin: 0; }`}</style>
          <Sheet n={view} a3={size === 'a3'} fit={fit} logo={logoUrl} />
        </div>,
        document.body,
      )}
    </div>
  );
}
