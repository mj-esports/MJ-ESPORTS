import { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { useLocation } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  ArrowUpRight,
  X,
  Copy,
  Check,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Compass,
} from 'lucide-react'
import { getInAppBrowserContext, buildChromeIntentUrl } from '../../utils/browserDetection'

const SESSION_STORAGE_DISMISS_KEY = 'mj_ig_browser_prompt_dismissed'

export function InstagramBrowserWarning() {
  const location = useLocation()
  const context = useMemo(() => {
    void location
    return getInAppBrowserContext()
  }, [location])

  const [isDismissed, setIsDismissed] = useState(() => {
    try {
      if (typeof window === 'undefined' || !window.sessionStorage) return false
      return window.sessionStorage.getItem(SESSION_STORAGE_DISMISS_KEY) === '1'
    } catch {
      return false
    }
  })

  const [showFallback, setShowFallback] = useState(false)
  const [copied, setCopied] = useState(false)
  const [copyFailed, setCopyFailed] = useState(false)
  const [isAttempting, setIsAttempting] = useState(false)

  const sheetRef = useRef(null)
  const fallbackTimerRef = useRef(null)
  const copyTimerRef = useRef(null)
  const visibilityListenerRef = useRef(null)
  const previousFocusRef = useRef(null)

  const isVisible = Boolean(context.isInstagram && !isDismissed)

  const handleDismiss = useCallback(() => {
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        window.sessionStorage.setItem(SESSION_STORAGE_DISMISS_KEY, '1')
      }
    } catch {
      // Storage unavailable or blocked in restricted WebViews
    }
    setIsDismissed(true)
  }, [])

  // Cleanup timers and listeners on unmount
  useEffect(() => {
    return () => {
      if (fallbackTimerRef.current) {
        clearTimeout(fallbackTimerRef.current)
        fallbackTimerRef.current = null
      }
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current)
        copyTimerRef.current = null
      }
      if (visibilityListenerRef.current && typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', visibilityListenerRef.current)
        visibilityListenerRef.current = null
      }
    }
  }, [])

  // Body scroll lock, Escape dismissal, focus trap & focus restore while open
  useEffect(() => {
    if (!isVisible || typeof document === 'undefined') return

    previousFocusRef.current = document.activeElement
    const originalOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const focusTimer = setTimeout(() => {
      if (!sheetRef.current) return
      const focusable = sheetRef.current.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )
      if (focusable.length > 0) {
        focusable[0].focus()
      } else {
        sheetRef.current.focus()
      }
    }, 30)

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        handleDismiss()
        return
      }

      if (e.key === 'Tab' && sheetRef.current) {
        const focusable = Array.from(
          sheetRef.current.querySelectorAll(
            'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        )
        if (focusable.length === 0) return

        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown)

    return () => {
      clearTimeout(focusTimer)
      document.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = originalOverflow
      if (previousFocusRef.current && typeof previousFocusRef.current.focus === 'function') {
        previousFocusRef.current.focus()
      }
    }
  }, [isVisible, handleDismiss])

  if (!isVisible) {
    return null
  }

  const currentHref = typeof window !== 'undefined' ? window.location.href : context.currentUrl
  const chromeIntentUrl = context.chromeIntentUrl || buildChromeIntentUrl(currentHref)
  const platformLabel = context.isAndroid ? 'ANDROID' : context.isIOS ? 'IOS' : 'MOBILE'

  const handleCopyLink = async () => {
    try {
      let didCopy = false
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(currentHref)
        didCopy = true
      } else {
        const textArea = document.createElement('textarea')
        textArea.value = currentHref
        textArea.style.position = 'fixed'
        textArea.style.opacity = '0'
        document.body.appendChild(textArea)
        textArea.focus()
        textArea.select()
        didCopy = document.execCommand('copy')
        document.body.removeChild(textArea)
      }

      if (!didCopy) {
        setCopyFailed(true)
        return
      }

      setCopyFailed(false)
      setCopied(true)
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
      copyTimerRef.current = setTimeout(() => {
        setCopied(false)
        copyTimerRef.current = null
      }, 2500)
    } catch {
      setCopyFailed(true)
    }
  }

  const handleOpenChromeClick = () => {
    setIsAttempting(true)
    const startTime = Date.now()

    if (fallbackTimerRef.current) clearTimeout(fallbackTimerRef.current)
    if (visibilityListenerRef.current && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', visibilityListenerRef.current)
      visibilityListenerRef.current = null
    }

    fallbackTimerRef.current = setTimeout(() => {
      if (typeof document !== 'undefined' && !document.hidden && Date.now() - startTime < 3500) {
        setShowFallback(true)
        setIsAttempting(false)
      }
      fallbackTimerRef.current = null
    }, 1800)

    const onVisibilityChange = () => {
      if (document.hidden) {
        if (fallbackTimerRef.current) {
          clearTimeout(fallbackTimerRef.current)
          fallbackTimerRef.current = null
        }
        setIsAttempting(false)
      }
    }

    visibilityListenerRef.current = onVisibilityChange
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange, { once: true })
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ig-prompt-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleDismiss()
      }}
      className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-end justify-center select-none"
    >
      <motion.div
        ref={sheetRef}
        tabIndex={-1}
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        transition={{ type: 'spring', damping: 28, stiffness: 320 }}
        drag="y"
        dragConstraints={{ top: 0 }}
        dragElastic={{ top: 0, bottom: 0.35 }}
        onDragEnd={(_, info) => {
          if (info.offset.y > 70 || info.velocity.y > 500) {
            handleDismiss()
          }
        }}
        style={{
          borderTopLeftRadius: '24px',
          borderTopRightRadius: '24px',
          backgroundImage:
            'radial-gradient(ellipse at 50% 0%, rgba(255, 193, 7, 0.14), transparent 60%)',
        }}
        className="w-full max-w-[390px] bg-[#0A0A0A]/95 backdrop-blur-xl border border-b-0 border-[#262626] px-6 pt-3 pb-[calc(1.5rem+env(safe-area-inset-bottom))] text-white relative overflow-hidden shadow-[0_-16px_48px_rgba(0,0,0,0.85)] outline-none"
      >
        {/* Drag Handle */}
        <div
          aria-hidden="true"
          style={{ borderRadius: '9999px' }}
          className="w-10 h-1 bg-white/25 mx-auto mb-4 cursor-grab active:cursor-grabbing"
        />

        {/* Header: Badge + Close */}
        <div className="flex items-start justify-between gap-3">
          <span className="inline-flex items-center px-2.5 py-1 bg-[#FFC107]/15 border border-[#FFC107]/35 text-[#FFC107] text-[10px] font-mono font-bold uppercase tracking-[0.14em]">
            INSTAGRAM BROWSER DETECTED &bull; {platformLabel}
          </span>

          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Close Instagram browser warning"
            className="min-h-[44px] min-w-[44px] -mt-2 -mr-2 flex items-center justify-center text-[#A3A3A3] hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Title (Barlow Condensed Bold 36/36) */}
        <h2
          id="ig-prompt-title"
          className="mt-2 font-headline font-bold text-[36px] leading-[36px] uppercase tracking-tight text-white"
        >
          {context.isAndroid ? 'OPEN IN GOOGLE CHROME' : 'OPEN IN SAFARI'}
        </h2>

        {/* Body (Inter 14/22) */}
        <p className="mt-3 font-body text-[14px] leading-[22px] text-[#A3A3A3]">
          Instagram&apos;s built-in browser can interrupt UPI payments (GPay, PhonePe, Paytm) and
          player registration sessions. Switch to your system browser for reliable checkout.
        </p>

        {/* Primary CTA */}
        <div className="mt-5 space-y-3">
          {context.isAndroid ? (
            <a
              href={chromeIntentUrl}
              onClick={handleOpenChromeClick}
              className="w-full min-h-[52px] px-5 bg-[#FFC107] hover:bg-[#ffca2c] active:scale-[0.99] text-[#090909] font-headline font-extrabold text-sm uppercase tracking-[0.12em] flex items-center justify-center gap-2 transition-all"
            >
              <span>{isAttempting ? 'LAUNCHING CHROME...' : 'OPEN IN GOOGLE CHROME'}</span>
              <ArrowUpRight className="w-4 h-4 shrink-0" />
            </a>
          ) : (
            <div className="bg-[#141414] border border-[#262626] p-3.5 space-y-2">
              <div className="flex items-center gap-2 text-xs font-headline font-bold uppercase tracking-wider text-[#FFC107]">
                <Compass className="w-4 h-4 shrink-0" />
                <span>How to open in Safari</span>
              </div>
              <p className="font-body text-[13px] leading-[20px] text-[#A3A3A3]">
                Tap the <strong className="text-white">three dots (•••)</strong> or share icon at
                the top-right of Instagram and choose{' '}
                <strong className="text-[#FFC107]">Open in Safari</strong>.
              </p>
            </div>
          )}

          {/* Secondary Row (44px+ targets) */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleCopyLink}
              className="min-h-[44px] px-3 bg-[#141414] hover:bg-[#1C1C1C] border border-[#262626] hover:border-[#FFC107]/50 text-white text-xs font-mono font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#10b981] shrink-0" />
                  <span className="text-[#10b981]">Link copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-[#FFC107] shrink-0" />
                  <span>Copy Link</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowFallback((prev) => !prev)}
              aria-expanded={showFallback}
              className="min-h-[44px] px-3 bg-[#141414] hover:bg-[#1C1C1C] border border-[#262626] hover:border-white/30 text-[#D4D4D8] hover:text-white text-xs font-mono font-bold uppercase tracking-wider flex items-center justify-center gap-1 transition-colors cursor-pointer"
            >
              <span>{showFallback ? 'Hide steps' : 'View fallback steps'}</span>
              {showFallback ? (
                <ChevronUp className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 shrink-0" />
              )}
            </button>
          </div>

          {/* Selectable URL fallback if clipboard is blocked */}
          {copyFailed && (
            <div className="bg-[#141414] border border-[#FFC107]/40 p-2.5 space-y-1.5">
              <span className="text-[10px] font-mono uppercase tracking-wider text-[#FFC107] block">
                Clipboard blocked — tap &amp; copy URL manually:
              </span>
              <input
                type="text"
                readOnly
                value={currentHref}
                onClick={(e) => e.target.select()}
                aria-label="Website URL to copy manually"
                className="w-full bg-[#090909] border border-[#262626] px-2.5 py-2 text-xs font-mono text-white focus:border-[#FFC107] focus:outline-none min-h-[40px]"
              />
            </div>
          )}

          {/* Expandable Fallback Instructions */}
          {showFallback && (
            <div className="bg-[#141414] border border-[#262626] border-l-2 border-l-[#FFC107] p-3.5 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-headline font-bold uppercase tracking-wider text-[#FFC107]">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Manual Browser Handoff</span>
              </div>
              <ol className="list-decimal pl-4 space-y-1 font-body text-[13px] leading-[20px] text-[#A3A3A3]">
                <li>
                  Tap the <strong className="text-white">three dots (⋮)</strong> in the top-right
                  corner of Instagram.
                </li>
                <li>
                  Select <strong className="text-[#FFC107]">Open in Chrome</strong> or{' '}
                  <strong className="text-[#FFC107]">Open in external browser</strong>.
                </li>
              </ol>
            </div>
          )}
        </div>

        {/* Quiet Dismissal */}
        <div className="mt-3 pt-2 border-t border-[#262626]/80">
          <button
            type="button"
            onClick={handleDismiss}
            className="w-full min-h-[44px] text-center text-xs font-mono uppercase tracking-wider text-[#71717A] hover:text-white transition-colors cursor-pointer"
          >
            Continue in Instagram
          </button>
        </div>
      </motion.div>
    </div>
  )
}

export default InstagramBrowserWarning
