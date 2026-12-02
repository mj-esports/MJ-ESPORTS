import { useState, useEffect } from 'react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import { Mail, Lock, LogIn, KeyRound, ArrowRight, Zap, Shield, Trophy } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import FormInput from '../components/common/FormInput'
import AuthAlert from '../components/common/AuthAlert'
import LoadingButton from '../components/common/LoadingButton'
import { supabase, isSupabaseConfigured } from '../lib/supabase.js'
import { isValidEmail, sanitizeString } from '../utils/validationUtils'
import TurnstileWidget from '../components/common/TurnstileWidget'
import { isTurnstileEnabled, verifyTurnstileToken } from '../services/turnstileService'

export default function LoginPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { signIn, signInWithGoogle, requestPasswordReset } = useAuth()
  const { showSuccess, showError } = useToast()

  const from = location.state?.from?.pathname || '/'

  const [formData, setFormData] = useState({
    email: '',
    password: '',
  })
  const [errors, setErrors] = useState({})
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isGoogleSubmitting, setIsGoogleSubmitting] = useState(false)
  const [alert, setAlert] = useState(null)
  const [turnstileToken, setTurnstileToken] = useState(null)
  const [turnstileKey, setTurnstileKey] = useState(0)

  // Dynamic statistics from Supabase
  const [stats, setStats] = useState({
    activePlayers: 0,
    totalPrizePool: '₹0',
    hasRealData: false,
  })
  const [loadingStats, setLoadingStats] = useState(true)

  // Forgot Password Modal State
  const [showForgotModal, setShowForgotModal] = useState(false)
  const [forgotEmail, setForgotEmail] = useState('')
  const [forgotEmailError, setForgotEmailError] = useState(null)
  const [forgotSubmitting, setForgotSubmitting] = useState(false)
  const [forgotSent, setForgotSent] = useState(false)

  // Fetch live stats from Supabase
  useEffect(() => {
    async function fetchLiveStats() {
      setLoadingStats(true)
      try {
        if (isSupabaseConfigured) {
          // 1. Fetch exact user count from user_roles
          const { count: usersCount } = await supabase
            .from('user_roles')
            .select('*', { count: 'exact', head: true })

          // 2. Fetch tournaments to sum up prize pool
          const { data: tournamentsData } = await supabase
            .from('tournaments')
            .select('prize_pool')

          let prizeSum = 0
          if (tournamentsData && tournamentsData.length > 0) {
            tournamentsData.forEach((t) => {
              const str = t.prize_pool || '0'
              const num = parseInt(str.replace(/[^0-9]/g, ''), 10)
              if (!isNaN(num)) prizeSum += num
            })
          }

          const hasValidStats = (usersCount && usersCount > 0) || prizeSum > 100

          setStats({
            activePlayers: usersCount ?? 0,
            totalPrizePool: prizeSum > 0 ? `₹${prizeSum.toLocaleString()}` : '₹0',
            hasRealData: Boolean(hasValidStats),
          })
        } else {
          setStats({
            activePlayers: 0,
            totalPrizePool: '₹0',
            hasRealData: false,
          })
        }
      } catch (err) {
        console.warn('[Fetch Auth Stats Warning]:', err)
        setStats({
          activePlayers: 0,
          totalPrizePool: '₹0',
          hasRealData: false,
        })
      } finally {
        setLoadingStats(false)
      }
    }

    fetchLiveStats()
  }, [])

  const handleChange = (e) => {
    const { name, value } = e.target
    setFormData((prev) => ({ ...prev, [name]: value }))
    if (errors[name]) {
      setErrors((prev) => ({ ...prev, [name]: null }))
    }
  }

  const validate = () => {
    const newErrors = {}
    const cleanEmail = (formData.email || '').trim()

    if (!cleanEmail) {
      newErrors.email = 'Email address is required'
    } else if (!isValidEmail(cleanEmail)) {
      newErrors.email = 'Please enter a valid email address (e.g. user@example.com)'
    }

    if (!formData.password) {
      newErrors.password = 'Password is required'
    }

    setErrors(newErrors)
    return Object.keys(newErrors).length === 0
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setAlert(null)

    if (!validate() || isSubmitting) return

    const cleanEmail = (formData.email || '').trim()

    // Turnstile bot protection check
    if (isTurnstileEnabled()) {
      if (!turnstileToken) {
        setAlert({
          type: 'error',
          message: 'Please complete the security check (Cloudflare Turnstile) before signing in.',
        })
        return
      }

      setIsSubmitting(true)
      const verifyRes = await verifyTurnstileToken(turnstileToken, { action: 'login' })
      if (!verifyRes?.success) {
        setIsSubmitting(false)
        setTurnstileToken(null)
        setTurnstileKey((k) => k + 1)
        const errorMsg = verifyRes?.message || 'Security verification failed. Please try again.'
        setAlert({ type: 'error', message: errorMsg })
        showError(errorMsg, 'Security Check Failed')
        return
      }
    } else {
      setIsSubmitting(true)
    }

    try {
      await signIn(cleanEmail, formData.password)
      showSuccess('Signed in successfully! Accessing your arena dashboard...', 'Welcome Back')
      setAlert({ type: 'success', message: 'Signed in successfully! Redirecting...' })
      setTimeout(() => {
        navigate(from, { replace: true })
      }, 600)
    } catch (err) {
      console.error('Login Error:', err)
      if (isTurnstileEnabled()) {
        setTurnstileToken(null)
        setTurnstileKey((k) => k + 1)
      }
      const errorMsg = err.message || 'Invalid email or password. Please check your credentials and try again.'
      setAlert({ type: 'error', message: errorMsg })
      showError(err, 'Authentication Failed')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleGoogleSignIn = async () => {
    if (isGoogleSubmitting || isSubmitting) return
    setAlert(null)
    setIsGoogleSubmitting(true)
    try {
      await signInWithGoogle()
      if (!isSupabaseConfigured) {
        showSuccess('Signed in with Google (Dev Mode)! Accessing dashboard...', 'Google Sign-In')
        setTimeout(() => {
          navigate(from, { replace: true })
          setIsGoogleSubmitting(false)
        }, 500)
      }
    } catch (err) {
      console.error('Google Sign-In Error:', err)
      setAlert({
        type: 'error',
        message: err.message || 'Unable to connect to Google Sign-In. Please check Google Provider settings in Supabase.',
      })
      showError(err, 'Google Sign-In Failed')
      setIsGoogleSubmitting(false)
    }
  }

  const handleForgotPasswordSubmit = async (e) => {
    e.preventDefault()
    setForgotEmailError(null)
    const cleanEmail = sanitizeString(forgotEmail)
    if (!cleanEmail) {
      setForgotEmailError('Email address is required')
    } else if (!isValidEmail(cleanEmail)) {
      setForgotEmailError('Please enter a valid email address')
    } else {
      setForgotSubmitting(true)
      try {
        await requestPasswordReset(cleanEmail)
        setForgotSent(true)
        showSuccess('Password reset link has been dispatched to your email.', 'Instructions Sent')
      } catch (err) {
        console.error('Forgot Password Error:', err)
        setForgotSent(true)
      } finally {
        setForgotSubmitting(false)
      }
    }
  }

  return (
    <div className="w-full flex justify-center items-center min-w-0">
      {/* Centered Auth Card with 2026 Figma Obsidian/Gold Sharp-Edge Styling */}
      <div className="w-full max-w-md md:max-w-4xl bg-[#141414] border border-white/10 border-t-2 border-t-[#f5c518] rounded-none overflow-hidden shadow-[0_20px_50px_rgba(0,0,0,0.85)] flex flex-col md:flex-row relative min-w-0">

        {/* Subtle Tech Corner Brackets */}
        <div className="absolute top-0 left-0 w-3 h-3 border-t-2 border-l-2 border-[#f5c518]/70 pointer-events-none z-20" />
        <div className="absolute top-0 right-0 w-3 h-3 border-t-2 border-r-2 border-[#f5c518]/70 pointer-events-none z-20" />
        <div className="absolute bottom-0 left-0 w-3 h-3 border-b-2 border-l-2 border-[#f5c518]/70 pointer-events-none z-20" />
        <div className="absolute bottom-0 right-0 w-3 h-3 border-b-2 border-r-2 border-[#f5c518]/70 pointer-events-none z-20" />

        {/* Left Column: Brand Visual (Desktop >= md) */}
        <div className="hidden md:flex md:w-[46%] relative overflow-hidden bg-[#090909] flex-col justify-between p-8 lg:p-10 border-r border-white/10">
          {/* Background Ambient Glow & Grid Lighting Effects */}
          <div className="absolute inset-0 z-0 pointer-events-none">
            <div
              className="w-full h-full bg-cover bg-center opacity-20 scale-105"
              style={{
                backgroundImage: `url('https://images.unsplash.com/photo-1542751371-adc38448a05e?auto=format&fit=crop&w=1200&q=80')`,
              }}
            />
            {/* Architectural grid & obsidian gradient overlay */}
            <div className="absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.025)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.025)_1px,transparent_1px)] bg-[size:28px_28px]" />
            <div className="absolute inset-0 bg-gradient-to-r from-[#090909]/95 via-[#090909]/85 to-[#141414]" />
            <div className="absolute inset-0 bg-gradient-to-t from-[#090909] via-transparent to-[#090909]/90" />
            <div className="absolute top-1/4 left-1/4 w-48 h-48 bg-[#f5c518]/10 rounded-none blur-3xl pointer-events-none" />
          </div>

          {/* Left Column Top: 2026 Figma Emblem & Branding */}
          <div className="relative z-10 space-y-6">
            <div className="flex items-center gap-3.5">
              <span
                className="relative w-12 h-12 grid place-items-center bg-[#141414] border border-[#f5c518]/70 -skew-x-6 font-headline font-black text-2xl leading-none tracking-[-2px] text-[#f5c518] shrink-0 rounded-none shadow-[0_0_20px_rgba(245,197,24,0.18)]"
                aria-hidden="true"
              >
                <span className="absolute -left-[4px] bottom-[6px] w-[3px] h-6 bg-[#f5c518]" />
                <span className="inline-flex items-center skew-x-6 select-none">
                  <span>M</span>
                  <span className="text-white -ml-[2px]">J</span>
                </span>
              </span>
              <div className="flex flex-col leading-none">
                <span className="text-[10px] font-mono font-bold text-[#f5c518] tracking-[0.22em] uppercase bg-[#f5c518]/10 px-2 py-0.5 rounded-none border border-[#f5c518]/25 inline-block w-fit">
                  COMPETITIVE ARENA
                </span>
                <span className="text-[10px] font-bold tracking-[0.2em] text-[#a3a3a3] uppercase mt-1.5 font-sans">
                  FREE FIRE INDIA ARENA
                </span>
              </div>
            </div>

            <div className="space-y-2.5">
              <h1 className="font-headline text-4xl font-black tracking-tight text-white uppercase leading-[0.95]">
                MJ <span className="text-[#f5c518] italic">ESPORTS.</span>
              </h1>
              <p className="text-xs text-[#a3a3a3] leading-relaxed font-sans">
                India's premier high-stakes tournament platform for Free Fire India squads. Compete, dominate, and claim verified cash payouts.
              </p>
            </div>
          </div>

          {/* Left Column Bottom: Real Stats OR High-Value Feature Statements */}
          <div className="relative z-10 pt-7 border-t border-white/10">
            {stats.hasRealData ? (
              /* Display Live Dynamic Stats when non-zero real data exists */
              <div className="flex items-center justify-between gap-4">
                <div className="flex flex-col">
                  <span className="font-headline text-2xl font-black text-[#10b981] leading-none">
                    {loadingStats ? '...' : stats.activePlayers.toLocaleString()}
                  </span>
                  <span className="font-mono text-[9px] text-[#a3a3a3] uppercase tracking-[0.18em] mt-1">Registered Players</span>
                </div>
                <div className="w-px h-9 bg-white/10"></div>
                <div className="flex flex-col">
                  <span className="font-headline text-2xl font-black text-[#f5c518] leading-none">
                    {loadingStats ? '...' : stats.totalPrizePool}
                  </span>
                  <span className="font-mono text-[9px] text-[#a3a3a3] uppercase tracking-[0.18em] mt-1">Tournaments Pool</span>
                </div>
              </div>
            ) : (
              /* Verified Feature Highlights (No fake/zero numbers) */
              <div className="space-y-3">
                <div className="flex items-center gap-2.5 text-xs text-white/90">
                  <Zap className="w-3.5 h-3.5 text-[#f5c518] shrink-0" />
                  <span className="font-sans text-[11px]">Instant Custom Room ID &amp; PIN Dispatch</span>
                </div>
                <div className="flex items-center gap-2.5 text-xs text-white/90">
                  <Trophy className="w-3.5 h-3.5 text-[#f5c518] shrink-0" />
                  <span className="font-sans text-[11px]">Daily Solo, Duo &amp; Squad Tournaments</span>
                </div>
                <div className="flex items-center gap-2.5 text-xs text-white/90">
                  <Shield className="w-3.5 h-3.5 text-[#10b981] shrink-0" />
                  <span className="font-sans text-[11px]">100% Direct UPI &amp; Wallet Payouts</span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Refined Gaming Auth Form */}
        <div className="w-full md:w-[54%] p-5 sm:p-8 lg:p-10 flex flex-col justify-between bg-[#141414] min-w-0">
          <div className="space-y-5 sm:space-y-6">

            {/* Header & Protocol Indicator */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[10px] font-mono font-bold text-[#a3a3a3] uppercase tracking-[0.18em] pb-2 border-b border-white/10">
                <span>PLAYER ACCESS</span>
                <span className="flex items-center gap-1.5 text-[#f5c518]">
                  <span className="w-1.5 h-1.5 rounded-none bg-[#f5c518] animate-pulse" />
                  <span>SECURE GATEWAY</span>
                </span>
              </div>
              <h2 className="font-headline text-2xl sm:text-3xl font-black text-white uppercase tracking-tight leading-none pt-2">
                WELCOME <span className="text-[#f5c518] italic">BACK.</span>
              </h2>
              <p className="text-xs text-[#a3a3a3] font-sans">
                Sign in to manage tournament slots, room credentials, and prize winnings.
              </p>
            </div>

            {alert && <AuthAlert type={alert.type} message={alert.message} />}

            {/* Email + Password Form */}
            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              <FormInput
                label="Email Address"
                id="email"
                name="email"
                type="email"
                value={formData.email}
                onChange={handleChange}
                placeholder="name@example.com"
                required
                error={errors.email}
                icon={Mail}
                autoComplete="email"
              />

              <div className="space-y-1.5">
                <div className="flex justify-between items-center">
                  <label htmlFor="password" className="font-label-bold text-[11px] font-bold text-[#a3a3a3] uppercase tracking-wider block">
                    Password <span className="text-[#f5c518]">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setForgotEmail(formData.email)
                      setShowForgotModal(true)
                    }}
                    className="font-label-bold text-[10.5px] font-bold text-[#f5c518] hover:text-[#ffdc4b] hover:underline uppercase tracking-wider cursor-pointer"
                  >
                    Forgot Password?
                  </button>
                </div>
                <FormInput
                  id="password"
                  name="password"
                  isPassword
                  value={formData.password}
                  onChange={handleChange}
                  placeholder="••••••••"
                  required
                  error={errors.password}
                  icon={Lock}
                  autoComplete="current-password"
                />
              </div>

              {/* Turnstile Bot Protection */}
              {isTurnstileEnabled() && (
                <TurnstileWidget
                  key={turnstileKey}
                  action="login"
                  onVerify={(tok) => setTurnstileToken(tok)}
                  onExpire={() => setTurnstileToken(null)}
                  onError={() => setTurnstileToken(null)}
                />
              )}

              {/* Primary Sign In Button */}
              <LoadingButton
                type="submit"
                loading={isSubmitting}
                disabled={isGoogleSubmitting}
                loadingText="Signing In..."
                icon={LogIn}
                size="lg"
                className="w-full text-xs sm:text-sm py-3.5 mt-2 bg-[#f5c518] hover:bg-[#ffdc4b] active:bg-[#f29a38] text-[#090909] font-headline font-bold uppercase tracking-wider rounded-none transition-all cursor-pointer"
              >
                Sign In
              </LoadingButton>
            </form>

            {/* Technical HUD Separator */}
            <div className="flex items-center gap-3 pt-1">
              <div className="h-px flex-1 bg-gradient-to-r from-transparent via-white/15 to-white/15"></div>
              <span className="font-mono text-[10px] font-extrabold text-[#a3a3a3] uppercase tracking-widest px-1">
                OR
              </span>
              <div className="h-px flex-1 bg-gradient-to-l from-transparent via-white/15 to-white/15"></div>
            </div>

            {/* Horizontal Dark Gaming Google Sign-In Button */}
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={isGoogleSubmitting || isSubmitting}
              className="w-full flex items-center justify-center gap-3 py-3 px-4 min-h-[46px] bg-[#181818] hover:bg-[#222222] active:bg-[#090909] border border-white/10 hover:border-[#f5c518]/60 text-white rounded-none font-headline text-xs sm:text-sm font-bold uppercase tracking-wider shadow-sm transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isGoogleSubmitting ? (
                <div className="flex items-center gap-2.5">
                  <div className="w-4 h-4 border-2 border-[#f5c518] border-t-transparent rounded-none animate-spin" />
                  <span className="text-xs sm:text-sm">Connecting to Google...</span>
                </div>
              ) : (
                <div className="flex items-center justify-center gap-2.5">
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                    />
                  </svg>
                  <span className="text-xs sm:text-sm font-medium text-white">Continue with Google</span>
                </div>
              )}
            </button>

          </div>

          {/* Footer Link */}
          <div className="pt-6 mt-4 border-t border-white/10 text-center text-xs text-[#a3a3a3]">
            Don't have an account?{' '}
            <Link
              to="/register"
              className="font-bold text-[#f5c518] hover:text-[#ffdc4b] hover:underline transition-colors inline-flex items-center gap-1 uppercase tracking-wider ml-1"
            >
              <span>Create Account</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

        </div>

      </div>

      {/* Forgot Password Modal */}
      {showForgotModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#090909]/85 backdrop-blur-md">
          <div className="bg-[#141414] border border-white/10 border-t-2 border-t-[#f5c518] rounded-none max-w-sm w-full p-6 space-y-4 shadow-[0_24px_60px_rgba(0,0,0,0.9)] relative">
            <div className="absolute top-0 left-0 w-2.5 h-2.5 border-t-2 border-l-2 border-[#f5c518]/70" />
            <div className="absolute top-0 right-0 w-2.5 h-2.5 border-t-2 border-r-2 border-[#f5c518]/70" />

            <h3 className="font-headline text-lg font-black text-white uppercase tracking-tight flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#f5c518]" />
              <span>Reset Password</span>
            </h3>
            {forgotSent ? (
              <div className="space-y-4">
                <AuthAlert
                  type="success"
                  message="If an account exists for that email address, password reset instructions have been sent."
                />
                <button
                  onClick={() => {
                    setShowForgotModal(false)
                    setForgotSent(false)
                  }}
                  className="w-full py-2.5 text-xs font-bold bg-[#181818] hover:bg-[#222222] text-white border border-white/10 hover:border-[#f5c518]/40 rounded-none min-h-[44px] uppercase cursor-pointer"
                >
                  Close
                </button>
              </div>
            ) : (
              <form onSubmit={handleForgotPasswordSubmit} noValidate className="space-y-4">
                <p className="text-xs text-[#a3a3a3] leading-relaxed font-sans">
                  Enter your registered email address to receive password reset instructions.
                </p>
                <FormInput
                  label="Email Address"
                  type="email"
                  value={forgotEmail}
                  onChange={(e) => {
                    setForgotEmail(e.target.value)
                    if (forgotEmailError) setForgotEmailError(null)
                  }}
                  placeholder="name@example.com"
                  required
                  error={forgotEmailError}
                  icon={Mail}
                />
                <div className="flex gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowForgotModal(false)}
                    className="flex-1 py-2.5 text-xs font-bold bg-[#181818] text-[#a3a3a3] hover:text-white border border-white/10 rounded-none hover:bg-[#222222] hover:border-[#f5c518]/40 transition-colors min-h-[44px] uppercase cursor-pointer"
                  >
                    Cancel
                  </button>
                  <LoadingButton
                    type="submit"
                    loading={forgotSubmitting}
                    loadingText="Sending..."
                    className="flex-1 py-2.5 min-h-[44px] bg-[#f5c518] hover:bg-[#ffdc4b] active:bg-[#f29a38] text-[#090909] font-headline font-bold uppercase tracking-wider rounded-none"
                  >
                    Send Link
                  </LoadingButton>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

    </div>
  )
}
