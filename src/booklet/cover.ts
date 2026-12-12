/**
 * The council's own cover: a PDF or a picture, stored as one JPEG that the
 * booklet places on its first page. It is kept in the city's logo folder, whose
 * storage rule already lets the city's admin write pictures.
 */
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { storage } from '../firebase';
import { nanoid } from '../utils/nanoid';

export const COVER_MAX_BYTES = 30 * 1024 * 1024;
/** A5 with bleed at 300dpi is 1819 × 2551. */
const MAX_EDGE = 2551;
const A5_300DPI_WIDTH = 1748;

async function fromPdf(file: File): Promise<HTMLCanvasElement> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const page = await doc.getPage(1);
  const at1 = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.min(MAX_EDGE / at1.height, A5_300DPI_WIDTH * 1.05 / at1.width) });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  await page.render({ canvas, viewport }).promise;
  return canvas;
}

async function fromImage(file: File): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return canvas;
}

export interface PreparedCover { blob: Blob; warnings: string[] }

export async function prepareCover(file: File): Promise<PreparedCover> {
  if (file.size > COVER_MAX_BYTES) throw new Error('הקובץ גדול מדי. הגודל המרבי הוא 30MB.');
  const pdf = file.type === 'application/pdf';
  if (!pdf && !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    throw new Error('יש לבחור קובץ PDF או תמונה (PNG, JPG, WebP).');
  }
  const canvas = pdf ? await fromPdf(file) : await fromImage(file);
  const warnings = coverWarnings(canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.92));
  if (!blob) throw new Error('לא הצלחנו להמיר את הקובץ.');
  return { blob, warnings };
}

/** A5 is 148:210, and with bleed 154:216. */
export function coverFits(width: number, height: number): boolean {
  return Math.abs(width / height - 151 / 213) < 0.025;
}

export function coverWarnings(width: number, height: number): string[] {
  const out: string[] = [];
  if (!coverFits(width, height)) out.push('יחס הצלעות של השער אינו A5. בחרו אם למלא את העמוד (ייחתך) או להציג את כולו (עם שוליים לבנים).');
  if (width < 1100) out.push('הרזולוציה נמוכה להדפסה (פחות מ־200dpi). מומלץ קובץ ברוחב 1750 פיקסלים לפחות.');
  return out;
}

export async function uploadCover(cityId: string, blob: Blob): Promise<string> {
  const sRef = ref(storage, `cities/${cityId}/logo/booklet-cover-${nanoid()}.jpg`);
  await uploadBytes(sRef, blob, { contentType: 'image/jpeg' });
  return getDownloadURL(sRef);
}
