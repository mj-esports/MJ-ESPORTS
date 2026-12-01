import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import {
  X,
  Trophy,
  Calendar,
  Crosshair,
  Award,
  Wallet,
  Ban,
  Radio,
  ChevronRight,
  Users,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react'

function formatModalDate(tournament) {
  const rawDate = tournament?.start_date || tournament?.startDate || tournament?.match_date || tournament?.created_at
  if (!rawDate) return '—'
  const parsed = new Date(rawDate)
  if (Number.isNaN(parsed.getTime())) return String(rawDate)
  const datePart = parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
  const timePart = tournament?.start_time || tournament?.startTime || tournament?.match_time
  return timePart ? `${datePart} • ${timePart}` : datePart
}

function formatRupees(amount) {
  if (amount === null || amount === undefined || Number.isNaN(Number(amount))) return '—'
  return `₹${Math.floor(Math.abs(Number(amount))).toLocaleString('en-IN')}`
}

function extractTeamRoster(fallbackTeam) {
  if (!fallbackTeam || typeof fallbackTeam !== 'object') return []
  const roster = []

  if (fallbackTeam.captainName || fallbackTeam.captain) {
    roster.push({
      name: fallbackTeam.captainName || fallbackTeam.captain,
      role: 'Captain',
      uid: fallbackTeam.freeFireUid || null,
    })
  }

  if (Array.isArray(fallbackTeam.roster)) {
    fallbackTeam.roster.forEach((member) => {
      if (!member) return
      const memberName = typeof member === 'string' ? member : member.ign || member.name || member.username
      if (memberName) {
        roster.push({
          name: memberName,
          role: typeof member === 'object' && member.role ? member.role : 'Player',
          uid: typeof member === 'object' ? member.uid || member.freeFireUid || null : null,
        })
      }
    })
  } else if (Array.isArray(fallbackTeam.teammateIgns) || Array.isArray(fallbackTeam.teammates)) {
    const names = fallbackTeam.teammateIgns || fallbackTeam.teammates
    names.forEach((entry) => {
      const name = typeof entry === 'string' ? entry : entry?.ign || entry?.name
      if (name) {
        roster.push({ name, role: 'Squad Member', uid: typeof entry === 'object' ? entry?.uid || null : null })
      }
    })
  }

  return roster
}

/**
 * Shared responsive modal for inspecting official completed tournament scoresheets,
 * active lobby registration/slot status, and cancelled tournament refund receipts.
 */
export default function TournamentScoresheetModal({
  isOpen,
  tournament,
  resolvedResult = null,
  prizeDetail = null,
  refundInfo = null,
  onClose,
}) {
  useEffect(() => {
    if (!isOpen || !tournament) return undefined

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        onClose?.()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, tournament, onClose])

  if (!isOpen || !tournament) return null

  const status = tournament.status || 'Upcoming'
  const isCompleted = status === 'Completed'
  const isCancelled = status === 'Cancelled'

  const rank = resolvedResult?.rank ?? null
  const kills = resolvedResult?.kills
  const hasSlotBreakdown = resolvedResult?.source === 'match_slot_results'
  const lobbySlot = resolvedResult?.lobbySlot
  const teamName = resolvedResult?.teamName || 'Registered Squad'
  const roster = extractTeamRoster(resolvedResult?.fallbackTeam)

  const confirmedPrize = prizeDetail?.amount ?? null
  const ledgerReferences = Array.isArray(prizeDetail?.entries)
    ? prizeDetail.entries.map((e) => String(e.id || '')).filter(Boolean)
    : []

  const headerEyebrow = isCompleted
    ? 'OFFICIAL TOURNAMENT SCORESHEET'
    : isCancelled
      ? 'TOURNAMENT CANCELLATION RECORD'
      : 'TOURNAMENT REGISTRATION DETAILS'

  const statusBadgeClass = isCompleted
    ? 'bg-[#FFB900]/15 text-[#FFB900] border-[#FFB900]/40'
    : isCancelled
      ? 'bg-red-500/15 text-red-400 border-red-500/40'
      : 'bg-[#10B981]/15 text-[#10B981] border-[#10B981]/40'

  const refundTimestamp = refundInfo?.timestamp ? new Date(refundInfo.timestamp) : null
  const formattedRefundDate =
    refundTimestamp && !Number.isNaN(refundTimestamp.getTime())
      ? refundTimestamp.toLocaleString('en-IN', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      : '—'

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tournament-scoresheet-modal-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose?.()
        }
      }}
    >
      <div className="bg-[#111215] border border-[#27272A] border-t-2 border-t-[#FFB900] w-full max-w-lg max-h-[90vh] overflow-y-auto p-4 sm:p-6 space-y-4 font-mono text-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#27272A] pb-3">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] font-bold uppercase tracking-widest text-[#FFB900]">
                {headerEyebrow}
              </span>
              <span className={`px-2 py-0.5 text-[9px] font-bold uppercase border ${statusBadgeClass}`}>
                {status}
              </span>
            </div>
            <h2
              id="tournament-scoresheet-modal-title"
              className="font-['Barlow_Condensed',sans-serif] text-xl sm:text-2xl font-black uppercase tracking-[0.04em] text-white break-words"
            >
              {tournament.title || 'Free Fire India Tournament'}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close scoresheet modal"
            className="min-w-[44px] min-h-[44px] -mr-2 -mt-1 flex items-center justify-center bg-[#18181B] border border-[#27272A] text-[#A1A1AA] hover:text-white hover:border-[#FFB900]/50 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Metadata Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div className="p-2.5 bg-[#18181B] border border-[#27272A]">
            <span className="text-[9px] text-[#71717A] uppercase block">Format</span>
            <span className="text-white font-bold break-words">{tournament.format || 'Squad'}</span>
          </div>

          <div className="p-2.5 bg-[#18181B] border border-[#27272A]">
            <span className="text-[9px] text-[#71717A] uppercase block">Schedule</span>
            <span className="text-white font-bold break-words flex items-center gap-1">
              <Calendar className="w-3 h-3 text-[#FFB900] shrink-0 hidden sm:inline" />
              <span>{formatModalDate(tournament)}</span>
            </span>
          </div>

          <div className="p-2.5 bg-[#18181B] border border-[#27272A]">
            <span className="text-[9px] text-[#71717A] uppercase block">
              {isCompleted ? 'Final Rank' : isCancelled ? 'Team' : 'Lobby Slot'}
            </span>
            <span className={`font-black ${isCompleted && rank === 1 ? 'text-[#FFB900]' : 'text-white'}`}>
              {isCompleted
                ? rank
                  ? `#${rank}`
                  : '—'
                : isCancelled
                  ? teamName
                  : lobbySlot
                    ? `Slot #${String(lobbySlot).padStart(2, '0')}`
                    : 'Assigned at Check-In'}
            </span>
          </div>

          <div className="p-2.5 bg-[#18181B] border border-[#27272A]">
            <span className="text-[9px] text-[#71717A] uppercase block">
              {isCancelled ? 'Refund Status' : isCompleted ? 'Prize Earned' : 'Prize Pool'}
            </span>
            <span
              className={`font-black ${
                isCancelled
                  ? refundInfo?.hasCompletedRefund
                    ? 'text-[#10B981]'
                    : 'text-[#FFB900]'
                  : isCompleted
                    ? confirmedPrize !== null
                      ? 'text-[#10B981]'
                      : 'text-[#A1A1AA]'
                    : 'text-[#FFB900]'
              }`}
            >
              {isCancelled
                ? refundInfo?.hasCompletedRefund
                  ? `+${formatRupees(refundInfo.amount)}`
                  : refundInfo?.status || '—'
                : isCompleted
                  ? confirmedPrize !== null
                    ? formatRupees(confirmedPrize)
                    : '—'
                  : tournament.prize_pool || tournament.prizePool || '—'}
            </span>
          </div>
        </div>

        {/* Squad / Registration Summary Strip */}
        <div className="p-3 bg-[#18181B] border border-[#27272A] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Users className="w-3.5 h-3.5 text-[#FFB900] shrink-0" />
            <span className="text-[#A1A1AA] uppercase text-[10px]">Squad:</span>
            <span className="text-white font-bold truncate">{teamName}</span>
          </div>
          <div className="flex items-center gap-2 text-[10px]">
            {lobbySlot && (
              <span className="px-2 py-0.5 bg-[#111215] border border-[#27272A] text-[#FFB900] font-bold">
                SLOT #{String(lobbySlot).padStart(2, '0')}
              </span>
            )}
            {resolvedResult?.registrationStatus && (
              <span className="px-2 py-0.5 bg-[#111215] border border-[#27272A] text-[#A1A1AA] uppercase">
                {resolvedResult.registrationStatus}
              </span>
            )}
          </div>
        </div>

        {/* Status-Specific Body */}
        {isCompleted ? (
          <div className="p-3.5 sm:p-4 bg-[#18181B] border border-[#27272A] space-y-3">
            <div className="flex items-center justify-between gap-2 border-b border-[#27272A] pb-2">
              <span className="text-xs font-bold uppercase text-white flex items-center gap-1.5">
                <Trophy className="w-3.5 h-3.5 text-[#FFB900]" />
                <span>Official Points & Kills Breakdown</span>
              </span>
              <span className="text-xs font-black text-[#FFB900] tabular-nums">
                {hasSlotBreakdown && resolvedResult?.totalPoints != null
                  ? `${resolvedResult.totalPoints} TOTAL PTS`
                  : 'Verified Summary'}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
              <div className="p-2.5 bg-[#111215] border border-[#27272A]">
                <span className="text-[9px] text-[#71717A] uppercase block">Placement</span>
                <span className="text-sm font-black text-[#FFB900] tabular-nums">
                  {rank ? `#${rank}` : '—'}
                </span>
              </div>

              <div className="p-2.5 bg-[#111215] border border-[#27272A]">
                <span className="text-[9px] text-[#71717A] uppercase block">Confirmed Kills</span>
                <span className="text-sm font-black text-white tabular-nums flex items-center gap-1">
                  <Crosshair className="w-3 h-3 text-[#FFB900]" />
                  <span>{kills !== null && kills !== undefined ? kills : '—'}</span>
                </span>
              </div>

              <div className="p-2.5 bg-[#111215] border border-[#27272A]">
                <span className="text-[9px] text-[#71717A] uppercase block">Total Points</span>
                <span className="text-sm font-black text-white tabular-nums">
                  {hasSlotBreakdown && resolvedResult?.totalPoints != null ? `${resolvedResult.totalPoints} PTS` : '—'}
                </span>
              </div>

              <div className="p-2.5 bg-[#111215] border border-[#27272A]">
                <span className="text-[9px] text-[#71717A] uppercase block">Placement Pts</span>
                <span className="text-sm font-black text-[#FF8C00] tabular-nums">
                  {hasSlotBreakdown && resolvedResult?.placementPoints != null
                    ? `${resolvedResult.placementPoints} PTS`
                    : '—'}
                </span>
              </div>

              <div className="p-2.5 bg-[#111215] border border-[#27272A]">
                <span className="text-[9px] text-[#71717A] uppercase block">Kill Pts</span>
                <span className="text-sm font-black text-[#10B981] tabular-nums">
                  {hasSlotBreakdown && resolvedResult?.killPoints != null ? `${resolvedResult.killPoints} PTS` : '—'}
                </span>
              </div>

              <div className="p-2.5 bg-[#111215] border border-[#27272A]">
                <span className="text-[9px] text-[#71717A] uppercase block">Bonus Pts</span>
                <span className="text-sm font-black text-white tabular-nums">
                  {hasSlotBreakdown && resolvedResult?.bonusPoints != null ? `${resolvedResult.bonusPoints} PTS` : '—'}
                </span>
              </div>
            </div>

            {!hasSlotBreakdown && (
              <p className="text-[11px] font-sans text-[#A1A1AA]">
                Normalized round point splits are unavailable for this completed event; showing confirmed placement and eliminations.
              </p>
            )}

            {/* Authoritative Prize Credit Verification Box */}
            <div className="p-3 bg-[#111215] border border-[#27272A] space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] text-[#A1A1AA] uppercase flex items-center gap-1.5">
                  <Wallet className="w-3.5 h-3.5 text-[#10B981]" />
                  <span>Authoritative Prize Ledger</span>
                </span>
                <span className={`font-black tabular-nums ${confirmedPrize !== null ? 'text-[#10B981]' : 'text-[#A1A1AA]'}`}>
                  {confirmedPrize !== null ? `${formatRupees(confirmedPrize)} CREDITED` : 'No Prize Credit'}
                </span>
              </div>

              {ledgerReferences.length > 0 && (
                <div className="flex items-center justify-between gap-2 text-[10px] text-[#A1A1AA] pt-1 border-t border-[#27272A]/70">
                  <span>Ledger Reference:</span>
                  <span
                    className="text-white font-semibold truncate max-w-[200px]"
                    title={ledgerReferences.join(', ')}
                  >
                    {ledgerReferences.map((id) => id.slice(0, 8)).join(', ')}
                  </span>
                </div>
              )}

              <p className="text-[10px] text-[#71717A] font-sans">
                Prize totals reflect confirmed prize credit ledger entries only and never mix with tournament refunds.
              </p>
            </div>

            {roster.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <span className="text-[10px] text-[#71717A] uppercase block">Registered Roster</span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {roster.map((member, index) => (
                    <div
                      key={`${member.name}-${index}`}
                      className="p-2 bg-[#111215] border border-[#27272A] flex items-center justify-between text-[11px]"
                    >
                      <span className="text-white font-semibold truncate">{member.name}</span>
                      <span className="text-[#10B981] text-[10px] uppercase shrink-0 ml-2">{member.role}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : isCancelled ? (
          <div className="p-4 bg-red-500/5 border border-red-500/30 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase text-red-400 flex items-center gap-1.5">
                <Ban className="w-3.5 h-3.5" />
                <span>Cancellation & Wallet Refund Receipt</span>
              </span>
              <span className="text-[10px] font-bold uppercase px-2 py-0.5 bg-[#111215] border border-[#27272A] text-[#A1A1AA]">
                {refundInfo?.status || 'CANCELLED'}
              </span>
            </div>

            {refundInfo?.reason && (
              <p className="text-xs font-sans text-[#E4E4E7] leading-relaxed">{refundInfo.reason}</p>
            )}

            <div className="p-3 bg-[#111215] border border-[#27272A] space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#71717A]">Prize Earnings:</span>
                <span className="text-[#A1A1AA]">₹0 (Separated from refunds)</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#71717A]">Refund Status:</span>
                <span className={refundInfo?.hasCompletedRefund ? 'text-[#10B981] font-bold' : 'text-[#FFB900] font-bold'}>
                  {refundInfo?.hasCompletedRefund
                    ? 'COMPLETED TO WALLET'
                    : refundInfo?.requiresRefund === false
                      ? 'No Refund Required (Free Entry)'
                      : refundInfo?.status || 'PENDING'}
                </span>
              </div>
              {refundInfo?.amount != null && refundInfo.amount > 0 && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#71717A]">Refund Amount:</span>
                  <span className="text-[#10B981] font-black">+{formatRupees(refundInfo.amount)}</span>
                </div>
              )}
              {(refundInfo?.walletLedgerId || refundInfo?.refundId) && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#71717A]">Reference ID:</span>
                  <span
                    className="text-white truncate max-w-[180px]"
                    title={refundInfo.walletLedgerId || refundInfo.refundId}
                  >
                    {String(refundInfo.walletLedgerId || refundInfo.refundId).slice(0, 12)}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#71717A]">Recorded At:</span>
                <span className="text-[#A1A1AA]">{formattedRefundDate}</span>
              </div>
            </div>
          </div>
        ) : (
          <div className="p-4 bg-[#10B981]/5 border border-[#10B981]/30 space-y-2.5 text-xs">
            <div className="flex items-center gap-2 text-[#10B981] font-bold uppercase">
              <Radio className="w-3.5 h-3.5" />
              <span>Active Tournament Lobby Status</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="p-2.5 bg-[#111215] border border-[#27272A]">
                <span className="text-[9px] text-[#71717A] uppercase block">Entry Fee</span>
                <span className="text-white font-bold">{tournament.entry_fee || tournament.entryFee || 'Free'}</span>
              </div>
              <div className="p-2.5 bg-[#111215] border border-[#27272A]">
                <span className="text-[9px] text-[#71717A] uppercase block">Check-In Status</span>
                <span className="text-[#10B981] font-bold flex items-center gap-1">
                  {resolvedResult?.checkinStatus ? (
                    <>
                      <CheckCircle2 className="w-3 h-3" />
                      <span>{resolvedResult.checkinStatus}</span>
                    </>
                  ) : (
                    <>
                      <AlertCircle className="w-3 h-3 text-[#FFB900]" />
                      <span className="text-[#FFB900]">Slot Confirmed</span>
                    </>
                  )}
                </span>
              </div>
            </div>
            <p className="text-[11px] font-sans text-[#A1A1AA]">
              Open the full tournament page to access room release timing, check-in actions, and live match brackets.
            </p>
          </div>
        )}

        {/* Footer Actions */}
        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 pt-2 border-t border-[#27272A]">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 py-2 bg-[#18181B] hover:bg-[#202024] border border-[#27272A] text-xs font-bold uppercase tracking-wider text-white transition-colors cursor-pointer"
          >
            Close
          </button>

          <Link
            to={`/tournaments/${tournament.id}`}
            onClick={onClose}
            className="min-h-[44px] px-4 py-2 bg-[#FFB900] hover:bg-[#FFC933] text-black text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <Award className="w-3.5 h-3.5" />
            <span>View Tournament</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>
    </div>
  )
}
