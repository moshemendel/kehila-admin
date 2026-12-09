/** Fields every place has: neighbourhood, settlement, address + map pin, contacts. */
import 'leaflet/dist/leaflet.css';
import { useEffect, useState } from 'react';
import { arrayUnion, collection, doc, getDoc, getDocs, query, updateDoc, where } from 'firebase/firestore';
import { MapContainer, Marker, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import { MapPin, Plus, Trash2 } from 'lucide-react';
import { db } from '../firebase';
import type { Area, City } from '../types';
import AddressGeocodeField from './AddressGeocodeField';
import MapTiles from './MapTiles';
import Modal from './Modal';
import { Field } from './detail';
import { inp, lbl } from './formStyles';
import { appError } from '../utils/dialogs';
import { useCanAddNeighborhood } from '../utils/useCanAddNeighborhood';

const byHebrew = (a: string, b: string) => a.localeCompare(b, 'he');

/** The city record, its neighbourhoods and its areas (settlements). */
export function useCityPlaces(cityId: string) {
  const [city, setCity] = useState<City | null>(null);
  const [neighborhoods, setNeighborhoods] = useState<string[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);

  useEffect(() => {
    if (!cityId) return;
    getDoc(doc(db, 'cities', cityId)).then(snap => {
      const d = snap.data() as City | undefined;
      setCity(d ?? null);
      setNeighborhoods([...(d?.neighborhoods ?? [])].sort(byHebrew));
    });
    getDocs(query(collection(db, 'areas'), where('cityId', '==', cityId))).then(snap => {
      setAreas(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Area).sort((a, b) => byHebrew(a.name, b.name)));
    });
  }, [cityId]);

  const addNeighborhood = async (text: string) => {
    await updateDoc(doc(db, 'cities', cityId), { neighborhoods: arrayUnion(text) });
    setNeighborhoods(prev => [...new Set([...prev, text])].sort(byHebrew));
  };

  return { cityId, city, neighborhoods, areas, addNeighborhood };
}

export type CityPlaces = ReturnType<typeof useCityPlaces>;

/** Neighbourhood, plus the settlement picker for a regional council. */
export function NeighborhoodFields({ places, neighborhood, areaId, onChange }: {
  places: CityPlaces; neighborhood: string; areaId: string;
  onChange: (patch: { neighborhood?: string; areaId?: string }) => void;
}) {
  const canAdd = useCanAddNeighborhood(places.cityId);
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState('');
  const close = () => { setAdding(false); setText(''); };
  const add = async () => {
    const value = text.trim();
    if (!value) return;
    try {
      await places.addNeighborhood(value);
      onChange({ neighborhood: value });
      close();
    } catch (e) {
      appError(e, 'שגיאה בהוספת שכונה');
    }
  };
  // A value saved before it was on the city's list still has to show.
  const options = neighborhood && !places.neighborhoods.includes(neighborhood)
    ? [neighborhood, ...places.neighborhoods] : places.neighborhoods;

  return (
    <>
      <Field label="שכונה">
        {adding ? (
          <div className="flex gap-1.5">
            <input value={text} onChange={e => setText(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()}
              autoFocus placeholder="שם שכונה חדשה" className={inp} />
            <button type="button" onClick={add} className="px-3 py-1.5 bg-[#1B3A6B] text-white rounded-lg text-xs font-semibold">הוסף</button>
            <button type="button" onClick={close} className="px-2 py-1.5 border border-slate-200 rounded-lg text-xs">×</button>
          </div>
        ) : (
          <div className="flex gap-1.5">
            <select value={neighborhood} onChange={e => onChange({ neighborhood: e.target.value })} className={`${inp} flex-1`}>
              <option value="">-- בחר שכונה --</option>
              {options.map(n => <option key={n} value={n}>{n}</option>)}
            </select>
            {canAdd && (
              <button type="button" onClick={() => setAdding(true)}
                className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs text-blue-600 hover:bg-blue-50 whitespace-nowrap">+ חדשה</button>
            )}
          </div>
        )}
      </Field>
      {/* Hidden for a plain single-area city. */}
      {places.areas.length > 1 && (
        <Field label="יישוב">
          <select value={areaId} onChange={e => onChange({ areaId: e.target.value })} className={inp}>
            <option value="">-- בחר יישוב --</option>
            {places.areas.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </Field>
      )}
    </>
  );
}

const PIN_ICON = L.divIcon({
  html: `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="#1B3A6B">
    <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/>
  </svg>`,
  className: '', iconAnchor: [16, 32], iconSize: [32, 32],
});

function ClickHandler({ onPick }: { onPick: (lat: number, lng: number) => void }) {
  useMapEvents({ click: e => onPick(e.latlng.lat, e.latlng.lng) });
  return null;
}

type Coords = { latitude?: number; longitude?: number };

/** Address with autocomplete, coordinates, and picking the point on a map. */
export function AddressFields({ places, areaId, address, latitude, longitude, onAddress, onCoords }: {
  places: CityPlaces; areaId: string; address: string; latitude?: number; longitude?: number;
  onAddress: (address: string) => void; onCoords: (coords: Coords) => void;
}) {
  const [mapOpen, setMapOpen] = useState(false);
  const [pick, setPick] = useState<{ lat: number; lng: number } | null>(null);
  const has = latitude != null && longitude != null;
  // The locality whose official street list applies: the picked area, else the city's own.
  const cbsCode = (places.areas.find(a => a.id === areaId) ?? places.areas.find(a => a.isDefault))?.cbsCode;

  return (
    <>
      <Field label="כתובת" colSpan>
        <AddressGeocodeField
          value={address}
          onChange={onAddress}
          onPick={r => onCoords({ latitude: r.latitude, longitude: r.longitude })}
          cityName={places.city?.name}
          cityLat={places.city?.latitude}
          cityLon={places.city?.longitude}
          cbsCode={cbsCode}
          inputClassName={inp}
        />
      </Field>
      <div className="sm:col-span-2">
        <label className={lbl}>מיקום</label>
        <div className="flex items-center gap-2">
          <input value={latitude ?? ''} type="number" step="any" placeholder="קו רוחב" className={`${inp} flex-1`}
            onChange={e => onCoords({ latitude: parseFloat(e.target.value) || undefined, longitude })} />
          <input value={longitude ?? ''} type="number" step="any" placeholder="קו אורך" className={`${inp} flex-1`}
            onChange={e => onCoords({ latitude, longitude: parseFloat(e.target.value) || undefined })} />
          <button type="button"
            onClick={() => { setPick(has ? { lat: latitude, lng: longitude } : null); setMapOpen(true); }}
            className="flex items-center gap-1.5 px-3 py-2 border border-slate-200 rounded-lg text-sm text-blue-600 hover:bg-blue-50 whitespace-nowrap">
            <MapPin size={14} /> בחר במפה
          </button>
        </div>
      </div>

      <Modal open={mapOpen} title="בחר מיקום על המפה" onClose={() => setMapOpen(false)} size="xl">
        <div style={{ height: 480 }}>
          <MapContainer center={pick ? [pick.lat, pick.lng] : [places.city?.latitude ?? 31.5, places.city?.longitude ?? 35.0]}
            zoom={pick ? 16 : 13} style={{ height: '100%', width: '100%' }}>
            <MapTiles defaultSatellite />
            <ClickHandler onPick={(lat, lng) => setPick({ lat, lng })} />
            {pick && <Marker position={[pick.lat, pick.lng]} icon={PIN_ICON} />}
          </MapContainer>
        </div>
        {pick && <p className="text-xs text-slate-400 mt-2 text-center">{pick.lat.toFixed(6)}, {pick.lng.toFixed(6)}</p>}
        <div className="flex gap-3 pt-4">
          <button type="button" disabled={!pick}
            onClick={() => { if (pick) onCoords({ latitude: pick.lat, longitude: pick.lng }); setMapOpen(false); }}
            className="flex-1 bg-[#1B3A6B] text-white py-2.5 rounded-xl font-semibold text-sm hover:bg-[#15306a] disabled:opacity-40">אישור</button>
          <button type="button" onClick={() => setMapOpen(false)}
            className="px-5 py-2.5 border border-slate-200 rounded-xl text-sm hover:bg-slate-50">ביטול</button>
        </div>
      </Modal>
    </>
  );
}

export type ContactRow = { name: string; phone: string };

export const toContactRows = (list?: { name: string; phone?: string }[]): ContactRow[] =>
  (list ?? []).map(c => ({ name: c.name, phone: c.phone ?? '' }));

export const cleanContacts = (rows: ContactRow[]) =>
  rows.filter(c => c.name.trim()).map(c => ({ name: c.name, ...(c.phone ? { phone: c.phone } : {}) }));

export function ContactsEditor({ value, onChange }: { value: ContactRow[]; onChange: (rows: ContactRow[]) => void }) {
  const patch = (i: number, p: Partial<ContactRow>) => onChange(value.map((c, j) => (j === i ? { ...c, ...p } : c)));
  return (
    <div className="sm:col-span-2">
      <div className="flex items-center justify-between mb-1.5">
        <label className={lbl} style={{ marginBottom: 0 }}>אנשי קשר</label>
        <button type="button" onClick={() => onChange([...value, { name: '', phone: '' }])}
          className="flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800 font-medium">
          <Plus size={12} /> הוסף איש קשר
        </button>
      </div>
      <div className="space-y-1.5">
        {value.map((c, i) => (
          <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-center gap-1.5">
            <input value={c.name} onChange={e => patch(i, { name: e.target.value })} className={inp} placeholder="שם" />
            <input value={c.phone} onChange={e => patch(i, { phone: e.target.value })} type="tel" className={inp} placeholder="טלפון" />
            <button type="button" onClick={() => onChange(value.filter((_, j) => j !== i))} title="הסר"
              className="p-1.5 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-500"><Trash2 size={14} /></button>
          </div>
        ))}
        {value.length === 0 && <p className="text-xs text-slate-400 py-1">אין אנשי קשר</p>}
      </div>
    </div>
  );
}
