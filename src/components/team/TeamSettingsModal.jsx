import { useState, useEffect } from 'react'
import { X, Settings, AlertCircle, Save, Info } from 'lucide-react'
import { updatePlayerTeam } from '../../services/teamService'
import { MiniMJLoader } from '../AuthLoader'

/**
 * Modal dialog for editing squad profile settings (Captain or Admin only).
 * Disallows mutation of security fields (status, captain_id, max_members).
 */
export default function TeamSettingsModal({ isOpen, onClose, team, onSuccess }) {
  if (!isOpen || !team) return null

  return (
    <TeamSettingsModalBody
      key={`${team.id}-${team.updated_at || team.name || ''}`}
      onClose={onClose}
      team={team}
      onSuccess={onSuccess}
    />
  )
}

function TeamSettingsModalBody({ onClose, team, onSuccess }) {
  const [name, setName] = useState(team.name || '')
  const [tag, setTag] = useState(team.tag || '')
  const [description, setDescription] = useState(team.description || '')
  const [isRecruiting, setIsRecruiting] = useState(team.is_recruiting !== false)
  const [logoUrl, setLogoUrl] = useState(team.logo_url || '')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorBanner, setErrorBanner] = useState(null)
  const [validationErrors, setValidationErrors] = useState({})

  // Escape key close
  useEffect(() => {
    function handleKeyDown(e) {
      if (e.key === 'Escape' && !isSubmitting) {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isSubmitting, onClose])

  const validateForm = () => {
    const errors = {}
    const cleanName = name.trim()
    if (!cleanName) {
      errors.name = 'Squad name is required.'
    } else if (cleanName.length < 3 || cleanName.length > 30) {
      errors.name = 'Squad name must be between 3 and 30 characters.'
    }

    if (tag.trim() && !/^[A-Za-z0-9]{2,5}$/.test(tag.trim())) {
      errors.tag = 'Squad tag must be 2 to 5 alphanumeric characters.'
    }

    if (description.trim() && description.trim().length > 250) {
      errors.description = 'Description cannot exceed 250 characters.'
    }

    setValidationErrors(errors)
    return Object.keys(errors).length === 0
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setErrorBanner(null)

    if (!validateForm()) return

    setIsSubmitting(true)
    try {
      const res = await updatePlayerTeam({
        teamId: team.id,
        name: name.trim(),
        tag: tag.trim() ? tag.trim().toUpperCase() : null,
        description: description.trim() || null,
        isRecruiting,
        logoUrl: logoUrl.trim() || null,
      })

      if (res.success) {
        onSuccess(res)
        onClose()
      } else {
        setErrorBanner(res.error || 'Failed to update squad settings.')
      }
    } catch (err) {
      setErrorBanner(err.message || 'An unexpected error occurred.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="team-settings-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md overflow-y-auto animate-fadeIn"
      onClick={() => {
        if (!isSubmitting) onClose()
      }}
    >
      <div
        className="relative w-full max-w-lg bg-[#141414] border border-white/15 border-t-2 border-t-[#f5c518] rounded-none shadow-2xl overflow-hidden my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-4 sm:p-6 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-none bg-[#f5c518]/10 border border-[#f5c518]/30 flex items-center justify-center text-[#f5c518]">
              <Settings className="w-5 h-5" />
            </div>
            <div>
              <h2 id="team-settings-title" className="text-lg sm:text-xl font-headline font-bold text-white tracking-wide">
                Squad Settings
              </h2>
              <p className="text-xs text-[#A3A3A3]">Manage identity, recruiting status, and profile</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close dialog"
            className="w-11 h-11 min-h-[44px] min-w-[44px] rounded-none bg-[#181818] border border-white/15 flex items-center justify-center text-[#A3A3A3] hover:text-white hover:border-[#f5c518]/50 transition-colors disabled:opacity-50 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-4 sm:space-y-5">
          {errorBanner && (
            <div
              role="alert"
              className="p-3.5 rounded-none bg-red-950/40 border border-red-500/40 text-red-200 text-xs flex items-start gap-2.5 animate-fadeIn"
            >
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <div className="flex-1 font-body">{errorBanner}</div>
            </div>
          )}

          {/* Squad Name */}
          <div className="space-y-1.5">
            <label htmlFor="settings-team-name" className="block text-xs font-headline font-bold uppercase tracking-wider text-[#A3A3A3]">
              Squad Name <span className="text-[#f5c518]">*</span>
            </label>
            <input
              id="settings-team-name"
              type="text"
              required
              maxLength={30}
              disabled={isSubmitting}
              value={name}
              onChange={(e) => {
                setName(e.target.value)
                if (validationErrors.name) setValidationErrors((prev) => ({ ...prev, name: null }))
              }}
              placeholder="Squad display name"
              className={`w-full min-h-[44px] px-3.5 py-2.5 bg-[#181818] rounded-none border text-sm text-white focus:outline-none focus:ring-1 focus:ring-[#f5c518] transition-all ${
                validationErrors.name ? 'border-red-500/70 focus:border-red-500' : 'border-white/15 focus:border-[#f5c518]'
              }`}
            />
            {validationErrors.name && <p className="text-[11px] text-red-400">{validationErrors.name}</p>}
          </div>

          {/* Squad Tag */}
          <div className="space-y-1.5">
            <label htmlFor="settings-team-tag" className="block text-xs font-headline font-bold uppercase tracking-wider text-[#A3A3A3]">
              Squad Tag
            </label>
            <input
              id="settings-team-tag"
              type="text"
              maxLength={5}
              disabled={isSubmitting}
              value={tag}
              onChange={(e) => {
                setTag(e.target.value.toUpperCase())
                if (validationErrors.tag) setValidationErrors((prev) => ({ ...prev, tag: null }))
              }}
              placeholder="e.g. PHX"
              className={`w-full min-h-[44px] px-3.5 py-2.5 bg-[#181818] rounded-none border text-sm text-white font-mono uppercase focus:outline-none focus:ring-1 focus:ring-[#f5c518] transition-all ${
                validationErrors.tag ? 'border-red-500/70 focus:border-red-500' : 'border-white/15 focus:border-[#f5c518]'
              }`}
            />
            {validationErrors.tag && <p className="text-[11px] text-red-400">{validationErrors.tag}</p>}
          </div>

          {/* Motto / Bio */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="settings-team-desc" className="block text-xs font-headline font-bold uppercase tracking-wider text-[#A3A3A3]">
                Squad Motto / Bio
              </label>
              <span className="text-[10px] text-[#A3A3A3]">{description.length}/250</span>
            </div>
            <textarea
              id="settings-team-desc"
              rows={3}
              maxLength={250}
              disabled={isSubmitting}
              value={description}
              onChange={(e) => {
                setDescription(e.target.value)
                if (validationErrors.description) setValidationErrors((prev) => ({ ...prev, description: null }))
              }}
              placeholder="Squad description..."
              className="w-full px-3.5 py-2.5 bg-[#181818] rounded-none border border-white/15 text-sm text-white focus:outline-none focus:border-[#f5c518] focus:ring-1 focus:ring-[#f5c518] transition-all resize-none"
            />
          </div>

          {/* Logo URL */}
          <div className="space-y-1.5">
            <label htmlFor="settings-logo-url" className="block text-xs font-headline font-bold uppercase tracking-wider text-[#A3A3A3]">
              Squad Emblem URL
            </label>
            <input
              id="settings-logo-url"
              type="url"
              disabled={isSubmitting}
              value={logoUrl}
              onChange={(e) => setLogoUrl(e.target.value)}
              placeholder="https://example.com/logo.png"
              className="w-full min-h-[44px] px-3.5 py-2.5 bg-[#181818] rounded-none border border-white/15 text-sm text-white placeholder-[#71717A] focus:outline-none focus:border-[#f5c518] focus:ring-1 focus:ring-[#f5c518] transition-all"
            />
            <p className="text-[11px] text-[#A3A3A3]">Enter an image URL for your squad emblem (Direct file upload will be introduced in future storage phase).</p>
          </div>

          {/* Recruitment Toggle */}
          <div className="flex items-center justify-between p-3.5 rounded-none bg-[#181818] border border-white/10">
            <div>
              <span className="block text-xs font-headline font-bold uppercase tracking-wider text-white">
                Roster Recruitment
              </span>
              <span className="text-[11px] text-[#A3A3A3]">
                {isRecruiting ? 'Accepting player applications & open for scrims' : 'Roster is locked / closed to recruitment'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsRecruiting(!isRecruiting)}
              aria-pressed={isRecruiting}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-none border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                isRecruiting ? 'bg-[#f5c518]' : 'bg-white/20'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-none bg-[#090909] shadow ring-0 transition duration-200 ease-in-out ${
                  isRecruiting ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* Immutable Security Notice */}
          <div className="p-3 rounded-none bg-[#181818] border border-white/10 flex items-start gap-2.5 text-xs text-[#A3A3A3]">
            <Info className="w-4 h-4 text-[#f5c518] shrink-0 mt-0.5" />
            <p>
              Captain assignment and maximum roster capacity (6 players) are server-authoritative and cannot be modified here. Use <strong className="text-white">Transfer Ownership</strong> to reassign captaincy.
            </p>
          </div>

          {/* Actions */}
          <div className="flex flex-col-reverse sm:flex-row items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-none border border-white/15 bg-[#181818] text-[#D4D4D8] font-headline font-semibold text-xs uppercase tracking-wider hover:bg-white/10 transition-colors disabled:opacity-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full sm:w-auto min-h-[44px] px-6 py-2.5 rounded-none bg-[#f5c518] text-[#090909] font-headline font-bold text-xs uppercase tracking-wider hover:bg-[#ffdc4b] active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <MiniMJLoader size="sm" variant="dark" label="Saving settings" />
                  <span>Saving Changes...</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  <span>Save Settings</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
