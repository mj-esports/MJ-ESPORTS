import { useState, useEffect, useRef } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  User,
  LogOut,
  Shield,
  Settings,
  Users,
  Wallet,
  Bell,
  ChevronDown,
  Trophy,
  Key,
  AlertTriangle,
  Info,
  CheckCircle2,
  AlertCircle,
  CreditCard
} from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import { useToast } from '../../contexts/ToastContext'
import {
  fetchUserNotifications,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  subscribeToUserNotifications,
  triggerBrowserNotification,
  getBrowserNotificationPermission,
  subscribeUserToWebPush,
} from '../../services/notificationService'
import { supabase, isSupabaseConfigured } from '../../lib/supabase'
import {
  fetchUserWallet,
  subscribeToWalletBalance,
  getAuthoritativeWalletBalance,
} from '../../services/walletService'

function formatRelativeTime(dateInput) {
  if (!dateInput) return ''
  const date = new Date(dateInput)
  const now = new Date()
  const diffMs = now - date
  if (diffMs < 0 || isNaN(diffMs)) return 'Just now'
  const diffSec = Math.floor(diffMs / 1000)
  if (diffSec < 60) return 'Just now'
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `${diffMin}m ago`
  const diffHours = Math.floor(diffMin / 60)
  if (diffHours < 24) return `${diffHours}h ago`
  const diffDays = Math.floor(diffHours / 24)
  if (diffDays === 1) return 'Yesterday'
  if (diffDays < 7) return `${diffDays}d ago`
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function getNotificationIcon(type) {
  switch (type) {
    case 'room':
      return <Key className="w-3.5 h-3.5 text-[#f5c518] shrink-0" />
    case 'prize':
      return <Trophy className="w-3.5 h-3.5 text-[#f5c518] shrink-0" />
    case 'warning':
      return <AlertTriangle className="w-3.5 h-3.5 text-[#f29a38] shrink-0" />
    case 'success':
      return <CheckCircle2 className="w-3.5 h-3.5 text-[#10b981] shrink-0" />
    case 'error':
      return <AlertCircle className="w-3.5 h-3.5 text-[#FF0000] shrink-0" />
    case 'payment':
      return <CreditCard className="w-3.5 h-3.5 text-[#10b981] shrink-0" />
    case 'info':
    default:
      return <Info className="w-3.5 h-3.5 text-[#f5c518] shrink-0" />
  }
}

export default function Navbar() {
  const [logoutConfirmPath, setLogoutConfirmPath] = useState(null)
  const [isSigningOut, setIsSigningOut] = useState(false)
  const [userDropdownPath, setUserDropdownPath] = useState(null)
  const [notificationsPath, setNotificationsPath] = useState(null)
  const [notifications, setNotifications] = useState([])
  const [avatarErrorUrl, setAvatarErrorUrl] = useState(null)

  const location = useLocation()
  const navigate = useNavigate()
  const { user, profile, isAuthenticated, isAdmin, signOut } = useAuth()
  const { showSuccess, showError, showWarning } = useToast()

  const dropdownRef = useRef(null)
  const mobileDropdownRef = useRef(null)
  const notifRef = useRef(null)
  const [profileAvatar, setProfileAvatar] = useState(null)
  const [profileUsername, setProfileUsername] = useState(null)

  const showLogoutConfirm = logoutConfirmPath === location.pathname
  const userDropdownOpen = userDropdownPath === location.pathname
  const notificationsOpen = notificationsPath === location.pathname

  const setShowLogoutConfirm = (next) => {
    setLogoutConfirmPath((prev) => {
      const isOpen = prev === location.pathname
      const resolved = typeof next === 'function' ? next(isOpen) : next
      return resolved ? location.pathname : null
    })
  }
  const setUserDropdownOpen = (next) => {
    setUserDropdownPath((prev) => {
      const isOpen = prev === location.pathname
      const resolved = typeof next === 'function' ? next(isOpen) : next
      return resolved ? location.pathname : null
    })
  }
  const setNotificationsOpen = (next) => {
    setNotificationsPath((prev) => {
      const isOpen = prev === location.pathname
      const resolved = typeof next === 'function' ? next(isOpen) : next
      return resolved ? location.pathname : null
    })
  }

  // Phase 9.4: Authoritative public.wallets.balance Synchronization
  const [navWalletBalance, setNavWalletBalance] = useState(getAuthoritativeWalletBalance())
  const [isWalletLoading, setIsWalletLoading] = useState(getAuthoritativeWalletBalance() === null)

  useEffect(() => {
    if (!isAuthenticated || !user?.id) {
      return
    }

    let isMounted = true

    // 1. Subscribe to shared authoritative balance changes
    const unsubscribe = subscribeToWalletBalance((updatedBalance) => {
      if (isMounted) {
        setNavWalletBalance(updatedBalance)
        setIsWalletLoading(false)
      }
    })

    // 2. Fetch fresh authoritative balance on mount and route change
    fetchUserWallet()
      .then((res) => {
        if (isMounted && res?.success && res.wallet) {
          const bal = Number(res.wallet.balance || 0)
          setNavWalletBalance(bal)
        }
      })
      .catch((err) => {
        console.warn('[Navbar fetchUserWallet warn]:', err)
      })
      .finally(() => {
        if (isMounted) {
          setIsWalletLoading(false)
        }
      })

    return () => {
      isMounted = false
      unsubscribe()
    }
  }, [isAuthenticated, user?.id, location.pathname])

  // Fetch live profile avatar and username from profiles table
  useEffect(() => {
    if (!isAuthenticated || !user?.id || !isSupabaseConfigured) {
      return
    }

    let isMounted = true
    supabase
      .from('profiles')
      .select('avatar_url, username')
      .eq('id', user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (!isMounted) return
        if (data?.avatar_url) {
          setProfileAvatar(data.avatar_url)
        }
        if (data?.username) {
          setProfileUsername(data.username)
        }
      })
      .catch((err) => console.warn('[Navbar profile fetch warn]:', err))

    return () => {
      isMounted = false
    }
  }, [isAuthenticated, user?.id])

  // Real-time Notification Subscription & Initial Bounded Fetch
  useEffect(() => {
    if (!isAuthenticated || !user?.id) {
      return
    }

    let isMounted = true

    if (getBrowserNotificationPermission() === 'granted') {
      subscribeUserToWebPush(user.id).catch(() => {})
    }

    // 1. Initial fetch bounded to recent 30 items
    fetchUserNotifications(user.id, { limit: 30 })
      .then((data) => {
        if (isMounted) {
          setNotifications(data || [])
        }
      })
      .catch((err) => console.warn('[Navbar notifications fetch warn]:', err))

    // 2. Realtime listener for new incoming notifications
    const unsubscribe = subscribeToUserNotifications(user.id, (newNotif) => {
      if (isMounted && newNotif) {
        setNotifications((prev) => {
          if (prev.some((n) => n.id === newNotif.id)) return prev
          return [newNotif, ...prev]
        })
        triggerBrowserNotification(newNotif)
      }
    })

    return () => {
      isMounted = false
      unsubscribe()
    }
  }, [isAuthenticated, user?.id])

  // Click/tap outside listener for dropdowns
  useEffect(() => {
    function handleClickOutside(event) {
      const inDesktopDropdown = dropdownRef.current && dropdownRef.current.contains(event.target)
      const inMobileDropdown = mobileDropdownRef.current && mobileDropdownRef.current.contains(event.target)
      if (!inDesktopDropdown && !inMobileDropdown) {
        setUserDropdownPath(null)
      }
      if (notifRef.current && !notifRef.current.contains(event.target)) {
        setNotificationsPath(null)
      }
    }
    document.addEventListener('pointerdown', handleClickOutside)
    return () => document.removeEventListener('pointerdown', handleClickOutside)
  }, [])

  // Lock body scroll when logout confirmation dialog is open
  useEffect(() => {
    if (showLogoutConfirm) {
      document.body.style.overflow = 'hidden'
    } else {
      document.body.style.overflow = ''
    }
    return () => {
      document.body.style.overflow = ''
    }
  }, [showLogoutConfirm])

  // Close confirmation dialog and dropdowns on Escape key press
  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        if (!isSigningOut) {
          setLogoutConfirmPath(null)
        }
        setUserDropdownPath(null)
        setNotificationsPath(null)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isSigningOut])

  const navLinks = [
    { name: 'HOME', path: '/' },
    { name: 'TOURNAMENTS', path: '/tournaments' },
    { name: 'LEADERBOARD', path: '/leaderboard' },
  ]

  const isActive = (path) => location.pathname === path

  const handleSignOut = async (redirectTo = '/login') => {
    const destination = typeof redirectTo === 'string' ? redirectTo : '/login'
    setIsSigningOut(true)
    try {
      const res = await signOut()
      setUserDropdownOpen(false)
      setNotificationsOpen(false)
      setShowLogoutConfirm(false)
      setNotifications([])
      setProfileAvatar(null)
      setProfileUsername(null)
      setNavWalletBalance(null)
      if (res && res.serverRevoked === false) {
        showWarning('Logged out locally. Server-side session revocation could not be confirmed.', 'Offline Logout')
      } else {
        showSuccess('Logged out successfully.', 'Session Closed')
      }
      if (destination === '/') {
        navigate('/')
      } else {
        navigate(destination)
      }
    } catch (err) {
      showError(err.message || 'Logout sequence failed. Please try again.', 'Logout Error')
    } finally {
      setIsSigningOut(false)
    }
  }

  const handleNotificationClick = async (notif) => {
    if (!notif) return

    // 1. Mark as read optimistically if unread
    if (!notif.is_read) {
      setNotifications((prev) =>
        prev.map((n) => (n.id === notif.id ? { ...n, is_read: true } : n))
      )
      markNotificationAsRead(notif.id).catch((err) =>
        console.warn('[Navbar mark read error]:', err)
      )
    }

    // 2. Close dropdowns/tray
    setNotificationsOpen(false)

    // 3. Navigate if link is provided and safe
    if (notif.link && typeof notif.link === 'string') {
      const isInternal =
        notif.link.startsWith('/') ||
        (typeof window !== 'undefined' && notif.link.startsWith(window.location.origin))

      if (isInternal) {
        const targetPath = notif.link.startsWith(window.location.origin)
          ? notif.link.slice(window.location.origin.length)
          : notif.link
        navigate(targetPath)
      }
    }
  }

  const handleMarkAllRead = async () => {
    if (!user?.id) return
    const unread = notifications.filter((n) => !n.is_read)
    if (unread.length === 0) return

    // Optimistic update
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })))

    try {
      const res = await markAllNotificationsAsRead(user.id)
      if (res?.success) {
        showSuccess('All notifications marked as read.', 'Cleared')
      }
    } catch (err) {
      console.warn('[Navbar mark all read error]:', err)
    }
  }

  const effectiveWalletBalance = isAuthenticated && user?.id ? navWalletBalance : null
  const effectiveWalletLoading = isAuthenticated && user?.id ? isWalletLoading : false
  const effectiveNotifications = isAuthenticated && user?.id ? notifications : []
  const userDisplayName = user?.user_metadata?.username || profile?.username || (isAuthenticated ? profileUsername : null) || user?.email?.split('@')[0] || 'Player'
  const userAvatarUrl = profile?.avatar_url || (isAuthenticated ? profileAvatar : null) || user?.user_metadata?.avatar_url || user?.user_metadata?.avatarUrl || ''
  const avatarError = Boolean(userAvatarUrl) && avatarErrorUrl === userAvatarUrl
  const userInitial = (userDisplayName || 'M').charAt(0).toUpperCase()
  const unreadNotificationsCount = effectiveNotifications.filter((n) => !n.is_read).length

  return (
    <nav className="sticky top-0 z-50 bg-[#090909]/90 backdrop-blur-md border-b border-white/10 shadow-[0_8px_24px_rgba(0,0,0,0.65)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-[100] focus:px-4 focus:py-2 focus:bg-[#f5c518] focus:text-[#090909] focus:font-headline focus:font-bold focus:rounded-none shadow-lg text-xs"
      >
        Skip to main content
      </a>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between md:grid md:grid-cols-[1fr_auto_1fr] h-16 sm:h-20 gap-2 sm:gap-3">
          
          {/* Logo (LEFT) */}
          <Link
            to="/"
            className={`flex items-center gap-2.5 sm:gap-3 group shrink min-w-0 flex-1 ${isAuthenticated ? 'max-w-[calc(100%-72px)]' : 'max-w-[calc(100%-132px)] sm:max-w-full'} md:flex-initial md:max-w-none md:justify-self-start`}
            aria-label="MJ ESPORTS Home"
          >
            <picture className="shrink-0 flex items-center justify-center">
              <source type="image/webp" srcSet="/mj-esports-logo.webp" />
              <img
                src="/mj-esports-logo.png"
                alt="MJ ESPORTS"
                style={{ borderRadius: '50%' }}
                className="w-9 h-9 sm:w-11 sm:h-11 rounded-full object-cover mix-blend-screen shrink-0 group-hover:scale-105 transition-transform duration-200"
              />
            </picture>
            <div className="min-w-0 flex flex-col justify-center leading-none">
              <span className="font-headline text-base sm:text-xl font-extrabold tracking-[1.5px] text-white truncate block uppercase leading-none">
                MJ <span className="text-[#f5c518]">ESPORTS</span>
              </span>
              <span className="text-[9.5px] xs:text-[10px] sm:text-[10px] font-bold tracking-[1.8px] sm:tracking-[3px] text-[#f5c518] font-sans truncate block uppercase leading-tight mt-1">
                FREE FIRE INDIA ARENA
              </span>
            </div>
          </Link>

          {/* Navigation Links (CENTER) */}
          <div className="hidden md:flex items-center justify-center justify-self-center gap-7 lg:gap-10">
            {navLinks.map((link) => (
              <Link
                key={`nav-desktop-${link.name}`}
                to={link.path}
                className={`py-2 text-sm font-headline font-bold uppercase tracking-[0.14em] transition-colors duration-200 relative ${
                  isActive(link.path)
                    ? 'text-white after:absolute after:bottom-0 after:left-1/2 after:-translate-x-1/2 after:w-5 after:h-[2px] after:bg-[#f5c518]'
                    : 'text-[#A3A3A3] hover:text-white'
                }`}
              >
                {link.name}
              </Link>
            ))}
          </div>

          {/* Action Bar (RIGHT) */}
          <div className="hidden md:flex items-center justify-end justify-self-end gap-4">
            {isAuthenticated ? (
              <div className="flex items-center gap-3">
                
                {/* Compact Wallet Card */}
                <Link
                  to="/wallet"
                  className={`flex items-center px-3.5 py-1.5 gap-2 rounded-none border text-xs font-mono font-bold transition-all duration-200 shadow-sm ${
                    isActive('/wallet')
                      ? 'bg-[#10b981]/10 border-[#10b981]/40 text-[#10b981]'
                      : 'bg-[#141414] border-[#27272A] text-[#f29a38] hover:border-[#f29a38]'
                  }`}
                  title="Esports Authoritative Wallet Balance"
                >
                  <Wallet className={`w-3.5 h-3.5 ${isActive('/wallet') ? 'text-[#10b981]' : 'text-[#f29a38]'}`} />
                  {effectiveWalletLoading || effectiveWalletBalance === null ? (
                    <span className="inline-block w-8 h-3.5 bg-[#27272A] animate-pulse rounded-none my-0.5"></span>
                  ) : (
                    <span>₹{Math.floor(effectiveWalletBalance)}</span>
                  )}
                </Link>

                {/* Real-time Notification Bell */}
                <div className="relative" ref={notifRef}>
                  <button
                    onClick={() => setNotificationsOpen(!notificationsOpen)}
                    className={`p-2 rounded-none border text-xs transition-all duration-200 shadow-sm cursor-pointer ${
                      notificationsOpen
                        ? 'bg-[#f5c518]/15 border-[#f5c518] text-[#f5c518]'
                        : 'bg-[#141414] border-[#27272A] text-[#A3A3A3] hover:text-[#f5c518] hover:border-[#f5c518]/50'
                    }`}
                    title="Alert Feed"
                    aria-label="Alert Feed"
                  >
                    <Bell className="w-4 h-4" />
                    {unreadNotificationsCount > 0 && (
                      <span className="absolute -top-1 -right-1 min-w-[15px] h-3.5 rounded-none bg-[#FF0000] text-[8.5px] font-black text-white flex items-center justify-center px-1 animate-pulse border border-[#090909]">
                        {unreadNotificationsCount}
                      </span>
                    )}
                  </button>

                  {/* Notification Dropdown Feed */}
                  {notificationsOpen && (
                    <div className="absolute right-0 mt-2.5 w-80 rounded-none bg-[#141414] border border-[#27272A] shadow-2xl p-4 space-y-3 z-50 text-xs font-mono backdrop-blur-md animate-in fade-in slide-in-from-top-2 duration-200">
                      <div className="flex items-center justify-between border-b border-[#27272A] pb-2">
                        <span className="font-bold text-white uppercase tracking-wider flex items-center gap-1.5">
                          <Bell className="w-3.5 h-3.5 text-[#f5c518]" /> Alerts ({unreadNotificationsCount})
                        </span>
                        {unreadNotificationsCount > 0 && (
                          <button
                            onClick={handleMarkAllRead}
                            className="text-[9px] text-[#f5c518] hover:underline uppercase font-bold cursor-pointer"
                          >
                            Mark Read
                          </button>
                        )}
                      </div>
                      
                      <div className="max-h-72 overflow-y-auto space-y-2 pr-1 scrollbar-thin">
                        {effectiveNotifications.length === 0 ? (
                          <div className="py-8 text-center text-[#A3A3A3] font-sans">
                            No notifications on log.
                          </div>
                        ) : (
                          effectiveNotifications.slice(0, 8).map((n) => (
                            <button
                              key={`notif-card-${n.id}`}
                              type="button"
                              onClick={() => handleNotificationClick(n)}
                              className={`w-full text-left p-2.5 rounded-none border text-[11px] leading-relaxed transition-all cursor-pointer ${
                                n.is_read
                                  ? 'bg-[#181818]/70 border-[#27272A]/70 text-[#A3A3A3] hover:bg-[#181818]'
                                  : 'bg-[#f5c518]/5 border-[#f5c518]/30 text-white hover:bg-[#f5c518]/10'
                              }`}
                            >
                              <div className="flex items-start gap-2">
                                <div className="mt-0.5">
                                  {getNotificationIcon(n.type)}
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="flex justify-between items-start font-bold gap-2">
                                    <span className="truncate">{n.title}</span>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <span className="text-[9px] text-[#A3A3A3] font-normal">
                                        {formatRelativeTime(n.created_at)}
                                      </span>
                                      {!n.is_read && (
                                        <span className="w-1.5 h-1.5 rounded-none bg-[#f5c518] shrink-0"></span>
                                      )}
                                    </div>
                                  </div>
                                  <p className="text-[10px] text-[#A3A3A3] mt-0.5 font-sans line-clamp-2">{n.message}</p>
                                </div>
                              </div>
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Player Unified Dropdown */}
                <div className="relative" ref={dropdownRef}>
                  <button
                    onClick={() => setUserDropdownOpen(!userDropdownOpen)}
                    className={`flex items-center gap-2 px-3 py-1.5 rounded-none border transition-all duration-200 shadow-sm cursor-pointer ${
                      userDropdownOpen
                        ? 'bg-[#f5c518]/10 border-[#f5c518]/60'
                        : 'bg-[#141414] border-[#27272A] hover:border-[#f5c518]/50'
                    }`}
                  >
                    <div className="w-5.5 h-5.5 rounded-none bg-[#f5c518]/15 border border-[#f5c518]/40 overflow-hidden flex items-center justify-center shrink-0">
                      {userAvatarUrl && !avatarError ? (
                        <img
                          src={userAvatarUrl}
                          alt={`${userDisplayName} profile photo`}
                          className="w-full h-full object-cover rounded-none"
                          onError={() => setAvatarErrorUrl(userAvatarUrl)}
                        />
                      ) : (
                        <span className="text-[11px] font-headline font-bold text-[#f5c518] uppercase leading-none select-none" aria-hidden="true">
                          {userInitial}
                        </span>
                      )}
                    </div>
                    <span className="text-xs font-bold text-[#FFFFFF] uppercase font-label-bold">{userDisplayName}</span>
                    <ChevronDown className={`w-3.5 h-3.5 text-[#A3A3A3] transition-transform duration-200 ${userDropdownOpen ? 'rotate-180' : ''}`} />
                  </button>

                  {/* Dropdown Menu overlay */}
                  {userDropdownOpen && (
                    <div className="absolute right-0 mt-2.5 w-52 rounded-none bg-[#141414] border border-[#27272A] shadow-2xl p-2 z-50 text-xs font-label-bold backdrop-blur-md animate-in fade-in slide-in-from-top-2 duration-200">
                      <Link
                        to="/profile"
                        onClick={() => setUserDropdownOpen(false)}
                        className="flex items-center gap-2.5 px-3 py-2 rounded-none text-[#A3A3A3] hover:text-[#f5c518] hover:bg-[#181818] transition-colors uppercase tracking-wider"
                      >
                        <User className="w-4 h-4 text-[#f5c518]" />
                        <span>My Profile</span>
                      </Link>

                      <Link
                        to="/profile/team"
                        onClick={() => setUserDropdownOpen(false)}
                        className="flex items-center gap-2.5 px-3 py-2 rounded-none text-[#A3A3A3] hover:text-[#f5c518] hover:bg-[#181818] transition-colors uppercase tracking-wider"
                      >
                        <Users className="w-4 h-4 text-[#f5c518]" />
                        <span>My Team</span>
                      </Link>

                      <Link
                        to="/profile/history"
                        onClick={() => setUserDropdownOpen(false)}
                        className="flex items-center gap-2.5 px-3 py-2 rounded-none text-[#A3A3A3] hover:text-[#f5c518] hover:bg-[#181818] transition-colors uppercase tracking-wider"
                      >
                        <Trophy className="w-4 h-4 text-[#f5c518]" />
                        <span>My Matches</span>
                      </Link>

                      <Link
                        to="/wallet"
                        onClick={() => setUserDropdownOpen(false)}
                        className="flex items-center gap-2.5 px-3 py-2 rounded-none text-[#A3A3A3] hover:text-[#10b981] hover:bg-[#181818] transition-colors uppercase tracking-wider"
                      >
                        <Wallet className="w-4 h-4 text-[#10b981]" />
                        <span>Wallet Ledger</span>
                      </Link>

                      <Link
                        to="/settings"
                        onClick={() => setUserDropdownOpen(false)}
                        className="flex items-center gap-2.5 px-3 py-2 rounded-none text-[#A3A3A3] hover:text-white hover:bg-[#181818] transition-colors uppercase tracking-wider"
                      >
                        <Settings className="w-4 h-4 text-[#A3A3A3]" />
                        <span>Settings</span>
                      </Link>

                      {/* Strict Admin-Only Guard */}
                      {isAdmin && (
                        <Link
                          to="/admin"
                          onClick={() => setUserDropdownOpen(false)}
                          className="flex items-center gap-2.5 px-3 py-2 rounded-none text-[#f29a38] hover:text-[#f5c518] hover:bg-[#f29a38]/10 border border-[#f29a38]/25 my-1 transition-colors uppercase tracking-wider"
                        >
                          <Shield className="w-4 h-4 text-[#f29a38]" />
                          <span>Admin Console</span>
                        </Link>
                      )}

                      <div className="border-t border-[#27272A] my-1"></div>

                      <button
                        type="button"
                        onClick={() => handleSignOut('/')}
                        disabled={isSigningOut}
                        className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-none text-[#A3A3A3] hover:text-white hover:bg-[#181818] transition-colors uppercase tracking-wider font-bold text-xs cursor-pointer group disabled:opacity-50 disabled:cursor-not-allowed"
                        aria-label="Log Out of MJ ESPORTS"
                      >
                        <LogOut className="w-4 h-4 text-[#f29a38] group-hover:text-[#f5c518] transition-colors shrink-0" />
                        <span>{isSigningOut ? 'Logging Out...' : 'Log Out'}</span>
                      </button>
                    </div>
                  )}
                </div>

              </div>
            ) : (
              <div className="flex items-center justify-end gap-5">
                <Link
                  to="/login"
                  className={`text-xs font-headline font-bold uppercase tracking-[0.14em] transition-colors px-2 py-2 ${
                    isActive('/login') ? 'text-[#f5c518]' : 'text-[#D4D4D8] hover:text-[#f5c518]'
                  }`}
                >
                  Login
                </Link>
                <Link
                  to="/register"
                  className="px-5 py-2.5 text-xs font-headline font-bold uppercase tracking-[0.14em] bg-[#f5c518] hover:bg-[#f29a38] text-[#090909] rounded-none transition-all active:scale-95"
                >
                  Register
                </Link>
              </div>
            )}
          </div>

          {/* Mobile Unauthenticated Login / Register CTAs (RIGHT - Mobile Only) */}
          {!isAuthenticated && (
            <div className="flex md:hidden items-center gap-1.5 shrink-0 ml-2">
              <Link
                to="/login"
                className="px-2 py-2 text-[11px] font-headline font-bold uppercase tracking-wider text-[#D4D4D8] hover:text-[#f5c518] transition-colors min-h-[40px] flex items-center"
              >
                Login
              </Link>
              <Link
                to="/register"
                className="px-3 py-2 text-[11px] font-headline font-bold uppercase tracking-wider bg-[#f5c518] hover:bg-[#f29a38] text-[#090909] rounded-none transition-all active:scale-95 min-h-[40px] flex items-center"
              >
                Register
              </Link>
            </div>
          )}

          {/* Mobile Profile Dropdown (RIGHT - Mobile Only, Authenticated Only) */}
          {isAuthenticated && (
            <div className="relative flex md:hidden items-center shrink-0 ml-2" ref={mobileDropdownRef}>
              <button
                type="button"
                onClick={() => setUserDropdownOpen(!userDropdownOpen)}
                className={`flex items-center gap-1.5 px-2 py-1.5 rounded-none border transition-all duration-200 shadow-sm cursor-pointer min-h-[44px] ${
                  userDropdownOpen
                    ? 'bg-[#f5c518]/10 border-[#f5c518]/60'
                    : 'bg-[#141414] border-[#27272A] hover:border-[#f5c518]/50'
                }`}
                aria-label="Open player menu"
                aria-expanded={userDropdownOpen}
                id="mobile-header-profile-btn"
              >
                <div className="w-6 h-6 rounded-none bg-[#f5c518]/15 border border-[#f5c518]/40 overflow-hidden flex items-center justify-center shrink-0">
                  {userAvatarUrl && !avatarError ? (
                    <img
                      src={userAvatarUrl}
                      alt={`${userDisplayName} profile photo`}
                      className="w-full h-full object-cover rounded-none"
                      onError={() => setAvatarErrorUrl(userAvatarUrl)}
                    />
                  ) : (
                    <span className="text-[11px] font-headline font-bold text-[#f5c518] uppercase leading-none select-none" aria-hidden="true">
                      {userInitial}
                    </span>
                  )}
                </div>
                <ChevronDown className={`w-3.5 h-3.5 text-[#A3A3A3] transition-transform duration-200 ${userDropdownOpen ? 'rotate-180 text-[#f5c518]' : ''}`} />
              </button>

              {userDropdownOpen && (
                <div className="absolute right-0 top-full mt-2 w-56 max-w-[calc(100vw-2rem)] rounded-none bg-[#141414] border border-[#27272A] shadow-2xl p-2 z-50 text-xs font-label-bold backdrop-blur-md animate-in fade-in slide-in-from-top-2 duration-200">
                  <div className="px-3 py-2 border-b border-[#27272A] mb-1">
                    <span className="text-[10px] font-mono text-[#A3A3A3] uppercase tracking-wider block">
                      Signed in as
                    </span>
                    <span className="text-xs font-headline font-bold text-white uppercase truncate block">
                      {userDisplayName}
                    </span>
                  </div>

                  <Link
                    to="/profile"
                    onClick={() => setUserDropdownOpen(false)}
                    className="flex items-center gap-2.5 px-3 min-h-[44px] rounded-none text-[#A3A3A3] hover:text-[#f5c518] hover:bg-[#181818] transition-colors uppercase tracking-wider"
                  >
                    <User className="w-4 h-4 text-[#f5c518] shrink-0" />
                    <span>My Profile</span>
                  </Link>

                  <Link
                    to="/profile/team"
                    onClick={() => setUserDropdownOpen(false)}
                    className="flex items-center gap-2.5 px-3 min-h-[44px] rounded-none text-[#A3A3A3] hover:text-[#f5c518] hover:bg-[#181818] transition-colors uppercase tracking-wider"
                  >
                    <Users className="w-4 h-4 text-[#f5c518] shrink-0" />
                    <span>My Team</span>
                  </Link>

                  <Link
                    to="/profile/history"
                    onClick={() => setUserDropdownOpen(false)}
                    className="flex items-center gap-2.5 px-3 min-h-[44px] rounded-none text-[#A3A3A3] hover:text-[#f5c518] hover:bg-[#181818] transition-colors uppercase tracking-wider"
                  >
                    <Trophy className="w-4 h-4 text-[#f5c518] shrink-0" />
                    <span>My Matches</span>
                  </Link>

                  <Link
                    to="/wallet"
                    onClick={() => setUserDropdownOpen(false)}
                    className="flex items-center gap-2.5 px-3 min-h-[44px] rounded-none text-[#A3A3A3] hover:text-[#10b981] hover:bg-[#181818] transition-colors uppercase tracking-wider"
                  >
                    <Wallet className="w-4 h-4 text-[#10b981] shrink-0" />
                    <span>Wallet Ledger</span>
                  </Link>

                  <Link
                    to="/settings"
                    onClick={() => setUserDropdownOpen(false)}
                    className="flex items-center gap-2.5 px-3 min-h-[44px] rounded-none text-[#A3A3A3] hover:text-white hover:bg-[#181818] transition-colors uppercase tracking-wider"
                  >
                    <Settings className="w-4 h-4 text-[#A3A3A3] shrink-0" />
                    <span>Settings</span>
                  </Link>

                  {/* Strict Admin-Only Guard */}
                  {isAdmin && (
                    <Link
                      to="/admin"
                      onClick={() => setUserDropdownOpen(false)}
                      className="flex items-center gap-2.5 px-3 min-h-[44px] rounded-none text-[#f29a38] hover:text-[#f5c518] hover:bg-[#f29a38]/10 border border-[#f29a38]/25 my-1 transition-colors uppercase tracking-wider"
                    >
                      <Shield className="w-4 h-4 text-[#f29a38] shrink-0" />
                      <span>Admin Console</span>
                    </Link>
                  )}

                  <div className="border-t border-[#27272A] my-1"></div>

                  <button
                    type="button"
                    onClick={() => {
                      setUserDropdownOpen(false)
                      setShowLogoutConfirm(true)
                    }}
                    disabled={isSigningOut}
                    className="w-full flex items-center gap-2.5 px-3 min-h-[44px] rounded-none text-[#A3A3A3] hover:text-white hover:bg-[#181818] transition-colors uppercase tracking-wider font-bold text-xs cursor-pointer group disabled:opacity-50 disabled:cursor-not-allowed"
                    aria-label="Log Out of MJ ESPORTS"
                  >
                    <LogOut className="w-4 h-4 text-[#f29a38] group-hover:text-[#f5c518] transition-colors shrink-0" />
                    <span>{isSigningOut ? 'Logging Out...' : 'Log Out'}</span>
                  </button>
                </div>
              )}
            </div>
          )}

        </div>
      </div>

      {/* Logout Confirmation Dialog (Mobile & Modal) */}
      {showLogoutConfirm && (
        <div
          className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200"
          onClick={() => {
            if (!isSigningOut) setShowLogoutConfirm(false)
          }}
          aria-hidden="true"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="logout-dialog-title"
            aria-describedby="logout-dialog-desc"
            className="bg-[#141414] border border-[#27272A] shadow-2xl rounded-none w-full max-w-sm p-5 space-y-4 animate-in zoom-in-95 duration-200 select-none"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Dialog Header */}
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-none bg-[#f5c518]/10 border border-[#f5c518]/30 flex items-center justify-center shrink-0">
                <LogOut className="w-5 h-5 text-[#f5c518]" />
              </div>
              <div>
                <h3 id="logout-dialog-title" className="text-sm font-headline font-bold text-white uppercase tracking-wider">
                  Confirm Logout
                </h3>
                <span className="text-[10px] text-[#A3A3A3] font-mono uppercase block">
                  Session Termination
                </span>
              </div>
            </div>

            {/* Dialog Body */}
            <p id="logout-dialog-desc" className="text-xs text-[#A3A3A3] font-sans leading-relaxed">
              Are you sure you want to log out?
            </p>

            {/* Dialog Action Buttons */}
            <div className="flex items-center gap-2.5 pt-2 border-t border-[#27272A]">
              <button
                type="button"
                onClick={() => setShowLogoutConfirm(false)}
                disabled={isSigningOut}
                className="flex-1 py-2.5 px-4 bg-[#181818] hover:bg-[#27272A] text-[#A3A3A3] hover:text-white border border-[#27272A] rounded-none text-xs font-headline font-bold uppercase tracking-wider transition-colors cursor-pointer min-h-[44px] flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={() => handleSignOut('/login')}
                disabled={isSigningOut}
                className="flex-1 py-2.5 px-4 bg-[#f5c518] hover:bg-[#f29a38] text-[#090909] border border-[#f5c518] rounded-none text-xs font-headline font-bold uppercase tracking-wider transition-all cursor-pointer min-h-[44px] flex items-center justify-center gap-2 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed group font-black"
              >
                <LogOut className="w-4 h-4 text-[#090909] shrink-0" />
                <span>{isSigningOut ? 'Logging Out...' : 'Log Out'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </nav>
  )
}
