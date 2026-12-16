import { useState } from 'react'
import {
  Crown,
  Users,
  Copy,
  Check,
  UserMinus,
  Gamepad2,
} from 'lucide-react'

/**
 * Roster display grouping active squad players into Captain, Starters (Members), and Substitutes.
 * Provides management controls to the active Captain with confirmation guards.
 */
export default function TeamRosterList({
  members = [],
  maxMembers = 6,
  teamType = 'squad',
  isCaptain = false,
  currentUserId = null,
  onRoleChange,
  onRequestRemove,
  onRequestTransfer,
  actionLoadingId = null,
}) {
  const [copiedUid, setCopiedUid] = useState(null)

  const handleCopyUid = (uid) => {
    if (!uid) return
    navigator.clipboard.writeText(uid)
    setCopiedUid(uid)
    setTimeout(() => setCopiedUid(null), 2000)
  }

  // Partition members
  const captain = members.find((m) => m.role === 'Captain')
  const regularMembers = members.filter((m) => m.role === 'Member')
  const substitutes = members.filter((m) => m.role === 'Substitute')

  const isDuo = teamType === 'duo'
  const resolvedMaxMembers = maxMembers || (isDuo ? 3 : 6)
  const maxStarters = isDuo ? 2 : 4
  const maxSubstitutes = isDuo ? 1 : 2
  const startersFilled = (captain ? 1 : 0) + regularMembers.length
  const substitutesFilled = substitutes.length
  const totalFilled = members.length
  const emptySlotsCount = Math.max(0, resolvedMaxMembers - totalFilled)
  const slotRuleSummary = isDuo
    ? '2 Starters (1 Captain + 1 Player) + 1 Substitute'
    : '4 Starters (1 Captain + 3 Players) + 2 Substitutes'

  return (
    <section aria-labelledby="roster-heading" className="space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-none bg-[#f5c518]/10 border border-[#f5c518]/30 flex items-center justify-center text-[#f5c518] shrink-0">
            <Users className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2
              id="roster-heading"
              className="text-lg sm:text-xl font-['Barlow_Condensed',sans-serif] font-black uppercase tracking-[0.04em] text-white"
            >
              Active {isDuo ? 'Duo' : 'Squad'} Roster
            </h2>
            <p className="text-xs text-[#A3A3A3]">{slotRuleSummary}</p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[11px] font-mono text-[#D4D4D8] bg-[#181818] border border-white/10 px-2.5 py-1 rounded-none tabular-nums">
            Starters: {startersFilled}/{maxStarters} • Subs: {substitutesFilled}/{maxSubstitutes}
          </span>
          <span className="text-xs font-mono font-bold text-[#f5c518] bg-[#f5c518]/10 border border-[#f5c518]/30 px-2.5 py-1 rounded-none shrink-0 tabular-nums">
            {totalFilled} / {resolvedMaxMembers} SLOTS
          </span>
        </div>
      </div>

      {/* Roster Cards Grid */}
      <div className="space-y-3">
        {/* 1. CAPTAIN */}
        {captain && (
          <div className="p-3.5 sm:p-4 rounded-none bg-[#141414] border border-[#f5c518]/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 transition-all">
            <div className="flex items-center gap-3 min-w-0">
              {/* Avatar */}
              <div className="relative shrink-0">
                {captain.avatar_url ? (
                  <img
                    src={captain.avatar_url}
                    alt={captain.player_name}
                    className="w-11 h-11 rounded-none object-cover border border-[#f5c518]/60 bg-[#181818]"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-none bg-[#f5c518]/10 border border-[#f5c518]/40 flex items-center justify-center text-[#f5c518] font-headline font-bold text-sm">
                    {captain.player_name?.slice(0, 2).toUpperCase() || 'CP'}
                  </div>
                )}
                <div
                  className="absolute -top-1 -right-1 w-4 h-4 rounded-none bg-[#f5c518] text-[#090909] flex items-center justify-center shadow-sm"
                  title="Team Captain"
                >
                  <Crown className="w-2.5 h-2.5" />
                </div>
              </div>

              {/* Player Details */}
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-headline font-bold text-white text-sm truncate">
                    {captain.player_name}
                  </span>
                  {currentUserId === captain.user_id && (
                    <span className="px-1.5 py-0.5 rounded-none text-[10px] bg-[#f5c518]/10 text-[#f5c518] border border-[#f5c518]/30 font-headline font-bold uppercase">
                      YOU
                    </span>
                  )}
                  <span className="px-2 py-0.5 rounded-none text-[10px] bg-[#f5c518]/15 text-[#f5c518] border border-[#f5c518]/40 font-headline font-bold uppercase flex items-center gap-1">
                    <Crown className="w-2.5 h-2.5" />
                    <span>Captain</span>
                  </span>
                </div>

                <div className="flex items-center gap-1.5 text-xs text-[#A3A3A3]">
                  <span className="font-mono text-[#D4D4D8] flex items-center gap-1 tabular-nums">
                    <Gamepad2 className="w-3 h-3 text-[#f5c518] shrink-0" />
                    {captain.game_uid || 'UID Pending'}
                  </span>
                  {captain.game_uid && (
                    <button
                      type="button"
                      onClick={() => handleCopyUid(captain.game_uid)}
                      aria-label="Copy Free Fire Character UID"
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center hover:text-[#f5c518] transition-colors cursor-pointer"
                    >
                      {copiedUid === captain.game_uid ? (
                        <Check className="w-3.5 h-3.5 text-[#10B981]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs text-[#A3A3A3] shrink-0 self-start sm:self-center">
              <span className="px-2.5 py-1 bg-[#181818] border border-white/10 text-[10px] font-mono uppercase tracking-wider text-[#A3A3A3] rounded-none">
                Squad Owner
              </span>
            </div>
          </div>
        )}

        {/* 2. REGULAR MEMBERS (STARTERS) */}
        {regularMembers.map((member) => (
          <RosterMemberCard
            key={member.id || member.user_id}
            member={member}
            isCaptain={isCaptain}
            isCaller={currentUserId === member.user_id}
            isOperating={actionLoadingId === member.user_id}
            copiedUid={copiedUid}
            onCopyUid={handleCopyUid}
            onRoleChange={onRoleChange}
            onRequestTransfer={onRequestTransfer}
            onRequestRemove={onRequestRemove}
          />
        ))}

        {/* 3. SUBSTITUTES */}
        {substitutes.map((member) => (
          <RosterMemberCard
            key={member.id || member.user_id}
            member={member}
            isSubstitute
            isCaptain={isCaptain}
            isCaller={currentUserId === member.user_id}
            isOperating={actionLoadingId === member.user_id}
            copiedUid={copiedUid}
            onCopyUid={handleCopyUid}
            onRoleChange={onRoleChange}
            onRequestTransfer={onRequestTransfer}
            onRequestRemove={onRequestRemove}
          />
        ))}

        {/* 4. EMPTY SLOTS VISUALIZER */}
        {[...Array(emptySlotsCount)].map((_, idx) => (
          <div
            key={`empty-slot-${idx}`}
            className="p-3.5 rounded-none border border-dashed border-white/10 bg-[#141414]/60 flex items-center justify-between gap-2 text-xs text-[#A3A3A3]"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-none border border-dashed border-white/10 bg-[#181818] flex items-center justify-center text-[#71717A] shrink-0">
                <Users className="w-4 h-4" />
              </div>
              <span className="font-headline font-semibold text-[#A3A3A3] truncate">
                Empty Roster Slot #{totalFilled + idx + 1}
              </span>
            </div>
            <span className="text-[10px] text-[#71717A] font-mono uppercase tracking-wider shrink-0">
              SLOT #{totalFilled + idx + 1} OPEN
            </span>
          </div>
        ))}
      </div>
    </section>
  )
}

function RosterMemberCard({
  member,
  isSubstitute = false,
  isCaptain = false,
  isCaller = false,
  isOperating = false,
  copiedUid = null,
  onCopyUid,
  onRoleChange,
  onRequestTransfer,
  onRequestRemove,
}) {
  const roleBadgeClass = isSubstitute
    ? 'bg-[#f29a38]/15 text-[#f29a38] border border-[#f29a38]/30'
    : 'bg-[#f5c518]/10 text-[#f5c518] border border-[#f5c518]/30'

  const avatarAccentClass = isSubstitute
    ? 'bg-[#f29a38]/10 border-[#f29a38]/30 text-[#f29a38]'
    : 'bg-[#f5c518]/10 border-[#f5c518]/30 text-[#f5c518]'

  return (
    <div
      className={`p-3.5 sm:p-4 rounded-none bg-[#141414] flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 transition-all ${
        isSubstitute
          ? 'border border-dashed border-white/15 hover:border-[#f29a38]/40'
          : 'border border-white/10 hover:border-[#f5c518]/40'
      }`}
    >
      <div className="flex items-center gap-3 min-w-0">
        <div
          className={`w-11 h-11 rounded-none border flex items-center justify-center font-headline font-bold text-sm shrink-0 ${avatarAccentClass}`}
        >
          {member.avatar_url ? (
            <img
              src={member.avatar_url}
              alt={member.player_name}
              className="w-11 h-11 rounded-none object-cover"
            />
          ) : (
            member.player_name?.slice(0, 2).toUpperCase() || (isSubstitute ? 'SB' : 'MB')
          )}
        </div>

        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-headline font-bold text-white text-sm truncate">
              {member.player_name}
            </span>
            {isCaller && (
              <span className="px-1.5 py-0.5 rounded-none text-[10px] bg-[#f5c518]/10 text-[#f5c518] border border-[#f5c518]/30 font-headline font-bold uppercase">
                YOU
              </span>
            )}
            <span className={`px-2 py-0.5 rounded-none text-[10px] font-headline font-bold uppercase ${roleBadgeClass}`}>
              {isSubstitute ? 'Substitute' : 'Member'}
            </span>
          </div>

          <div className="flex items-center gap-1.5 text-xs text-[#A3A3A3]">
            <span className="font-mono text-[#D4D4D8] flex items-center gap-1 tabular-nums">
              <Gamepad2 className="w-3 h-3 text-[#f5c518] shrink-0" />
              {member.game_uid || 'UID Pending'}
            </span>
            {member.game_uid && (
              <button
                type="button"
                onClick={() => onCopyUid(member.game_uid)}
                aria-label="Copy Free Fire Character UID"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center hover:text-[#f5c518] transition-colors cursor-pointer"
              >
                {copiedUid === member.game_uid ? (
                  <Check className="w-3.5 h-3.5 text-[#10B981]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Management Controls */}
      {isCaptain && !isCaller && (
        <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap w-full sm:w-auto pt-2 sm:pt-0 border-t border-white/10 sm:border-t-0">
          <select
            aria-label={`Roster role for ${member.player_name}`}
            disabled={isOperating}
            value={member.role === 'Substitute' ? 'Substitute' : 'Member'}
            onChange={(e) => onRoleChange(member.user_id, e.target.value)}
            className="min-h-[44px] flex-1 sm:flex-none px-3 py-2 rounded-none bg-[#181818] border border-white/15 text-white hover:border-[#f5c518]/50 focus:outline-none focus:border-[#f5c518] text-xs font-headline font-bold uppercase cursor-pointer disabled:opacity-50"
          >
            <option value="Member">Member</option>
            <option value="Substitute">Substitute</option>
          </select>

          <button
            type="button"
            disabled={isOperating}
            onClick={() => onRequestTransfer(member)}
            className="min-h-[44px] flex-1 sm:flex-none px-3 py-2 rounded-none bg-[#181818] border border-white/15 text-[#D4D4D8] hover:text-[#f5c518] hover:border-[#f5c518]/50 text-xs font-headline font-bold uppercase flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
            title="Make Captain"
          >
            <Crown className="w-3.5 h-3.5 text-[#f5c518] shrink-0" />
            <span>Make Captain</span>
          </button>

          <button
            type="button"
            disabled={isOperating}
            onClick={() => onRequestRemove(member)}
            className="min-h-[44px] flex-1 sm:flex-none px-3 py-2 rounded-none bg-[#EF4444]/10 border border-[#EF4444]/40 text-[#EF4444] hover:text-white hover:bg-[#EF4444]/20 text-xs font-headline font-bold uppercase flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
            title="Remove member from squad"
          >
            <UserMinus className="w-3.5 h-3.5 shrink-0" />
            <span>Remove</span>
          </button>
        </div>
      )}
    </div>
  )
}
