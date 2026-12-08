import { lazy, Suspense, useLayoutEffect, useRef, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import AppShell from './components/AppShell';
import ProtectedRoute from './components/ProtectedRoute';
import SessionLoadingScreen from './components/SessionLoadingScreen';
import { AuthProvider } from './context/AuthContext.jsx';
import { useAuth } from './context/useAuth';
import { LoginPage, RegisterPage } from './pages/AuthPages';
import DashboardPage from './pages/DashboardPage';
import ExpenseLimitsPage from './pages/ExpenseLimitsPage';
import ExpensesPage from './pages/ExpensesPage';
import IncomePage from './pages/IncomePage';
import ProfilePage from './pages/ProfilePage';
import SavingsPage from './pages/SavingsPage';
import SettingsPage from './pages/SettingsPage';
import TransactionsPage from './pages/TransactionsPage';
import './App.css';

const ReportsPage = lazy(() => import('./pages/ReportsPage'));

function SessionGate({ children }) {
  const { loading } = useAuth();
  const wasInitializing = useRef(loading);
  const [exiting, setExiting] = useState(false);

  useLayoutEffect(() => {
    if (loading || !wasInitializing.current) return undefined;

    setExiting(true);
    const timer = window.setTimeout(() => {
      wasInitializing.current = false;
      setExiting(false);
    }, 260);
    return () => window.clearTimeout(timer);
  }, [loading]);

  return (
    <>
      {children}
      {(loading || exiting) && <SessionLoadingScreen exiting={!loading} />}
    </>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <SessionGate>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route element={<ProtectedRoute />}>
              <Route element={<AppShell />}>
                <Route index element={<DashboardPage />} />
                <Route path="/income" element={<IncomePage />} />
                <Route path="/expenses" element={<ExpensesPage />} />
                <Route path="/limits" element={<ExpenseLimitsPage />} />
                <Route path="/savings" element={<SavingsPage />} />
                <Route path="/transactions" element={<TransactionsPage />} />
                <Route
                  path="/reports"
                  element={(
                    <Suspense fallback={<div className="loading-card">Preparing your report…</div>}>
                      <ReportsPage />
                    </Suspense>
                  )}
                />
                <Route path="/profile" element={<ProfilePage />} />
                <Route path="/settings" element={<SettingsPage />} />
              </Route>
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </SessionGate>
      </AuthProvider>
    </BrowserRouter>
  );
}
