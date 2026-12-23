import { CITY_PERMISSIONS, type CityPermissions } from '../utils/cityPermissions';
import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { doc, getDoc, updateDoc, deleteField } from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from '../contexts/AuthContext';
import type { City, CityModules } from '../types';
import CityModulesEditor from '../components/CityModulesEditor';
import NeighborhoodsEditor from '../components/NeighborhoodsEditor';
import { CityForm, calcMountainAngle, type FormState } from './CitiesMapPage';
import { Check, Building2, MapPin, Palette, LayoutGrid, KeyRound, Bell } from 'lucide-react';
import AppHeaderPreview from '../components/AppHeaderPreview';
import {
  DEFAULT_HEADER_BOTTOM, HEADER_PRESETS, MIN_LOGO_SCALE, MAX_LOGO_SCALE, LOGO_SCALE_STEP, validateHeaderColor,
} from '../utils/headerColor';
import { uploadCityLogo, deleteCityLogoByUrl, validateLogoFile } from '../utils/uploadCityLogo';
import { appError } from '../utils/dialogs';

/**
 * The settings are split into tabs so the page can grow by adding one, not by
 * getting longer. All tabs share one form and one save; neighbourhoods save
 * themselves (a rename rewrites objects), so that tab has no save bar.
 * The tab rides in ?tab= so a link can open it directly.
 */
const SETTINGS_TABS = [
  { key: 'details',       label: 'פרטי הרשות',    icon: Building2 },
  { key: 'neighborhoods', label: 'שכונות',        icon: MapPin },
  { key: 'display',       label: 'לוגו ותצוגה',   icon: Palette },
  { key: 'modules',       label: 'מודולים',       icon: LayoutGrid },
  { key: 'notifications', label: 'התראות',        icon: Bell },
  { key: 'permissions',   label: 'הרשאות',        icon: KeyRound },
] as const;
type SettingsTab = typeof SETTINGS_TABS[number]['key'];

const EMPTY: FormState = { name: '', country: '', timezone: '', latitude: '', longitude: '', elevation: '' };

// City-settings surface for a city_admin to edit their own city's fields — the
// interactive map picker lives only in CitiesMapPage (super_admin only), so
// elevation/mountain-angle here are derived from the typed coordinates instead.
export default function CitySettingsPage() {
  const { cityId } = useParams<{ cityId: string }>();
  const { appUser } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab: SettingsTab = SETTINGS_TABS.find(t => t.key === params.get('tab'))?.key ?? 'details';
  const setTab = (t: SettingsTab) => setParams(t === 'details' ? {} : { tab: t }, { replace: true });
  const actorRoles = (appUser?.roles ?? (appUser?.role ? [appUser.role] : [])) as string[];
  const isSuperAdmin = actorRoles.includes('super_admin') || actorRoles.includes('dev');
  const [form, setForm]         = useState<FormState>(EMPTY);
  const [loading, setLoading]   = useState(true);
  const [saving, setSaving]     = useState(false);
  const [saved, setSaved]       = useState(false);
  const [maLoading, setMaLoading] = useState(false);
  const [maAngle, setMaAngle]     = useState<number | null>(null);
  const [modules, setModules]     = useState<CityModules>({});
  const [permissions, setPermissions] = useState<CityPermissions>({});
  const [hidden, setHidden]       = useState(false);
  const [dailyReminder, setDailyReminder] = useState(true);
  const [rcLogoUrl, setRcLogoUrl] = useState('');
  const [savedLogoUrl, setSavedLogoUrl] = useState('');
  const [logoBusy, setLogoBusy]   = useState(false);
  const [logoError, setLogoError] = useState('');
  const [showUrl, setShowUrl]     = useState(false);
  const [logoFrame, setLogoFrame] = useState<'disc' | 'none'>('disc');
  const [headerColor, setHeaderColor] = useState('');   // '' = default blue
  const [logoScale, setLogoScale] = useState(1);
  const colorError = headerColor.trim() ? validateHeaderColor(headerColor.trim()) : null;

  useEffect(() => {
    if (!cityId) return;
    setLoading(true);
    getDoc(doc(db, 'cities', cityId)).then(snap => {
      if (snap.exists()) {
        const c = { id: snap.id, ...snap.data() } as City;
        setForm({
          name: c.name, country: c.country ?? '', timezone: c.timezone ?? '',
          latitude: String(c.latitude), longitude: String(c.longitude),
          elevation: c.elevation != null ? String(c.elevation) : '',
        });
        setModules(c.modules ?? {});
        setPermissions(c.permissions ?? {});
        setHidden(!!c.hidden);
        setDailyReminder(c.dailyReminder !== false);
        setRcLogoUrl(c.religiousCouncilLogoUrl ?? '');
        setSavedLogoUrl(c.religiousCouncilLogoUrl ?? '');
        setLogoFrame(c.religiousCouncilLogoFrame === 'none' ? 'none' : 'disc');
        setHeaderColor(c.headerColor ?? '');
        setLogoScale(c.religiousCouncilLogoScale ?? 1);
        if (c.latitude && c.longitude) {
          setMaLoading(true);
          calcMountainAngle(c.latitude, c.longitude, c.elevation ?? null)
            .then(setMaAngle)
            .catch(() => { /* no preview */ })
            .finally(() => setMaLoading(false));
        }
      }
      setLoading(false);
    });
  }, [cityId]);

  const handleSave = async () => {
    if (!cityId || !form.name.trim() || !form.latitude || !form.longitude || colorError) return;
    setSaving(true);
    try {
      await updateDoc(doc(db, 'cities', cityId), {
        name: form.name.trim(),
        country: form.country.trim(),
        timezone: form.timezone.trim(),
        latitude: parseFloat(form.latitude),
        longitude: parseFloat(form.longitude),
        ...(form.elevation !== '' && { elevation: parseInt(form.elevation, 10) }),
        // Written whole rather than merged: the editor removes a key when a
        // module goes back to 'live', and a merge would leave the old value
        // behind.
        modules,
        permissions,
        // Only a super admin may open or close the city; the rules refuse the
        // write from anyone else, so it is not even sent.
        ...(isSuperAdmin && { hidden }),
        // An emptied field removes the logo rather than saving an empty string.
        religiousCouncilLogoUrl: rcLogoUrl.trim() || deleteField(),
        // Defaults are removed rather than stored, so untouched cities stay untouched.
        dailyReminder: dailyReminder ? deleteField() : false,
        religiousCouncilLogoFrame: logoFrame === 'none' ? 'none' : deleteField(),
        religiousCouncilLogoScale: Math.abs(logoScale - 1) < 0.001 ? deleteField() : Math.round(logoScale * 100) / 100,
        headerColor: !headerColor.trim() || headerColor.trim().toUpperCase() === DEFAULT_HEADER_BOTTOM
          ? deleteField() : headerColor.trim().toUpperCase(),
      });
      // The replaced/removed logo is deleted only now that the document no
      // longer points at it. Best-effort; external URLs are left alone.
      const newUrl = rcLogoUrl.trim();
      if (savedLogoUrl && savedLogoUrl !== newUrl) void deleteCityLogoByUrl(savedLogoUrl);
      setSavedLogoUrl(newUrl);
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (e: any) {
      appError(e, 'שגיאה בשמירה');
    } finally {
      setSaving(false);
    }
  };

  const onPickLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !cityId) return;
    const err = validateLogoFile(file);
    if (err) { setLogoError(err); return; }
    setLogoError('');
    setLogoBusy(true);
    try {
      const url = await uploadCityLogo(cityId, file);
      // A previous upload that was never saved is an orphan; drop it.
      if (rcLogoUrl && rcLogoUrl !== savedLogoUrl) void deleteCityLogoByUrl(rcLogoUrl);
      setRcLogoUrl(url);
    } catch (e: any) {
      console.error('[city logo upload]', e);
      setLogoError(`העלאת התמונה נכשלה (${e?.code ?? e?.message ?? 'שגיאה לא ידועה'}). בדוק שהקובץ תקין ונסה שוב.`);
    } finally {
      setLogoBusy(false);
    }
  };

  if (loading) return <div className="p-4 sm:p-6 lg:p-8 text-slate-400 text-sm">טוען...</div>;

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-2xl" dir="rtl">
      <h1 className="text-2xl font-bold text-slate-800 mb-1">הגדרות עיר</h1>
      <p className="text-slate-400 text-sm mb-5">עריכת פרטי העיר שלך</p>

      <div role="tablist" className="flex gap-1 border-b border-slate-200 mb-5 overflow-x-auto overflow-y-hidden">
        {SETTINGS_TABS.map(t => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium border-b-2 -mb-px whitespace-nowrap transition-colors ${tab === t.key
              ? 'border-[#1B3A6B] text-[#1B3A6B]' : 'border-transparent text-slate-500 hover:text-slate-700'}`}>
            <t.icon size={15} /> {t.label}
          </button>
        ))}
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-6">
        {tab === 'details' && <>
          <CityForm form={form} setForm={setForm} maLoading={maLoading} maAngle={maAngle} />

        {isSuperAdmin && <div className="pt-5 mt-5 border-t border-slate-100">
          <label htmlFor="city-hidden" className="flex items-start gap-3 cursor-pointer">
            <input
              id="city-hidden"
              type="checkbox"
              checked={hidden}
              onChange={e => setHidden(e.target.checked)}
              className="mt-1 h-4 w-4 accent-[#1B3A6B]"
            />
            <span>
              <span className="block text-sm font-semibold text-slate-800">העיר מוסתרת מהאפליקציה</span>
              <span className="block text-xs text-slate-500 mt-0.5">
                תושבים לא יראו אותה ברשימת הערים עד שתבטל את הסימון. מנהלי העיר ומנהלי המערכת רואים אותה כדי לבדוק אותה לפני הפתיחה.
              </span>
            </span>
          </label>
        </div>}
        </>}

        {tab === 'neighborhoods' && cityId && <NeighborhoodsEditor cityId={cityId} />}

        {tab === 'display' && <>
          <div>
          <h3 className="text-sm font-semibold text-slate-800 mb-1">סמל המועצה הדתית</h3>
          <p className="text-xs text-slate-500 mb-3">
            העלה תמונה (PNG שקוף וריבועי מומלץ, עד 5MB). היא נשמרת בשרתי המערכת ולא תלויה באתר חיצוני.
            מוצגת במסך הבית של האפליקציה ובכותרות הרשימות (בתי כנסת, מקוואות, כשרות...). בלי תמונה — לא מוצג סמל.
          </p>
          <div className="flex items-center gap-4">
            <div className="w-24 h-24 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-center overflow-hidden shrink-0">
              {rcLogoUrl
                ? <img src={rcLogoUrl} alt="סמל המועצה" className="max-w-full max-h-full object-contain" />
                : <span className="text-xs text-slate-400">אין סמל</span>}
            </div>
            <div className="flex flex-wrap gap-2">
              <label className={`px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 cursor-pointer hover:bg-slate-50 ${logoBusy ? 'opacity-50 pointer-events-none' : ''}`}>
                {logoBusy ? 'מעלה...' : rcLogoUrl ? 'החלף תמונה' : 'בחר תמונה'}
                <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={onPickLogo} disabled={logoBusy} />
              </label>
              {rcLogoUrl && (
                <button type="button" onClick={() => { setRcLogoUrl(''); setLogoError(''); }}
                  className="px-4 py-2 rounded-xl text-sm font-semibold border border-red-200 text-red-600 hover:bg-red-50">
                  הסר
                </button>
              )}
            </div>
          </div>
          {logoError && <p className="text-xs text-red-600 mt-2">{logoError}</p>}
          <p className="text-[11px] text-slate-400 mt-2">השינוי נשמר רק בלחיצה על "שמור שינויים".</p>
          {/* An existing external URL stays visible and editable; otherwise the URL box is an opt-in fallback. */}
          <button type="button" onClick={() => setShowUrl(v => !v)} className="text-xs text-slate-500 underline mt-3">
            {showUrl ? 'הסתר קישור חיצוני' : 'מתקדם: קישור חיצוני'}
          </button>
          {(showUrl || (rcLogoUrl && !rcLogoUrl.includes('firebasestorage'))) && (
            <>
              <p className="text-xs text-amber-600 mt-2">קישור חיצוני עלול להפסיק לעבוד אם התמונה תוסר מהאתר המארח. עדיף להעלות קובץ.</p>
              <input value={rcLogoUrl} onChange={e => setRcLogoUrl(e.target.value)} dir="ltr" placeholder="https://..."
                className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm mt-1" />
            </>
          )}
        </div>

        <div className="pt-5 mt-5 border-t border-slate-100">
          <h3 className="text-sm font-semibold text-slate-800 mb-1">כותרת מסך הבית</h3>
          <p className="text-xs text-slate-500 mb-4">
            מסגרת הסמל, צבע הכותרת וגודל הסמל — כל אחד בנפרד. התצוגה מתעדכנת מיד; השינוי נשמר בלחיצה על "שמור שינויים".
          </p>

          <div className="mb-5"><AppHeaderPreview cityName={form.name} logoUrl={rcLogoUrl.trim()} frame={logoFrame} color={headerColor.trim()} scale={logoScale} /></div>

          <div className="space-y-5">
            <div>
              <span className="block text-xs font-semibold text-slate-600 mb-1.5">מסגרת הסמל</span>
              <div className="inline-flex rounded-xl border border-slate-200 overflow-hidden">
                {([['disc', 'עיגול לבן'], ['none', 'בלי מסגרת']] as const).map(([v, label]) => (
                  <button key={v} type="button" onClick={() => setLogoFrame(v)}
                    className={`px-4 py-2 text-sm font-medium transition-colors ${logoFrame === v ? 'bg-[#1B3A6B] text-white' : 'bg-white text-slate-600 hover:bg-slate-50'}`}>
                    {label}
                  </button>
                ))}
              </div>
              {logoFrame === 'disc' && /\.jpe?g(\?|$)|%2F[^?]*\.jpe?g/i.test(rcLogoUrl) && (
                <p className="text-xs text-amber-600 mt-1.5">הסמל הוא JPEG ולכן יש לו רקע משלו — מומלץ לבחור "בלי מסגרת".</p>
              )}
            </div>

            <div>
              <span className="block text-xs font-semibold text-slate-600 mb-1.5">צבע הכותרת</span>
              <div className="flex flex-wrap gap-2 mb-2">
                {HEADER_PRESETS.map(p => (
                  <button key={p.color} type="button" title={p.label} aria-label={p.label}
                    onClick={() => setHeaderColor(p.color === DEFAULT_HEADER_BOTTOM ? '' : p.color)}
                    className={`w-8 h-8 rounded-full border-2 ${(headerColor.trim() || DEFAULT_HEADER_BOTTOM).toUpperCase() === p.color ? 'border-slate-800' : 'border-white ring-1 ring-slate-200'}`}
                    style={{ background: p.color }} />
                ))}
              </div>
              <div className="flex items-center gap-2">
                <input type="color" aria-label="בחירת צבע"
                  value={/^#[0-9a-fA-F]{6}$/.test(headerColor.trim()) ? headerColor.trim() : DEFAULT_HEADER_BOTTOM}
                  onChange={e => setHeaderColor(e.target.value.toUpperCase() === DEFAULT_HEADER_BOTTOM ? '' : e.target.value.toUpperCase())}
                  className="h-9 w-12 rounded border border-slate-200 bg-white p-0.5" />
                <input value={headerColor} onChange={e => setHeaderColor(e.target.value)} dir="ltr" placeholder={DEFAULT_HEADER_BOTTOM}
                  className="w-32 border border-slate-200 rounded-xl px-3 py-2 text-sm" />
                {headerColor && (
                  <button type="button" onClick={() => setHeaderColor('')} className="text-xs text-slate-500 underline">איפוס לברירת מחדל</button>
                )}
              </div>
              {colorError && <p className="text-xs text-red-600 mt-1.5">{colorError}</p>}
            </div>

            <div>
              <span className="block text-xs font-semibold text-slate-600 mb-1.5">
                גודל הסמל: <span dir="ltr">{Math.round(logoScale * 100)}%</span>
              </span>
              <div className="flex items-center gap-3">
                <input type="range" min={MIN_LOGO_SCALE} max={MAX_LOGO_SCALE} step={LOGO_SCALE_STEP} value={logoScale}
                  onChange={e => setLogoScale(Math.round(parseFloat(e.target.value) * 100) / 100)}
                  className="w-64 accent-[#1B3A6B]" />
                {Math.abs(logoScale - 1) >= 0.001 && (
                  <button type="button" onClick={() => setLogoScale(1)} className="text-xs text-slate-500 underline">איפוס</button>
                )}
              </div>
            </div>
          </div>
        </div>
        </>}

        {tab === 'modules' && <CityModulesEditor value={modules} onChange={setModules} />}

        {tab === 'notifications' && (
          <label className="flex items-start gap-3 p-4 rounded-xl border border-slate-200 cursor-pointer hover:bg-slate-50">
            <input type="checkbox" className="w-4 h-4 mt-0.5 accent-[#1B3A6B]"
              checked={dailyReminder} onChange={e => setDailyReminder(e.target.checked)} />
            <span>
              <span className="block text-sm font-semibold text-slate-700">התראה יומית לתושבים</span>
              <span className="block text-xs text-slate-500 mt-1">
                נשלחת ב-08:00, חוץ משבת ויום טוב, ומציגה את התאריך העברי, סוף זמן קריאת שמע, הדלקת נרות בערבי שבת וחג, ומועדי היום. התוכן מחושב אוטומטית.
              </span>
              <span className="block text-xs text-slate-500 mt-1">
                שינוי נכנס לתוקף בכל מכשיר בהפעלה הבאה של האפליקציה. מי שלא יפתח אותה עשוי לקבל עוד עד שבוע של התראות שכבר תוזמנו.
              </span>
            </span>
          </label>
        )}

        {tab === 'permissions' && (
          <div className="space-y-3">
            <p className="text-sm text-slate-500">הרשאות נוספות שהרשות בוחרת לתת. כבוי כברירת מחדל.</p>
            {CITY_PERMISSIONS.map(item => (
              <label key={item.key} className="flex items-start gap-3 p-4 rounded-xl border border-slate-200 cursor-pointer hover:bg-slate-50">
                <input type="checkbox" className="w-4 h-4 mt-0.5 accent-[#1B3A6B]"
                  checked={permissions[item.key] === true}
                  onChange={e => setPermissions(prev => ({ ...prev, [item.key]: e.target.checked }))} />
                <span>
                  <span className="block text-sm font-semibold text-slate-700">{item.role}: {item.label}</span>
                  <span className="block text-xs text-slate-500 mt-1">{item.help}</span>
                </span>
              </label>
            ))}
          </div>
        )}

        {tab !== 'neighborhoods' && <div className="flex items-center gap-3 pt-4 border-t border-slate-100 mt-5">
          <button
            onClick={handleSave}
            disabled={saving || !form.name.trim() || !form.latitude || !form.longitude || !!colorError}
            className="bg-[#1B3A6B] text-white px-6 py-2.5 rounded-xl font-semibold text-sm hover:bg-[#15306a] disabled:opacity-50 transition-colors"
          >
            {saving ? 'שומר...' : 'שמור שינויים'}
          </button>
          {!saved && <span className="text-xs text-slate-400">שומר את השינויים בכל הלשוניות</span>}
          {saved && (
            <span className="flex items-center gap-1.5 text-green-600 text-sm font-medium">
              <Check size={15} /> נשמר בהצלחה
            </span>
          )}
        </div>}
      </div>
    </div>
  );
}
