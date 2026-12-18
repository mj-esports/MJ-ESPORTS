import { useState, useEffect } from 'react'
import { X, Shield, AlertCircle, Sparkles, Info } from 'lucide-react'
import { createPlayerTeam } from '../../services/teamService'
import { MiniMJLoader } from '../AuthLoader'

/**
 * Modal dialog for creating a permanent Free Fire India player squad.
 * Caller is authoritatively designated as Captain by the backend RPC.
 */
export default function CreateTeamModal({
  isOpen,
  onClose,
  onSuccess,
  defaultGameUid = '',
  defaultTeamType = 'squad',
}) {
  if (!isOpen) return null

  const normalizedDefaultType = defaultTeamType === 'duo' ? 'duo' : 'squad'

  return (
    <CreateTeamModalBody
      key={`${defaultGameUid || 'create-team'}-${normalizedDefaultType}`}
      onClose={onClose}
      onSuccess={onSuccess}
      defaultGameUid={defaultGameUid}
      defaultTeamType={normalizedDefaultType}
    />
  )
}

function CreateTeamModalBody({ onClose, onSuccess, defaultGameUid, defaultTeamType = 'squad' }) {
  const [teamType, setTeamType] = useState(defaultTeamType === 'duo' ? 'duo' : 'squad')
  const [name, setName] = useState('')
  const [tag, setTag] = useState('')
  const [description, setDescription] = useState('')
  const [gameUid, setGameUid] = useState(defaultGameUid || '')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorBanner, setErrorBanner] = useState(null)
  const [validationErrors, setValidationErrors] = useState({})

  const isDuo = teamType === 'duo'
  const formatLabel = isDuo ? 'Duo' : 'Squad'

  // Keyboard Escape handler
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

    if (tag.trim()) {
      if (!/^[A-Za-z0-9]{2,5}$/.test(tag.trim())) {
        errors.tag = 'Squad tag must be 2 to 5 alphanumeric characters.'
      }
    }

    if (description.trim() && description.trim().length > 250) {
      errors.description = 'Description cannot exceed 250 characters.'
    }

    const cleanUid = gameUid.trim()
    if (!cleanUid) {
      errors.gameUid = 'Free Fire India Character UID is required.'
    } else if (!/^[0-9]{10}$/.test(cleanUid)) {
      errors.gameUid = 'Free Fire India UID must be exactly 10 digits.'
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
      const res = await createPlayerTeam({
        name: name.trim(),
        tag: tag.trim() ? tag.trim().toUpperCase() : null,
        description: description.trim() || null,
        gameUid: gameUid.trim(),
        teamType,
      })

      if (res.success) {
        onSuccess(res)
        onClose()
      } else {
        setErrorBanner(res.error || 'Failed to create squad. Please try again.')
      }
    } catch (err) {
      setErrorBanner(err.message || 'An unexpected error occurred while creating squad.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-team-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md overflow-y-auto animate-fadeIn"
      onClick={() => {
        if (!isSubmitting) onClose()
      }}
    >
      <div
        className="relative w-full max-w-lg bg-[#141414] border border-white/15 border-t-2 border-t-[#f5c518] rounded-none overflow-hidden my-auto shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between p-4 sm:p-6 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-none bg-[#f5c518]/10 border border-[#f5c518]/30 flex items-center justify-center text-[#f5c518]">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <h2 id="create-team-title" className="text-lg sm:text-xl font-headline font-bold text-white tracking-wide">
                Form Free Fire {formatLabel}
              </h2>
              <p className="text-xs text-[#A3A3A3]">
                Create your permanent esports {isDuo ? 'duo' : 'squad'} roster
              </p>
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

          {/* Team Format Selector */}
          <div className="space-y-1.5">
            <span className="block text-xs font-headline font-bold uppercase tracking-wider text-[#A3A3A3]">
              Team Format <span className="text-[#f5c518]">*</span>
            </span>
            <div className="grid grid-cols-2 gap-2.5" role="radiogroup" aria-label="Team Format">
              <button
                type="button"
                role="radio"
                aria-checked={teamType === 'squad'}
                disabled={isSubmitting}
                onClick={() => setTeamType('squad')}
                className={`min-h-[44px] px-3.5 py-2.5 rounded-none border text-left transition-colors cursor-pointer disabled:opacity-50 ${
                  teamType === 'squad'
                    ? 'bg-[#f5c518]/15 border-[#f5c518] text-white'
                    : 'bg-[#181818] border-white/15 text-[#A3A3A3] hover:border-white/30 hover:text-white'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-headline font-bold text-xs uppercase tracking-wider">SQUAD</span>
                  <span className="text-[10px] font-mono text-[#f5c518] font-bold">6 SLOTS</span>
                </div>
                <p className="text-[10px] text-[#A3A3A3] mt-0.5">4 starters + 2 substitutes</p>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={teamType === 'duo'}
                disabled={isSubmitting}
                onClick={() => setTeamType('duo')}
                className={`min-h-[44px] px-3.5 py-2.5 rounded-none border text-left transition-colors cursor-pointer disabled:opacity-50 ${
                  teamType === 'duo'
                    ? 'bg-[#f5c518]/15 border-[#f5c518] text-white'
                    : 'bg-[#181818] border-white/15 text-[#A3A3A3] hover:border-white/30 hover:text-white'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-headline font-bold text-xs uppercase tracking-wider">DUO</span>
                  <span className="text-[10px] font-mono text-[#f5c518] font-bold">3 SLOTS</span>
                </div>
                <p className="text-[10px] text-[#A3A3A3] mt-0.5">2 starters + 1 substitute</p>
              </button>
            </div>
          </div>

          {/* Squad Name */}
          <div className="space-y-1.5">
            <label htmlFor="team-name" className="block text-xs font-headline font-bold uppercase tracking-wider text-[#A3A3A3]">
              {formatLabel} Name <span className="text-[#f5c518]">*</span>
            </label>
            <input
              id="team-name"
              type="text"
              required
              maxLength={30}
              disabled={isSubmitting}
              value={name}
              onChange={(e) => {
                setName(e.target.value)
                if (validationErrors.name) setValidationErrors((prev) => ({ ...prev, name: null }))
              }}
              placeholder="e.g. Phoenix Rising"
              className={`w-full min-h-[44px] px-3.5 py-2.5 bg-[#181818] rounded-none border text-sm text-white placeholder-[#71717A] focus:outline-none focus:ring-1 focus:ring-[#f5c518] transition-all ${validationErrors.name ? 'border-red-500/70 focus:border-red-500' : 'border-white/15 focus:border-[#f5c518]'
                }`}
            />
            {validationErrors.name ? (
              <p className="text-[11px] text-red-400">{validationErrors.name}</p>
            ) : (
              <p className="text-[11px] text-[#A3A3A3]">3–30 characters, case-insensitive unique</p>
            )}
          </div>

          {/* Squad Tag & Free Fire UID Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {/* Squad Tag */}
            <div className="space-y-1.5">
              <label htmlFor="team-tag" className="block text-xs font-headline font-bold uppercase tracking-wider text-[#A3A3A3]">
                {formatLabel} Tag
              </label>
              <input
                id="team-tag"
                type="text"
                maxLength={5}
                disabled={isSubmitting}
                value={tag}
                onChange={(e) => {
                  setTag(e.target.value.toUpperCase())
                  if (validationErrors.tag) setValidationErrors((prev) => ({ ...prev, tag: null }))
                }}
                placeholder="e.g. PHX"
                className={`w-full min-h-[44px] px-3.5 py-2.5 bg-[#181818] rounded-none border text-sm text-white uppercase font-mono placeholder-[#71717A] focus:outline-none focus:ring-1 focus:ring-[#f5c518] transition-all ${validationErrors.tag ? 'border-red-500/70 focus:border-red-500' : 'border-white/15 focus:border-[#f5c518]'
                  }`}
              />
              {validationErrors.tag ? (
                <p className="text-[11px] text-red-400">{validationErrors.tag}</p>
              ) : (
                <p className="text-[11px] text-[#A3A3A3]">2–5 alphanumeric chars</p>
              )}
            </div>

            {/* Free Fire India UID */}
            <div className="space-y-1.5">
              <label htmlFor="game-uid" className="block text-xs font-headline font-bold uppercase tracking-wider text-[#A3A3A3]">
                Captain FF UID <span className="text-[#f5c518]">*</span>
              </label>
              <input
                id="game-uid"
                type="text"
                inputMode="numeric"
                maxLength={10}
                required
                disabled={isSubmitting}
                value={gameUid}
                onChange={(e) => {
                  const cleaned = e.target.value.replace(/\D/g, '').slice(0, 10)
                  setGameUid(cleaned)
                  if (validationErrors.gameUid) setValidationErrors((prev) => ({ ...prev, gameUid: null }))
                }}
                placeholder="10-digit Character UID"
                className={`w-full min-h-[44px] px-3.5 py-2.5 bg-[#181818] rounded-none border text-sm text-white font-mono placeholder-[#71717A] focus:outline-none focus:ring-1 focus:ring-[#f5c518] transition-all ${validationErrors.gameUid ? 'border-red-500/70 focus:border-red-500' : 'border-white/15 focus:border-[#f5c518]'
                  }`}
              />
              {validationErrors.gameUid ? (
                <p className="text-[11px] text-red-400">{validationErrors.gameUid}</p>
              ) : (
                <p className="text-[11px] text-[#A3A3A3]">Exact 10 numeric digits</p>
              )}
            </div>
          </div>

          {/* Squad Description / Motto */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="team-desc" className="block text-xs font-headline font-bold uppercase tracking-wider text-[#A3A3A3]">
                {formatLabel} Motto / Bio
              </label>
              <span className="text-[10px] text-[#A3A3A3]">{description.length}/250</span>
            </div>
            <textarea
              id="team-desc"
              rows={3}
              maxLength={250}
              disabled={isSubmitting}
              value={description}
              onChange={(e) => {
                setDescription(e.target.value)
                if (validationErrors.description) setValidationErrors((prev) => ({ ...prev, description: null }))
              }}
              placeholder={`Tell players about your ${isDuo ? 'duo' : 'squad'}, competitive goals, or recruitment criteria...`}
              className="w-full px-3.5 py-2.5 bg-[#181818] rounded-none border border-white/15 text-sm text-white placeholder-[#71717A] focus:outline-none focus:border-[#f5c518] focus:ring-1 focus:ring-[#f5c518] transition-all resize-none"
            />
            {validationErrors.description && (
              <p className="text-[11px] text-red-400">{validationErrors.description}</p>
            )}
          </div>

          {/* Info Notice */}
          <div className="p-3 rounded-none bg-[#181818] border border-white/10 flex items-start gap-2.5 text-xs text-[#A3A3A3]">
            <Info className="w-4 h-4 text-[#f5c518] shrink-0 mt-0.5" />
            <p>
              You will automatically become the {isDuo ? 'duo' : 'squad'} <strong className="text-white">Captain</strong>.{' '}
              {isDuo
                ? 'Roster capacity is set to 3 players (2 starters + 1 substitute).'
                : 'Roster capacity is set to 6 players (4 starters + 2 substitutes).'}
            </p>
          </div>

          {/* Modal Actions */}
          <div className="flex flex-col-reverse sm:flex-row items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-none border border-white/15 bg-[#181818] text-white font-headline font-semibold text-xs uppercase tracking-wider hover:bg-white/10 transition-colors disabled:opacity-50 cursor-pointer"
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
                  <MiniMJLoader size="sm" variant="dark" label={`Creating ${formatLabel}`} />
                  <span>Creating {formatLabel}...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>Establish {formatLabel}</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
