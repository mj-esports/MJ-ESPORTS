import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import AuthLoader from '../components/AuthLoader'

export default function AdminRoute() {
  const { user, isAuthenticated, isAdmin, loading, roleLoading } = useAuth()
  const location = useLocation()

  // Only show the blocking authorization screen while authentication or role verification is settling.
  const isInitialAuthCheck = loading || roleLoading

  if (isInitialAuthCheck) {
    return <AuthLoader statusText="VERIFYING ADMIN AUTHORIZATION..." />
  }

  // 1. Anonymous Visitors -> Redirect to Login
  if (!isAuthenticated || !user) {
    return <Navigate to="/login" state={{ from: location }} replace />
  }

  // 2. Authenticated Non-Admin Users -> Redirect to 403 Access Denied
  if (!isAdmin) {
    return <Navigate to="/403" replace />
  }

  // 3. Authenticated Session -> Keep Admin Panel mounted seamlessly across tab switches
  return <Outlet />
}
