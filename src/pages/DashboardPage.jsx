import { useState, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { useTournaments } from '../contexts/TournamentContext'
import {
  User,
  Mail,
  ShieldCheck,
  Phone,
  Trophy,
  Edit3,
  Trash2,
  Calendar,
  Gamepad2,
  ArrowRight,
  Save,
  CheckCircle2,
  Camera,
  Upload,
  TrendingUp,
  Flame,
  Radio,
  Clock
} from 'lucide-react'
import { useToast } from '../contexts/ToastContext'
import FormInput from '../components/common/FormInput'
import AuthAlert from '../components/common/AuthAlert'
import AvatarUploadModal from '../components/common/AvatarUploadModal'
import LoadingButton from '../components/common/LoadingButton'
import { isValidGameUid, isValidPhoneNumber, sanitizeString, sanitizeDigitsOnly } from '../utils/validationUtils'
import { supabase, isSupabaseConfigured } from '../lib/supabase'
import { uploadAvatarFile } from '../services/avatarService'

export default function DashboardPage() {
  const { user } = useAuth()
  const { tournaments, withdrawTeam } = useTournaments()
  const { showSuccess, showError } = useToast()

  const [profileData, setProfileData] = useState({
    username: user?.user_metadata?.username || user?.email?.split('@')[0] || 'Esports Player',
    freeFireUid: user?.user_metadata?.freeFireUid || '',
    whatsappNumber: user?.user_metadata?.whatsappNumber || '',
  })
  const [profileErrors, setProfileErrors] = useState({})

  const [avatarUrl, setAvatarUrl] = useState(
    user?.user_metadata?.avatar_url || user?.user_metadata?.avatarUrl || ''
  )

  const [isEditing, setIsEditing] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [withdrawingId, setWithdrawingId] = useState(null)
  const [alert, setAlert] = useState(null)
  const [withdrawAlert, setWithdrawAlert] = useState(null)

  // Avatar Upload Modal State
  const [isAvatarModalOpen, setIsAvatarModalOpen] = useState(false)
  const [isAvatarUploading, setIsAvatarUploading] = useState(false)

  const handleProfileChange = (e) => {
    const { name, value } = e.target
    const finalValue = (name === 'freeFireUid' || name === 'whatsappNumber')
      ? sanitizeDigitsOnly(value, 10)
      : value

    setProfileData((prev) => ({ ...prev, [name]: finalValue }))
    if (profileErrors[name]) {
      setProfileErrors((prev) => ({ ...prev, [name]: null }))
    }
  }

  const validateProfile = () => {
    const newErrors = {}
    const cleanUsername = (profileData.username || '').trim()
    const cleanUid = sanitizeString(profileData.freeFireUid)
    const cleanPhone = sanitizeString(profileData.whatsappNumber)

    if (!cleanUsername) {
      newErrors.username = 'Username is required.'
    } else if (cleanUsername.length > 50) {
      newErrors.username = 'Username cannot exceed 50 characters.'
    }

    if (cleanUid && !isValidGameUid(cleanUid)) {
      newErrors.freeFireUid = 'Game UID must be exactly 10 numeric digits (0-9)'
    }

    if (cleanPhone && !isValidPhoneNumber(cleanPhone)) {
      newErrors.whatsappNumber = 'Please enter a valid 10-digit phone number'
    }

    setProfileErrors(newErrors)
    return Object.keys(newErrors).length === 0
  }

  const handleSaveProfile = async (e) => {
    e.preventDefault()
    setAlert(null)

    if (!validateProfile() || isSaving) return

    setIsSaving(true)

    const cleanUsername = (profileData.username || '').trim()
    const cleanUid = sanitizeString(profileData.freeFireUid)
    const cleanPhone = sanitizeString(profileData.whatsappNumber)

    try {
      if (isSupabaseConfigured && user) {
        const { data: existingUsernames, error: checkError } = await supabase
          .from('public_profiles')
          .select('id, username')
          .ilike('username', cleanUsername.replace(/[%_\\]/g, '\\$&'))
          .neq('id', user.id)

        if (checkError) {
          console.warn('[Username Uniqueness Check Warning]:', checkError)
        }

        if (existingUsernames && existingUsernames.length > 0) {
          setProfileErrors((prev) => ({
            ...prev,
            username: 'Username is already taken by another player.',
          }))
          setAlert({
            type: 'error',
            message: 'Username is already taken by another player.',
          })
          setIsSaving(false)
          return
        }

        await supabase.auth.updateUser({
          data: {
            username: cleanUsername,
            freeFireUid: cleanUid,
            whatsappNumber: cleanPhone,
            avatar_url: avatarUrl,
          },
        })

        try {
          await supabase.from('profiles').upsert(
            {
              id: user.id,
              username: cleanUsername,
              game_uid: cleanUid,
              avatar_url: avatarUrl,
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'id' }
          )
        } catch (dbEx) {
          console.warn('[Dashboard Profile DB Exception]:', dbEx)
        }
      }

      setAlert({ type: 'success', message: 'Profile updated successfully!' })
      showSuccess('Profile Updated Successfully', 'Profile Updated')
      setIsEditing(false)
    } catch (err) {
      console.error('[Profile Update Error]:', err)
      setAlert({ type: 'error', message: err.message || 'Failed to update profile' })
      showError(err, 'Profile Update Error')
    } finally {
      setIsSaving(false)
    }
  }

  const handleAvatarSave = async (croppedFile, croppedDataUrl) => {
    setIsAvatarUploading(true)
    setAlert(null)

    let finalUrl = croppedDataUrl

    try {
      if (isSupabaseConfigured && user) {
        const result = await uploadAvatarFile(croppedFile, user.id, croppedDataUrl)
        finalUrl = result.publicUrl
      }

      setAvatarUrl(finalUrl)
      setAlert({ type: 'success', message: 'Profile picture updated successfully!' })
      showSuccess('Profile Updated Successfully', 'Avatar Updated')
      setIsAvatarModalOpen(false)
    } catch (err) {
      const rawErrorMessage = err?.message || String(err)
      setAlert({ type: 'error', message: rawErrorMessage })
      showError(rawErrorMessage, 'Avatar Upload Error')
    } finally {
      setIsAvatarUploading(false)
    }
  }

  // Filter My Registered Tournaments
  const userIdentifier = user?.email?.toLowerCase() || ''
  const userId = user?.id || ''

  const myTournaments = useMemo(() => {
    return tournaments.filter((t) => {
      const list = Array.isArray(t.teamsList)
        ? t.teamsList
        : Array.isArray(t.teams_list)
        ? t.teams_list
        : []
      return list.some(
        (team) =>
          (team.email && userIdentifier && team.email.toLowerCase() === userIdentifier) ||
          (team.userId && userId && team.userId === userId) ||
          (team.captain && team.captain.toLowerCase() === profileData.username.toLowerCase())
      )
    })
  }, [tournaments, userIdentifier, userId, profileData.username])

  const dashboardTelemetry = useMemo(() => {
    const completed = myTournaments.filter((t) => t.status === 'Completed')
    let wins = 0
    let kills = 0

    completed.forEach((t) => {
      const list = Array.isArray(t.teamsList)
        ? t.teamsList
        : Array.isArray(t.teams_list)
        ? t.teams_list
        : []
      const myTeam = list.find(
        (team) =>
          (team.email && userIdentifier && team.email.toLowerCase() === userIdentifier) ||
          (team.userId && userId && team.userId === userId) ||
          (team.captain && team.captain.toLowerCase() === profileData.username.toLowerCase())
      )
      if (myTeam) {
        if (myTeam.rank === 1 || myTeam.position === 1) wins += 1
        kills += Number(myTeam.kills || myTeam.finishes || 0)
      }
    })

    const active = myTournaments.filter((t) => t.status !== 'Completed' && t.status !== 'Cancelled')
    const winRateNum = completed.length > 0 ? Math.round((wins / completed.length) * 100) : 0

    return {
      completedCount: completed.length,
      winsCount: wins,
      totalKills: kills,
      winRateDisplay: completed.length > 0 ? `${winRateNum}%` : '—',
      winRateNum,
      activeCount: active.length,
      nextMatch: active[0] || null,
    }
  }, [myTournaments, userIdentifier, userId, profileData.username])

  const handleWithdraw = async (tournamentId, tournamentTitle) => {
    if (withdrawingId) return
    if (!window.confirm(`Are you sure you want to withdraw your registration from "${tournamentTitle}"?`)) {
      return
    }

    setWithdrawAlert(null)
    setWithdrawingId(tournamentId)
    try {
      await withdrawTeam(tournamentId, user?.email || profileData.username)
      setWithdrawAlert({ type: 'success', message: `Successfully withdrew registration from ${tournamentTitle}.` })
      showSuccess(`Withdrew registration from ${tournamentTitle}.`, 'Registration Withdrawn')
    } catch (err) {
      setWithdrawAlert({ type: 'error', message: err.message || 'Withdrawal failed.' })
      showError(err, 'Withdrawal Error')
    } finally {
      setWithdrawingId(null)
    }
  }

  return (
    <div className="bg-[#090909] text-white font-body antialiased min-h-screen selection:bg-[#f5c518] selection:text-[#090909]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">

        {/* 1. 2026 FIGMA DASHBOARD HEADER */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-white/10">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-[11px] font-headline font-bold uppercase tracking-[0.2em] text-[#a3a3a3]">
              <span className="w-5 h-[2px] bg-[#f5c518]" aria-hidden="true" />
              <span>FREE FIRE INDIA COMMAND CENTER</span>
            </div>
            <h1 className="font-headline text-3xl sm:text-4xl font-black text-white tracking-tight uppercase leading-none">
              OVERVIEW <em className="text-[#f5c518] italic">DASHBOARD.</em>
            </h1>
            <p className="text-[#a3a3a3] text-xs sm:text-sm font-sans">
              Live Free Fire India registrations, match schedule, and player credentials.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link
              to="/profile"
              className="px-4 py-2.5 bg-[#181818] hover:bg-[#222222] rounded-none text-xs font-headline font-bold uppercase tracking-wider flex items-center gap-2 transition-colors border border-white/10 hover:border-[#f5c518]/50 text-white min-h-[42px]"
            >
              <User className="w-4 h-4 text-[#f5c518]" />
              <span>Player Hub</span>
            </Link>
            <Link
              to="/tournaments"
              className="px-4 py-2.5 bg-[#f5c518] text-[#090909] hover:bg-[#ffdc4b] active:bg-[#f29a38] rounded-none text-xs font-headline font-black uppercase tracking-wider flex items-center gap-2 transition-colors min-h-[42px]"
            >
              <Gamepad2 className="w-4 h-4" />
              <span>Browse Tournaments</span>
            </Link>
          </div>
        </div>

        {alert && <AuthAlert type={alert.type} message={alert.message} />}

        {/* 2. TELEMETRY BENTO GRID & NEXT MATCH WIDGET */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6">

          {/* Performance Metrics (Top Row, 8 cols) */}
          <div className="md:col-span-8 grid grid-cols-1 sm:grid-cols-3 gap-5">
            {/* Win Rate */}
            <div className="bg-[#141414] rounded-none p-5 border border-white/10 border-t-2 border-t-[#f5c518] relative overflow-hidden flex flex-col justify-between">
              <div className="flex items-center gap-2.5 mb-4 text-[#a3a3a3]">
                <TrendingUp className="w-4 h-4 text-[#f5c518]" />
                <span className="text-xs font-headline font-bold uppercase tracking-wider">Win Rate</span>
              </div>
              <div className="flex items-end gap-2">
                <span className="font-headline text-4xl font-black text-white leading-none">
                  {dashboardTelemetry.winRateDisplay}
                </span>
                <span className="text-[11px] font-mono text-[#10b981] font-bold">
                  {dashboardTelemetry.winsCount}W
                </span>
              </div>
              <div className="w-full bg-[#181818] h-1.5 rounded-none mt-4 overflow-hidden border border-white/5">
                <div className="bg-[#f5c518] h-full rounded-none transition-all duration-300" style={{ width: `${dashboardTelemetry.winRateNum}%` }}></div>
              </div>
            </div>

            {/* Eliminations / Kills */}
            <div className="bg-[#141414] rounded-none p-5 border border-white/10 border-t-2 border-t-[#f29a38] relative overflow-hidden flex flex-col justify-between">
              <div className="flex items-center gap-2.5 mb-4 text-[#a3a3a3]">
                <Flame className="w-4 h-4 text-[#f29a38]" />
                <span className="text-xs font-headline font-bold uppercase tracking-wider">Confirmed Kills</span>
              </div>
              <div className="flex items-end gap-2">
                <span className="font-headline text-4xl font-black text-white leading-none">
                  {dashboardTelemetry.totalKills}
                </span>
              </div>
              <p className="text-[11px] text-[#a3a3a3] mt-4 font-mono uppercase tracking-wider">
                COMPLETED LOBBY RECORD
              </p>
            </div>

            {/* Completed Matches & Active Slots */}
            <div className="bg-[#141414] rounded-none p-5 border border-white/10 border-t-2 border-t-[#10b981] relative overflow-hidden flex flex-col justify-between">
              <div className="flex items-center gap-2.5 mb-4 text-[#a3a3a3]">
                <Trophy className="w-4 h-4 text-[#10b981]" />
                <span className="text-xs font-headline font-bold uppercase tracking-wider">Matches Played</span>
              </div>
              <div className="flex items-end gap-2">
                <span className="font-headline text-4xl font-black text-white leading-none">
                  {dashboardTelemetry.completedCount}
                </span>
                <span className="text-[11px] font-mono text-[#f5c518] font-bold">
                  {dashboardTelemetry.activeCount} LIVE
                </span>
              </div>
              <p className="text-[11px] text-[#a3a3a3] mt-4 font-mono uppercase tracking-wider">
                FREE FIRE INDIA ARENA
              </p>
            </div>
          </div>

          {/* Next Registered Match Widget (4 cols) */}
          <div className="md:col-span-4 bg-[#141414] rounded-none p-6 border border-white/10 border-t-2 border-t-[#f5c518] relative overflow-hidden flex flex-col justify-between">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2 text-[#f5c518]">
                <Radio className="w-4 h-4 text-[#f5c518] animate-pulse" />
                <span className="text-sm font-black uppercase tracking-wider font-headline">Next Match</span>
              </div>
              <span className="px-2 py-0.5 bg-[#181818] rounded-none text-[10px] font-mono text-[#a3a3a3] border border-white/10 uppercase">
                {dashboardTelemetry.nextMatch?.format || 'FF INDIA'}
              </span>
            </div>

            {dashboardTelemetry.nextMatch ? (
              <div className="space-y-4">
                <div className="p-3 bg-[#181818] border border-white/10 rounded-none space-y-1.5">
                  <p className="font-headline text-lg font-extrabold text-white uppercase truncate">
                    {dashboardTelemetry.nextMatch.title}
                  </p>
                  <p className="text-[11px] font-mono text-[#a3a3a3] flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#f5c518] shrink-0" />
                    <span>{dashboardTelemetry.nextMatch.startDate || 'Schedule Pending'}</span>
                  </p>
                </div>

                <Link
                  to={dashboardTelemetry.nextMatch?.id ? `/tournaments/${dashboardTelemetry.nextMatch.id}` : '/tournaments'}
                  className="w-full py-2.5 px-4 bg-[#f5c518] hover:bg-[#ffdc4b] text-[#090909] font-headline font-bold text-xs uppercase tracking-wider rounded-none flex items-center justify-center gap-1.5 transition-colors min-h-[40px]"
                >
                  <span>Open Match Lobby</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="p-4 bg-[#181818] border border-white/10 rounded-none text-center space-y-1">
                  <p className="font-headline text-sm font-bold text-white uppercase tracking-wider">
                    No Upcoming Match Scheduled
                  </p>
                  <p className="text-[11px] font-sans text-[#a3a3a3]">
                    Register for a Free Fire India event to lock your next slot.
                  </p>
                </div>
                <Link
                  to="/tournaments"
                  className="w-full py-2.5 px-4 bg-[#181818] hover:bg-[#f5c518] text-white hover:text-[#090909] border border-white/15 hover:border-[#f5c518] font-headline font-bold text-xs uppercase tracking-wider rounded-none flex items-center justify-center gap-1.5 transition-colors min-h-[40px]"
                >
                  <span>Explore Events</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            )}
          </div>

        </div>

        {/* 3. PLAYER PROFILE DETAILS & AVATAR CARD */}
        <div className="bg-[#141414] border border-white/10 border-t-2 border-t-[#f5c518] rounded-none p-5 sm:p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="flex flex-col xs:flex-row items-start xs:items-center gap-4 sm:gap-5 w-full md:w-auto">
            <div
              onClick={() => setIsAvatarModalOpen(true)}
              className="relative w-14 h-14 sm:w-20 sm:h-20 rounded-none bg-[#181818] border-2 border-[#f5c518]/70 flex items-center justify-center shrink-0 cursor-pointer group overflow-hidden"
              title="Click to change profile picture"
            >
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={profileData.username}
                  className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-300"
                />
              ) : (
                <User className="w-7 h-7 sm:w-10 sm:h-10 text-[#f5c518]" />
              )}
              <div className="absolute inset-0 bg-[#090909]/75 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center text-white">
                <Camera className="w-4 h-4 sm:w-5 sm:h-5 text-[#f5c518]" />
                <span className="text-[8px] sm:text-[9px] font-extrabold uppercase tracking-widest mt-0.5">Edit</span>
              </div>
            </div>

            <div className="space-y-1.5 min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-headline text-xl sm:text-2xl font-black text-white uppercase truncate">{profileData.username}</h2>
                <span className="px-2 py-0.5 rounded-none text-[10px] font-mono font-bold bg-[#f5c518]/10 text-[#f5c518] border border-[#f5c518]/30 uppercase tracking-wider shrink-0">
                  FREE FIRE INDIA
                </span>
                {user?.user_metadata?.verification_status === 'Verified' && (
                  <span className="px-2 py-0.5 rounded-none text-[10px] font-extrabold bg-[#10B981]/10 text-[#10B981] border border-[#10B981]/40 uppercase tracking-widest shrink-0">
                    VERIFIED
                  </span>
                )}
                {Boolean(user?.user_metadata?.is_pro) && (
                  <span className="px-2 py-0.5 rounded-none text-[10px] font-extrabold bg-[#f29a38]/15 text-[#f29a38] border border-[#f29a38]/40 uppercase tracking-widest shrink-0">
                    PRO
                  </span>
                )}
              </div>
              <p className="text-xs text-[#a3a3a3] flex items-center gap-1.5 mt-1 font-mono">
                <Mail className="w-3.5 h-3.5 text-[#f5c518] shrink-0" />
                <span>{user?.email || 'No email linked'}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-col xs:flex-row items-center gap-2.5 sm:gap-3 w-full md:w-auto">
            <button
              onClick={() => setIsAvatarModalOpen(true)}
              className="w-full xs:w-auto flex-1 md:flex-initial px-4 py-2.5 bg-[#181818] hover:bg-[#222222] border border-white/15 hover:border-[#f5c518]/60 text-xs font-headline font-bold text-white hover:text-[#f5c518] rounded-none transition-colors flex items-center justify-center gap-2 uppercase tracking-wider min-h-[44px] cursor-pointer"
            >
              <Upload className="w-4 h-4 text-[#f5c518]" />
              <span>Upload Photo</span>
            </button>

            <button
              onClick={() => setIsEditing(!isEditing)}
              className="w-full xs:w-auto flex-1 md:flex-initial px-4 py-2.5 bg-[#181818] hover:bg-[#f5c518] border border-white/15 hover:border-[#f5c518] text-xs font-headline font-bold text-[#f5c518] hover:text-[#090909] rounded-none transition-colors flex items-center justify-center gap-2 uppercase tracking-wider min-h-[44px] cursor-pointer"
            >
              <Edit3 className="w-4 h-4" />
              <span>{isEditing ? 'Cancel Editing' : 'Edit Profile'}</span>
            </button>
          </div>
        </div>

        <AvatarUploadModal
          isOpen={isAvatarModalOpen}
          onClose={() => setIsAvatarModalOpen(false)}
          onSave={handleAvatarSave}
          isUploading={isAvatarUploading}
        />

        {/* Inline Profile Editing Form */}
        {isEditing && (
          <div className="bg-[#141414] border border-white/10 border-t-2 border-t-[#f5c518] rounded-none p-5 sm:p-8 space-y-6">
            <h3 className="font-headline text-lg font-black text-white flex items-center gap-2 uppercase tracking-tight">
              <Edit3 className="w-5 h-5 text-[#f5c518]" />
              <span>Update Player Information</span>
            </h3>

            <form onSubmit={handleSaveProfile} noValidate className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <FormInput
                label="Player Handle / Username"
                name="username"
                value={profileData.username}
                onChange={handleProfileChange}
                required
                error={profileErrors.username}
                icon={User}
              />

              <FormInput
                label="Free Fire UID"
                name="freeFireUid"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={10}
                showCount
                value={profileData.freeFireUid}
                onChange={handleProfileChange}
                placeholder="0123456789"
                error={profileErrors.freeFireUid}
                icon={ShieldCheck}
              />

              <FormInput
                label="WhatsApp Number"
                name="whatsappNumber"
                type="tel"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={10}
                showCount
                prefix="+91"
                value={profileData.whatsappNumber}
                onChange={handleProfileChange}
                placeholder="9876543210"
                error={profileErrors.whatsappNumber}
                icon={Phone}
              />

              <div className="sm:col-span-3 text-right">
                <LoadingButton
                  type="submit"
                  loading={isSaving}
                  loadingText="Saving..."
                  icon={Save}
                  className="ml-auto bg-[#f5c518] hover:bg-[#ffdc4b] text-[#090909] font-headline font-bold uppercase tracking-wider rounded-none"
                >
                  Save Profile Changes
                </LoadingButton>
              </div>
            </form>
          </div>
        )}

        {/* 4. MY REGISTERED TOURNAMENTS SECTION */}
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-4">
            <div className="space-y-1">
              <h2 className="font-headline text-2xl sm:text-3xl font-black text-white uppercase tracking-tight flex items-center gap-2.5">
                <Trophy className="w-6 h-6 text-[#f5c518]" />
                <span>MY REGISTERED TOURNAMENTS</span>
              </h2>
              <p className="text-xs text-[#a3a3a3] font-sans">
                Manage your active tournament slot bookings, view match details, and manage registrations.
              </p>
            </div>

            <span className="px-3 py-1 rounded-none bg-[#f5c518]/10 text-[#f5c518] border border-[#f5c518]/30 text-xs font-mono font-bold w-fit">
              {myTournaments.length} Active Bookings
            </span>
          </div>

          {withdrawAlert && <AuthAlert type={withdrawAlert.type} message={withdrawAlert.message} />}

          {myTournaments.length === 0 ? (
            <div className="bg-[#141414] border border-white/10 border-t-2 border-t-[#f5c518] rounded-none p-8 sm:p-12 text-center space-y-4 max-w-xl mx-auto">
              <div className="w-16 h-16 rounded-none bg-[#181818] border border-white/10 flex items-center justify-center mx-auto text-[#f5c518]">
                <Trophy className="w-8 h-8 text-[#a3a3a3]" />
              </div>
              <div className="space-y-2">
                <h3 className="font-headline text-xl sm:text-2xl font-black text-white uppercase tracking-wide">No active tournament bookings found.</h3>
                <p className="text-[#a3a3a3] text-xs leading-relaxed max-w-md mx-auto font-sans">
                  Explore open Free Fire India competitions and reserve your squad slot today!
                </p>
              </div>
              <Link
                to="/tournaments"
                className="px-6 py-3 rounded-none bg-[#f5c518] text-[#090909] font-headline font-bold text-xs hover:bg-[#ffdc4b] active:bg-[#f29a38] transition-all inline-flex items-center gap-2 uppercase tracking-wider min-h-[44px]"
              >
                <span>Browse Open Tournaments</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {myTournaments.map((t) => {
                const canWithdraw = t.status === 'Registration Open'
                return (
                  <div
                    key={`my-tourney-${t.id}`}
                    className="bg-[#141414] border border-white/10 rounded-none p-5 sm:p-6 space-y-6 flex flex-col justify-between hover:border-[#f5c518] transition-all"
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="px-2.5 py-1 rounded-none text-[10px] font-bold uppercase tracking-wide bg-[#f5c518]/10 text-[#f5c518] border border-[#f5c518]/30 font-headline">
                          {t.game}
                        </span>

                        <span className="px-2.5 py-1 rounded-none text-[10px] font-bold uppercase tracking-wider bg-[#10B981]/10 text-[#10B981] border border-[#10B981]/40 flex items-center gap-1 font-mono">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Registration Confirmed</span>
                        </span>
                      </div>

                      <h3 className="font-headline text-xl font-black text-white uppercase tracking-tight">{t.title}</h3>
                      <p className="text-xs text-[#a3a3a3] font-sans">{t.format} &bull; Organized by {t.organizer || 'MJ ESPORTS'}</p>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs bg-[#181818] p-3.5 rounded-none border border-white/10">
                      <div>
                        <span className="text-[#a3a3a3] text-[10px] uppercase block font-label">Start Date</span>
                        <span className="text-white font-bold flex items-center gap-1 mt-0.5 font-mono">
                          <Calendar className="w-3.5 h-3.5 text-[#f5c518]" />
                          {t.startDate}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#a3a3a3] text-[10px] uppercase block font-label">Prize Pool</span>
                        <span className="font-mono text-[#f29a38] font-extrabold">{t.prizePool}</span>
                      </div>
                    </div>

                    <div className="pt-2 flex items-center justify-between gap-3 border-t border-white/10">
                      <Link
                        to={t?.id ? `/tournaments/${t.id}` : '/tournaments'}
                        className="px-4 py-2.5 rounded-none bg-[#f5c518] text-[#090909] font-headline font-bold text-xs hover:bg-[#ffdc4b] active:bg-[#f29a38] transition-all flex items-center gap-1.5 uppercase tracking-wider min-h-[40px]"
                      >
                        <span>View Details</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>

                      {canWithdraw ? (
                        <button
                          onClick={() => handleWithdraw(t.id, t.title)}
                          className="px-3.5 py-2.5 rounded-none bg-[#181818] hover:bg-red-950/40 border border-white/15 hover:border-[#EF4444] text-xs font-headline font-bold text-[#a3a3a3] hover:text-[#EF4444] transition-colors flex items-center gap-1.5 uppercase min-h-[40px] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-[#EF4444]" />
                          <span>Withdraw</span>
                        </button>
                      ) : (
                        <span className="text-[10px] text-[#a3a3a3] uppercase tracking-wider font-mono">
                          Withdraw Closed
                        </span>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

      </div>
    </div>
  )
}
