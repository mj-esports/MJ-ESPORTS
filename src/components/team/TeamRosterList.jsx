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

  const totalFilled = members.length
  const emptySlotsCount = Math.max(0, 6 - totalFilled)

  return (
    <section aria-labelledby="roster-heading" className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-none bg-[#FFB900]/10 border border-[#FFB900]/30 flex items-center justify-center text-[#FFB900] shrink-0">
            <Users className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2
              id="roster-heading"
              className="text-lg sm:text-xl font-['Barlow_Condensed',sans-serif] font-black uppercase tracking-[0.04em] text-white"
            >
              Active Squad Roster
            </h2>
            <p className="text-xs text-[#A1A1AA]">6-Player competitive line-up</p>
          </div>
        </div>

        <span className="text-xs font-mono font-bold text-[#FFB900] bg-[#FFB900]/10 border border-[#FFB900]/30 px-2.5 py-1 rounded-none shrink-0 tabular-nums">
          {totalFilled} / 6 SLOTS
        </span>
      </div>

      {/* Roster Cards Grid */}
      <div className="space-y-3">
        {/* 1. CAPTAIN */}
        {captain && (
          <div className="p-3.5 sm:p-4 rounded-none bg-[#111215] border border-[#FFB900]/50 shadow-[0_2px_15px_rgba(255,185,0,0.06)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 transition-all">
            <div className="flex items-center gap-3 min-w-0">
              {/* Avatar */}
              <div className="relative shrink-0">
                {captain.avatar_url ? (
                  <img
                    src={captain.avatar_url}
                    alt={captain.player_name}
                    className="w-11 h-11 rounded-none object-cover border border-[#FFB900]/60 bg-[#18181B]"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-none bg-[#FFB900]/10 border border-[#FFB900]/40 flex items-center justify-center text-[#FFB900] font-headline font-bold text-sm">
                    {captain.player_name?.slice(0, 2).toUpperCase() || 'CP'}
                  </div>
                )}
                <div
                  className="absolute -top-1 -right-1 w-4 h-4 rounded-none bg-[#FFB900] text-[#000000] flex items-center justify-center shadow-sm"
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
                    <span className="px-1.5 py-0.5 rounded-none text-[10px] bg-[#FFB900]/10 text-[#FFB900] border border-[#FFB900]/30 font-headline font-bold uppercase">
                      YOU
                    </span>
                  )}
                  <span className="px-2 py-0.5 rounded-none text-[10px] bg-[#FFB900]/15 text-[#FFB900] border border-[#FFB900]/40 font-headline font-bold uppercase flex items-center gap-1">
                    <Crown className="w-2.5 h-2.5" />
                    <span>Captain</span>
                  </span>
                </div>

                <div className="flex items-center gap-1.5 text-xs text-[#A1A1AA]">
                  <span className="font-mono text-[#e5e2e3] flex items-center gap-1 tabular-nums">
                    <Gamepad2 className="w-3 h-3 text-[#FFB900] shrink-0" />
                    {captain.game_uid || 'UID Pending'}
                  </span>
                  {captain.game_uid && (
                    <button
                      type="button"
                      onClick={() => handleCopyUid(captain.game_uid)}
                      aria-label="Copy Free Fire Character UID"
                      className="min-w-[36px] min-h-[36px] flex items-center justify-center hover:text-[#FFB900] transition-colors cursor-pointer"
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

            <div className="flex items-center gap-2 text-xs text-[#A1A1AA] shrink-0 self-start sm:self-center">
              <span className="px-2.5 py-1 bg-[#18181B] border border-[#27272A] text-[10px] font-mono uppercase tracking-wider text-[#A1A1AA] rounded-none">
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
            className="p-3.5 rounded-none border border-dashed border-[#27272A] bg-[#111215]/60 flex items-center justify-between gap-2 text-xs text-[#A1A1AA]"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-none border border-dashed border-[#27272A] bg-[#18181B]/60 flex items-center justify-center text-[#71717A] shrink-0">
                <Users className="w-4 h-4" />
              </div>
              <span className="font-headline font-semibold text-[#A1A1AA] truncate">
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
    ? 'bg-[#FF8C00]/15 text-[#FF8C00] border border-[#FF8C00]/30'
    : 'bg-[#FFB900]/10 text-[#FFB900] border border-[#FFB900]/30'

  const avatarAccentClass = isSubstitute
    ? 'bg-[#FF8C00]/10 border-[#FF8C00]/30 text-[#FF8C00]'
    : 'bg-[#FFB900]/10 border-[#FFB900]/30 text-[#FFB900]'

  return (
    <div
      className={`p-3.5 sm:p-4 rounded-none bg-[#111215] flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 transition-all ${
        isSubstitute
          ? 'border border-dashed border-[#27272A] hover:border-[#FF8C00]/40'
          : 'border border-[#27272A] hover:border-[#FFB900]/40'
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
              <span className="px-1.5 py-0.5 rounded-none text-[10px] bg-[#FFB900]/10 text-[#FFB900] border border-[#FFB900]/30 font-headline font-bold uppercase">
                YOU
              </span>
            )}
            <span className={`px-2 py-0.5 rounded-none text-[10px] font-headline font-bold uppercase ${roleBadgeClass}`}>
              {isSubstitute ? 'Substitute' : 'Member'}
            </span>
          </div>

          <div className="flex items-center gap-1.5 text-xs text-[#A1A1AA]">
            <span className="font-mono text-[#e5e2e3] flex items-center gap-1 tabular-nums">
              <Gamepad2 className="w-3 h-3 text-[#FFB900] shrink-0" />
              {member.game_uid || 'UID Pending'}
            </span>
            {member.game_uid && (
              <button
                type="button"
                onClick={() => onCopyUid(member.game_uid)}
                aria-label="Copy Free Fire Character UID"
                className="min-w-[36px] min-h-[36px] flex items-center justify-center hover:text-[#FFB900] transition-colors cursor-pointer"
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
        <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap w-full sm:w-auto pt-2 sm:pt-0 border-t border-[#27272A]/60 sm:border-t-0">
          <select
            aria-label={`Roster role for ${member.player_name}`}
            disabled={isOperating}
            value={member.role === 'Substitute' ? 'Substitute' : 'Member'}
            onChange={(e) => onRoleChange(member.user_id, e.target.value)}
            className="min-h-[44px] flex-1 sm:flex-none px-3 py-2 rounded-none bg-[#18181B] border border-[#27272A] text-white hover:border-[#FFB900]/50 focus:outline-none focus:border-[#FFB900] text-xs font-headline font-bold uppercase cursor-pointer disabled:opacity-50"
          >
            <option value="Member">Member</option>
            <option value="Substitute">Substitute</option>
          </select>

          <button
            type="button"
            disabled={isOperating}
            onClick={() => onRequestTransfer(member)}
            className="min-h-[44px] flex-1 sm:flex-none px-3 py-2 rounded-none bg-[#18181B] border border-[#27272A] text-[#e5e2e3] hover:text-[#FFB900] hover:border-[#FFB900]/50 text-xs font-headline font-bold uppercase flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
            title="Make Captain"
          >
            <Crown className="w-3.5 h-3.5 text-[#FFB900] shrink-0" />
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
