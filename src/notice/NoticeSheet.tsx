/* eslint-disable react-refresh/only-export-components -- the date helper and the fit hook belong with the sheet */
import { useLayoutEffect, useRef, useState } from 'react';
import { JewishDate, HebrewDateFormatter } from 'kosher-zmanim';
import type { DeathDate } from '../booklet/DeathDatePicker';
import { closingOf, leadOf, type Notice } from './model';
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
  pick: (which: 'death' | 'funeral') => void;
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
function Ed({ value, ph, cls, ctx, onChange, tag = 'div', one = false }: {
  value: string; ph: string; cls?: string; ctx?: EditCtx; onChange: (v: string) => void;
  tag?: 'div' | 'span'; one?: boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const shown = rangesRead(value);
    if (el && document.activeElement !== el && el.textContent !== shown) el.textContent = shown;
  }, [value]);
  const Tag = tag;
  if (!ctx) return <Tag className={cls}>{rangesRead(value)}</Tag>;
  return (
    <Tag
      ref={ref as React.RefObject<HTMLDivElement>} className={`${cls ?? ''} nt-ed`} data-ph={ph} spellCheck={false}
      contentEditable={'plaintext-only' as unknown as boolean} suppressContentEditableWarning
      onInput={(e) => onChange((e.currentTarget.innerText ?? '').replace(ISOLATES, '').split(String.fromCharCode(160)).join(' ').replace(/\n+$/, ''))}
      onBlur={(e) => { e.currentTarget.textContent = rangesRead(value); }}
      onKeyDown={(e) => { if (one && e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
    />
  );
}

function Sheet({ n, a3, fit, logo, ctx }: { n: Notice; a3: boolean; fit: number; logo: string | null; ctx?: EditCtx }) {
  const edit = !!ctx;
  const set = ctx?.set ?? (() => {});
  const memorial = n.kind === 'memorial';
  const she = n.gender === 'f';
  const funeral = n.funeral.date;
  const hasFuneral = edit || !!(funeral || n.funeralTime || n.funeralPlace.trim());
  const hasShiva = !memorial && (edit || !!(n.shivaAddress.trim() || n.shivaHours.trim() || n.shivaPrayers.trim() || n.phone.trim()));
  const died = n.death.date ? `${she ? 'נפטרה' : 'נפטר'} ביום ${hebrewLine(n.death, true, true)}` : '';
  const ageLine = n.age.trim() ? `${she ? 'בת' : 'בן'} ${n.age.trim()} שנים` : '';
  const lead = leadOf(n);
  const closing = closingOf(n);
  const heads = {
    funeral: n.heads.funeral ?? (memorial ? 'מועד האזכרה' : funeral ? 'מועד ההלוויה' : 'ההלוויה'),
    shiva: n.heads.shiva ?? 'האבלים יושבים שבעה',
    mourners: n.heads.mourners ?? (memorial ? 'המשפחה' : 'המשפחה האבלה'),
  };
  const nameLen = [n.title, n.name || 'שם הנפטר', n.suffix].join(' ').length;
  const pick = (w: 'death' | 'funeral') => (edit ? { onClick: () => ctx!.pick(w), className: 'nt-pick' } : {});

  return (
    <div className={`nt-sheet nt-${n.font} nt-f-${n.frame}${a3 ? ' nt-a3' : ''}${edit ? ' nt-edit' : ''}`} style={{ ['--fit' as string]: fit }}>
      <div className="nt-frame" />
      {n.bsd && <div className="nt-bsd">בס״ד</div>}
      <div className="nt-body">
        <Ed cls="nt-top" value={n.top} ph="כותרת" ctx={ctx} one onChange={(top) => set({ top })} />
        {(lead || edit) && <Ed cls="nt-lead" value={lead} ph="שורת פתיחה" ctx={ctx} one onChange={(v) => set({ leadIdx: -1, lead: v })} />}

        <div className="nt-name" style={{ fontSize: `calc(var(--s) * ${nameSize(nameLen)})` }}>
          {n.title.trim() && <span>{n.title.trim()} </span>}
          <Ed tag="span" value={n.name} ph="שם הנפטר/ת" ctx={ctx} one onChange={(name) => set({ name })} />
          {n.suffix.trim() && <span> {n.suffix.trim()}</span>}
        </div>

        {(n.parent.trim() || edit) && (
          <div className="nt-parent">
            <span>{she ? 'בת ' : 'בן '}</span>
            <Ed tag="span" value={n.parent} ph="שם האב" ctx={ctx} one onChange={(parent) => set({ parent })} />
          </div>
        )}
        {(n.extra.trim() || edit) && <Ed cls="nt-extra" value={n.extra} ph="שורה נוספת: בעלה של… ואביהם של…" ctx={ctx} one onChange={(extra) => set({ extra })} />}

        {(died || ageLine || edit) && (
          <div className="nt-when">
            <span {...pick('death')}>{died || (edit ? 'תאריך הפטירה' : '')}</span>
            {edit
              ? <>
                  <span> · {n.age && (she ? 'בת ' : 'בן ')}</span>
                  <Ed tag="span" value={n.age} ph="גיל" ctx={ctx} one onChange={(v) => set({ age: v.replace(/\D/g, '').slice(0, 3) })} />
                  {n.age && <span> שנים</span>}
                </>
              : died && ageLine ? ` · ${ageLine}` : ageLine}
          </div>
        )}

        {(hasFuneral || hasShiva) && (
          <div className={`nt-cols${hasFuneral && hasShiva ? ' nt-two' : ''}`}>
            {hasFuneral && (
              <div className="nt-col">
                <Ed cls="nt-head" value={heads.funeral} ph="כותרת" ctx={ctx} one onChange={(v) => set({ heads: { ...n.heads, funeral: v } })} />
                <div {...pick('funeral')}>
                  {funeral
                    ? <>
                        <div className="nt-big">{hebrewLine(n.funeral, false)}</div>
                        <div className="nt-line">{civilShort(funeral)}{n.funeralTime && ` · בשעה ${n.funeralTime}`}</div>
                      </>
                    : n.funeralTime ? <div className="nt-line">בשעה {n.funeralTime}</div>
                    : edit ? <div className="nt-line nt-hint">תאריך ושעה</div> : null}
                </div>
                {(n.funeralPlace.trim() || edit) && (
                  <Ed cls="nt-line nt-gap" value={n.funeralPlace} ph="מקום: בית העלמין… · יציאה מ…" ctx={ctx} onChange={(funeralPlace) => set({ funeralPlace })} />
                )}
                {memorial && (n.phone.trim() || edit) && (
                  <div className="nt-line nt-gap">
                    טלפון: <Ed tag="span" value={n.phone} ph="טלפון" ctx={ctx} one onChange={(phone) => set({ phone })} />
                  </div>
                )}
              </div>
            )}
            {hasFuneral && hasShiva && <div className="nt-vr" />}
            {hasShiva && (
              <div className="nt-col">
                <Ed cls="nt-head" value={heads.shiva} ph="כותרת" ctx={ctx} one onChange={(v) => set({ heads: { ...n.heads, shiva: v } })} />
                {(n.shivaAddress.trim() || edit) && <Ed cls="nt-big" value={n.shivaAddress} ph="כתובת בית האבלים" ctx={ctx} one onChange={(shivaAddress) => set({ shivaAddress })} />}
                {(n.shivaHours.trim() || edit) && <Ed cls="nt-line nt-gap" value={n.shivaHours} ph="שעות ניחום" ctx={ctx} onChange={(shivaHours) => set({ shivaHours })} />}
                {(n.shivaPrayers.trim() || edit) && <Ed cls="nt-small nt-gap" value={n.shivaPrayers} ph="זמני תפילה, שורה לכל תפילה" ctx={ctx} onChange={(shivaPrayers) => set({ shivaPrayers })} />}
                {(n.phone.trim() || edit) && (
                  <div className="nt-line nt-gap">
                    טלפון: <Ed tag="span" value={n.phone} ph="טלפון" ctx={ctx} one onChange={(phone) => set({ phone })} />
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {(n.mourners.trim() || edit) && (
          <div className="nt-mourners">
            <Ed tag="span" cls="nt-head" value={heads.mourners} ph="כותרת" ctx={ctx} one onChange={(v) => set({ heads: { ...n.heads, mourners: v } })} />
            <span className="nt-head">: </span>
            <Ed tag="span" cls="nt-small" value={n.mourners} ph="האבלים, למשל: בניו: דוד, יעקב · בנותיו: שרה, לאה" ctx={ctx} onChange={(mourners) => set({ mourners })} />
          </div>
        )}

        <div className="nt-foot">
          {(closing || edit) && <Ed cls="nt-closing" value={closing} ph="שורת סיום" ctx={ctx} one onChange={(v) => set({ closingIdx: -1, closing: v })} />}
          {(n.signature.trim() || (n.emblem && logo) || edit) && (
            <div className="nt-sign">
              {n.emblem && logo && <img src={logo} alt="" crossOrigin="anonymous" />}
              <Ed tag="span" value={n.signature} ph="חתימה" ctx={ctx} one onChange={(signature) => set({ signature })} />
            </div>
          )}
        </div>
      </div>
      {n.credit && <div className="nt-credit">הופק על ידי קהילה · kehila-app.com</div>}
    </div>
  );
}

const FONTS = [
  '400 20px "Frank Ruhl Libre"', '700 20px "Frank Ruhl Libre"', '900 20px "Frank Ruhl Libre"',
  '400 20px "Noto Sans Hebrew"', '700 20px "Noto Sans Hebrew"', '900 20px "Noto Sans Hebrew"',
];

/** Shrinks the text until it fits, measuring the sheet off screen at its A4
 *  size. The result is the same at A3, whose unit scales with the page. The
 *  measured sheet carries the empty "type here" lines, so paper never overflows. */
export function useFit(n: Notice, logo: string | null): { fit: number; measurer: React.ReactNode } {
  const box = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(1);
  const key = JSON.stringify([n, logo]);

  useLayoutEffect(() => {
    let stale = false;
    Promise.all(FONTS.map((f) => document.fonts.load(f, 'א'))).then(() => document.fonts.ready).then(() => {
      const sheet = box.current?.firstElementChild as HTMLElement | null;
      const body = sheet?.querySelector('.nt-body') as HTMLElement | null;
      if (stale || !sheet || !body) return;
      let f = 1;
      for (; f > 0.45; f -= 0.025) {
        sheet.style.setProperty('--fit', String(f));
        if (body.scrollHeight <= body.clientHeight + 1) break;
      }
      setFit(Math.round(f * 1000) / 1000);
    });
    return () => { stale = true; };
  }, [key]);

  return {
    fit,
    measurer: (
      <div ref={box} className="nt-measure" aria-hidden>
        <Sheet n={n} a3={false} fit={1} logo={logo} ctx={{ set: () => {}, pick: () => {} }} />
      </div>
    ),
  };
}

export default Sheet;
