import { BrowserRouter, Routes, Route, Navigate, useParams } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { CityProvider } from './contexts/CityContext';
import Layout from './components/Layout';
import CityLayout from './components/CityLayout';
import ShabbatLockGate from './components/ShabbatLockGate';
import Login from './pages/Login';
import InvitePage from './pages/InvitePage';
import Dashboard from './pages/Dashboard';
import CitiesMapPage from './pages/CitiesMapPage';
import CityDashboard from './pages/CityDashboard';
import StatsPage from './pages/StatsPage';
import AnalyticsPage from './pages/AnalyticsPage';
import NotificationsPage from './pages/NotificationsPage';
import ChangeLogPage from './pages/ChangeLogPage';
import VersionsPage from './pages/VersionsPage';
import InvitesPage from './pages/InvitesPage';
import NusachPage from './pages/NusachPage';
import SynagoguesPage from './pages/SynagoguesPage';
import SynagogueDetailPage from './pages/SynagogueDetailPage';
import MikvehPage from './pages/MikvehPage';
import TaharaRabbisPage from './pages/TaharaRabbisPage';
import BusinessesPage from './pages/businessesPage';
import MikvehDetailPage from './pages/MikvehDetailPage';
import BusinessDetailPage from './pages/BusinessDetailPage';
import EventsPage from './pages/EventsPage';
import UsersPage from './pages/UsersPage';
import CitySettingsPage from './pages/CitySettingsPage';
import ZmanimPage from './pages/ZmanimPage';
import CemeteryPlotsPage from './pages/CemeteryPlotsPage';
import EruvPage   from './pages/EruvPage';
import ReportsPage             from './pages/ReportsPage';
import GemachPage from './pages/GemachPage';
import HallsPage from './pages/HallsPage';
import CemeteriesPage from './pages/CemeteriesPage';
import MourningServicesPage from './pages/MourningServicesPage';
import NoticePage from './pages/NoticePage';
import PublicNoticePage from './pages/PublicNoticePage';
import BookletPage from './pages/BookletPage';
import MarriageServicesPage from './pages/MarriageServicesPage';
import ShutInboxPage from './pages/ShutInboxPage';
import ShutQuestionPage from './pages/ShutQuestionPage';

function KosherRedirect() {
  const { id } = useParams<{ id: string }>();
  return <Navigate to={`../businesses/${id}`} replace />;
}

function ProtectedLayout({ children }: { children: React.ReactNode }) {
  const { firebaseUser, appUser, loading } = useAuth();
  if (loading) return <div className="min-h-screen flex items-center justify-center text-slate-400 text-sm">טוען...</div>;
  if (!firebaseUser || !appUser) return <Navigate to="/login" replace />;
  return <Layout>{children}</Layout>;
}

function ProtectedCityLayout() {
  const { firebaseUser, appUser, loading } = useAuth();
  if (loading) return <div className="min-h-screen flex items-center justify-center text-slate-400 text-sm">טוען...</div>;
  if (!firebaseUser || !appUser) return <Navigate to="/login" replace />;
  return <CityLayout />;
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      {/* Public: the invitee has no staff role yet — see InvitePage */}
      <Route path="/invite/:token" element={<InvitePage />} />
      {/* Public: the mourning-notice generator, opened from the app too */}
      <Route path="/notice" element={<PublicNoticePage />} />

      {/* Global routes (sidebar layout) */}
      <Route path="/"      element={<ProtectedLayout><Dashboard /></ProtectedLayout>} />
      <Route path="/cities" element={<ProtectedLayout><CitiesMapPage /></ProtectedLayout>} />
      <Route path="/stats"      element={<ProtectedLayout><StatsPage /></ProtectedLayout>} />
      <Route path="/analytics"      element={<ProtectedLayout><AnalyticsPage /></ProtectedLayout>} />
      <Route path="/notifications"  element={<ProtectedLayout><NotificationsPage /></ProtectedLayout>} />
      <Route path="/versions"       element={<ProtectedLayout><VersionsPage /></ProtectedLayout>} />
      <Route path="/invites"        element={<ProtectedLayout><InvitesPage /></ProtectedLayout>} />
      <Route path="/nusach"         element={<ProtectedLayout><NusachPage /></ProtectedLayout>} />
      {/* שו"ת: a rabbi's desks may be a city's and קהילה's, so it is not city-scoped */}
      <Route path="/shut"           element={<ProtectedLayout><ShutInboxPage /></ProtectedLayout>} />
      <Route path="/shut/:id"       element={<ProtectedLayout><ShutQuestionPage /></ProtectedLayout>} />

      {/* City-scoped routes (split map+content layout) */}
      <Route path="/cities/:cityId" element={<ProtectedCityLayout />}>
        <Route index                element={<CityDashboard />} />
        <Route path="synagogues"    element={<SynagoguesPage />} />
        <Route path="synagogues/:id" element={<SynagogueDetailPage />} />
        <Route path="mikvaot"       element={<MikvehPage />} />
        <Route path="kosher"         element={<Navigate to="../businesses" replace />} />
        <Route path="businesses"    element={<BusinessesPage />} />
        <Route path="mikvaot/:id"   element={<MikvehDetailPage />} />
        <Route path="mikvaot/rabbis" element={<TaharaRabbisPage />} />
        <Route path="rabbis"        element={<TaharaRabbisPage list="halacha" />} />
        <Route path="kosher/:id"    element={<KosherRedirect />} />
        <Route path="businesses/:id" element={<BusinessDetailPage />} />
        <Route path="events"        element={<EventsPage />} />
        <Route path="eruv"          element={<EruvPage />} />
        <Route path="gemach"        element={<GemachPage />} />
        <Route path="halls"         element={<HallsPage />} />
        <Route path="cemeteries"    element={<CemeteriesPage />} />
        <Route path="mourning"      element={<MourningServicesPage />} />
        <Route path="mourning/booklet" element={<BookletPage />} />
        <Route path="mourning/notice" element={<NoticePage />} />
        <Route path="marriage"      element={<MarriageServicesPage />} />
        <Route path="cemeteries/:id/plots" element={<CemeteryPlotsPage />} />
        <Route path="reports"       element={<ReportsPage />} />
        <Route path="users"         element={<UsersPage />} />
        <Route path="invites"       element={<InvitesPage />} />
        <Route path="settings"      element={<CitySettingsPage />} />
        <Route path="zmanim"        element={<ZmanimPage />} />
        <Route path="stats"         element={<StatsPage />} />
        <Route path="analytics"     element={<AnalyticsPage />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="changelog"    element={<ChangeLogPage />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <ShabbatLockGate>
      {/* '/console' in production, '' in dev — see vite.config.ts */}
      <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
        <AuthProvider>
          <CityProvider>
            <AppRoutes />
          </CityProvider>
        </AuthProvider>
      </BrowserRouter>
    </ShabbatLockGate>
  );
}
