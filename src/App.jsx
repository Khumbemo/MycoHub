import { Suspense, lazy, useEffect } from 'react';
import { HashRouter, Routes, Route, Navigate, useLocation, useNavigationType } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import MainLayout from './components/layout/MainLayout';
import ErrorBoundary from './components/ErrorBoundary';
import LoginPage from './pages/auth/LoginPage';
import DashboardPage from './pages/dashboard/DashboardPage';

// Other pages load on first visit, keeping the start-up bundle small.
const FieldEntryPage = lazy(() => import('./pages/entry/FieldEntryPage'));
const SpeciesDBPage = lazy(() => import('./pages/species/SpeciesDBPage'));
const CommunityPage = lazy(() => import('./pages/community/CommunityPage'));
const ResearchDashboardPage = lazy(() => import('./pages/dashboard/ResearchDashboardPage'));
const ChatPage = lazy(() => import('./pages/chat/ChatPage'));
const SettingsPage = lazy(() => import('./pages/settings/SettingsPage'));
const RecordPage = lazy(() => import('./pages/record/RecordPage'));
const SurveysPage = lazy(() => import('./pages/surveys/SurveysPage'));
const AdminPage = lazy(() => import('./pages/admin/AdminPage'));
const NewSurveyPage = lazy(() => import('./pages/surveys/NewSurveyPage'));
const SurveyDetailPage = lazy(() => import('./pages/surveys/SurveyDetailPage'));

const Spinner = () => (
  <div className="min-h-[40vh] flex items-center justify-center" role="status" aria-label="Loading">
    <div className="animate-spin rounded-full h-10 w-10 border-4 border-emerald-600 border-t-transparent"></div>
  </div>
);

const ProtectedRoute = ({ children }) => {
  const { loading, user } = useAuth();
  if (loading)
    return (
      <div className="min-h-screen">
        <Spinner />
      </div>
    );
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
};

// A crash inside one page shows a recovery card there and leaves the
// navigation working; moving to another page clears it.
const Page = ({ children }) => {
  const { pathname } = useLocation();
  return (
    <ErrorBoundary resetKey={pathname}>
      <Suspense fallback={<Spinner />}>{children}</Suspense>
    </ErrorBoundary>
  );
};
const page = (el) => <Page>{el}</Page>;

const AppRoutes = () => (
  <Routes>
    <Route path="/login" element={<LoginPage />} />
    <Route
      path="/"
      element={
        <ProtectedRoute>
          <MainLayout />
        </ProtectedRoute>
      }
    >
      <Route index element={page(<DashboardPage />)} />
      <Route path="entry" element={page(<FieldEntryPage />)} />
      <Route path="entry/:id" element={page(<FieldEntryPage />)} />
      <Route path="record/:id" element={page(<RecordPage />)} />
      <Route path="surveys" element={page(<SurveysPage />)} />
      <Route path="surveys/new" element={page(<NewSurveyPage />)} />
      <Route path="surveys/:id" element={page(<SurveyDetailPage />)} />
      <Route path="species" element={page(<SpeciesDBPage />)} />
      <Route path="community" element={page(<CommunityPage />)} />
      <Route path="research" element={page(<ResearchDashboardPage />)} />
      <Route path="chat" element={page(<ChatPage />)} />
      <Route path="settings" element={page(<SettingsPage />)} />
      <Route path="admin" element={page(<AdminPage />)} />
    </Route>
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes>
);

// HashRouter works from file://, Capacitor's WebView and any static host
// without server-side rewrites.
// Each new page opens at the top; Back keeps the browser's restored position.
const ScrollToTop = () => {
  const { pathname } = useLocation();
  const navType = useNavigationType();
  useEffect(() => {
    if (navType !== 'POP') window.scrollTo(0, 0);
  }, [pathname, navType]);
  return null;
};

const App = () => (
  <ErrorBoundary fullPage>
    <AuthProvider>
      <HashRouter>
        <ScrollToTop />
        <AppRoutes />
      </HashRouter>
    </AuthProvider>
  </ErrorBoundary>
);

export default App;
