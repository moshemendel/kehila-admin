import { NavLink, useNavigate } from 'react-router-dom';
import { signOut } from 'firebase/auth';
import { auth } from '../firebase';
import { useAuth } from '../contexts/AuthContext';
import type { AppUser } from '../types';
import GuidesLink from './GuidesLink';
import ResponsiveShell from './ResponsiveShell';
import { LogOut, MapPin, BarChart2, Activity, Bell, Smartphone, BookOpen, Link2, MessagesSquare } from 'lucide-react';
import { isShutStaff } from '../utils/shut';
import { useEffect, useState, type ReactNode } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../firebase';

// city_admin (and dev accounts scoped to a single city) never land here — they reach
// stats/analytics/notifications through the persistent links inside their city dashboard,
// so this global sidebar only needs to serve truly unscoped multi-city accounts — and
// the שו"ת rabbis, whose inbox is global (a city's desk and קהילה's).
const NAV_ALL = [
  { to: '/cities',        icon: MapPin,    label: 'ערים',        show: (u: AppUser | null) => u?.role === 'super_admin' || u?.role === 'dev' },
  { to: '/stats',         icon: BarChart2, label: 'סטטיסטיקות', show: (u: AppUser | null) => u?.role === 'super_admin' || (u?.role === 'dev' && !u?.cityId) },
  { to: '/analytics',     icon: Activity,  label: 'אנליטיקס',   show: (u: AppUser | null) => u?.role === 'super_admin' || (u?.role === 'dev' && !u?.cityId) },
  { to: '/notifications', icon: Bell,      label: 'התראות',      show: (u: AppUser | null) => u?.role === 'super_admin' || (u?.role === 'dev' && !u?.cityId) },
  { to: '/versions',      icon: Smartphone, label: 'גרסאות',    show: (u: AppUser | null) => u?.role === 'super_admin' || (u?.role === 'dev' && !u?.cityId) },
  { to: '/invites',      icon: Link2,     label: 'הזמנות',      show: (u: AppUser | null) => u?.role === 'super_admin' || u?.role === 'dev' },
  { to: '/nusach',        icon: BookOpen,  label: 'נוסחים',      show: (u: AppUser | null) => u?.role === 'super_admin' || u?.role === 'dev' },
  { to: '/shut',          icon: MessagesSquare, label: 'תיבת השאלות (שו"ת)', show: (u: AppUser | null) => isShutStaff(u) },
];

/** Nusachim gabbaim proposed that the team has not ruled on — the badge on נוסחים. */
function usePendingNusach(enabled: boolean) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    return onSnapshot(query(collection(db, 'nusachSuggestions'), where('status', '==', 'pending')),
      snap => setCount(snap.size), () => setCount(0));
  }, [enabled]);
  return enabled ? count : 0;
}

export default function Layout({ children }: { children: ReactNode }) {
  const { appUser } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await signOut(auth);
    navigate('/login');
  };

  const NAV = NAV_ALL.filter(n => n.show(appUser));
  const pendingNusach = usePendingNusach(NAV.some(n => n.to === '/nusach'));

  return (
    <ResponsiveShell sidebar={<>
        {/* Logo */}
        <div className="px-5 py-5 border-b border-white/10">
          <div className="flex items-center gap-3">
            <img src={`${import.meta.env.BASE_URL}logo.png`} alt="" className="h-10 w-10 rounded-lg" />
            <div>
              <div className="text-white font-bold text-lg leading-tight">קהילה</div>
              <div className="text-blue-300 text-xs mt-0.5">ניהול</div>
            </div>
          </div>
        </div>

        {/* Nav */}
        <nav className="flex-1 py-4 overflow-y-auto">
          {NAV.map(({ to, icon: Icon, label }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `flex items-center gap-3 px-5 py-3 text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-white/15 text-white'
                    : 'text-blue-200 hover:bg-white/8 hover:text-white'
                }`
              }
            >
              <Icon size={18} />
              {label}
              {to === '/nusach' && pendingNusach > 0 && (
                <span className="mr-auto min-w-5 h-5 px-1.5 rounded-full bg-amber-400 text-[#1B3A6B] text-[11px] font-bold flex items-center justify-center">{pendingNusach}</span>
              )}
            </NavLink>
          ))}
        </nav>

        <GuidesLink size={18} className="flex items-center gap-3 px-5 py-3 text-sm font-medium border-t border-white/10 text-blue-200 hover:bg-white/8 hover:text-white transition-colors" />

        {/* User + logout */}
        <div className="px-5 py-4 border-t border-white/10">
          <div className="text-blue-200 text-xs mb-1 truncate">{appUser?.displayName}</div>
          <div className="text-blue-300 text-xs truncate mb-3">{appUser?.email}</div>
          <button
            onClick={handleLogout}
            className="flex items-center gap-2 text-blue-300 hover:text-white text-xs transition-colors"
          >
            <LogOut size={14} />
            יציאה
          </button>
        </div>
    </>}>
      {children}
    </ResponsiveShell>
  );
}
