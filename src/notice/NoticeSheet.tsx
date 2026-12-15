/* eslint-disable react-refresh/only-export-components -- the date helper and the fit hook belong with the sheet */
import { useLayoutEffect, useRef, useState } from 'react';
import { JewishDate, HebrewDateFormatter } from 'kosher-zmanim';
import type { DeathDate } from '../booklet/DeathDatePicker';
import '../booklet/booklet.css'; // the font
import './notice.css';

export interface Notice {
  bsd: boolean;
  gender: 'm' | 'f';
  title: string;
  name: string;
  /** "ז״ל", "ע״ה"… written after the name. */
  suffix: string;
  parent: string;
  extra: string;
  age: string;
  death: DeathDate;
  funeral: DeathDate;
  funeralTime: string;
  funeralPlace: string;
  shivaAddress: string;
  shivaHours: string;
  shivaPrayers: string;
  phone: string;
  mourners: string;
  signature: string;
  emblem: boolean;
  credit: boolean;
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
const rangesRead = (text: string) =>
  text.replace(/\d{1,2}:\d{2}\s*[-–]\s*\d{1,2}:\d{2}/g, (m) => `\u2066${m.replace(/\s*[-–]\s*/, '–')}\u2069`);

function Sheet({ n, a3, fit, logo }: { n: Notice; a3: boolean; fit: number; logo: string | null }) {
  const named = [n.title.trim(), n.name.trim() || '__________', n.suffix.trim()].filter(Boolean).join(' ');
  const funeral = n.funeral.date;
  const hasFuneral = !!(funeral || n.funeralTime || n.funeralPlace.trim());
  const hasShiva = n.shivaAddress.trim() || n.shivaHours.trim() || n.shivaPrayers.trim() || n.phone.trim();
  const died = n.death.date
    ? `${n.gender === 'f' ? 'נפטרה' : 'נפטר'} ביום ${hebrewLine(n.death, true, true)}` : '';
  const ageLine = n.age.trim() ? `${n.gender === 'f' ? 'בת' : 'בן'} ${n.age.trim()} שנים` : '';
  return (
    <div className={`nt-sheet${a3 ? ' nt-a3' : ''}`} style={{ ['--fit' as string]: fit }}>
      <div className="nt-frame" />
      {n.bsd && <div className="nt-bsd">בס״ד</div>}
      <div className="nt-body">
        <div className="nt-top">ברוך דיין האמת</div>
        <div className="nt-lead">בצער רב ובעצב עמוק נודיע על פטירת</div>
        <div className="nt-name" style={{ fontSize: `calc(var(--s) * ${nameSize(named.length)})` }}>{named}</div>
        {n.parent.trim() && <div className="nt-parent">{n.gender === 'f' ? 'בת' : 'בן'} {n.parent.trim()}</div>}
        {n.extra.trim() && <div className="nt-extra">{n.extra.trim()}</div>}
        {(died || ageLine) && <div className="nt-when">{[died, ageLine].filter(Boolean).join(' · ')}</div>}

        {(hasFuneral || hasShiva) && (
          <div className={`nt-cols${hasFuneral && hasShiva ? ' nt-two' : ''}`}>
            {hasFuneral && (
              <div className="nt-col">
                <div className="nt-head">{funeral ? 'מועד ההלוויה' : 'ההלוויה'}</div>
                {funeral && <div className="nt-big">{hebrewLine(n.funeral, false)}</div>}
                {funeral && <div className="nt-line">{civilShort(funeral)}{n.funeralTime && ` · בשעה ${n.funeralTime}`}</div>}
                {!funeral && n.funeralTime && <div className="nt-line">בשעה {n.funeralTime}</div>}
                {n.funeralPlace.trim() && <div className="nt-line nt-gap">{n.funeralPlace.trim()}</div>}
              </div>
            )}
            {hasFuneral && hasShiva && <div className="nt-vr" />}
            {hasShiva && (
              <div className="nt-col">
                <div className="nt-head">האבלים יושבים שבעה</div>
                {n.shivaAddress.trim() && <div className="nt-big">{n.shivaAddress.trim()}</div>}
                {n.shivaHours.trim() && <div className="nt-line nt-gap">{rangesRead(n.shivaHours.trim())}</div>}
                {n.shivaPrayers.trim() && <div className="nt-small nt-gap">{rangesRead(n.shivaPrayers.trim())}</div>}
                {n.phone.trim() && <div className="nt-line nt-gap">טלפון: <bdi>{n.phone.trim()}</bdi></div>}
              </div>
            )}
          </div>
        )}

        {n.mourners.trim() && (
          <div className="nt-mourners">
            <span className="nt-head">המשפחה האבלה: </span>
            <span className="nt-small">{rangesRead(n.mourners.trim())}</span>
          </div>
        )}

        <div className="nt-foot">
          <div className="nt-closing">המקום ינחם אתכם בתוך שאר אבלי ציון וירושלים</div>
          {(n.signature.trim() || (n.emblem && logo)) && (
            <div className="nt-sign">
              {n.emblem && logo && <img src={logo} alt="" crossOrigin="anonymous" />}
              <span>{n.signature.trim()}</span>
            </div>
          )}
        </div>
      </div>
      {n.credit && <div className="nt-credit">הופק על ידי קהילה · kehila-app.com</div>}
    </div>
  );
}

/** Shrinks the text until it fits, measuring the sheet off screen at its A4
 *  size. The result is the same at A3, whose unit scales with the page. */
export function useFit(n: Notice, logo: string | null): { fit: number; measurer: React.ReactNode } {
  const box = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(1);
  const key = JSON.stringify([n, logo]);

  useLayoutEffect(() => {
    let stale = false;
    document.fonts.load('12pt BookletFrank', 'א').then(() => document.fonts.ready).then(() => {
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
    measurer: <div ref={box} className="nt-measure" aria-hidden><Sheet n={n} a3={false} fit={1} logo={logo} /></div>,
  };
}

export default Sheet;
