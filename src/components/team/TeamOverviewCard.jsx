import {
  Shield,
  Crown,
  Users,
  UserPlus,
  Settings,
  LogOut,
  CheckCircle2,
  Radio,
  Trash2,
} from 'lucide-react'

/**
 * Hero summary card displaying squad identity, captaincy, capacity, recruitment state, and core CTAs.
 */
export default function TeamOverviewCard({
  team,
  membersCount = 1,
  isCaptain = false,
  onOpenSettings,
  onOpenInvite,
  onLeaveTeam,
  onDeleteTeam,
}) {
  if (!team) return null

  const normalizedType = team.team_type === 'duo' ? 'duo' : 'squad'
  const formatBadgeLabel = normalizedType === 'duo' ? 'DUO' : 'SQUAD'
  const maxMembers = team.max_members || (normalizedType === 'duo' ? 3 : 6)
  const isFull = membersCount >= maxMembers
  const isRecruiting = team.is_recruiting !== false
  const logoUrl = team.logo_url || null
  const tag = team.tag || team.name?.substring(0, 3).toUpperCase() || 'SQD'
  const isVerifiedSquad = team.status === 'Verified'

  return (
    <section
      aria-label="Squad Overview"
      className="relative rounded-none bg-[#141414] border border-white/10 border-t-2 border-t-[#f5c518] p-4 sm:p-6 shadow-[0_8px_32px_rgba(0,0,0,0.65)] overflow-hidden"
    >
      {/* Background Tactical Gold Grid Accent */}
      <div
        className="absolute inset-0 pointer-events-none opacity-15"
        style={{
          backgroundImage: 'radial-gradient(#f5c518 1px, transparent 1px)',
          backgroundSize: '24px 24px',
        }}
      />

      <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-5 sm:gap-6">
        {/* Left: Squad Identity & Badges */}
        <div className="flex items-start sm:items-center gap-4 sm:gap-5 min-w-0">
          {/* Logo / Emblem */}
          <div className="relative shrink-0">
            {logoUrl ? (
              <img
                src={logoUrl}
                alt={`${team.name} emblem`}
                className="w-16 h-16 sm:w-20 sm:h-20 rounded-none object-cover border-2 border-[#f5c518]/50 bg-[#181818]"
                onError={(e) => {
                  e.target.style.display = 'none'
                  e.target.nextSibling.style.display = 'flex'
                }}
              />
            ) : null}
            <div
              style={{ display: logoUrl ? 'none' : 'flex' }}
              className="w-16 h-16 sm:w-20 sm:h-20 rounded-none bg-gradient-to-br from-[#f5c518]/20 via-[#141414] to-[#181818] border-2 border-[#f5c518]/50 items-center justify-center text-[#f5c518] font-['Barlow_Condensed',sans-serif] font-black text-xl sm:text-2xl tracking-wider uppercase"
            >
              {tag.slice(0, 3)}
            </div>
            {/* Online/Verified Node */}
            <div
              className="absolute -bottom-1 -right-1 w-5 h-5 rounded-none bg-[#141414] border-2 border-[#f5c518] flex items-center justify-center text-[#f5c518]"
              title="Free Fire India Competitive Squad"
            >
              <Shield className="w-2.5 h-2.5" />
            </div>
          </div>

          {/* Details */}
          <div className="space-y-1.5 flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-2xl sm:text-3xl font-['Barlow_Condensed',sans-serif] font-black text-white tracking-[0.04em] uppercase break-words leading-none">
                {team.name}
              </h1>
              <span className="px-2 py-0.5 rounded-none bg-[#f5c518]/10 border border-[#f5c518]/30 text-[#f5c518] font-mono text-xs sm:text-sm font-bold uppercase tracking-wider">
                [{tag}]
              </span>
              <span className="px-2 py-0.5 rounded-none bg-[#181818] border border-[#f5c518]/40 text-[#f5c518] font-mono text-[10px] font-bold uppercase tracking-wider">
                {formatBadgeLabel}
              </span>
              {isVerifiedSquad && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-none bg-[#10B981]/10 border border-[#10B981]/30 text-[#10B981] text-[10px] font-mono font-bold uppercase tracking-wider">
                  <CheckCircle2 className="w-3 h-3" />
                  <span>VERIFIED SQUAD</span>
                </span>
              )}
            </div>

            {team.description ? (
              <p className="text-xs sm:text-sm text-[#A3A3A3] line-clamp-2 max-w-xl font-body leading-relaxed">
                {team.description}
              </p>
            ) : (
              <p className="text-xs text-[#71717A] italic">No squad motto configured yet.</p>
            )}

            {/* Badges Row */}
            <div className="flex items-center gap-2.5 sm:gap-4 flex-wrap pt-1 text-xs">
              {/* Captain */}
              <div className="flex items-center gap-1.5 text-[#D4D4D8]">
                <Crown className="w-3.5 h-3.5 text-[#f5c518] shrink-0" />
                <span className="text-[#71717A]">Captain:</span>
                <span className="font-headline font-bold text-white">{team.captain_name || 'Captain'}</span>
              </div>

              {/* Roster Capacity */}
              <div className="flex items-center gap-1.5 text-[#D4D4D8]">
                <Users className="w-3.5 h-3.5 text-[#f5c518] shrink-0" />
                <span className="text-[#71717A]">Roster:</span>
                <span className="font-mono font-bold text-white tabular-nums">
                  {membersCount} / {maxMembers}
                </span>
              </div>

              {/* Recruitment Status */}
              <div>
                {isRecruiting && !isFull ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-none bg-[#10B981]/10 text-[#10B981] border border-[#10B981]/30 text-[11px] font-headline font-bold uppercase tracking-wider">
                    <Radio className="w-2.5 h-2.5 animate-pulse text-[#10B981]" />
                    <span>Recruiting Open</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-none bg-[#181818] text-[#A3A3A3] border border-white/10 text-[11px] font-headline font-bold uppercase tracking-wider">
                    <span>{isFull ? 'Roster Full' : 'Recruiting Closed'}</span>
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Right: Actions */}
        <div className="flex items-center gap-2.5 flex-wrap sm:flex-nowrap w-full md:w-auto pt-2 md:pt-0 shrink-0">
          {isCaptain ? (
            <>
              <button
                type="button"
                onClick={onOpenSettings}
                className="flex-1 sm:flex-none min-h-[44px] px-4 py-2 rounded-none bg-[#181818] border border-white/15 text-[#D4D4D8] hover:text-white hover:border-[#f5c518]/50 text-xs font-headline font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-all active:scale-[0.99] cursor-pointer"
              >
                <Settings className="w-4 h-4 text-[#f5c518]" />
                <span>Squad Settings</span>
              </button>

              <button
                type="button"
                onClick={onOpenInvite}
                disabled={isFull}
                title={isFull ? `Squad roster has reached maximum capacity (${maxMembers}/${maxMembers})` : 'Invite player'}
                className="flex-1 sm:flex-none min-h-[44px] px-5 py-2 rounded-none bg-[#f5c518] text-[#090909] hover:bg-[#ffdc4b] text-xs font-headline font-black uppercase tracking-wider flex items-center justify-center gap-2 transition-all active:scale-[0.99] disabled:opacity-50 disabled:pointer-events-none cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                <span>Invite Player</span>
              </button>

              {onDeleteTeam && (
                <button
                  type="button"
                  onClick={onDeleteTeam}
                  title={`Permanently delete ${formatBadgeLabel.toLowerCase()}`}
                  className="flex-1 sm:flex-none min-h-[44px] px-4 py-2 rounded-none bg-[#EF4444]/10 border border-[#EF4444]/40 text-[#EF4444] hover:bg-[#EF4444]/20 hover:text-white text-xs font-headline font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-all active:scale-[0.99] cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Delete Team</span>
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={onLeaveTeam}
              className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-none bg-[#EF4444]/10 border border-[#EF4444]/40 text-[#EF4444] hover:bg-[#EF4444]/20 hover:text-white text-xs font-headline font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-all active:scale-[0.99] cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Leave Squad</span>
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
