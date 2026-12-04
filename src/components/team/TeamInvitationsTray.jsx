import { Link } from 'react-router-dom'
import {
  Mail,
  CheckCircle2,
  Clock,
  Send,
  Loader2,
  X,
  Inbox,
} from 'lucide-react'

/**
 * Invitations tray presenting incoming invitations (available to all players)
 * and outgoing invitations (managed by squad Captain).
 */
export default function TeamInvitationsTray({
  incomingInvitations = [],
  outgoingInvitations = [],
  isCaptain = false,
  hasTeam = false,
  onRespond,
  onCancel,
  actionLoadingId = null,
}) {
  const hasIncoming = incomingInvitations.length > 0
  const hasOutgoing = isCaptain && outgoingInvitations.length > 0

  if (!hasIncoming && !hasOutgoing && hasTeam) {
    return null
  }

  // Format expiration helper
  const formatExpires = (dateStr) => {
    if (!dateStr) return '7 days'
    try {
      const exp = new Date(dateStr)
      const now = new Date()
      const diffMs = exp.getTime() - now.getTime()
      if (diffMs <= 0) return 'Expired'
      const diffHours = Math.floor(diffMs / (1000 * 60 * 60))
      if (diffHours < 24) return `${diffHours}h left`
      const diffDays = Math.ceil(diffHours / 24)
      return `${diffDays}d left`
    } catch {
      return '7 days'
    }
  }

  return (
    <div className="space-y-6">
      {/* ==================================================================== */}
      {/* 1. INCOMING SQUAD INVITATIONS                                        */}
      {/* ==================================================================== */}
      <section aria-labelledby="incoming-invites-heading" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-none bg-[#FFB900]/10 border border-[#FFB900]/30 flex items-center justify-center text-[#FFB900] shrink-0">
              <Inbox className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="incoming-invites-heading"
                className="text-lg sm:text-xl font-['Barlow_Condensed',sans-serif] font-black uppercase tracking-[0.04em] text-white"
              >
                Incoming Invitations
              </h2>
              <p className="text-xs text-[#A1A1AA]">Squads seeking your participation</p>
            </div>
          </div>

          {hasIncoming && (
            <span className="px-2.5 py-0.5 rounded-none text-xs font-mono font-bold bg-[#FFB900]/10 text-[#FFB900] border border-[#FFB900]/30 shrink-0 tabular-nums">
              {incomingInvitations.length} Pending
            </span>
          )}
        </div>

        {hasIncoming ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {incomingInvitations.map((invite) => {
              const isOperating = actionLoadingId === invite.id
              const expiresFormatted = formatExpires(invite.expires_at)

              return (
                <div
                  key={invite.id}
                  className="p-4 rounded-none bg-[#111215] border border-[#27272A] hover:border-[#FFB900]/40 shadow-sm flex flex-col justify-between gap-3 transition-all"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-['Barlow_Condensed',sans-serif] font-black uppercase tracking-[0.04em] text-white text-base sm:text-lg truncate">
                          {invite.team_name}
                        </span>
                        {invite.team_tag && (
                          <span className="px-1.5 py-0.5 rounded-none bg-[#FFB900]/10 border border-[#FFB900]/30 text-[#FFB900] font-mono text-[11px] font-bold">
                            [{invite.team_tag}]
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#A1A1AA]">
                        Invited by <strong className="text-white">{invite.inviter_name || 'Captain'}</strong>
                      </p>
                    </div>

                    <span
                      className={`px-2 py-0.5 rounded-none text-[10px] font-headline font-bold uppercase shrink-0 border ${
                        invite.role === 'Substitute'
                          ? 'bg-[#FF8C00]/10 text-[#FF8C00] border-[#FF8C00]/30'
                          : 'bg-[#FFB900]/10 text-[#FFB900] border-[#FFB900]/30'
                      }`}
                    >
                      {invite.role || 'Member'}
                    </span>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2.5 border-t border-[#27272A] text-xs">
                    <span className="text-[#A1A1AA] flex items-center gap-1 font-mono text-[11px] tabular-nums">
                      <Clock className="w-3 h-3 text-[#FFB900] shrink-0" />
                      Expires: {expiresFormatted}
                    </span>

                    <div className="flex items-center gap-2 w-full sm:w-auto">
                      <button
                        type="button"
                        disabled={isOperating}
                        onClick={() => onRespond(invite.id, 'REJECT')}
                        className="flex-1 sm:flex-none min-h-[44px] px-3.5 py-1.5 rounded-none border border-[#EF4444]/40 bg-[#EF4444]/10 text-[#EF4444] hover:text-white hover:bg-[#EF4444]/20 text-xs font-headline font-bold uppercase transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        Decline
                      </button>

                      <button
                        type="button"
                        disabled={isOperating}
                        onClick={() => onRespond(invite.id, 'ACCEPT')}
                        className="flex-1 sm:flex-none min-h-[44px] px-4 py-1.5 rounded-none bg-[#10B981] text-[#000000] hover:bg-[#34D399] text-xs font-headline font-black uppercase transition-all flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                      >
                        {isOperating ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        )}
                        <span>Accept</span>
                      </button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          <div className="p-5 sm:p-6 rounded-none border border-dashed border-[#27272A] bg-[#111215]/70 text-center space-y-3">
            <Mail className="w-6 h-6 text-[#FFB900] mx-auto" />
            <div className="space-y-1">
              <p className="text-xs font-bold text-white uppercase tracking-wider font-mono">
                No Pending Squad Invitations
              </p>
              <p className="text-xs text-[#A1A1AA] max-w-md mx-auto leading-relaxed">
                Captains invite players by Free Fire India UID. Keep your 10-digit UID linked in your profile so active rosters can find and invite you.
              </p>
            </div>
            {!hasTeam && (
              <div className="pt-1 flex flex-col sm:flex-row items-center justify-center gap-2">
                <Link
                  to="/profile/edit"
                  className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-none bg-[#18181B] border border-[#27272A] hover:border-[#FFB900]/50 text-[#FFB900] text-xs font-headline font-bold uppercase tracking-wider inline-flex items-center justify-center transition-colors"
                >
                  <span>Update Player Identity</span>
                </Link>
                <Link
                  to="/tournaments"
                  className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-none bg-[#18181B] border border-[#27272A] hover:border-white/30 text-white text-xs font-headline font-bold uppercase tracking-wider inline-flex items-center justify-center transition-colors"
                >
                  <span>Browse Solo Events</span>
                </Link>
              </div>
            )}
          </div>
        )}
      </section>

      {/* ==================================================================== */}
      {/* 2. OUTGOING INVITATIONS (Captain View)                                */}
      {/* ==================================================================== */}
      {isCaptain && (
        <section aria-labelledby="outgoing-invites-heading" className="space-y-3 pt-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-none bg-[#FFB900]/10 border border-[#FFB900]/30 flex items-center justify-center text-[#FFB900] shrink-0">
                <Send className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2
                  id="outgoing-invites-heading"
                  className="text-lg sm:text-xl font-['Barlow_Condensed',sans-serif] font-black uppercase tracking-[0.04em] text-white"
                >
                  Outgoing Invitations
                </h2>
                <p className="text-xs text-[#A1A1AA]">Dispatched squad roster invitations</p>
              </div>
            </div>

            {outgoingInvitations.length > 0 && (
              <span className="px-2.5 py-0.5 rounded-none text-xs font-mono font-bold bg-[#18181B] text-[#e5e2e3] border border-[#27272A] shrink-0 tabular-nums">
                {outgoingInvitations.length} Active
              </span>
            )}
          </div>

          {outgoingInvitations.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {outgoingInvitations.map((invite) => {
                const isOperating = actionLoadingId === invite.id
                const expiresFormatted = formatExpires(invite.expires_at)

                return (
                  <div
                    key={invite.id}
                    className="p-3.5 sm:p-4 rounded-none bg-[#111215] border border-[#27272A] hover:border-[#FFB900]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-all"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-headline font-bold text-white text-sm truncate">
                          {invite.invitee_name || 'Player'}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-none text-[10px] font-headline font-bold uppercase border ${
                            invite.role === 'Substitute'
                              ? 'bg-[#FF8C00]/10 text-[#FF8C00] border-[#FF8C00]/30'
                              : 'bg-[#FFB900]/10 text-[#FFB900] border-[#FFB900]/30'
                          }`}
                        >
                          {invite.role || 'Member'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-xs text-[#A1A1AA] flex-wrap">
                        <span className="font-mono text-[11px] text-[#A1A1AA] tabular-nums">
                          UID: {invite.invitee_uid || 'N/A'}
                        </span>
                        <span>•</span>
                        <span className="font-mono text-[11px] text-[#FFB900] tabular-nums">
                          {expiresFormatted}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={isOperating}
                      onClick={() => onCancel(invite.id)}
                      className="w-full sm:w-auto min-h-[44px] px-3.5 py-1.5 rounded-none border border-[#EF4444]/40 bg-[#EF4444]/10 text-[#EF4444] hover:text-white hover:bg-[#EF4444]/20 text-xs font-headline font-bold uppercase flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 shrink-0 cursor-pointer"
                    >
                      {isOperating ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <X className="w-3.5 h-3.5" />
                      )}
                      <span>Cancel</span>
                    </button>
                  </div>
                )
              })}
            </div>
          ) : (
            <div className="p-4 rounded-none border border-dashed border-[#27272A] bg-[#111215]/60 text-center">
              <p className="text-xs text-[#A1A1AA]">No pending outgoing invitations.</p>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
