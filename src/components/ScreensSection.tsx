import { useEffect, useState } from 'react';
import { Copy, LayoutGrid, Pencil, Play, Plus, Trash2, Tv } from 'lucide-react';
import BackgroundPicker, { backgroundName, backgroundStyle } from './BackgroundPicker';
import DisplayEditor from './DisplayEditor';
import TemplateGallery from './TemplateGallery';
import { inp } from './formStyles';
import { appConfirm, appError } from '../utils/dialogs';
import { deleteImageByUrl, uploadImage, validateImageFile } from '../utils/uploadImage';
import {
  type Display, type DisplayData, type Theme,
  blockLabel, THEMES, addDisplay, deleteDisplay, pairDisplay, saveDisplay, watchDisplays,
} from '../utils/displays';

// The screen is its own hosting site (kehila-screen); in development it runs locally.
const SCREEN_URL: string = import.meta.env.VITE_SCREEN_URL
  ?? (import.meta.env.DEV ? 'http://localhost:5180/' : 'https://kehila-screen-386ab.web.app/');

const btn = 'px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-40';
const primary = `${btn} bg-[#1B3A6B] text-white`;
const outline = `${btn} border border-slate-200 text-slate-600 hover:bg-slate-50`;
const card = 'bg-white rounded-2xl border border-slate-100 shadow-sm p-4';
const fail = () => { void appError(null, 'השמירה נכשלה. נסו שוב.'); };
/** The shul's TVs: each display has its own layout and background. */
export default function ScreensSection({ synId }: { synId: string }) {
  const [displays, setDisplays] = useState<Display[] | null>(null);
  const [error, setError] = useState(false);
  const [gallery, setGallery] = useState(false);

  useEffect(() => watchDisplays(synId, setDisplays, () => setError(true)), [synId]);

  if (error) return <p className="text-sm text-slate-500">טעינת המסכים נכשלה.</p>;
  if (!displays) return <p className="text-sm text-slate-400">טוען...</p>;

  /** A picture is removed only when no other display still shows it (copies share it). */
  const dropImage = (url: string, exceptId: string) => {
    if (url && !displays.some((d) => d.id !== exceptId && d.imageUrl === url)) void deleteImageByUrl(url);
  };

  const preview = new URL(SCREEN_URL);
  preview.searchParams.set('syn', synId);
  preview.searchParams.set('preview', '1');
  const galleryUrl = preview.toString();

  return (
    <div className="space-y-3">
      <button type="button" aria-haspopup="dialog" className={`${primary} !text-sm !px-4 !py-2.5 inline-flex items-center gap-1.5`} onClick={() => setGallery(true)}>
        <Plus size={15} /> תצוגה חדשה מתוך תבנית
      </button>
      {gallery && (
        <TemplateGallery previewUrl={galleryUrl} onClose={() => setGallery(false)}
          onPick={(data) => { addDisplay(synId, data).catch(fail); }} />
      )}
      {!displays.length && (
        <div className={`${card} text-sm text-slate-600 space-y-1`}>
          <p className="font-semibold">עדיין אין מסכים. שלושה צעדים:</p>
          <p>1. בוחרים תבנית מהגלריה, לפי כיוון הטלוויזיה.</p>
          <p>2. בוחרים רקע ומסדרים את הפריסה.</p>
          <p>3. יוצרים קוד ומקלידים אותו בטלוויזיה.</p>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 items-start">
        {displays.map((d) => <DisplayCard key={d.id} synId={synId} display={d} dropImage={dropImage} />)}
      </div>
    </div>
  );
}

function DisplayCard({ synId, display, dropImage }: {
  synId: string; display: Display; dropImage: (url: string, exceptId: string) => void;
}) {
  const [name, setName] = useState(display.name);
  const [renaming, setRenaming] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState('');
  const [picking, setPicking] = useState(false);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(''), 3000);
    return () => clearTimeout(t);
  }, [note]);
  useEffect(() => setName(display.name), [display.name]);

  const save = (patch: Partial<DisplayData>) => saveDisplay(synId, display.id, { ...display, ...patch }).then(() => setNote('נשמר ✓'), fail);
  const link = new URL(SCREEN_URL);
  link.searchParams.set('syn', synId);
  const previewUrl = new URL(link);
  previewUrl.searchParams.set('preview', '1');
  link.searchParams.set('screen', display.id);
  const url = link.toString();
  const blocks = [...new Set(display.areas.flatMap((a) => a.blocks.map(blockLabel)))];

  function rename() {
    setRenaming(false);
    if (name.trim() && name.trim() !== display.name) save({ name: name.trim() });
    else setName(display.name);
  }

  async function upload(file: File | undefined) {
    if (!file) return;
    const problem = validateImageFile(file);
    if (problem) { void appError(null, problem); return; }
    setUploading(true);
    try {
      const imageUrl = await uploadImage(`synagogues/${synId}/screens`, file, { maxEdge: 1920 });
      await saveDisplay(synId, display.id, { ...display, imageUrl });
      dropImage(display.imageUrl, display.id);
    } catch {
      void appError(null, 'העלאת התמונה נכשלה. נסו שוב.');
    }
    setUploading(false);
  }

  async function remove() {
    if (!(await appConfirm({ title: 'מחיקת תצוגה', message: `למחוק את "${display.name}"? מסך שמציג אותה יפסיק להתעדכן.`, confirmLabel: 'מחיקה', danger: true }))) return;
    try {
      await deleteDisplay(synId, display);
      dropImage(display.imageUrl, display.id);
    } catch { fail(); }
  }

  const small = `${inp} !py-1.5 !text-xs`;
  const icon = `${outline} !px-2 inline-flex items-center justify-center min-h-8`;
  return (
    <div className={`${card} !p-3 space-y-2 relative`}>
      <p role="status" className={note ? 'absolute top-2 right-2 z-10 rounded-full bg-emerald-600 text-white text-[11px] px-2 py-0.5' : 'sr-only'}>{note}</p>

      {/* The name heads the card; the pencil turns it into a field. */}
      <div className="flex min-h-11 items-center gap-2">
        {renaming ? (
          <input autoFocus className={`${inp} !py-1.5 !text-base font-bold`} aria-label="שם התצוגה" maxLength={40} value={name}
            onChange={(e) => setName(e.target.value)} onBlur={rename}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
              if (e.key === 'Escape') { setName(display.name); setRenaming(false); }
            }} />
        ) : (
          <>
            <h3 className="min-w-0 flex-1 truncate text-lg font-bold text-[#1B3A6B]" title={display.name}>{display.name}</h3>
            <button type="button" className={`${outline} !px-0 inline-flex size-11 shrink-0 items-center justify-center`}
              aria-label="עריכת שם המסך" title="עריכת שם המסך" onClick={() => setRenaming(true)}><Pencil size={16} /></button>
          </>
        )}
      </div>

      {/* The sketch wears the chosen background, so no row of swatches is needed. */}
      <button type="button" onClick={() => setEditing(true)} aria-label={`עריכת פריסה. מוצג: ${blocks.join(', ')}`}
        className="flex h-36 w-full items-center justify-center rounded-xl bg-slate-100">
        <span className={`relative block overflow-hidden rounded-md bg-slate-800 bg-cover bg-center ${display.orientation === 'portrait' ? 'h-32 aspect-[9/16]' : 'w-56 max-w-[92%] aspect-video'}`} style={backgroundStyle(display, SCREEN_URL)}>
          {display.areas.map((x, i) => (
            <span key={i} className="absolute p-px" style={{ right: `${(x.x / 12) * 100}%`, top: `${(x.y / 12) * 100}%`, width: `${(x.w / 12) * 100}%`, height: `${(x.h / 12) * 100}%` }}>
              <span className="flex h-full items-center justify-center overflow-hidden rounded-sm bg-black/45 text-center text-[8px] leading-tight text-white">
                {x.blocks[0] && blockLabel(x.blocks[0])}{x.blocks.length > 1 && ` +${x.blocks.length - 1}`}
              </span>
            </span>
          ))}
        </span>
      </button>

      <label className="flex items-center gap-2 text-[11px] font-semibold text-slate-500">צבעים
        <select className={small} value={display.theme} onChange={(e) => save({ theme: e.target.value as Theme })}>
          {Object.entries(THEMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </label>

      {/* The background shows itself; an uploaded picture appears here too. */}
      <button type="button" aria-haspopup="dialog" aria-label={`בחירת רקע. כעת: ${backgroundName(display)}`} title={backgroundName(display)}
        onClick={() => setPicking(true)} style={backgroundStyle(display, SCREEN_URL)}
        className="relative block h-16 w-full rounded-lg border border-slate-200 bg-cover bg-center hover:ring-2 hover:ring-[#1B3A6B]/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1B3A6B]">
        <span className="absolute bottom-1 left-1 rounded-md bg-white/90 px-2 py-0.5 text-[11px] font-semibold text-slate-700">החלפת רקע</span>
      </button>

      {picking && (
        <BackgroundPicker display={display} screen={SCREEN_URL} uploading={uploading} onClose={() => setPicking(false)}
          onSave={(patch) => { if (patch.imageUrl === '') dropImage(display.imageUrl, display.id); void save(patch); }}
          onUpload={(f) => { void upload(f); }} />
      )}

      {display.code ? (
        <button type="button" title="העתקה. פותחים בטלוויזיה את kehila-app.com/screen ומקלידים את הקוד."
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-slate-50 py-1 text-xs text-slate-600 hover:bg-slate-100"
          onClick={() => { navigator.clipboard.writeText(display.code!).then(() => setNote('הקוד הועתק ✓'), () => setNote('ההעתקה נכשלה')); }}>
          קוד לטלוויזיה: <strong className="text-sm tracking-widest text-slate-800" dir="ltr">{display.code}</strong> <Copy size={12} />
        </button>
      ) : (
        <button type="button" className={`${outline} w-full min-h-8 inline-flex items-center justify-center gap-1.5`} onClick={() => { pairDisplay(synId, display.id).catch(fail); }}>
          <Tv size={13} /> יצירת קוד לטלוויזיה
        </button>
      )}

      <div className="flex items-center gap-1.5 border-t border-slate-100 pt-2">
        <button type="button" className={`${primary} flex-1 min-h-8 inline-flex items-center justify-center gap-1.5`} onClick={() => setEditing(true)}>
          <LayoutGrid size={12} /> ערוך
        </button>
        <a className={`${outline} flex-1 min-h-8 inline-flex items-center justify-center gap-1.5`} href={url} target="_blank" rel="noreferrer" title="פתיחת המסך בלשונית חדשה">
          <Play size={12} /> הצג
        </a>
        <button type="button" aria-label="שכפול התצוגה" title="שכפול" className={icon}
          onClick={() => { addDisplay(synId, { ...display, name: `${display.name} (עותק)`.slice(0, 40) }).catch(fail); }}><Copy size={14} /></button>
        <button type="button" aria-label="מחיקת התצוגה" title="מחיקה" className={icon} onClick={remove}><Trash2 size={14} /></button>
      </div>
      {editing && (
        <DisplayEditor initial={display} previewUrl={previewUrl.toString()} onClose={() => setEditing(false)}
          onSave={(data) => saveDisplay(synId, display.id, { ...display, areas: data.areas, orientation: data.orientation })
            .catch((e) => { fail(); throw e; })} />
      )}
    </div>
  );
}
