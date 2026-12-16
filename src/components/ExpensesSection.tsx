import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import Modal from './Modal';
import { inp, lbl } from './formStyles';
import { appConfirm, appError } from '../utils/dialogs';
import {
  type Expense, type ExpenseCategory, type PaidMethod, type Provider, type ProviderRole,
  EXPENSE_CATEGORIES, PAID_METHODS, PROVIDER_ROLES, addExpense, chargeDate, deleteExpense, deleteProvider, saveProvider,
  setExpenseReimbursed, shekels, toAgorot, toDateKey, watchExpenses, watchProviders,
} from '../utils/community';

const card = 'bg-white rounded-2xl border border-slate-100 shadow-sm p-4';
const primary = 'px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#1B3A6B] text-white disabled:opacity-40';
const outline = 'px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 text-slate-600 hover:bg-slate-50';
const sum = (list: Expense[]) => list.reduce((t, p) => t + p.amountAgorot, 0);

type Editing = { id: string | null; name: string; role: ProviderRole; phone: string; monthly: string };
/** `to` set = a payment to a listed provider; otherwise a general expense. */
type Paying = {
  to: Provider | null; category: ExpenseCategory; payee: string; amount: string; date: string;
  method: PaidMethod | ''; note: string; paidBy: string;
};
const GENERAL = (Object.keys(EXPENSE_CATEGORIES) as ExpenseCategory[]).filter((c) => c !== 'provider');

/** What the shul spends, as in the app. No money moves here. */
export default function ExpensesSection({ synId, uid }: { synId: string; uid: string }) {
  const [providers, setProviders] = useState<Provider[] | null>(null);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [denied, setDenied] = useState(false);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [paying, setPaying] = useState<Paying | null>(null);

  useEffect(() => watchProviders(synId, setProviders, () => setDenied(true)), [synId]);
  useEffect(() => watchExpenses(synId, setExpenses, () => setDenied(true)), [synId]);

  if (denied) return <p className="text-sm text-red-500">טעינת ההוצאות נכשלה</p>;
  if (!providers) return <p className="text-sm text-slate-400">טוען...</p>;

  const fail = (e: unknown) => appError(e, 'הפעולה נכשלה');
  const month = toDateKey(new Date()).slice(0, 7);
  const thisMonth = expenses.filter((p) => p.date.startsWith(month));
  const thisYear = expenses.filter((p) => p.date.startsWith(month.slice(0, 4)));
  const owed = expenses.filter((p) => p.paidBy && !p.reimbursed);
  const byCategory = (Object.keys(EXPENSE_CATEGORIES) as ExpenseCategory[])
    .map((c) => ({ c, total: sum(thisMonth.filter((p) => p.category === c)) }))
    .filter((x) => x.total);

  const monthly = editing?.monthly.trim() ? toAgorot(editing.monthly) : 0;
  const editOk = !!editing?.name.trim() && monthly >= 0 && monthly <= 10000000;
  const amount = paying ? toAgorot(paying.amount) : 0;
  const payOk = !!paying?.payee.trim() && !!paying.method && !!paying.date && amount > 0 && amount <= 10000000;

  function save() {
    if (!editing || !editOk) return;
    saveProvider(synId, editing.id, {
      name: editing.name.trim(), role: editing.role, phone: editing.phone.trim(), monthlyAgorot: monthly,
    }).catch(fail);
    setEditing(null);
  }

  function pay() {
    if (!paying || !payOk) return;
    addExpense(synId, uid, {
      category: paying.category, payee: paying.payee.trim(), providerId: paying.to?.id ?? '', amountAgorot: amount,
      date: paying.date, method: paying.method as PaidMethod, note: paying.note.trim(),
      paidBy: paying.paidBy.trim(), reimbursed: false,
    }).catch(fail);
    setPaying(null);
  }

  async function removeProvider(id: string, name: string) {
    if (!(await appConfirm({ title: 'מחיקת נותן שירות', message: `למחוק את ${name}? התשלומים שנרשמו יישארו בהיסטוריה.`, confirmLabel: 'מחיקה', danger: true }))) return;
    deleteProvider(synId, id).catch(fail);
    setEditing(null);
  }

  async function removeExpense(p: Expense) {
    if (!(await appConfirm({ title: 'מחיקת הוצאה', message: `למחוק את הרישום של ${shekels(p.amountAgorot)} (${p.payee})?`, confirmLabel: 'מחיקה', danger: true }))) return;
    deleteExpense(synId, p.id).catch(fail);
  }

  const startExpense = (to: Provider | null) => {
    // For a provider, offer what is left of the agreed monthly sum.
    const left = to ? to.monthlyAgorot - sum(thisMonth.filter((x) => x.providerId === to.id)) : 0;
    setPaying({
      to, category: to ? 'provider' : 'kiddush', payee: to?.name ?? '', amount: left > 0 ? String(left / 100) : '',
      date: toDateKey(new Date()), method: '', note: '', paidBy: '',
    });
  };

  const row = (p: Expense) => (
    <div key={p.id} className={`${card} flex items-center gap-3`}>
      <div className="flex-1">
        <div className="text-sm text-slate-800"><b>{p.payee}</b> · {shekels(p.amountAgorot)}</div>
        <div className="text-xs text-slate-500">
          {[chargeDate(p.date), EXPENSE_CATEGORIES[p.category], PAID_METHODS[p.method], p.note].filter(Boolean).join(' · ')}
        </div>
        {!!p.paidBy && (
          <div className="text-xs text-slate-500">
            שולם על ידי {p.paidBy} · {p.reimbursed ? 'הוחזר' : 'ממתין להחזר'}{' · '}
            <button type="button" className="font-semibold text-[#1B3A6B] hover:underline"
              onClick={() => { setExpenseReimbursed(synId, p.id, !p.reimbursed).catch(fail); }}>
              {p.reimbursed ? 'ביטול סימון ההחזר' : 'סימון שהוחזר'}
            </button>
          </div>
        )}
      </div>
      <button type="button" aria-label={`מחיקת ההוצאה ${p.payee}`} onClick={() => removeExpense(p)}
        className="p-1.5 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-500"><Trash2 size={14} /></button>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className={`${card} flex items-center gap-4 flex-wrap`}>
        <div>
          <div className="text-xs text-slate-500">הוצאות החודש</div>
          <div className="text-xl font-bold text-slate-800">{shekels(sum(thisMonth))}</div>
          <div className="text-xs text-slate-500">מתחילת השנה: {shekels(sum(thisYear))}</div>
        </div>
        <div className="text-xs text-slate-500">
          {byCategory.map(({ c, total }) => <div key={c}>{EXPENSE_CATEGORIES[c]}: {shekels(total)}</div>)}
        </div>
        <button type="button" className={`${primary} mr-auto`} onClick={() => startExpense(null)}>+ רישום הוצאה</button>
      </div>

      {owed.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-slate-700 mb-2">ממתין להחזר: {shekels(sum(owed))}</h3>
          <div className="space-y-2">{owed.map(row)}</div>
        </div>
      )}

      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-700">נותני שירות</h3>
        <button type="button" className={outline}
          onClick={() => setEditing({ id: null, name: '', role: 'rav', phone: '', monthly: '' })}>+ הוספת נותן שירות</button>
      </div>

      <div className="space-y-2">
        {providers.map((p) => {
          const mine = sum(thisMonth.filter((x) => x.providerId === p.id));
          return (
            <div key={p.id} className={`${card} flex items-center gap-3 flex-wrap`}>
              <div className="flex-1 min-w-40">
                <div className="text-sm font-semibold text-slate-800">{p.name}</div>
                <div className="text-xs text-slate-500">
                  {PROVIDER_ROLES[p.role]} · החודש {shekels(mine)}{p.monthlyAgorot ? ` מתוך ${shekels(p.monthlyAgorot)}` : ''}
                  {p.phone && ` · ${p.phone}`}
                </div>
              </div>
              <button type="button" className={outline} onClick={() => setEditing({
                id: p.id, name: p.name, role: p.role, phone: p.phone,
                monthly: p.monthlyAgorot ? String(p.monthlyAgorot / 100) : '',
              })}>עריכה</button>
              <button type="button" className={primary} onClick={() => startExpense(p)}>רישום תשלום</button>
            </div>
          );
        })}
        {!providers.length && <p className="text-sm text-slate-400">עדיין לא נוספו נותני שירות.</p>}
      </div>

      {expenses.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-slate-700 mb-2">הוצאות אחרונות</h3>
          <div className="space-y-2">{expenses.slice(0, 100).map(row)}</div>
        </div>
      )}

      {editing && (
        <Modal open size="md" title={editing.id ? 'פרטי נותן שירות' : 'הוספת נותן שירות'} onClose={() => setEditing(null)}>
          <div className="space-y-3">
            <div><label className={lbl}>שם</label>
              <input className={inp} maxLength={60} value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></div>
            <div><label className={lbl}>תפקיד</label>
              <select className={inp} value={editing.role} onChange={(e) => setEditing({ ...editing, role: e.target.value as ProviderRole })}>
                {(Object.keys(PROVIDER_ROLES) as ProviderRole[]).map((r) => <option key={r} value={r}>{PROVIDER_ROLES[r]}</option>)}
              </select></div>
            <div><label className={lbl}>טלפון</label>
              <input className={inp} maxLength={20} value={editing.phone} onChange={(e) => setEditing({ ...editing, phone: e.target.value })} /></div>
            <div><label className={lbl}>סכום חודשי קבוע ₪ (לא חובה)</label>
              <input className={inp} inputMode="decimal" value={editing.monthly} onChange={(e) => setEditing({ ...editing, monthly: e.target.value })} /></div>
            <div className="flex gap-2">
              <button type="button" className={primary} disabled={!editOk} onClick={save}>שמירה</button>
              {editing.id && (
                <button type="button" className="mr-auto text-xs font-semibold text-red-600"
                  onClick={() => removeProvider(editing.id!, editing.name)}>מחיקה</button>
              )}
            </div>
          </div>
        </Modal>
      )}

      {paying && (
        <Modal open size="md" title={paying.to ? `תשלום ל${paying.to.name}` : 'רישום הוצאה'} onClose={() => setPaying(null)}>
          <div className="space-y-3">
            {!paying.to && (
              <>
                <div><label className={lbl}>קטגוריה</label>
                  <select className={inp} value={paying.category} onChange={(e) => setPaying({ ...paying, category: e.target.value as ExpenseCategory })}>
                    {GENERAL.map((c) => <option key={c} value={c}>{EXPENSE_CATEGORIES[c]}</option>)}
                  </select></div>
                <div><label className={lbl}>על מה</label>
                  <input className={inp} maxLength={100} placeholder="סופר, קידוש שבת ויגש" value={paying.payee}
                    onChange={(e) => setPaying({ ...paying, payee: e.target.value })} /></div>
              </>
            )}
            <div><label className={lbl}>סכום ₪</label>
              <input className={inp} inputMode="decimal" value={paying.amount} onChange={(e) => setPaying({ ...paying, amount: e.target.value })} /></div>
            <div><label className={lbl}>אמצעי תשלום</label>
              <select className={inp} value={paying.method} onChange={(e) => setPaying({ ...paying, method: e.target.value as PaidMethod | '' })}>
                <option value="">בחירה</option>
                {(Object.keys(PAID_METHODS) as PaidMethod[]).map((m) => <option key={m} value={m}>{PAID_METHODS[m]}</option>)}
              </select></div>
            <div><label className={lbl}>תאריך</label>
              <input type="date" className={inp} max={toDateKey(new Date())} value={paying.date} onChange={(e) => setPaying({ ...paying, date: e.target.value })} /></div>
            <div><label className={lbl}>הערה</label>
              <input className={inp} maxLength={200} value={paying.note} onChange={(e) => setPaying({ ...paying, note: e.target.value })} /></div>
            <div><label className={lbl}>שילם מכספו (לא חובה)</label>
              <input className={inp} maxLength={60} value={paying.paidBy} onChange={(e) => setPaying({ ...paying, paidBy: e.target.value })} /></div>
            <p className="text-xs text-slate-500">רישום בלבד. הכסף לא עובר דרך המערכת.</p>
            <button type="button" className={primary} disabled={!payOk} onClick={pay}>רישום</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
