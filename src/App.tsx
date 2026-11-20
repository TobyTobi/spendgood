import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './hooks/useAuth';
import { configError } from './data';
import AppLayout from './components/layout/AppLayout';
import { AuthPage, ForgotPasswordPage, ResetPasswordPage } from './pages/Auth';
import { Skeleton } from './components/ui/primitives';
import { ErrorState } from './components/shared';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const Transactions = lazy(() => import('./pages/Transactions'));
const Budgets = lazy(() => import('./pages/Budgets'));
const Categories = lazy(() => import('./pages/Categories'));
const Goals = lazy(() => import('./pages/Goals'));
const Accounts = lazy(() => import('./pages/Accounts'));
const Reports = lazy(() => import('./pages/Reports'));
const Recurring = lazy(() => import('./pages/Recurring'));
const Settings = lazy(() => import('./pages/Settings'));
const Notifications = lazy(() => import('./pages/Notifications'));

function PageFallback() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading page">
      <Skeleton className="h-8 w-48" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"><Skeleton className="h-28" /><Skeleton className="h-28" /><Skeleton className="h-28" /></div>
      <Skeleton className="h-72" />
    </div>
  );
}

function Protected({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <div className="flex h-dvh items-center justify-center"><Skeleton className="h-10 w-40" /></div>;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  return <>{children}</>;
}

function PublicOnly({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (user) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export default function App() {
  if (configError) return <div className="mx-auto max-w-lg p-8"><ErrorState error={configError} /></div>;
  return (
    <Routes>
      <Route path="/login" element={<PublicOnly><AuthPage mode="login" /></PublicOnly>} />
      <Route path="/register" element={<PublicOnly><AuthPage mode="register" /></PublicOnly>} />
      <Route path="/forgot-password" element={<PublicOnly><ForgotPasswordPage /></PublicOnly>} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route element={<Protected><AppLayout /></Protected>}>
        {[
          ['/', Dashboard], ['/transactions', Transactions], ['/budgets', Budgets], ['/categories', Categories],
          ['/goals', Goals], ['/accounts', Accounts], ['/reports', Reports], ['/recurring', Recurring],
          ['/settings', Settings], ['/notifications', Notifications],
        ].map(([path, C]) => {
          const Comp = C as React.ComponentType;
          return <Route key={path as string} path={path as string} element={<Suspense fallback={<PageFallback />}><Comp /></Suspense>} />;
        })}
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
