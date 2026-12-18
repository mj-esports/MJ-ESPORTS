import AuthLoader from '../AuthLoader'

/**
 * MJ ESPORTS — Standardized Route Suspense Fallback
 * Delegates to the full-screen animated AuthLoader.
 */
export default function PageFallback({ message = 'LOADING MJ ESPORTS...' }) {
  return <AuthLoader statusText={String(message).toUpperCase()} />
}
