import { useState, useEffect, useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { supabase, isSupabaseConfigured } from '../lib/supabase'
import { uploadAvatarFile } from '../services/avatarService'
import {
  uploadProfileProof,
  getPlayerProof,
  invalidatePlayerVerification
} from '../services/playerEvidenceService'
import {
  User,
  ArrowLeft,
  Camera,
  Save,
  Link2,
  MessageSquare,
  Gamepad2,
  ShieldCheck,
  Upload,
  FileImage,
  CheckCircle2,
  Clock,
  AlertCircle,
  Check,
  X,
  Lock,
  Phone,
  Shield,
  FileText,
  Sparkles
} from 'lucide-react'
import FormInput from '../components/common/FormInput'
import AuthAlert from '../components/common/AuthAlert'
import LoadingButton from '../components/common/LoadingButton'
import AvatarUploadModal from '../components/common/AvatarUploadModal'
import PlayerHubNav from '../components/profile/PlayerHubNav'
import { isValidGameUid, isValidPhoneNumber, sanitizeString, sanitizeDigitsOnly } from '../utils/validationUtils'
import { resolveAuthoritativeProfileIgn } from '../utils/playerIdentityUtils'

export default function EditProfilePage() {
  const { user, profile, updateProfile } = useAuth()
  const { showSuccess, showError, showInfo } = useToast()
  const navigate = useNavigate()

  // Load existing profile meta
  const meta = useMemo(() => user?.user_metadata || {}, [user?.user_metadata])

  // Initial State derived authoritatively
  const initialFormState = useMemo(() => ({
    username: meta.username || profile?.username || user?.email?.split('@')[0] || '',
    freeFireUid: meta.freeFireUid || meta.free_fire_uid || meta.game_uid || profile?.game_uid || profile?.freeFireUid || '',
    phone: meta.phone || meta.whatsappNumber || profile?.phone || '',
    instagram: meta.instagram || profile?.instagram_handle || '',
    whatsappChannel: meta.whatsappChannel || meta.whatsapp_channel || '',
    bio: meta.bio || profile?.bio || '',
  }), [meta, profile, user?.email])

  const currentAvatar = meta.avatar_url || meta.avatarUrl || profile?.avatar_url || ''

  const [formData, setFormData] = useState(initialFormState)
  const [avatarUrl, setAvatarUrl] = useState(currentAvatar)
  const [initialAvatarUrl, setInitialAvatarUrl] = useState(currentAvatar)

  // Sync if profile/user metadata updates after mount
  const [prevInitialFormState, setPrevInitialFormState] = useState(initialFormState)
  const [prevCurrentAvatar, setPrevCurrentAvatar] = useState(currentAvatar)
  if (prevInitialFormState !== initialFormState || prevCurrentAvatar !== currentAvatar) {
    setPrevInitialFormState(initialFormState)
    setPrevCurrentAvatar(currentAvatar)
    setFormData(initialFormState)
    setAvatarUrl(currentAvatar)
    setInitialAvatarUrl(currentAvatar)
  }

  // Profile Proof Evidence State
  const [proofEvidence, setProofEvidence] = useState(null)
  const [proofPreviewUrl, setProofPreviewUrl] = useState('')
  const [stagedFile, setStagedFile] = useState(null)
  const [isProofUploading, setIsProofUploading] = useState(false)
  const [proofError, setProofError] = useState(null)


  // Initial verified values tracker for invalidation detection
  const [initialVerifiedUid, setInitialVerifiedUid] = useState('')
  const [initialVerifiedIgn, setInitialVerifiedIgn] = useState('')

  // Load existing player proof evidence on mount
  useEffect(() => {
    let isSubscribed = true
    async function loadEvidence() {
      if (user?.id) {
        try {
          const ev = await getPlayerProof(user.id)
          if (ev && isSubscribed) {
            setProofEvidence(ev)
            if (ev.status === 'VERIFIED') {
              setInitialVerifiedUid(ev.game_uid || '')
              setInitialVerifiedIgn(ev.canonical_ign || '')
            }
            if (ev.signedUrl) {
              setProofPreviewUrl(ev.signedUrl)
            }
          }
        } catch (err) {
          console.warn('[Edit Profile] Load evidence notice:', err)
        }
      }
    }
    loadEvidence()
    return () => {
      isSubscribed = false
    }
  }, [user?.id])

  // Compute Unsaved Changes (Dirty State)
  const isDirty = useMemo(() => {
    const isFieldsDirty = (
      formData.username !== initialFormState.username ||
      formData.freeFireUid !== initialFormState.freeFireUid ||
      formData.phone !== initialFormState.phone ||
      formData.instagram !== initialFormState.instagram ||
      formData.whatsappChannel !== initialFormState.whatsappChannel ||
      formData.bio !== initialFormState.bio
    )
    const isAvatarDirty = avatarUrl !== initialAvatarUrl
    return isFieldsDirty || isAvatarDirty
  }, [formData, initialFormState, avatarUrl, initialAvatarUrl])

  // Authoritative Verification Status Resolution
  const verificationStatus = useMemo(() => {
    if (proofEvidence?.status === 'VERIFIED' || profile?.verification_status === 'Verified') {
      return 'Verified'
    }
    if (proofEvidence?.status === 'PENDING' || profile?.verification_status === 'Pending') {
      return 'Pending'
    }
    if (proofEvidence?.status === 'REQUIRES_REUPLOAD') {
      return 'Requires Re-upload'
    }
    if (proofEvidence?.status === 'REJECTED' || profile?.verification_status === 'Rejected') {
      return 'Rejected'
    }
    return 'Unverified'
  }, [proofEvidence, profile?.verification_status])

  // Authoritative PRO Status Resolution
  const isPro = useMemo(() => {
    return profile?.tier === 'PRO' || profile?.tier === 'pro' || user?.user_metadata?.is_pro === true
  }, [profile?.tier, user?.user_metadata?.is_pro])

  const currentProfileUid = String(formData.freeFireUid || meta.freeFireUid || profile?.game_uid || '').trim()

  // Authoritative Free Fire IGN resolution:
  // Prioritizes stored canonical IGN from player_identity_evidence (proofEvidence.canonical_ign)
  // or verified status, preventing false mismatches when MJ ESPORTS username differs from game IGN.
  const currentProfileIgn = useMemo(() => {
    return resolveAuthoritativeProfileIgn({
      evidenceIgn: proofEvidence?.canonical_ign,
      verifiedIgn: initialVerifiedIgn,
      metaIgn: meta.canonical_ign || meta.freeFireIgn || meta.gameIgn,
      profileIgn: profile?.canonical_ign,
      formUsername: formData.username || meta.username || profile?.username,
    })
  }, [
    proofEvidence?.canonical_ign,
    initialVerifiedIgn,
    meta.canonical_ign,
    meta.freeFireIgn,
    meta.gameIgn,
    meta.username,
    profile?.canonical_ign,
    profile?.username,
    formData.username,
  ])

  const handleProofFileChange = (e) => {
    const file = e.target.files?.[0]
    if (!file) return

    setProofError(null)

    // Validate image format & size
    const allowed = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp']
    if (!allowed.includes(file.type)) {
      setProofError('Invalid file type. Please upload a PNG, JPG, or WEBP screenshot.')
      return
    }
    if (file.size > 10 * 1024 * 1024) {
      setProofError('File size exceeds 10 MB limit.')
      return
    }

    setStagedFile(file)

    const reader = new FileReader()
    reader.onload = (event) => {
      setProofPreviewUrl(event.target?.result || '')
    }
    reader.readAsDataURL(file)
  }

  // Handle player evidence upload & submission
  const handleSubmitProof = async () => {
    if (!stagedFile && !proofPreviewUrl) {
      setProofError('Please choose a profile screenshot first.')
      return
    }

    const finalUid = String(formData.freeFireUid || '').trim()
    const finalIgn = String(formData.username || '').trim()

    if (!finalUid) {
      setProofError('Free Fire Character UID is required before submitting proof.')
      return
    }
    if (!isValidGameUid(finalUid)) {
      setProofError('Free Fire Character UID must be exactly 10 numeric digits (0-9).')
      return
    }
    if (!finalIgn) {
      setProofError('Player Display Name / IGN is required before submitting proof.')
      return
    }

    setIsProofUploading(true)
    setProofError(null)

    try {
      const res = await uploadProfileProof(stagedFile, {
        userId: user?.id,
        gameUid: finalUid,
        gameIgn: finalIgn,
        fallbackDataUrl: proofPreviewUrl,
      })

      if (res.success) {
        setProofEvidence(res.evidence || { status: 'PENDING', game_uid: finalUid, canonical_ign: finalIgn })
        setStagedFile(null)
        showSuccess('Profile screenshot proof uploaded successfully! Awaiting admin verification.', 'Submitted for Audit')
      } else {
        setProofError(res.error || 'Failed to submit proof. Please try again.')
      }
    } catch (err) {
      console.error('[Submit Proof Error]:', err)
      setProofError(err.message || 'Submission error.')
    } finally {
      setIsProofUploading(false)
    }
  }

  const handleCancelStagedFile = () => {
    setStagedFile(null)
    if (proofEvidence?.signedUrl) {
      setProofPreviewUrl(proofEvidence.signedUrl)
    } else {
      setProofPreviewUrl('')
    }
    setProofError(null)
  }

  const [errors, setErrors] = useState({})
  const [isSaving, setIsSaving] = useState(false)
  const [isAvatarModalOpen, setIsAvatarModalOpen] = useState(false)
  const [isAvatarUploading, setIsAvatarUploading] = useState(false)
  const [alert, setAlert] = useState(null)

  const handleChange = (e) => {
    const { name, value } = e.target
    const finalValue = (name === 'freeFireUid' || name === 'phone')
      ? sanitizeDigitsOnly(value, 10)
      : value

    setFormData((prev) => ({ ...prev, [name]: finalValue }))
    if (errors[name]) {
      setErrors((prev) => ({ ...prev, [name]: null }))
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
      setAlert({ type: 'success', message: 'Profile photo updated successfully!' })
      showSuccess('Profile Updated Successfully', 'Avatar Saved')
      setIsAvatarModalOpen(false)
    } catch (err) {
      const errMsg = err?.message || 'Failed to upload avatar photo.'
      setAlert({ type: 'error', message: errMsg })
      showError(errMsg, 'Upload Failed')
    } finally {
      setIsAvatarUploading(false)
    }
  }

  const handleSaveProfile = async (e) => {
    e.preventDefault()
    setAlert(null)
    const errs = {}

    const cleanUsername = formData.username.trim()
    const cleanFreeFireUid = sanitizeString(formData.freeFireUid)
    const cleanPhone = sanitizeString(formData.phone)
    const cleanInstagram = formData.instagram.trim()
    const cleanWhatsapp = formData.whatsappChannel.trim()
    const cleanBio = formData.bio.trim()

    if (!cleanUsername) {
      errs.username = 'Player display name is required.'
    } else if (cleanUsername.length > 50) {
      errs.username = 'Player display name cannot exceed 50 characters.'
    }

    if (cleanFreeFireUid && !isValidGameUid(cleanFreeFireUid)) {
      errs.freeFireUid = 'Free Fire UID must be exactly 10 numeric digits (0-9).'
    }

    if (cleanPhone && !isValidPhoneNumber(cleanPhone)) {
      errs.phone = 'Phone number must be exactly 10 numeric digits (0-9).'
    }

    if (cleanInstagram && !cleanInstagram.startsWith('@')) {
      errs.instagram = 'Instagram handle must start with @'
    }

    if (cleanWhatsapp && !cleanWhatsapp.startsWith('https://')) {
      errs.whatsappChannel = 'WhatsApp Channel must be a valid URL (https://...)'
    }

    if (cleanBio.length > 200) {
      errs.bio = 'Bio description must not exceed 200 characters.'
    }

    setErrors(errs)
    if (Object.keys(errs).length > 0) return

    setIsSaving(true)

    try {
      if (isSupabaseConfigured && user) {
        // Check username uniqueness via check_username_available RPC with fallback to profiles table
        let isUsernameTaken = false
        try {
          const { data: isAvailable, error: rpcError } = await supabase.rpc('check_username_available', {
            p_username: cleanUsername,
            p_exclude_user_id: user.id
          })
          if (!rpcError && typeof isAvailable === 'boolean') {
            isUsernameTaken = !isAvailable
          } else {
            const { data: existingProfiles } = await supabase
              .from('profiles')
              .select('id, username')
              .ilike('username', cleanUsername.replace(/[%_\\]/g, '\\$&'))
              .neq('id', user.id)

            if (existingProfiles && existingProfiles.length > 0) {
              isUsernameTaken = true
            }
          }
        } catch {
          // Fallback check error handled gracefully
        }

        if (isUsernameTaken) {
          setErrors((prev) => ({
            ...prev,
            username: 'This username is already taken by another player.',
          }))
          setIsSaving(false)
          return
        }

        // Update auth metadata
        const { error: authError } = await supabase.auth.updateUser({
          data: {
            username: cleanUsername,
            freeFireUid: cleanFreeFireUid,
            phone: cleanPhone,
            whatsappNumber: cleanPhone,
            instagram: cleanInstagram,
            whatsappChannel: cleanWhatsapp,
            bio: cleanBio,
            avatar_url: avatarUrl,
          },
        })

        if (authError) throw authError

        // Invalidate verification if critical identity data changed on a verified account
        if (
          proofEvidence &&
          proofEvidence.status === 'VERIFIED' &&
          initialVerifiedUid &&
          (cleanFreeFireUid !== initialVerifiedUid || cleanUsername !== initialVerifiedIgn)
        ) {
          await invalidatePlayerVerification(user.id, 'Player modified verified Game UID or Display Name')
          setProofEvidence((prev) => prev ? { ...prev, status: 'REQUIRES_REUPLOAD', rejection_reason: 'Identity modified. Please re-upload screenshot proof.' } : null)
          showInfo('Game UID / Display Name modified. Re-verification required.', 'Identity Reset')
        }

        // Update profiles table (only actual database columns on public.profiles)
        const profilePayload = {
          id: user.id,
          username: cleanUsername,
          game_uid: cleanFreeFireUid,
          avatar_url: avatarUrl,
          updated_at: new Date().toISOString(),
        }

        const { error: profileError } = await supabase
          .from('profiles')
          .upsert(profilePayload, { onConflict: 'id' })

        if (profileError) {
          throw new Error(profileError.message || 'Failed to update database profile record.')
        }
      }

      await updateProfile({
        username: cleanUsername,
        freeFireUid: cleanFreeFireUid,
        phone: cleanPhone,
        whatsappNumber: cleanPhone,
        instagram: cleanInstagram,
        whatsappChannel: cleanWhatsapp,
        bio: cleanBio,
        avatar_url: avatarUrl,
      })

      setInitialAvatarUrl(avatarUrl)
      setAlert({ type: 'success', message: 'Profile updated successfully!' })
      showSuccess('Profile changes saved successfully.', 'Profile Updated')
    } catch (err) {
      console.error('Failed to update profile:', err)
      const msg = 'COULD NOT SAVE CHANGES. Please check your network and try again.'
      setAlert({ type: 'error', message: msg })
      showError(msg, 'Profile Update Failed')
    } finally {
      setIsSaving(false)
    }
  }

  const handleDiscardChanges = () => {
    setFormData(initialFormState)
    setAvatarUrl(initialAvatarUrl)
    setErrors({})
    setAlert(null)
  }

  return (
    <div className="bg-[#090909] text-white min-h-screen pb-24 antialiased selection:bg-[#f5c518] selection:text-[#090909]">

      <main className="max-w-5xl mx-auto px-4 sm:px-6 pt-6 sm:pt-8 relative z-10 space-y-5 sm:space-y-6">

        {/* Breadcrumb Navigation */}
        <div className="flex items-center justify-between gap-3">
          <Link
            to="/profile"
            className="inline-flex items-center gap-2 text-xs font-mono font-bold text-[#A3A3A3] hover:text-[#f5c518] uppercase tracking-wider transition-colors group"
          >
            <ArrowLeft className="w-4 h-4 transition-transform group-hover:-translate-x-0.5" />
            <span>RETURN TO PROFILE</span>
          </Link>

          <span className="text-[10px] font-mono font-extrabold uppercase px-2.5 py-1 bg-[#141414] border border-[#f5c518]/35 text-[#f5c518] rounded-none tracking-wider">
            FREE FIRE INDIA ONLY
          </span>
        </div>

        <PlayerHubNav />

        {/* Page Header */}
        <div className="border-b border-white/10 pb-5 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-[11px] font-headline font-bold uppercase tracking-[0.2em] text-[#A3A3A3]">
              <span className="w-5 h-[2px] bg-[#f5c518]" aria-hidden="true" />
              <span>PLAYER IDENTITY</span>
            </div>
            <h1 className="font-headline text-3xl sm:text-4xl font-black text-white uppercase tracking-tight leading-none">
              EDIT <em className="text-[#f5c518] italic">PROFILE.</em>
            </h1>
            <p className="text-xs font-sans text-[#A3A3A3]">
              Manage competitive handle, Free Fire India player credentials, and verified evidence.
            </p>
          </div>

          {/* Unsaved Changes Indicator */}
          {isDirty && (
            <div className="flex items-center gap-2 px-3 py-1.5 bg-[#f5c518]/10 border border-[#f5c518]/40 rounded-none text-[11px] font-mono font-bold text-[#f5c518] animate-pulse self-start sm:self-auto">
              <Sparkles className="w-3.5 h-3.5" />
              <span>UNSAVED CHANGES</span>
            </div>
          )}
        </div>

        {alert && <AuthAlert type={alert.type} message={alert.message} />}

        {/* Desktop 2-Column Responsive Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">

          {/* LEFT COLUMN: Identity Preview Card */}
          <aside className="lg:col-span-4 space-y-4">
            <div className="bg-[#141414] border border-white/10 border-t-2 border-t-[#f5c518] rounded-none p-5 relative overflow-hidden">
              <div className="flex flex-col items-center text-center space-y-3">

                {/* Avatar with Upload Action */}
                <div className="relative group">
                  <div className="w-24 h-24 rounded-none overflow-hidden border-2 border-white/15 group-hover:border-[#f5c518] transition-all bg-[#181818] flex items-center justify-center">
                    {avatarUrl ? (
                      <img
                        src={avatarUrl}
                        alt="Player Avatar"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-2xl font-bold font-mono text-[#f5c518] bg-[#181818]">
                        {(formData.username || 'P')[0]?.toUpperCase()}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setIsAvatarModalOpen(true)}
                    className="absolute inset-0 rounded-none bg-[#090909]/80 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center text-white gap-1 cursor-pointer"
                    title="Change Avatar Photo"
                  >
                    <Camera className="w-5 h-5 text-[#f5c518]" />
                    <span className="text-[9px] font-mono font-bold uppercase tracking-wider">CHANGE</span>
                  </button>
                </div>

                {/* Name & Tier */}
                <div className="space-y-1.5 w-full">
                  <h2 className="font-headline text-xl font-black text-white uppercase tracking-tight truncate">
                    {formData.username || 'UNNAMED PLAYER'}
                  </h2>

                  {/* Badges Container */}
                  <div className="flex items-center justify-center gap-1.5 flex-wrap">
                    {/* Verification Status Badge (Read-Only) */}
                    {verificationStatus === 'Verified' && (
                      <span className="px-2 py-0.5 rounded-none text-[10px] font-mono font-bold bg-[#10b981]/15 text-[#10b981] border border-[#10b981]/40 uppercase flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" />
                        VERIFIED
                      </span>
                    )}
                    {verificationStatus === 'Pending' && (
                      <span className="px-2 py-0.5 rounded-none text-[10px] font-mono font-bold bg-[#f5c518]/15 text-[#f5c518] border border-[#f5c518]/40 uppercase flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        PENDING
                      </span>
                    )}
                    {verificationStatus === 'Requires Re-upload' && (
                      <span className="px-2 py-0.5 rounded-none text-[10px] font-mono font-bold bg-[#EF4444]/15 text-[#EF4444] border border-[#EF4444]/40 uppercase flex items-center gap-1">
                        <AlertCircle className="w-3 h-3" />
                        RE-UPLOAD
                      </span>
                    )}
                    {verificationStatus === 'Unverified' && (
                      <span className="px-2 py-0.5 rounded-none text-[10px] font-mono font-bold bg-[#181818] text-[#A3A3A3] border border-white/10 uppercase">
                        UNVERIFIED
                      </span>
                    )}

                    {/* PRO Badge (Read-Only) */}
                    <span className={`px-2 py-0.5 rounded-none text-[10px] font-mono font-bold uppercase ${isPro
                        ? 'bg-[#f29a38]/15 text-[#f29a38] border border-[#f29a38]/40'
                        : 'bg-[#181818] text-[#71717A] border border-white/10'
                      }`}>
                      {isPro ? 'PRO TIER' : 'STANDARD'}
                    </span>
                  </div>
                </div>

                {/* Identity Quick Data Strip */}
                <div className="w-full pt-3 border-t border-white/10 space-y-2 text-left text-xs font-mono">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] text-[#71717A] uppercase">FF MAX UID</span>
                    <span className="text-[#f5c518] font-bold tracking-wider">
                      {formData.freeFireUid || 'NOT SET'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-[10px] text-[#71717A] uppercase">EMAIL</span>
                    <span className="text-[#A3A3A3] truncate max-w-[140px] text-[11px]">
                      {user?.email || 'N/A'}
                    </span>
                  </div>
                </div>

                {/* Avatar Action Trigger */}
                <button
                  type="button"
                  onClick={() => setIsAvatarModalOpen(true)}
                  className="w-full py-2.5 bg-[#181818] hover:bg-[#f5c518] border border-white/15 hover:border-[#f5c518] text-[#f5c518] hover:text-[#090909] rounded-none text-xs font-headline font-bold uppercase tracking-wider transition-all flex items-center justify-center gap-2 cursor-pointer min-h-[40px]"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>UPLOAD AVATAR</span>
                </button>

              </div>
            </div>

            {/* Profile Guidelines Box */}
            <div className="p-4 bg-[#141414] border border-white/10 rounded-none text-xs space-y-2 text-[#A3A3A3]">
              <div className="flex items-center gap-1.5 text-white font-headline font-bold text-xs uppercase tracking-wider">
                <Shield className="w-3.5 h-3.5 text-[#f5c518]" />
                <span>COMPLIANCE RULES</span>
              </div>
              <ul className="list-disc list-inside space-y-1 text-[11px] font-sans">
                <li>Free Fire India UID must match your in-game profile.</li>
                <li>Display name edits must be unique across players.</li>
                <li>Modifying verified UID triggers administrative re-audit.</li>
                <li>Avatars must adhere to community guidelines.</li>
              </ul>
            </div>
          </aside>

          {/* RIGHT COLUMN: Edit Form */}
          <div className="lg:col-span-8 space-y-6">
            <form onSubmit={handleSaveProfile} noValidate className="space-y-6">

              {/* SECTION: GENERAL IDENTITY */}
              <div className="bg-[#141414] border border-white/10 border-t-2 border-t-[#f5c518] rounded-none p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-white/10 pb-3">
                  <div className="flex items-center gap-2">
                    <User className="w-4 h-4 text-[#f5c518]" />
                    <span className="font-headline text-sm font-bold text-white uppercase tracking-wider">
                      GENERAL IDENTITY
                    </span>
                  </div>
                  <span className="text-[10px] font-mono text-[#71717A] uppercase">STEP 1 OF 3</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Display Name */}
                  <FormInput
                    label="DISPLAY NAME"
                    name="username"
                    value={formData.username}
                    onChange={handleChange}
                    error={errors.username}
                    required
                    maxLength={50}
                    showCount
                    placeholder="Enter IGN / Player Name"
                    icon={User}
                  />

                  {/* Primary Auth Email (Read-Only) */}
                  <div className="space-y-1.5 text-left">
                    <div className="flex items-center justify-between">
                      <label className="block font-label-md text-[11px] font-bold text-[#A3A3A3] uppercase tracking-wider">
                        PRIMARY AUTH EMAIL
                      </label>
                      <span className="text-[9px] font-mono font-bold text-[#71717A] uppercase flex items-center gap-1">
                        <Lock className="w-2.5 h-2.5" />
                        READ ONLY
                      </span>
                    </div>
                    <div className="relative rounded-none shadow-sm">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#71717A]">
                        <Lock className="w-4 h-4" />
                      </div>
                      <input
                        type="email"
                        value={user?.email || ''}
                        disabled
                        readOnly
                        aria-readonly="true"
                        className="w-full bg-[#181818] border border-white/10 rounded-none py-2.5 pl-10 pr-3 text-xs font-mono text-[#A3A3A3] cursor-not-allowed select-none"
                      />
                    </div>
                    <p className="text-[10px] text-[#71717A] font-sans">
                      Linked to authentication provider. Managed under Security &amp; Auth.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Free Fire India UID */}
                  <FormInput
                    label="FREE FIRE INDIA UID"
                    name="freeFireUid"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={10}
                    showCount
                    value={formData.freeFireUid}
                    onChange={handleChange}
                    error={errors.freeFireUid}
                    placeholder="10-digit Character UID"
                    icon={Gamepad2}
                  />

                  {/* Phone Number */}
                  <div className="space-y-1.5 text-left">
                    <FormInput
                      label="PHONE NUMBER"
                      name="phone"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={10}
                      showCount
                      prefix="+91"
                      value={formData.phone}
                      onChange={handleChange}
                      error={errors.phone}
                      placeholder="10-digit Mobile Number"
                      icon={Phone}
                    />
                    <p className="text-[10px] text-[#71717A] font-sans">
                      Used for match room alerts. Does not confer verified identity badge.
                    </p>
                  </div>
                </div>
              </div>

              {/* SECTION: IN-GAME PROFILE EVIDENCE PROOF */}
              <div className="bg-[#141414] border border-white/10 border-t-2 border-t-[#f5c518] rounded-none p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/10 pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-[#f5c518]" />
                      <span className="font-headline text-sm font-bold text-white uppercase tracking-wider">
                        FREE FIRE IN-GAME PROFILE EVIDENCE
                      </span>
                    </div>
                    <p className="text-[11px] text-[#A3A3A3] mt-0.5 font-sans">
                      Upload your in-game profile screenshot for authoritative administrator verification.
                    </p>
                  </div>

                  {/* Verification Badge */}
                  <div className="shrink-0">
                    {verificationStatus === 'Verified' && (
                      <span className="px-2.5 py-1 rounded-none text-[10px] font-mono font-bold bg-[#10b981]/15 text-[#10b981] border border-[#10b981]/40 uppercase flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" />
                        Verified by Admin
                      </span>
                    )}
                    {verificationStatus === 'Pending' && (
                      <span className="px-2.5 py-1 rounded-none text-[10px] font-mono font-bold bg-[#f5c518]/15 text-[#f5c518] border border-[#f5c518]/40 uppercase flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        Pending Verification
                      </span>
                    )}
                    {verificationStatus === 'Requires Re-upload' && (
                      <span className="px-2.5 py-1 rounded-none text-[10px] font-mono font-bold bg-[#EF4444]/15 text-[#EF4444] border border-[#EF4444]/40 uppercase flex items-center gap-1">
                        <AlertCircle className="w-3 h-3" />
                        Re-upload Required
                      </span>
                    )}
                    {verificationStatus === 'Rejected' && (
                      <span className="px-2.5 py-1 rounded-none text-[10px] font-mono font-bold bg-[#EF4444]/15 text-[#EF4444] border border-[#EF4444]/40 uppercase flex items-center gap-1">
                        <AlertCircle className="w-3 h-3" />
                        Proof Rejected
                      </span>
                    )}
                  </div>
                </div>

                {/* Rejection / Feedback Alert */}
                {proofEvidence && (proofEvidence.status === 'REJECTED' || proofEvidence.status === 'REQUIRES_REUPLOAD') && proofEvidence.rejection_reason && (
                  <div className="p-3 bg-[#EF4444]/10 border border-[#EF4444]/30 rounded-none text-xs text-[#EF4444] space-y-1">
                    <span className="font-mono font-bold block uppercase text-[10px]">ADMIN AUDIT FEEDBACK:</span>
                    <p className="font-sans">{proofEvidence.rejection_reason}</p>
                  </div>
                )}

                {/* Screenshot Preview & Upload Controls */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                  <div className="sm:col-span-5 aspect-video bg-[#181818] border border-white/10 rounded-none overflow-hidden flex items-center justify-center relative">
                    {proofPreviewUrl ? (
                      <img
                        src={proofPreviewUrl}
                        alt="Free Fire Profile Proof"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="text-center p-3 space-y-1 text-[#A3A3A3]">
                        <FileImage className="w-6 h-6 mx-auto opacity-60" />
                        <span className="text-[10px] font-mono block">No screenshot uploaded</span>
                      </div>
                    )}
                  </div>

                  <div className="sm:col-span-7 space-y-3">
                    <label className="text-[11px] font-mono font-bold text-[#A3A3A3] uppercase block">
                      {proofEvidence ? 'REPLACE / RE-UPLOAD SCREENSHOT' : 'UPLOAD IN-GAME SCREENSHOT'}
                    </label>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <label className="px-3.5 py-2 bg-[#181818] border border-white/15 hover:border-[#f5c518] text-white hover:text-[#f5c518] rounded-none text-xs font-headline font-bold uppercase tracking-wider transition-all cursor-pointer flex items-center gap-2">
                        <Upload className="w-3.5 h-3.5" />
                        <span>{stagedFile ? 'CHANGE SCREENSHOT' : 'SELECT SCREENSHOT'}</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/jpg,image/webp"
                          onChange={handleProofFileChange}
                          disabled={isProofUploading}
                          className="hidden"
                        />
                      </label>

                      {stagedFile && (
                        <button
                          type="button"
                          onClick={handleSubmitProof}
                          disabled={isProofUploading}
                          className="px-3.5 py-2 bg-[#f5c518] hover:bg-[#ffdc4b] active:bg-[#f29a38] text-[#090909] font-headline font-bold uppercase tracking-wider rounded-none text-xs transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>{isProofUploading ? 'UPLOADING...' : 'SUBMIT PROOF'}</span>
                        </button>
                      )}

                      {stagedFile && (
                        <button
                          type="button"
                          onClick={handleCancelStagedFile}
                          disabled={isProofUploading}
                          className="px-2.5 py-2 bg-[#181818] border border-white/15 hover:border-[#EF4444] hover:text-[#EF4444] rounded-none text-xs font-headline font-bold uppercase tracking-wider transition-all flex items-center gap-1 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>CANCEL</span>
                        </button>
                      )}
                    </div>

                    <p className="text-[10px] text-[#71717A] font-sans">
                      Accepted formats: PNG, JPG, WEBP (Max 10 MB). Screenshot must clearly display player IGN and 10-digit UID.
                    </p>
                    {proofError && (
                      <p className="text-[11px] text-[#EF4444] font-medium" role="alert">{proofError}</p>
                    )}
                  </div>
                </div>
              </div>

              {/* SECTION: SOCIALS & BIO */}
              <div className="bg-[#141414] border border-white/10 border-t-2 border-t-[#f5c518] rounded-none p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-white/10 pb-3">
                  <div className="flex items-center gap-2">
                    <Link2 className="w-4 h-4 text-[#f5c518]" />
                    <span className="font-headline text-sm font-bold text-white uppercase tracking-wider">
                      SOCIALS &amp; PLAYER BIO
                    </span>
                  </div>
                  <span className="text-[10px] font-mono text-[#71717A] uppercase">STEP 3 OF 3</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <FormInput
                    label="INSTAGRAM HANDLE"
                    name="instagram"
                    value={formData.instagram}
                    onChange={handleChange}
                    error={errors.instagram}
                    placeholder="@player_name"
                    icon={Link2}
                  />

                  <FormInput
                    label="WHATSAPP CHANNEL LINK"
                    name="whatsappChannel"
                    value={formData.whatsappChannel}
                    onChange={handleChange}
                    error={errors.whatsappChannel}
                    placeholder="https://whatsapp.com/channel/..."
                    icon={MessageSquare}
                  />
                </div>

                <div className="space-y-1.5 text-left">
                  <div className="flex items-center justify-between">
                    <label className="block font-label-md text-[11px] font-bold text-[#A3A3A3] uppercase tracking-wider">
                      PLAYER BIO
                    </label>
                    <span className="text-[10px] font-mono font-bold text-[#A3A3A3]">
                      {formData.bio.length}/200
                    </span>
                  </div>
                  <textarea
                    name="bio"
                    value={formData.bio}
                    onChange={handleChange}
                    rows={3}
                    maxLength={200}
                    placeholder="Competitive roles, favorite guns, or team accolades..."
                    className="w-full bg-[#181818] border border-white/10 rounded-none p-3 text-xs font-sans text-white placeholder-[#71717A] focus:border-[#f5c518] focus:outline-none transition-colors"
                  ></textarea>
                  {errors.bio && (
                    <p className="text-[11px] text-[#EF4444]" role="alert">{errors.bio}</p>
                  )}
                </div>
              </div>

              {/* STICKY SAVE / CANCEL BAR */}
              <div className="sticky bottom-4 z-30 p-4 bg-[#141414]/95 backdrop-blur-md border border-white/10 border-t-2 border-t-[#f5c518] rounded-none shadow-[0_20px_50px_rgba(0,0,0,0.85)] flex flex-col sm:flex-row items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs font-mono">
                  {isDirty ? (
                    <span className="text-[#f5c518] font-bold flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" />
                      UNSAVED MODIFICATIONS DETECTED
                    </span>
                  ) : (
                    <span className="text-[#71717A] font-medium flex items-center gap-1.5">
                      <Check className="w-3.5 h-3.5 text-[#10b981]" />
                      PROFILE IS UP TO DATE
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-3 w-full sm:w-auto">
                  {isDirty && (
                    <button
                      type="button"
                      onClick={handleDiscardChanges}
                      disabled={isSaving}
                      className="px-4 py-2.5 bg-[#181818] border border-white/15 hover:border-[#EF4444] hover:text-[#EF4444] text-xs font-headline font-bold uppercase tracking-wider rounded-none transition-all cursor-pointer disabled:opacity-50"
                    >
                      DISCARD
                    </button>
                  )}

                  <Link
                    to="/profile"
                    className="px-4 py-2.5 bg-[#181818] border border-white/15 hover:border-white/40 text-xs font-headline font-bold uppercase tracking-wider rounded-none text-[#A3A3A3] hover:text-white transition-all text-center flex-1 sm:flex-none"
                  >
                    CANCEL
                  </Link>

                  <LoadingButton
                    type="submit"
                    loading={isSaving}
                    disabled={!isDirty || isSaving}
                    className="flex-1 sm:flex-none px-6 py-2.5 bg-[#f5c518] hover:bg-[#ffdc4b] active:bg-[#f29a38] text-[#090909] font-headline font-extrabold uppercase tracking-wider rounded-none text-xs transition-all flex items-center justify-center gap-2 min-h-[40px] disabled:opacity-40 disabled:cursor-not-allowed disabled:shadow-none cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>SAVE CHANGES</span>
                  </LoadingButton>
                </div>
              </div>

            </form>
          </div>

        </div>

      </main>

      {/* Avatar Image Selection Modal */}
      <AvatarUploadModal
        isOpen={isAvatarModalOpen}
        onClose={() => setIsAvatarModalOpen(false)}
        onSave={handleAvatarSave}
        isUploading={isAvatarUploading}
      />
    </div>
  )
}
