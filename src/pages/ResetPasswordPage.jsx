import { useState } from 'react'
import { Link } from 'react-router-dom'
import { KeyRound, Lock, CheckCircle2, ArrowRight } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import FormInput from '../components/common/FormInput'
import AuthAlert from '../components/common/AuthAlert'
import { MiniMJLoader } from '../components/AuthLoader'
import { isStrongPassword } from '../utils/validationUtils'

export default function ResetPasswordPage() {
  const { updateUserPassword } = useAuth()

  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [errors, setErrors] = useState({})
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [alert, setAlert] = useState(null)
  const [isSuccess, setIsSuccess] = useState(false)

  const validate = () => {
    const newErrors = {}

    if (!password) {
      newErrors.password = 'New password is required'
    } else if (!isStrongPassword(password)) {
      newErrors.password = 'Password must be at least 6 characters with at least 1 letter and 1 number'
    }

    if (!confirmPassword) {
      newErrors.confirmPassword = 'Please confirm your new password'
    } else if (password !== confirmPassword) {
      newErrors.confirmPassword = 'Passwords do not match'
    }

    setErrors(newErrors)
    return Object.keys(newErrors).length === 0
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setAlert(null)

    if (!validate()) return

    setIsSubmitting(true)
    try {
      await updateUserPassword(password)
      setIsSuccess(true)
      setAlert({
        type: 'success',
        message: 'Your password has been successfully reset! You can now sign in with your new password.',
      })
    } catch (err) {
      console.error('Password Update Error:', err)
      setAlert({
        type: 'error',
        message: err.message || 'Failed to reset password. The link may be invalid or expired.',
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="w-full flex justify-center items-center min-w-0 py-4 sm:py-8">
      <div className="w-full max-w-md bg-[#141414] border border-white/10 border-t-2 border-t-[#f5c518] rounded-none p-6 sm:p-8 space-y-6 shadow-[0_20px_50px_rgba(0,0,0,0.85)] relative min-w-0">

        {/* Subtle Tech Corner Brackets */}
        <div className="absolute top-0 left-0 w-3 h-3 border-t-2 border-l-2 border-[#f5c518]/70 pointer-events-none z-20" />
        <div className="absolute top-0 right-0 w-3 h-3 border-t-2 border-r-2 border-[#f5c518]/70 pointer-events-none z-20" />
        <div className="absolute bottom-0 left-0 w-3 h-3 border-b-2 border-l-2 border-[#f5c518]/70 pointer-events-none z-20" />
        <div className="absolute bottom-0 right-0 w-3 h-3 border-b-2 border-r-2 border-[#f5c518]/70 pointer-events-none z-20" />

        {/* Protocol Header */}
        <div className="flex items-center justify-between text-[10px] font-mono font-bold text-[#a3a3a3] uppercase tracking-[0.18em] pb-2 border-b border-white/10">
          <span>ACCOUNT RECOVERY</span>
          <span className="flex items-center gap-1.5 text-[#f5c518]">
            <span className="w-1.5 h-1.5 rounded-none bg-[#f5c518] animate-pulse" />
            <span>SECURE GATEWAY</span>
          </span>
        </div>

        {/* Header Branding */}
        <div className="text-center space-y-3">
          <div className="w-12 h-12 rounded-none bg-[#181818] border border-[#f5c518]/60 mx-auto flex items-center justify-center shadow-[0_0_20px_rgba(245,197,24,0.15)]">
            <KeyRound className="w-5 h-5 text-[#f5c518]" />
          </div>
          <div className="space-y-1.5">
            <span className="text-[10px] font-mono font-bold text-[#f5c518] tracking-[0.22em] uppercase bg-[#f5c518]/10 px-2.5 py-0.5 rounded-none border border-[#f5c518]/25 inline-block">
              FREE FIRE INDIA ARENA
            </span>
            <h1 className="font-headline text-2xl sm:text-3xl font-black text-white tracking-tight uppercase leading-none pt-1">
              SET NEW <span className="text-[#f5c518] italic">PASSWORD.</span>
            </h1>
            <p className="text-xs text-[#a3a3a3] font-sans">
              Choose a strong, secure password for your MJ ESPORTS account.
            </p>
          </div>
        </div>

        {/* Card Form */}
        <div className="space-y-5">
          {alert && <AuthAlert type={alert.type} message={alert.message} />}

          {isSuccess ? (
            <div className="space-y-4 pt-2">
              <Link
                to="/login"
                className="w-full flex items-center justify-center gap-2 py-3.5 px-5 bg-[#f5c518] hover:bg-[#ffdc4b] active:bg-[#f29a38] text-[#090909] font-headline text-xs sm:text-sm font-bold uppercase tracking-wider rounded-none transition-all min-h-[46px]"
              >
                <span>Proceed to Sign In</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              <FormInput
                label="New Password"
                id="password"
                name="password"
                isPassword
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value)
                  if (errors.password) setErrors((prev) => ({ ...prev, password: null }))
                }}
                placeholder="At least 6 characters"
                required
                error={errors.password}
                icon={Lock}
              />

              <FormInput
                label="Confirm New Password"
                id="confirmPassword"
                name="confirmPassword"
                isPassword
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value)
                  if (errors.confirmPassword) setErrors((prev) => ({ ...prev, confirmPassword: null }))
                }}
                placeholder="Re-enter new password"
                required
                error={errors.confirmPassword}
                icon={Lock}
              />

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full flex items-center justify-center gap-2 py-3.5 px-5 mt-2 bg-[#f5c518] hover:bg-[#ffdc4b] active:bg-[#f29a38] text-[#090909] font-headline text-xs sm:text-sm font-bold uppercase tracking-wider rounded-none transition-all cursor-pointer min-h-[46px] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isSubmitting ? (
                  <>
                    <MiniMJLoader className="w-4 h-4" variant="dark" label="Updating Password" />
                    <span>Updating Password...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Update Password</span>
                  </>
                )}
              </button>
            </form>
          )}

          <div className="pt-4 border-t border-white/10 text-center text-xs text-[#a3a3a3]">
            Remembered your password?{' '}
            <Link to="/login" className="font-bold text-[#f5c518] hover:text-[#ffdc4b] hover:underline transition-colors inline-flex items-center gap-1 uppercase tracking-wider ml-1">
              <span>Back to Login</span>
            </Link>
          </div>
        </div>

      </div>
    </div>
  )
}
