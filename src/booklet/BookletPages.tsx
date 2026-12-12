/* eslint-disable react-refresh/only-export-components -- the hook and the page builders belong with BlockView */
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { deathDates, type Block, type Booklet, type Deceased } from './content';
import './booklet.css';

export type PrintMode = 'shop' | 'office';

export interface Cover { url: string; fit: 'cover' | 'contain' }

function BlockView({ b }: { b: Block }) {
  if (b.kind === 'title') return <h2 className="bk-title">{b.text}</h2>;
  if (b.kind === 'sub') return <h3 className="bk-sub">{b.text}</h3>;
  return (
    <p className={`bk-${b.kind}`}>
      {b.mark && <span className="bk-mark">{b.mark}</span>}
      {b.text}
    </p>
  );
}

/** Splits the blocks into pages by their measured heights. A heading is never
 *  left at the foot of a page without the text under it, and each part starts a
 *  page only when less than a fifth of the current one is left. */
function paginate(blocks: Block[], heights: number[], room: number): Block[][] {
  const pages: Block[][] = [];
  let page: Block[] = [];
  let used = 0;
  blocks.forEach((b, i) => {
    let need = heights[i];
    for (let j = i; blocks[j].kind === 'title' || blocks[j].kind === 'sub'; j++) {
      if (j + 1 >= blocks.length) break;
      need += heights[j + 1];
    }
    const crowded = b.kind === 'title' && used > room * 0.8;
    if (page.length && (used + need > room || crowded)) {
      pages.push(page);
      page = [];
      used = 0;
    }
    page.push(b);
    used += heights[i];
  });
  if (page.length) pages.push(page);
  return pages;
}

interface Layout { pages: Block[][] }

/** Measures the text off screen (at the print size) and returns its pages. */
export function useLayout(blocks: Block[]): { layout: Layout | null; measurer: ReactNode } {
  const box = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<Layout | null>(null);

  // Measured again only when the text itself changes.
  const text = JSON.stringify(blocks);

  useLayoutEffect(() => {
    let stale = false;
    // Heights are wrong until the Hebrew font has arrived.
    Promise.all([document.fonts.load('12.5pt BookletFrank', 'א'), document.fonts.ready]).then(() => {
      const el = box.current;
      if (stale || !el) return;
      const heights = [...el.children].map((c) => c.getBoundingClientRect().height);
      // A millimetre spare, so rounding in the printer never clips a line.
      const room = el.getBoundingClientRect().width / 122 * (180 - 1);
      setLayout({ pages: paginate(JSON.parse(text) as Block[], heights, room) });
    });
    return () => { stale = true; };
  }, [text]);

  const measurer = (
    <div className="bk-page bk-measure" aria-hidden>
      {/* The text box of a page: 148 − 2×13 mm wide, 210 − 13 − 17 mm high. */}
      <div ref={box} style={{ width: '122mm', display: 'flex', flexDirection: 'column' }}>
        {blocks.map((b, i) => <BlockView key={i} b={b} />)}
      </div>
    </div>
  );
  return { layout, measurer };
}

const TOC_FIRST = 3;

/** All the pages in reading order. Their number is a multiple of four, as a
 *  folded and stapled booklet needs; the cover is the first and the back the
 *  last. */
export function bookletPages(
  layout: Layout, booklet: Booklet, deceased: Deceased, cover: Cover | null, bleed: boolean,
): ReactNode[] {
  const cls = bleed ? 'bk-page bk-bleed' : 'bk-page';
  const dates = deathDates(deceased);
  const named = deceased.name.trim();
  const toc = layout.pages.flatMap((p, i) =>
    p.filter((b) => b.part).map((b) => ({ title: b.part!, page: i + TOC_FIRST + 1 })));

  const page = (key: string, n: number | null, children: ReactNode) => (
    <div key={key} className={cls}>
      {children}
      {n !== null && <div className="bk-number">{n}</div>}
    </div>
  );

  const pages: ReactNode[] = [
    page('cover', null, cover
      ? <img className="bk-cover" style={{ objectFit: cover.fit }} src={cover.url} alt="שער" />
      : <div className="bk-content"><div className="bk-center"><div className="bk-name">לעילוי נשמת<br />{named}</div></div></div>),
    page('title', null, (
      <div className="bk-content"><div className="bk-center">
        <div>לעילוי נשמת</div>
        <div className="bk-name">
          {named || '__________'}
          {(deceased.father.trim() || deceased.mother.trim()) && (
            <div style={{ fontSize: '15pt' }}>
              {deceased.gender === 'm' ? 'בן' : 'בת'}{' '}
              {[deceased.father.trim(), deceased.mother.trim()].filter(Boolean).join(' ו')}
            </div>
          )}
        </div>
        {dates && (
          <>
            <div>נלב״ע {dates.hebrew}</div>
            <div className="bk-small">{dates.civil}</div>
          </>
        )}
        <div style={{ marginTop: '8mm' }}>ת.נ.צ.ב.ה</div>
      </div></div>
    )),
    page('toc', TOC_FIRST, (
      <div className="bk-content">
        <h2 className="bk-title">תוכן העניינים</h2>
        {toc.map((t) => (
          <div key={t.title} className="bk-toc"><span>{t.title}</span><i /><span>{t.page}</span></div>
        ))}
      </div>
    )),
    ...layout.pages.map((blocks, i) => page(`p${i}`, i + TOC_FIRST + 1, (
      <div className="bk-content">{blocks.map((b, j) => <BlockView key={j} b={b} />)}</div>
    ))),
  ];

  const total = Math.ceil((pages.length + 1) / 4) * 4;
  while (pages.length < total - 1) pages.push(page(`blank${pages.length}`, null, null));
  pages.push(page('back', null, (
    <div className="bk-content" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', textAlign: 'center' }}>
      <div>החוברת מכילה דברי קודש וטעונה גניזה</div>
      {booklet.credits.map((c) => <div key={c} className="bk-small">{c}</div>)}
      <div className="bk-maker">החוברת הופקה על ידי <b>קהילה</b> · <bdi>kehila-app.com</bdi></div>
    </div>
  )));
  return pages;
}

/**
 * The sheets of a folded booklet, A4 landscape, printed on both sides with the
 * flip on the SHORT edge. A Hebrew booklet opens from the left, so on the
 * outside of the first sheet the cover is the left half.
 */
export function officeSheets(pages: ReactNode[]): ReactNode[] {
  const n = pages.length;
  const sheets: ReactNode[] = [];
  for (let i = 0; i < n / 4; i++) {
    sheets.push(
      <div key={`f${i}`} className="bk-sheet">{pages[2 * i]}{pages[n - 1 - 2 * i]}</div>,
      <div key={`b${i}`} className="bk-sheet">{pages[n - 2 - 2 * i]}{pages[2 * i + 1]}</div>,
    );
  }
  return sheets;
}
