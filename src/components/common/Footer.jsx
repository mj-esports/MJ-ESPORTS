import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { Headphones, ShieldCheck } from 'lucide-react'
import { useToast } from '../../contexts/ToastContext'
import {
  getInstagramUrl,
  getWhatsAppUrl,
  useSupportEmail,
  ADMIN_SETTINGS_UPDATED_EVENT,
} from '../../utils/socialLinks'

function useSafeToast() {
  try {
    return useToast()
  } catch {
    return null
  }
}

/**
 * MJ ESPORTS — Official Free Fire India Esports Platform Footer
 *
 * 2026 Figma obsidian/gold 3-column layout preserving strict 0px sharp-edge geometry,
 * mobile BottomNavigation safe-area clearance, rulebook/legal routes, and social links.
 */
export default function Footer() {
  const toast = useSafeToast()
  const supportEmail = useSupportEmail()
  const [instagramUrl, setInstagramUrl] = useState(() => getInstagramUrl())
  const [whatsappUrl, setWhatsappUrl] = useState(() => getWhatsAppUrl())

  useEffect(() => {
    const refreshLinks = () => {
      setInstagramUrl(getInstagramUrl())
      setWhatsappUrl(getWhatsAppUrl())
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('storage', refreshLinks)
      window.addEventListener('focus', refreshLinks)
      window.addEventListener(ADMIN_SETTINGS_UPDATED_EVENT, refreshLinks)
      return () => {
        window.removeEventListener('storage', refreshLinks)
        window.removeEventListener('focus', refreshLinks)
        window.removeEventListener(ADMIN_SETTINGS_UPDATED_EVENT, refreshLinks)
      }
    }
  }, [])

  return (
    <footer
      className="bg-[#090909] border-t border-white/10 pt-8 sm:pt-10 pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-6 text-[#A3A3A3] relative select-none"
      aria-label="Platform Footer and Support"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">

        {/* 3-COLUMN FIGMA FOOTER MAIN GRID */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-8 md:gap-10 pb-7 sm:pb-8">

          {/* Column 1: Brand Block */}
          <div className="md:col-span-5 flex flex-col items-start">
            <Link to="/" className="inline-flex items-center gap-3 group" aria-label="MJ ESPORTS Home">
              <picture className="shrink-0 flex items-center justify-center">
                <source type="image/webp" srcSet="/mj-esports-logo.webp" />
                <img
                  src="/mj-esports-logo.png"
                  alt="MJ ESPORTS"
                  style={{ borderRadius: '50%' }}
                  className="w-10 h-10 rounded-full object-cover mix-blend-screen shrink-0 group-hover:scale-105 transition-transform duration-200"
                />
              </picture>
              <div className="flex flex-col leading-none">
                <span className="font-headline text-xl font-extrabold tracking-[1.5px] text-white uppercase leading-none">
                  MJ <span className="text-[#f5c518]">ESPORTS</span>
                </span>
                <span className="text-[10px] font-bold tracking-[2.4px] text-[#f5c518] font-sans uppercase leading-tight mt-1">
                  FREE FIRE INDIA ARENA
                </span>
              </div>
            </Link>

            <p className="mt-4 text-xs text-[#8C8C96] max-w-sm leading-relaxed font-sans">
              Built for Free Fire India competitors. Verified lobbies, live leaderboard telemetry, and transparent prize payouts.
            </p>

            <p className="mt-4 text-[10px] font-headline font-bold uppercase tracking-[0.22em] text-[#D4D4D8]">
              COMPETE <span className="text-[#f5c518] px-1.5">&bull;</span> PLAY <span className="text-[#f5c518] px-1.5">&bull;</span> WIN
            </p>
          </div>

          {/* Column 2: Platform Navigation */}
          <nav aria-label="Footer Platform Links" className="md:col-span-3 flex flex-col items-start gap-2.5">
            <h3 className="text-[11px] font-headline font-bold uppercase tracking-[0.18em] text-[#E5E5E5] mb-1">
              PLATFORM
            </h3>
            <Link to="/" className="text-xs font-sans text-[#A3A3A3] hover:text-[#f5c518] transition-colors py-0.5">
              Home
            </Link>
            <Link to="/tournaments" className="text-xs font-sans text-[#A3A3A3] hover:text-[#f5c518] transition-colors py-0.5">
              Tournaments
            </Link>
            <Link to="/leaderboard" className="text-xs font-sans text-[#A3A3A3] hover:text-[#f5c518] transition-colors py-0.5">
              Leaderboard
            </Link>
            <Link to="/profile" className="text-xs font-sans text-[#A3A3A3] hover:text-[#f5c518] transition-colors py-0.5">
              Player Hub
            </Link>
            <Link to="/wallet" className="text-xs font-sans text-[#A3A3A3] hover:text-[#f5c518] transition-colors py-0.5">
              Wallet
            </Link>
          </nav>

          {/* Column 3: Support, Rules & Community */}
          <div className="md:col-span-4 flex flex-col items-start gap-2.5">
            <h3 className="text-[11px] font-headline font-bold uppercase tracking-[0.18em] text-[#E5E5E5] mb-1">
              SUPPORT &amp; LEGAL
            </h3>

            <nav aria-label="Footer Support Links" className="flex flex-col items-start gap-2.5">
              <Link to="/about" className="text-xs font-sans text-[#A3A3A3] hover:text-[#f5c518] transition-colors py-0.5">
                Rulebook &amp; Info
              </Link>
              <a
                href={`mailto:${supportEmail}?subject=MJ%20ESPORTS%20Support%20Request`}
                aria-label="Contact MJ ESPORTS Support via Email"
                className="text-xs font-sans text-[#A3A3A3] hover:text-[#f5c518] transition-colors inline-flex items-center gap-2 py-0.5 cursor-pointer group/support"
              >
                <Headphones className="w-4 h-4 text-[#f5c518] group-hover/support:scale-105 transition-transform" />
                <span>Support ({supportEmail})</span>
              </a>
            </nav>

            {/* Esports Tactical Social Tiles */}
            <div className="flex items-center gap-3 pt-2">
              {/* Instagram */}
              <a
                href={instagramUrl || '#'}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={
                  instagramUrl
                    ? 'MJ ESPORTS Official Instagram Profile'
                    : 'MJ ESPORTS Instagram (Configuration Required)'
                }
                title={
                  instagramUrl
                    ? 'Open MJ ESPORTS Official Instagram'
                    : 'Instagram profile URL is not configured. Set VITE_INSTAGRAM_URL or configure in Admin Settings.'
                }
                onClick={(e) => {
                  if (!instagramUrl) {
                    e.preventDefault()
                    if (toast?.showInfo) {
                      toast.showInfo(
                        'Official Instagram profile is not configured yet. Set VITE_INSTAGRAM_URL or configure in Admin Settings.',
                        'Instagram Setup'
                      )
                    }
                  }
                }}
                className="w-11 h-11 rounded-none bg-[#141414] border border-[#27272A] hover:border-[#f5c518] focus:outline-none focus:ring-2 focus:ring-[#f5c518] transition-all flex items-center justify-center group active:scale-95"
              >
                <svg
                  className="w-5 h-5 transition-transform group-hover:scale-105"
                  viewBox="0 0 24 24"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <defs>
                    <linearGradient id="ig-gradient-compact" x1="2" y1="22" x2="22" y2="2" gradientUnits="userSpaceOnUse">
                      <stop offset="0%" stopColor="#fdf497" />
                      <stop offset="25%" stopColor="#f58529" />
                      <stop offset="50%" stopColor="#dd2a7b" />
                      <stop offset="75%" stopColor="#8134af" />
                      <stop offset="100%" stopColor="#515bd4" />
                    </linearGradient>
                  </defs>
                  <rect x="2" y="2" width="20" height="20" rx="5.5" stroke="url(#ig-gradient-compact)" strokeWidth="2" fill="none" />
                  <circle cx="12" cy="12" r="4.2" stroke="url(#ig-gradient-compact)" strokeWidth="2" fill="none" />
                  <circle cx="17.2" cy="6.8" r="1.2" fill="url(#ig-gradient-compact)" />
                </svg>
              </a>

              {/* WhatsApp */}
              <a
                href={whatsappUrl || '#'}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={
                  whatsappUrl
                    ? 'MJ ESPORTS Official WhatsApp Community'
                    : 'MJ ESPORTS WhatsApp Community (Configuration Required)'
                }
                title={
                  whatsappUrl
                    ? 'Open MJ ESPORTS Official WhatsApp Community'
                    : 'WhatsApp link is not configured. Set VITE_WHATSAPP_URL / VITE_WHATSAPP_NUMBER or configure in Admin Settings.'
                }
                onClick={(e) => {
                  if (!whatsappUrl) {
                    e.preventDefault()
                    if (toast?.showInfo) {
                      toast.showInfo(
                        'Official WhatsApp link is not configured yet. Set VITE_WHATSAPP_URL or configure in Admin Settings.',
                        'WhatsApp Setup'
                      )
                    }
                  }
                }}
                className="w-11 h-11 rounded-none bg-[#141414] border border-[#27272A] hover:border-[#25D366] focus:outline-none focus:ring-2 focus:ring-[#25D366] transition-all flex items-center justify-center group active:scale-95"
              >
                <svg
                  className="w-5 h-5 transition-transform group-hover:scale-105"
                  viewBox="0 0 24 24"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <path
                    fillRule="evenodd"
                    clipRule="evenodd"
                    d="M18.403 5.638A8.919 8.919 0 0 0 12.053 3c-4.948 0-8.976 4.027-8.978 8.977 0 1.582.413 3.126 1.198 4.488L3 21.162l4.827-1.266a8.956 8.956 0 0 0 4.222 1.06h.004c4.947 0 8.975-4.027 8.977-8.977a8.927 8.927 0 0 0-2.627-6.341zM12.057 19.444h-.003a7.447 7.447 0 0 1-3.795-1.041l-.272-.162-2.824.74.754-2.752-.177-.282a7.443 7.443 0 0 1-1.144-3.971c.002-4.114 3.35-7.462 7.467-7.462a7.433 7.433 0 0 1 5.28 2.188 7.437 7.437 0 0 1 2.186 5.284c-.002 4.114-3.35 7.463-7.467 7.463zm4.095-5.594c-.225-.113-1.327-.655-1.533-.73-.205-.075-.354-.112-.504.113-.149.224-.579.73-.71.879-.13.15-.261.168-.486.056-.225-.113-.948-.349-1.806-1.113-.667-.595-1.118-1.33-1.248-1.554-.13-.225-.014-.346.099-.458.101-.1.224-.262.336-.393.112-.131.15-.224.224-.374.075-.15.038-.28-.019-.393-.056-.112-.505-1.217-.692-1.666-.182-.438-.367-.379-.504-.386l-.43-.008c-.149 0-.392.056-.598.28-.205.225-.784.767-.784 1.872s.803 2.171.915 2.32c.112.15 1.58 2.412 3.828 3.382.535.231.952.369 1.277.473.537.171 1.025.147 1.411.089.431-.065 1.327-.543 1.514-1.067.187-.524.187-.973.131-1.067-.056-.094-.206-.15-.431-.262z"
                    fill="#25D366"
                  />
                </svg>
              </a>
            </div>
          </div>

        </div>

        {/* BOTTOM DIVIDER & COPYRIGHT BAR */}
        <div className="pt-4 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-2.5 sm:gap-4 text-xs text-[#71717A]">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-3.5 h-3.5 text-[#10b981] shrink-0" />
            <p className="font-mono text-[11px] sm:text-xs text-center sm:text-left uppercase tracking-wider">
              &copy; {new Date().getFullYear()} MJ ESPORTS. FREE FIRE INDIA TOURNAMENT ARENA.
            </p>
          </div>
          <div className="flex items-center justify-center gap-4 text-xs font-medium font-headline uppercase tracking-wider">
            <Link to="/privacy" className="text-[#A3A3A3] hover:text-[#f5c518] transition-colors whitespace-nowrap">
              Privacy Policy
            </Link>
            <span className="text-[#3f3f46]">&bull;</span>
            <Link to="/terms" className="text-[#A3A3A3] hover:text-[#f5c518] transition-colors whitespace-nowrap">
              Terms of Service
            </Link>
          </div>
        </div>

      </div>
    </footer>
  )
}
