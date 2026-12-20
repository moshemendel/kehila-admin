import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { type DisplayData, type Idea, type Motion, type Orientation, IDEAS, MOTIONS, blockLabel, fromTemplate } from '../utils/displays';

/** The TV's size and the size of the one live preview. */
const TV = { landscape: { w: 1920, h: 1080 }, portrait: { w: 1080, h: 1920 } };
const SCALE = { landscape: 0.3, portrait: 0.22 };
const SIDES: [Orientation, string][] = [['landscape', 'מסך לרוחב'], ['portrait', 'מסך לאורך']];

/** The designs of a memorial wall's frames. Each is drawn from the screen's own artwork, so what is chosen is what shows. */
type DesignCard = { value?: 'parchment' | 'stone' | 'simple' | 'royal' | 'bronze' | 'pillars' | 'crown'; label: string; ink: string; style: CSSProperties };
function designs(screen: string): DesignCard[] {
  const ornate = (name: string, ground: string): CSSProperties => ({ border: '2px solid transparent', borderRadius: 8, background: `${ground} border-box`, borderImage: `url(${screen}/frames/${name}.svg) 90 / 1.6rem stretch` });
  return [
  { label: 'כחול וזהב', ink: '#ffe3a1', style: { border: '2px solid #d8b264', borderRadius: '16px 16px 6px 6px', background: 'linear-gradient(#34508a, #0d1836)' } },
    { value: 'royal', label: 'מלכותית', ink: '#f6dc93', style: ornate('royal', 'radial-gradient(#1a2444, #05080f)') },
    { value: 'pillars', label: 'עמודים וקשת', ink: '#f6dc93', style: ornate('pillars', 'radial-gradient(#22315c, #0a1022)') },
    { value: 'bronze', label: 'לוח ברונזה', ink: '#fbe9ae', style: ornate('bronze', 'linear-gradient(135deg, #5c4522, #2a1d0c 60%, #4a371a)') },
    { value: 'crown', label: 'כתר מלכות', ink: '#f6dc93', style: ornate('crown', 'radial-gradient(#1a2444, #05080f)') },
  { value: 'parchment', label: 'קלף', ink: '#5a1e12', style: { border: '2px solid #7a5a22', borderRadius: 6, background: `url(${screen}/backgrounds/parchment.jpeg) center / cover` } },
  { value: 'stone', label: 'אבן ירושלמית', ink: '#5a1e12', style: { border: '4px solid #cdbd9c', borderRadius: '32px 32px 4px 4px', background: `linear-gradient(rgba(248,242,228,.9), rgba(248,242,228,.62)), url(${screen}/backgrounds/stone-light.jpeg) center / cover` } },
  { value: 'simple', label: 'עדין', ink: '#ffffff', style: { border: '1px solid rgba(216,178,100,.5)', borderRadius: 8, background: '#1b2c4d' } },
  ];
}
type Design = DesignCard['value'];
const CANDLES = [[undefined, 'glass', 'נר בכוס'], ['wax', 'wax', 'נר שעווה'], ['oil', 'oil', 'נר שמן'], ['silver', 'silver', 'פמוט כסף']] as const;
type CandleChoice = (typeof CANDLES)[number][0];

/** Drawn at once from the arrangement itself, so the gallery never waits. */
function Sketch({ data }: { data: DisplayData }) {
  return (
    <span className={`relative block overflow-hidden rounded-lg bg-[#0b1a33] ${data.orientation === 'portrait' ? 'h-40 aspect-[9/16]' : 'w-48 aspect-video'}`}>
      {data.areas.map((a, i) => (
        <span key={i} className="absolute p-px" style={{ right: `${(a.x / 12) * 100}%`, top: `${(a.y / 12) * 100}%`, width: `${(a.w / 12) * 100}%`, height: `${(a.h / 12) * 100}%` }}>
          <span className="flex h-full items-center justify-center overflow-hidden rounded-sm bg-white/15 text-center text-[8px] leading-tight text-white">
            {a.ticker && (a.ticker === 'strip' ? '⇆ ' : '↑ ')}{a.blocks[0] && blockLabel(a.blocks[0])}{a.blocks.length > 1 && ` +${a.blocks.length - 1}`}
          </span>
        </span>
      ))}
    </span>
  );
}

/** The real screen, drawing this shul's own data. Only one is loaded, for the chosen template. */
function Live({ data, previewUrl }: { data: DisplayData; previewUrl: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const ready = useRef(false);
  const latest = useRef(data);
  latest.current = data;
  const tv = TV[data.orientation ?? 'landscape'];
  const scale = SCALE[data.orientation ?? 'landscape'];
  const send = () => frame.current?.contentWindow?.postMessage({ type: 'kehila-display', display: latest.current }, new URL(previewUrl).origin);
  useEffect(() => { if (ready.current) send(); }, [data]);
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || e.data?.type !== 'kehila-preview-ready') return;
      ready.current = true;
      send();
    };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }, []);
  return (
    <span className="relative mx-auto block overflow-hidden rounded-lg bg-slate-800" style={{ width: tv.w * scale, height: tv.h * scale }}>
      <iframe ref={frame} src={previewUrl} title="תצוגה מקדימה" tabIndex={-1}
        className="absolute top-0 left-0 border-0 pointer-events-none"
        style={{ width: tv.w, height: tv.h, transform: `scale(${scale})`, transformOrigin: 'top left' }} />
    </span>
  );
}

export default function TemplateGallery({ previewUrl, onPick, onClose }: {
  previewUrl: string; onPick: (data: DisplayData) => void; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);
  const templates = useMemo(() => SIDES.map(([side, title]) => ({
    side, title,
    list: [
      ...(Object.keys(IDEAS) as Idea[]).map((idea) => ({ key: `${side}-${idea}`, label: IDEAS[idea].label, data: fromTemplate(side, idea) })),
      ...(Object.keys(MOTIONS) as Motion[]).map((motion) => ({ key: `${side}-${motion}`, label: MOTIONS[motion], data: fromTemplate(side, 'top', motion) })),
    ],
  })), []);
  const [key, setKey] = useState(templates[0].list[0].key);
  const picked = templates.flatMap((t) => t.list).find((t) => t.key === key)!;
  const [design, setDesign] = useState<Design>(undefined);
  const [candle, setCandle] = useState<CandleChoice>(undefined);
  const isWall = picked.data.areas.some((a) => a.blocks.some((b) => b.cards === 'wall'));
  const chosen = useMemo(() => (!isWall ? picked : {
    ...picked,
    data: { ...picked.data, areas: picked.data.areas.map((a) => ({ ...a, blocks: a.blocks.map((b) => (b.cards === 'wall' ? { ...b, wallStyle: design, candle } : b)) })) },
  }), [picked, isWall, design, candle]);

  return (
    <dialog ref={dialog} aria-label="גלריית תבניות" onClose={onClose} onClick={(e) => { if (e.target === dialog.current) onClose(); }}
      className="m-auto w-[min(68rem,94vw)] max-h-[90vh] rounded-2xl p-0 shadow-2xl backdrop:bg-slate-900/60">
      <div className="p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-800">בחירת תבנית</h2>
            <p className="text-xs text-slate-500">בוחרים תבנית ורואים אותה בגדול. אחר כך אפשר לשנות בה הכול.</p>
          </div>
          <button type="button" aria-label="סגירה" onClick={onClose} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={18} /></button>
        </div>

        {/* The preview keeps one height for every template; a wall's choices sit beside it, not under it. */}
        <div className="rounded-xl bg-slate-100 p-3 space-y-3">
          <div className="flex flex-col items-center justify-center gap-4 md:flex-row" style={{ minHeight: TV.portrait.h * SCALE.portrait }}>
            {isWall && (
              <div className="w-full max-w-72 space-y-3">
                <fieldset>
                  <legend className="mb-1 text-xs font-semibold text-slate-700">עיצוב הכרטיסים</legend>
                  <div className="grid grid-cols-2 gap-1.5">
                    {designs(new URL(previewUrl).origin).map((d) => (
                      <button key={d.label} type="button" aria-pressed={design === d.value} onClick={() => setDesign(d.value)}
                        className={`flex min-h-11 items-center gap-2 rounded-lg border-2 bg-white px-1.5 text-start ${design === d.value ? 'border-[#1B3A6B]' : 'border-transparent hover:border-slate-300'}`}>
                        <span aria-hidden="true" className="flex h-8 w-11 shrink-0 items-center justify-center text-sm font-bold" style={{ ...d.style, color: d.ink, borderImageWidth: '0.7rem' }}>א</span>
                        <span className="text-xs font-semibold leading-tight text-slate-700">{d.label}</span>
                      </button>
                    ))}
                  </div>
                </fieldset>
                <fieldset>
                  <legend className="mb-1 text-xs font-semibold text-slate-700">סוג הנר</legend>
                  <div className="grid grid-cols-4 gap-1.5">
                    {CANDLES.map(([value, file, label]) => (
                      <button key={file} type="button" aria-pressed={candle === value} onClick={() => setCandle(value)}
                        className={`rounded-lg border-2 bg-white p-1 ${candle === value ? 'border-[#1B3A6B]' : 'border-transparent hover:border-slate-300'}`}>
                        <span className="flex h-14 items-center justify-center rounded-md bg-[#0d1836]">
                          <img src={`${new URL(previewUrl).origin}/candles/${file}-lit.svg`} alt="" className="h-12" />
                        </span>
                        <span className="block pt-0.5 text-[10px] font-semibold leading-tight text-slate-700">{label}</span>
                      </button>
                    ))}
                  </div>
                </fieldset>
              </div>
            )}
            <Live key={chosen.data.orientation} data={chosen.data} previewUrl={previewUrl} />
          </div>
          <button type="button" onClick={() => { onPick(chosen.data); onClose(); }}
            className="mx-auto block rounded-lg bg-[#1B3A6B] px-6 py-2.5 text-sm font-semibold text-white">
            יצירת המסך הזה
          </button>
        </div>

        {templates.map(({ side, title, list }) => (
          <section key={side} className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-700">{title}</h3>
            <div className="flex flex-wrap gap-3">
              {list.map((t) => (
                <button key={t.key} type="button" aria-pressed={t.key === key} onClick={() => setKey(t.key)}
                  className={`rounded-xl border-2 p-1 text-center focus-visible:outline-2 focus-visible:outline-[#1B3A6B] ${t.key === key ? 'border-[#1B3A6B] bg-blue-50' : 'border-transparent hover:border-slate-300'}`}>
                  <Sketch data={t.data} />
                  <span className="block max-w-48 py-1 text-xs font-semibold text-slate-700">{t.label}</span>
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </dialog>
  );
}
