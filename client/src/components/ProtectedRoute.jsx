import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../context/useAuth';

export default function ProtectedRoute() {
  const { user, loading } = useAuth();
  if (loading) return <div className="screen-loader">Loading your secure account…</div>;
  return user ? <Outlet /> : <Navigate to="/login" replace />;
}
