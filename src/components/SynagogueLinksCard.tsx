import { useEffect, useState } from 'react';
import { doc, updateDoc, serverTimestamp } from 'firebase/firestore';
import QRCode from 'qrcode';
import { db } from '../firebase';
import { appAlert, appError } from '../utils/dialogs';
import { synagogueLink } from '../utils/synagogueLinks';

interface Props {
  id: string;
  name: string;
  kehilinkSlug?: string | null;
  /** The slug decides where donations go, so only super_admin may change it. */
  canEditSlug: boolean;
  onSlugSaved: (slug: string | null) => void;
}

/** A hanging sign: the shul's name, its barcode and one line of instruction. */
async function drawPoster(name: string, link: string): Promise<string> {
  const qr = new Image();
  qr.src = await QRCode.toDataURL(link, { width: 900, margin: 1, errorCorrectionLevel: 'M' });
  await qr.decode();
  const canvas = document.createElement('canvas');
  canvas.width = 1240;
  canvas.height = 1754; // A4 at 150dpi
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.direction = 'rtl';
  g.textAlign = 'center';
  g.fillStyle = '#1B3A6B';
  g.font = 'bold 82px Arial';
  g.fillText(name, 620, 240, 1120);
  g.drawImage(qr, 170, 360, 900, 900);
  g.font = 'bold 52px Arial';
  g.fillText('סרקו לדף בית הכנסת באפליקציית קהילה', 620, 1400, 1120);
  g.fillStyle = '#4A5A7A';
  g.font = '40px Arial';
  g.fillText('זמני תפילות, שיעורים והודעות', 620, 1480, 1120);
  return canvas.toDataURL('image/png');
}

export default function SynagogueLinksCard({ id, name, kehilinkSlug, canEditSlug, onSlugSaved }: Props) {
  const link = synagogueLink(id);
  const [preview, setPreview] = useState('');
  const [slug, setSlug] = useState(kehilinkSlug ?? '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    QRCode.toDataURL(link, { width: 320, margin: 1 }).then(setPreview).catch(() => setPreview(''));
  }, [link]);
  useEffect(() => setSlug(kehilinkSlug ?? ''), [kehilinkSlug]);

  async function download() {
    try {
      const a = document.createElement('a');
      a.href = await drawPoster(name, link);
      a.download = `ברקוד - ${name}.png`;
      a.click();
    } catch (e) {
      appError(e, 'יצירת הברקוד נכשלה');
    }
  }

  async function saveSlug() {
    // A pasted page address is as good as the slug itself.
    const value = slug.trim().toLowerCase().replace(/^https?:\/\/[^/]+\//, '').replace(/\/$/, '');
    if (value && !/^[a-z0-9-]{1,64}$/.test(value)) {
      appAlert('מזהה העמוד יכול להכיל רק אותיות באנגלית, ספרות ומקפים');
      return;
    }
    setSaving(true);
    try {
      await updateDoc(doc(db, 'synagogues', id), { kehilinkSlug: value || null, updatedAt: serverTimestamp() });
      setSlug(value);
      onSlugSaved(value || null);
    } catch (e) {
      appError(e, 'השמירה נכשלה');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-6 max-w-2xl mt-4">
      <h2 className="text-sm font-semibold text-slate-700 mb-3">ברקוד לבית הכנסת</h2>
      <div className="flex flex-wrap items-center gap-4">
        {preview && <img src={preview} alt="ברקוד לדף בית הכנסת" className="w-32 h-32 border border-slate-100 rounded-lg" />}
        <div className="flex-1 min-w-[12rem]">
          <p className="text-xs text-slate-500 mb-1">הסריקה פותחת את דף בית הכנסת באפליקציה, או מציעה להוריד אותה.</p>
          <p className="text-xs text-slate-400 break-all mb-3" dir="ltr">{link}</p>
          <button type="button" onClick={download}
            className="px-4 py-2 bg-[#1B3A6B] text-white rounded-lg text-xs font-semibold">הורדת דף לתלייה</button>
        </div>
      </div>

      {canEditSlug && (
        <div className="mt-5 pt-4 border-t border-slate-100">
          <label className="block text-xs font-semibold text-slate-500 mb-1">עמוד תרומות ב-KehiLink</label>
          <div className="flex gap-2 items-center" dir="ltr">
            <span className="text-xs text-slate-400">kehilink.com/</span>
            <input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="or-halevona"
              className="flex-1 border border-slate-200 rounded-lg px-3 py-1.5 text-sm" />
            <button type="button" onClick={saveSlug} disabled={saving || slug === (kehilinkSlug ?? '')}
              className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs text-slate-600 disabled:opacity-40">שמירה</button>
          </div>
          <p className="text-[11px] text-slate-400 mt-1">כשמוגדר, בדף בית הכנסת באפליקציה מופיע כפתור "תרומה ותשלום".</p>
        </div>
      )}
    </div>
  );
}
