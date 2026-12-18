import { useState, useEffect } from 'react'
import { X, UserPlus, AlertCircle, Send, Info } from 'lucide-react'
import { inviteTeamMember } from '../../services/teamService'
import { MiniMJLoader } from '../AuthLoader'

/**
 * Modal dialog for inviting a player to join the squad by Free Fire UID, username, or email.
 */
export default function TeamInviteModal({
  isOpen,
  onClose,
  teamId,
  teamType = 'squad',
  members = [],
  onSuccess,
}) {
  if (!isOpen || !teamId) return null

  return (
    <TeamInviteModalContent
      onClose={onClose}
      teamId={teamId}
      teamType={teamType}
      members={members}
      onSuccess={onSuccess}
    />
  )
}

function TeamInviteModalContent({ onClose, teamId, teamType = 'squad', members = [], onSuccess }) {
  const isDuo = teamType === 'duo'
  const maxStarters = isDuo ? 2 : 4
  const maxSubstitutes = isDuo ? 1 : 2
  const startersFilled = members.filter((m) => m.role === 'Captain' || m.role === 'Member').length
  const subsFilled = members.filter((m) => m.role === 'Substitute').length
  const slotBreakdownText = isDuo
    ? 'DUO (3 slots): 2 Starters (1 Captain + 1 Player) + 1 Substitute'
    : 'SQUAD (6 slots): 4 Starters (1 Captain + 3 Players) + 2 Substitutes'
  const [inviteeIdentifier, setInviteeIdentifier] = useState('')
  const [role, setRole] = useState('Member')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorBanner, setErrorBanner] = useState(null)
  const [fieldError, setFieldError] = useState(null)

  // Escape key handler
  useEffect(() => {
    function handleKeyDown(e) {
      if (e.key === 'Escape' && !isSubmitting) {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isSubmitting, onClose])

  const handleSubmit = async (e) => {
    e.preventDefault()
    setErrorBanner(null)
    setFieldError(null)

    const cleanId = inviteeIdentifier.trim()
    if (!cleanId) {
      setFieldError('Please specify a Free Fire Character UID, username, or email.')
      return
    }

    setIsSubmitting(true)
    try {
      const res = await inviteTeamMember({
        teamId,
        inviteeIdentifier: cleanId,
        role,
      })

      if (res.success) {
        onSuccess(res)
        onClose()
      } else {
        setErrorBanner(res.error || 'Failed to dispatch squad invitation.')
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
      aria-labelledby="invite-player-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md overflow-y-auto animate-fadeIn"
      onClick={() => {
        if (!isSubmitting) onClose()
      }}
    >
      <div
        className="relative w-full max-w-md bg-[#141414] border border-white/15 border-t-2 border-t-[#f5c518] rounded-none shadow-[0_10px_40px_rgba(0,0,0,0.8)] overflow-hidden my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-4 sm:p-6 border-b border-white/10">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-none bg-[#f5c518]/10 border border-[#f5c518]/30 flex items-center justify-center text-[#f5c518] shrink-0">
              <UserPlus className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="invite-player-title"
                className="text-lg sm:text-xl font-['Barlow_Condensed',sans-serif] font-black uppercase tracking-[0.04em] text-white"
              >
                Invite Roster Member
              </h2>
              <p className="text-xs text-[#A3A3A3]">Add an active player or substitute to your squad</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close dialog"
            className="w-11 h-11 min-h-[44px] min-w-[44px] rounded-none bg-[#181818] border border-white/15 flex items-center justify-center text-[#A3A3A3] hover:text-white hover:border-[#f5c518]/50 transition-colors disabled:opacity-50 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-4 sm:space-y-5">
          {errorBanner && (
            <div
              role="alert"
              className="p-3.5 rounded-none bg-[#EF4444]/10 border border-[#EF4444]/40 text-red-200 text-xs flex items-start gap-2.5 animate-fadeIn"
            >
              <AlertCircle className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
              <div className="flex-1 font-body">{errorBanner}</div>
            </div>
          )}

          {/* Identifier Input */}
          <div className="space-y-1.5">
            <label htmlFor="invitee-id" className="block text-xs font-headline font-bold uppercase tracking-wider text-[#D4D4D8]">
              Player Identifier <span className="text-[#f5c518]">*</span>
            </label>
            <input
              id="invitee-id"
              type="text"
              required
              disabled={isSubmitting}
              value={inviteeIdentifier}
              onChange={(e) => {
                setInviteeIdentifier(e.target.value)
                if (fieldError) setFieldError(null)
              }}
              placeholder="10-digit FF UID, username, or email"
              className={`w-full min-h-[44px] px-3.5 py-2.5 bg-[#181818] rounded-none border text-sm text-white placeholder-[#71717A] focus:outline-none focus:ring-1 focus:ring-[#f5c518] transition-all ${
                fieldError ? 'border-[#EF4444]/70 focus:border-[#EF4444]' : 'border-white/15 focus:border-[#f5c518]'
              }`}
            />
            {fieldError ? (
              <p className="text-[11px] text-[#EF4444]">{fieldError}</p>
            ) : (
              <p className="text-[11px] text-[#A3A3A3]">Search by 10-digit Free Fire UID, platform username, or account email.</p>
            )}
          </div>

          {/* Role Segmented Selection */}
          <div className="space-y-1.5">
            <label className="block text-xs font-headline font-bold uppercase tracking-wider text-[#D4D4D8]">
              Assigned Roster Role
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setRole('Member')}
                className={`min-h-[44px] p-3 rounded-none border text-left flex flex-col justify-between transition-all cursor-pointer ${
                  role === 'Member'
                    ? 'bg-[#f5c518]/10 border-[#f5c518] text-white'
                    : 'bg-[#181818] border-white/10 text-[#A3A3A3] hover:border-[#f5c518]/40 hover:text-white'
                }`}
              >
                <div className="flex items-center justify-between w-full">
                  <span className="font-headline font-bold text-xs uppercase tracking-wider">Member</span>
                  <div
                    className={`w-3.5 h-3.5 rounded-none border flex items-center justify-center ${
                      role === 'Member' ? 'border-[#f5c518] bg-[#f5c518]' : 'border-[#71717A]'
                    }`}
                  >
                    {role === 'Member' && <div className="w-1.5 h-1.5 rounded-none bg-[#090909]" />}
                  </div>
                </div>
                <span className="text-[11px] mt-1 text-[#A3A3A3]">
                  Starter slot ({startersFilled}/{maxStarters} filled)
                </span>
              </button>

              <button
                type="button"
                onClick={() => setRole('Substitute')}
                className={`min-h-[44px] p-3 rounded-none border text-left flex flex-col justify-between transition-all cursor-pointer ${
                  role === 'Substitute'
                    ? 'bg-[#f29a38]/10 border-[#f29a38] text-white'
                    : 'bg-[#181818] border-white/10 text-[#A3A3A3] hover:border-[#f29a38]/40 hover:text-white'
                }`}
              >
                <div className="flex items-center justify-between w-full">
                  <span className="font-headline font-bold text-xs uppercase tracking-wider">Substitute</span>
                  <div
                    className={`w-3.5 h-3.5 rounded-none border flex items-center justify-center ${
                      role === 'Substitute' ? 'border-[#f29a38] bg-[#f29a38]' : 'border-[#71717A]'
                    }`}
                  >
                    {role === 'Substitute' && <div className="w-1.5 h-1.5 rounded-none bg-[#090909]" />}
                  </div>
                </div>
                <span className="text-[11px] mt-1 text-[#A3A3A3]">
                  Reserve slot ({subsFilled}/{maxSubstitutes} filled)
                </span>
              </button>
            </div>
          </div>

          {/* Info Notice */}
          <div className="p-3 rounded-none bg-[#181818] border border-white/10 flex items-start gap-2.5 text-xs text-[#A3A3A3]">
            <Info className="w-4 h-4 text-[#f5c518] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="text-[11px] font-mono text-white">{slotBreakdownText}</p>
              <p>
                An atomic Realtime notification will be sent to the player. Invitations remain valid for 7 days unless cancelled.
              </p>
            </div>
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
              className="w-full sm:w-auto min-h-[44px] px-6 py-2.5 rounded-none bg-[#f5c518] text-[#090909] font-headline font-black text-xs uppercase tracking-wider hover:bg-[#ffdc4b] active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <MiniMJLoader size="sm" variant="dark" label="Dispatching invite" />
                  <span>Dispatching...</span>
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  <span>Dispatch Invite</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
