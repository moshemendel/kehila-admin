/* eslint-disable react-refresh/only-export-components -- the date helper and the fit hook belong with the sheet */
import { useLayoutEffect, useRef, useState } from 'react';
import { JewishDate, HebrewDateFormatter } from 'kosher-zmanim';
import type { DeathDate } from '../booklet/DeathDatePicker';
import { closingOf, extraHint, leadOf, placeColumns, type Notice, type Place } from './model';
import '@fontsource/rubik/400.css';
import '@fontsource/rubik/700.css';
import '@fontsource/rubik/900.css';
import '@fontsource/frank-ruhl-libre/400.css';
import '@fontsource/frank-ruhl-libre/700.css';
import '@fontsource/frank-ruhl-libre/900.css';
import '@fontsource/noto-sans-hebrew/400.css';
import '@fontsource/noto-sans-hebrew/700.css';
import '@fontsource/noto-sans-hebrew/900.css';
import './notice.css';

export type { Notice };

/** What the sheet needs to be edited in place; without it the sheet is plain. */
export interface EditCtx {
  set: (patch: Partial<Notice>) => void;
  pick: (which: 'death' | 'funeral' | 'places') => void;
  /** The line that has the caret, so its size can be changed. */
  focus: (key: string) => void;
  /** Screen pixels in one millimetre of the sheet, for dragging. */
  unit: number;
}

const formatter = new HebrewDateFormatter();
formatter.setHebrewFormat(true);

const noon = (iso: string, addDays = 0) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d + addDays, 12);
};

/** "יום שלישי, י״ג בכסלו תשפ״ז". The weekday is the Hebrew day's own, so a
 *  death after sunset is the next one. */
export function hebrewLine(v: DeathDate, withYear = true, bareWeekday = false): string {
  if (!v.date) return '';
  const day = noon(v.date, v.afterSunset ? 1 : 0);
  const j = new JewishDate(day);
  const weekday = day.toLocaleDateString('he-IL', { weekday: 'long' }).replace(bareWeekday ? /^יום /u : /$^/, '');
  const date = `${formatter.formatHebrewNumber(j.getJewishDayOfMonth())} ב${formatter.formatMonth(j)}`;
  return `${weekday}, ${date}${withYear ? ` ${formatter.formatHebrewNumber(j.getJewishYear())}` : ''}`;
}

const civilShort = (iso: string) => {
  const d = noon(iso);
  return `${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}`;
};

/** The name's size by its length; a long notice is shrunk further to fit. */
const nameSize = (len: number) => (len <= 14 ? 32 : len <= 22 ? 25 : len <= 30 ? 19 : 15);

/** A time range typed as 10:00-12:00 would read backwards in a right-to-left
 *  line, so each is set as one left-to-right unit. */
const ISOLATES = /[\u2066\u2069]/g;
const rangesRead = (text: string) =>
  text.replace(ISOLATES, '').replace(/\d{1,2}:\d{2}\s*[-–]\s*\d{1,2}:\d{2}/g, (m) => `⁦${m.replace(/\s*[-–]\s*/, '–')}⁩`);

/** A piece of text. Plain on paper; on screen it is typed into directly. Its
 *  text is written to the page only when it differs, so the caret stays put. */
/** "שחרית: 07:00" into its name and its time; a line without a time stays whole. */
const prayerLine = (line: string): { name: string; time?: string } => {
  const m = line.trim().match(/^(.*?)[:\s]+(\d{1,2}:\d{2}(?:\s*[-–]\s*\d{1,2}:\d{2})?)$/u);
  return m ? { name: m[1].trim().replace(/:$/, ''), time: m[2].replace(/\s*[-–]\s*/, '–') } : { name: line.trim() };
};

/** Each time range on a line of its own, however the ranges were separated. */
const RANGE = '\\d{1,2}:\\d{2}\\s*[-–]\\s*\\d{1,2}:\\d{2}';
const rangesApart = (text: string) =>
  text.replace(new RegExp(`(${RANGE})[\\s,·|ו]+(?=${RANGE})`, 'g'), '$1\n');

function Ed({ value, ph, cls, ctx, onChange, tag = 'div', one = false, sk, k = 1, fmt }: {
  value: string; ph: string; cls?: string; sk?: string; k?: number; fmt?: (v: string) => string; ctx?: EditCtx; onChange: (v: string) => void;
  tag?: 'div' | 'span'; one?: boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const shown = rangesRead(fmt ? fmt(value) : value);
    if (el && document.activeElement !== el && el.textContent !== shown) el.textContent = shown;
  }, [value, fmt]);
  const Tag = tag;
  const style = k === 1 ? undefined : ({ ['--k' as string]: k } as React.CSSProperties);
  if (!ctx) return <Tag className={cls} style={style}>{rangesRead(fmt ? fmt(value) : value)}</Tag>;
  return (
    <Tag
      ref={ref as React.RefObject<HTMLDivElement>} className={`${cls ?? ''} nt-ed`} style={style} onFocus={() => sk && ctx.focus(sk)} data-ph={ph} spellCheck={false}
      contentEditable={'plaintext-only' as unknown as boolean} suppressContentEditableWarning
      onInput={(e) => onChange((e.currentTarget.innerText ?? '').replace(ISOLATES, '').split(String.fromCharCode(160)).join(' ').replace(/\n+$/, ''))}
      onBlur={(e) => { e.currentTarget.textContent = rangesRead(fmt ? fmt(value) : value); }}
      onKeyDown={(e) => { if (one && e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
    />
  );
}

/** The council's emblem. A picture that cannot be loaded takes no room, and only
 *  the copy that becomes an image asks for the cross-origin permission it needs. */
function Emblem({ src, anon, k, shift, drag, pos, lit }: { src: string; anon: boolean; k: number; shift?: { x: number; y: number }; drag?: object; pos: 'tl' | 'tr' | 'bl' | 'br'; lit?: boolean }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <img src={src} alt="" crossOrigin={anon ? 'anonymous' : undefined} onError={() => setFailed(true)}
      className={`nt-emb nt-emb-${pos}${drag ? ' nt-emb-drag' : ''}${lit ? ' nt-lit' : ''}`} title={drag ? 'לוגו · גרירה, לחיצה כפולה לאיפוס' : undefined} {...drag}
      style={{ height: `calc(var(--s) * 16 * ${k})`, maxWidth: `calc(var(--s) * 30 * ${k})`,
        transform: shift ? `translate(calc(var(--u) * ${shift.x}), calc(var(--u) * ${shift.y}))` : undefined }} />
  );
}

function Sheet({ n, a3, fit, logo, ctx, anon = false, hot }: { n: Notice; a3: boolean; fit: number; logo: string | null; ctx?: EditCtx; anon?: boolean; hot?: string }) {
  const edit = !!ctx;
  // The frame of the signature block follows the emblem when it is dragged away from the text.
  const [sgBox, setSgBox] = useState<{ l: number; t: number; w: number; h: number } | null>(null);
  const measureSg = (e: { currentTarget: HTMLElement }) => {
    const g = e.currentTarget, u = ctx?.unit;
    if (!u) return;
    const gr = g.getBoundingClientRect();
    let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
    for (const c of Array.from(g.children)) {
      if (c.classList.contains('nt-drag') || c.classList.contains('nt-ov')) continue;
      const cr = c.getBoundingClientRect();
      l = Math.min(l, cr.left); t = Math.min(t, cr.top); r = Math.max(r, cr.right); b = Math.max(b, cr.bottom);
    }
    if (l === Infinity) return;
    setSgBox({ l: (l - gr.left) / u, t: (t - gr.top) / u, w: (r - l) / u, h: (b - t) / u });
  };
  const set = ctx?.set ?? (() => {});
  const memorial = n.kind === 'memorial';
  const she = n.gender === 'f';
  const funeral = n.funeral.date;
  const hasFuneral = edit || !!(funeral || n.funeralTime || n.funeralPlace.trim() || (memorial && n.phone.trim()));
  const filled = (p: Place) => !!(p.address.trim() || p.hours.trim() || p.prayers.trim() || p.phone.trim());
  const places = memorial ? [] : n.places.filter((p) => edit || filled(p));
  const died = memorial && n.death.date ? `${she ? 'נפטרה' : 'נפטר'} ביום ${hebrewLine(n.death, true, true)}` : '';
  const lead = leadOf(n);
  const closing = closingOf(n);
  const heads = {
    funeral: n.heads.funeral?.replace(/\s*ב$/u, '') ?? (memorial ? 'האזכרה תתקיים' : funeral ? 'ההלוויה תתקיים' : 'ההלוויה'),
    mourners: n.heads.mourners ?? (memorial ? 'המשפחה' : 'המשפחה האבלה'),
  };
  const nameLen = [n.title, n.name || 'שם הנפטר', n.suffix].join(' ').length;
  const pick = (w: 'death' | 'funeral') => (edit ? { onClick: () => ctx!.pick(w), className: 'nt-pick' } : {});

  /** The frame that shows which part of the notice a field or a card in the form is about:
   *  `hot` is a line's key, or "sec:" and a card's name. */
  const lit = (key: string | null, section?: string) =>
    hot && (hot === key || (section && hot === `sec:${section}`)) ? ' nt-lit' : '';
  const kk = (key: string) => n.sizes?.[key] ?? 1;
  // A drag in progress; a plain holder, since it is only read from pointer events.
  const [drag] = useState<{ cur: { key: string; sx: number; sy: number; bx: number; by: number; lim: { minX: number; maxX: number; minY: number; maxY: number } | null } | null }>(() => ({ cur: null }));
  const moved = (key: string): React.CSSProperties | undefined => {
    const o = n.offsets?.[key];
    return o && (o.x || o.y) ? { transform: `translate(calc(var(--u) * ${o.x}), calc(var(--u) * ${o.y}))` } : undefined;
  };
  /** What makes an element draggable; a double click puts it back where it was. */
  const dragProps = (key: string) => ({
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      const b = n.offsets?.[key] ?? { x: 0, y: 0 };
      // How far the block may move before it reaches the inner line of the frame, in screen pixels.
      const el = e.currentTarget, block = el.classList.contains('nt-drag') ? el.parentElement! : el;
      const kids = block === el ? [block] : Array.from(block.children).filter((c) => !c.classList.contains('nt-drag') && !c.classList.contains('nt-ov'));
      const rs = kids.map((c) => c.getBoundingClientRect());
      const fr = el.closest('.nt-sheet')?.querySelector('.nt-frame')?.getBoundingClientRect();
      const pad = (ctx!.unit || 1) * 5.5;
      const lim = fr ? {
        minX: fr.left + pad - Math.min(...rs.map((r) => r.left)), maxX: fr.right - pad - Math.max(...rs.map((r) => r.right)),
        minY: fr.top + pad - Math.min(...rs.map((r) => r.top)), maxY: fr.bottom - pad - Math.max(...rs.map((r) => r.bottom)),
      } : null;
      drag.cur = { key, sx: e.clientX, sy: e.clientY, bx: b.x, by: b.y, lim };
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const d = drag.cur;
      if (!d || d.key !== key) return;
      const u = ctx!.unit || 1;
      const r = (v: number) => Math.round(v * 2) / 2;
      // A block wider than the frame has no room to fit: let it move within its overhang so it never gets stuck.
      const c = (v: number, lo: number, hi: number) => (lo > hi ? Math.min(Math.max(v, hi), lo) : Math.min(Math.max(v, Math.min(lo, 0)), Math.max(hi, 0)));
      const dx = d.lim ? c(e.clientX - d.sx, d.lim.minX, d.lim.maxX) : e.clientX - d.sx;
      const dy = d.lim ? c(e.clientY - d.sy, d.lim.minY, d.lim.maxY) : e.clientY - d.sy;
      set({ offsets: { ...n.offsets, [key]: { x: r(d.bx + dx / u), y: r(d.by + dy / u) } } });
    },
    onPointerUp: () => { drag.cur = null; },
    // A click on a logo brings its card forward, like a click on a line of text.
    onClick: () => { if (key === 'emblem' || key.startsWith('logo:')) ctx!.focus(key); },
    onDoubleClick: () => set({ offsets: Object.fromEntries(Object.entries(n.offsets ?? {}).filter(([k]) => k !== key)) }),
  });
  /** The grip that moves a block of the lower part. */
  const grip = (key: string, name: string) => !edit ? null : (
    <span className="nt-drag" data-label={`${name} · גרירה, לחיצה כפולה לאיפוס`} aria-hidden {...dragProps(key)}>✥</span>
  );
  const kv = (key: string) => (kk(key) === 1 ? undefined : ({ ['--k' as string]: kk(key) } as React.CSSProperties));
  const setPlace = (id: string, patch: Partial<Place>) =>
    set({ places: n.places.map((p) => (p.id === id ? { ...p, ...patch } : p)) });
  const placeEd = (own: boolean) => (n.funeralPlace.trim() || edit) && (
    <Ed tag="span" cls={`nt-fp${lit('fplace')}`} k={kk('fplace')} value={n.funeralPlace} ph="מקום: בית העלמין… · יציאה מ…" ctx={ctx} one={!own} sk="fplace" onChange={(funeralPlace) => set({ funeralPlace })} />
  );
  const funeralBlock = hasFuneral && (
    <div className={`nt-funeral${lit('funeral', 'funeral')}`}>
      <div className="nt-line" style={kv('funeral')}>
        <Ed tag="span" cls="nt-head-i" value={heads.funeral} ph="כותרת" ctx={ctx} one sk="funeral" onChange={(v) => set({ heads: { ...n.heads, funeral: v } })} />
        {(funeral || n.funeralTime || edit) && <span> </span>}
        <span {...pick('funeral')}>
          {funeral ? `ב${hebrewLine(n.funeral, true)} · ${civilShort(funeral)}` : edit && !n.funeralTime ? <span className="nt-hint">תאריך</span> : ''}
          {n.funeralTime && `${funeral ? ' · ' : ''}בשעה ${n.funeralTime.replace(/:$/, '')}`}
        </span>
        {!n.placeOwnLine && (n.funeralPlace.trim() || edit) && <><span> · </span>{placeEd(false)}</>}
        {memorial && (n.phone.trim() || edit) && (
          <>
            <span> · טלפון: </span>
            <Ed tag="span" value={n.phone} ph="טלפון" ctx={ctx} one sk="funeral" onChange={(phone) => set({ phone })} />
          </>
        )}
      </div>
      {n.placeOwnLine && (n.funeralPlace.trim() || edit) && <div className="nt-line nt-gap">{placeEd(true)}</div>}
    </div>
  );
  const columns = placeColumns(places);
  const placeBlock = (p: Place) => {
    const id = p.id;
    return (
      <div className={`nt-col${lit(null, 'places')}`} key={id} style={{ gridColumn: columns.get(id), ...moved(`p:${id}`) }}>
        {grip(`p:${id}`, 'מיקום השבעה')}
        <Ed cls={`nt-head${lit(`${id}.head`)}`} sk={`${id}.head`} value={p.head ?? 'האבלים יושבים שבעה'} ph="כותרת" ctx={ctx} one onChange={(head) => setPlace(id, { head })} />
        {(p.address.trim() || edit) && <Ed cls={`nt-big${lit(`${id}.a`)}`} sk={`${id}.a`} k={kk(`${id}.a`)} value={p.address} ph="כתובת בית האבלים" ctx={ctx} one onChange={(address) => setPlace(id, { address })} />}
        {(p.hours.trim() || edit) && (
          <div className={`nt-hours nt-gap${lit(`${id}.h`)}`}>
            {p.hours.trim() && <div className="nt-hours-l" style={kv(`${id}.h`)}>שעות ניחום:</div>}
            <Ed cls="nt-hours-v" fmt={rangesApart} sk={`${id}.h`} k={kk(`${id}.h`)} value={p.hours} ph="שעות ניחום" ctx={ctx} onChange={(hours) => setPlace(id, { hours })} />
          </div>
        )}
        {p.prayersOn !== false && (p.prayers.trim() || edit) && (
          <div className={`nt-prayers nt-gap${lit(`${id}.p`)}`}>
            {p.prayers.trim() && <span className="nt-prayers-l" style={kv(`${id}.p`)}>זמני תפילות:</span>}
            <div className={`nt-prayers-v${edit ? ' nt-pick' : ''}`} style={kv(`${id}.p`)} onClick={edit ? () => { ctx!.pick('places'); ctx!.focus(`${id}.p`); } : undefined}>
              {p.prayers.trim()
                ? p.prayers.split('\n').filter((l) => l.trim()).map((l, i) => {
                    const r = prayerLine(l);
                    return r.time
                      ? <div className="nt-pr" key={i}><span>{r.name}</span><span className="nt-pt">{r.time}</span></div>
                      : <div className="nt-pr nt-pw" key={i}>{r.name}</div>;
                  })
                : <span className="nt-hint">זמני תפילות — ממלאים בטופס</span>}
            </div>
          </div>
        )}
        {p.phoneOn && (p.phone.trim() || edit) && (
          <div className="nt-line nt-gap">
            <span className="nt-lab">טלפון:</span> <Ed tag="span" value={p.phone} ph="טלפון" ctx={ctx} one onChange={(phone) => setPlace(id, { phone })} />
          </div>
        )}
      </div>
    );
  };

  return (
    <div className={`nt-sheet nt-${n.font} nt-f-${n.frame}${a3 ? ' nt-a3' : ''}${edit ? ' nt-edit' : ''}${n.bsd ? ' nt-has-bsd' : ''}`} style={{ ['--fit' as string]: fit }}>
      <div className="nt-frame" />
      {n.bsd && <div className="nt-bsd">בס״ד</div>}
      {n.logos?.map((l) => (
        <Emblem key={l.id} src={l.src} anon={false} k={kk(`logo:${l.id}`)} lit={hot === `logo:${l.id}`} pos={l.pos}
          shift={n.offsets?.[`logo:${l.id}`]} drag={edit ? dragProps(`logo:${l.id}`) : undefined} />
      ))}
      {n.emblem && logo && <Emblem src={logo} anon={anon} k={kk('emblem')} lit={hot === 'emblem'} pos={n.emblemPos ?? 'tl'} shift={n.offsets?.emblem} drag={edit ? dragProps('emblem') : undefined} />}
      <div className="nt-body">
        <Ed cls={`nt-top${lit('top', 'open')}`} sk="top" k={kk('top')} value={n.top} ph="כותרת" ctx={ctx} one onChange={(top) => set({ top })} />
        {(lead || edit) && <Ed cls={`nt-lead${lit('lead', 'open')}`} sk="lead" k={kk('lead')} value={lead} ph="שורת פתיחה" ctx={ctx} one onChange={(v) => set({ leadIdx: -1, lead: v })} />}

        <div className={`nt-death${lit(null, 'death')}`}>
        {n.extraOn && (n.extra.trim() || edit) && <Ed cls={`nt-extra${lit('extra')}`} sk="extra" k={kk('extra')} value={n.extra} ph={extraHint(n.gender)} ctx={ctx} one onChange={(extra) => set({ extra })} />}

        <div className={`nt-name${lit('name')}`} style={{ fontSize: `calc(var(--s) * ${nameSize(nameLen)} * ${kk('name')})` }}>
          {n.title.trim() && <span className="nt-affix">{n.title.trim()} </span>}
          <Ed tag="span" sk="name" value={n.name} ph="שם הנפטר/ת" ctx={ctx} one onChange={(name) => set({ name })} />
          {n.suffix.trim() && <span className="nt-affix"> {n.suffix.trim()}</span>}
        </div>

        {(n.parent.trim() || edit) && (
          <div className={`nt-parent${lit('parent')}`} style={kv('parent')}>
            <span>{she ? 'בת ' : 'בן '}</span>
            <Ed tag="span" sk="parent" value={n.parent} ph="שם האב" ctx={ctx} one onChange={(parent) => set({ parent })} />
          </div>
        )}
        </div>

        {memorial && (died || edit) && (
          <div className="nt-when">
            <span {...pick('death')}>{died || 'תאריך הפטירה'}</span>
          </div>
        )}

        {funeralBlock}

        {places.length > 0 && (
          <div className="nt-cols">
            {places.map(placeBlock)}
          </div>
        )}

        <div className="nt-foot" style={moved('closing')}>
          {n.closingOn !== false && (closing || edit) && grip('closing', 'שורת הסיום')}
          {n.closingOn !== false && (closing || edit) && <Ed cls={`nt-closing${lit('closing', 'open')}`} sk="closing" k={kk('closing')} value={closing} ph="שורת סיום" ctx={ctx} one onChange={(v) => set({ closingIdx: -1, closing: v })} />}
        </div>

        <div className={`nt-bottom${n.mournersSide === 'left' ? ' nt-bottom-l' : ''}`}>
          {(
          <div className={`nt-mourners${lit(null, 'mourners')}`} style={moved('mourners')}>
            {grip('mourners', 'המשפחה האבלה')}
            <Ed cls={`nt-head${lit('mourners.h')}`} sk="mourners.h" k={kk('mourners.h')} value={heads.mourners} ph="כותרת" ctx={ctx} one onChange={(v) => set({ heads: { ...n.heads, mourners: v } })} />
            {n.mournersOn !== false && (n.mourners.trim() || edit) && <Ed cls={`nt-small${lit('mourners.t')}`} sk="mourners.t" k={kk('mourners.t')} value={n.mourners} ph="שמות האבלים" ctx={ctx} onChange={(mourners) => set({ mourners })} />}
          </div>
        )}

          {n.signOn !== false && (n.signature?.trim() || edit) && (
            <div className={`nt-sg${lit('sign', 'council')}`} style={moved('sign')} onMouseEnter={edit ? measureSg : undefined} onPointerMove={edit ? measureSg : undefined}>
              {edit && sgBox && <span className="nt-ov" style={{ left: `calc(var(--u) * ${sgBox.l})`, top: `calc(var(--u) * ${sgBox.t})`, width: `calc(var(--u) * ${sgBox.w})`, height: `calc(var(--u) * ${sgBox.h})` }} />}
              {grip('sign', 'החתימה')}
                            <div className="nt-sign" style={kv('sign')}>
                <Ed tag="span" sk="sign" value={n.signature ?? ''} ph="חתימה" ctx={ctx} one onChange={(signature) => set({ signature })} />
              </div>
            </div>
          )}
        </div>
      </div>
      {n.credit && <div className="nt-credit">הופק על ידי קהילה · kehila-app.com</div>}
    </div>
  );
}

const FONTS = [
  '400 20px "Rubik"', '700 20px "Rubik"', '900 20px "Rubik"', '400 20px "Frank Ruhl Libre"', '700 20px "Frank Ruhl Libre"', '900 20px "Frank Ruhl Libre"',
  '400 20px "Noto Sans Hebrew"', '700 20px "Noto Sans Hebrew"', '900 20px "Noto Sans Hebrew"',
];

/** Shrinks the text until it fits, measuring the sheet off screen at its A4
 *  size. The result is the same at A3, whose unit scales with the page. The
 *  measured sheet carries the empty "type here" lines, so paper never overflows. */
export function useFit(n: Notice): { fit: number; measurer: React.ReactNode } {
  const box = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(1);
  // Dragging moves blocks without moving the others, so it is left out of the measuring.
  const flat = { ...n, offsets: {} };
  const key = JSON.stringify(flat);

  useLayoutEffect(() => {
    let stale = false;
    Promise.all(FONTS.map((f) => document.fonts.load(f, 'א'))).then(() => document.fonts.ready).then(() => {
      const sheet = box.current?.firstElementChild as HTMLElement | null;
      const body = sheet?.querySelector('.nt-body') as HTMLElement | null;
      if (stale || !sheet || !body) return;
      let f = 1;
      for (; f > 0.45; f -= 0.025) {
        sheet.style.setProperty('--fit', String(f));
        // The flow's own height, from its first block to its last. The dragged and
        // the corner blocks are outside it, so their size never shrinks the text.
        const first = body.firstElementChild?.getBoundingClientRect();
        const last = body.lastElementChild?.getBoundingClientRect();
        if (!first || !last || last.bottom - first.top <= body.clientHeight + 1) break;
      }
      setFit(Math.round(f * 1000) / 1000);
    });
    return () => { stale = true; };
  }, [key]);

  return {
    fit,
    measurer: (
      <div ref={box} className="nt-measure" aria-hidden>
        <Sheet n={flat} a3={false} fit={1} logo={null} ctx={{ set: () => {}, pick: () => {}, focus: () => {}, unit: 1 }} />
      </div>
    ),
  };
}

export default Sheet;
