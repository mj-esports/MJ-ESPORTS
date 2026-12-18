import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './styles/index.css'
import App from './App.jsx'

// Phase 16: Global Unhandled Rejection & Runtime Diagnostics Safeguard
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    try {
      const storageKey = 'mj_vite_preload_reload_at'
      const now = Date.now()
      const lastReload = Number(window.sessionStorage?.getItem(storageKey) || '0')
      if (!Number.isFinite(lastReload) || now - lastReload > 10000) {
        window.sessionStorage?.setItem(storageKey, String(now))
        event?.preventDefault?.()
        window.location.reload()
      }
    } catch {
      event?.preventDefault?.()
      window.location.reload()
    }
  })

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event?.reason
    const message = reason?.message || String(reason || '')
    // Filter benign browser extension noise and resize observer loops
    if (
      message.includes('Extension context invalidated') ||
      message.includes('ResizeObserver loop') ||
      message.includes('chrome-extension://')
    ) {
      return
    }
    console.warn('[Global Unhandled Rejection Caught]:', message)
  })

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch((err) => {
        console.warn('[ServiceWorker registration notice]:', err?.message || err)
      })
    })
  }
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
)
