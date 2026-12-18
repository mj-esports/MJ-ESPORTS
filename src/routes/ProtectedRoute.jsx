import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import AuthLoader from '../components/AuthLoader'

export default function ProtectedRoute({ redirectTo = '/login' }) {
  const { user, loading } = useAuth()
  const location = useLocation()

  // Only show the initial blocker screen when no user has been determined yet
  if (loading && !user) {
    return <AuthLoader statusText="LOADING AUTHENTICATION..." />
  }

  if (!user) {
    return <Navigate to={redirectTo} state={{ from: location }} replace />
  }

  return <Outlet />
}
