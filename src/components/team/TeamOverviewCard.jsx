import {
  Shield,
  Crown,
  Users,
  UserPlus,
  Settings,
  LogOut,
  CheckCircle2,
  Radio,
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
}) {
  if (!team) return null

  const maxMembers = team.max_members || 6
  const isFull = membersCount >= maxMembers
  const isRecruiting = team.is_recruiting !== false
  const logoUrl = team.logo_url || null
  const tag = team.tag || team.name?.substring(0, 3).toUpperCase() || 'SQD'
  const isVerifiedSquad = team.status === 'Verified'

  return (
    <section
      aria-label="Squad Overview"
      className="relative rounded-none bg-[#111215] border border-[#27272A] border-t-2 border-t-[#FFB900] p-4 sm:p-6 shadow-[0_8px_32px_rgba(0,0,0,0.65)] overflow-hidden"
    >
      {/* Background Tactical Gold Grid Accent */}
      <div
        className="absolute inset-0 pointer-events-none opacity-15"
        style={{
          backgroundImage: 'radial-gradient(#FFB900 1px, transparent 1px)',
          backgroundSize: '24px 24px',
        }}
      />
      <div className="absolute top-0 right-0 w-72 h-36 bg-[#FFB900]/5 rounded-none blur-3xl pointer-events-none" />

      <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-5 sm:gap-6">
        {/* Left: Squad Identity & Badges */}
        <div className="flex items-start sm:items-center gap-4 sm:gap-5 min-w-0">
          {/* Logo / Emblem */}
          <div className="relative shrink-0">
            {logoUrl ? (
              <img
                src={logoUrl}
                alt={`${team.name} emblem`}
                className="w-16 h-16 sm:w-20 sm:h-20 rounded-none object-cover border-2 border-[#FFB900]/50 bg-[#18181B]"
                onError={(e) => {
                  e.target.style.display = 'none'
                  e.target.nextSibling.style.display = 'flex'
                }}
              />
            ) : null}
            <div
              style={{ display: logoUrl ? 'none' : 'flex' }}
              className="w-16 h-16 sm:w-20 sm:h-20 rounded-none bg-gradient-to-br from-[#FFB900]/20 via-[#111215] to-[#18181B] border-2 border-[#FFB900]/50 items-center justify-center text-[#FFB900] font-['Barlow_Condensed',sans-serif] font-black text-xl sm:text-2xl tracking-wider uppercase"
            >
              {tag.slice(0, 3)}
            </div>
            {/* Online/Verified Node */}
            <div
              className="absolute -bottom-1 -right-1 w-5 h-5 rounded-none bg-[#111215] border-2 border-[#FFB900] flex items-center justify-center text-[#FFB900]"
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
              <span className="px-2 py-0.5 rounded-none bg-[#FFB900]/10 border border-[#FFB900]/30 text-[#FFB900] font-mono text-xs sm:text-sm font-bold uppercase tracking-wider">
                [{tag}]
              </span>
              {isVerifiedSquad && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-none bg-[#10B981]/10 border border-[#10B981]/30 text-[#10B981] text-[10px] font-mono font-bold uppercase tracking-wider">
                  <CheckCircle2 className="w-3 h-3" />
                  <span>VERIFIED SQUAD</span>
                </span>
              )}
            </div>

            {team.description ? (
              <p className="text-xs sm:text-sm text-[#A1A1AA] line-clamp-2 max-w-xl font-body leading-relaxed">
                {team.description}
              </p>
            ) : (
              <p className="text-xs text-[#71717A] italic">No squad motto configured yet.</p>
            )}

            {/* Badges Row */}
            <div className="flex items-center gap-2.5 sm:gap-4 flex-wrap pt-1 text-xs">
              {/* Captain */}
              <div className="flex items-center gap-1.5 text-[#e5e2e3]">
                <Crown className="w-3.5 h-3.5 text-[#FFB900] shrink-0" />
                <span className="text-[#71717A]">Captain:</span>
                <span className="font-headline font-bold text-white">{team.captain_name || 'Captain'}</span>
              </div>

              {/* Roster Capacity */}
              <div className="flex items-center gap-1.5 text-[#e5e2e3]">
                <Users className="w-3.5 h-3.5 text-[#FFB900] shrink-0" />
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
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-none bg-[#18181B] text-[#A1A1AA] border border-[#27272A] text-[11px] font-headline font-bold uppercase tracking-wider">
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
                className="flex-1 sm:flex-none min-h-[44px] px-4 py-2 rounded-none bg-[#18181B] border border-[#27272A] text-[#e5e2e3] hover:text-white hover:border-[#FFB900]/50 text-xs font-headline font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-all active:scale-[0.99] cursor-pointer"
              >
                <Settings className="w-4 h-4 text-[#FFB900]" />
                <span>Squad Settings</span>
              </button>

              <button
                type="button"
                onClick={onOpenInvite}
                disabled={isFull}
                title={isFull ? 'Squad roster has reached maximum capacity (6/6)' : 'Invite player'}
                className="flex-1 sm:flex-none min-h-[44px] px-5 py-2 rounded-none bg-[#FFB900] text-[#000000] hover:bg-[#FFC933] text-xs font-headline font-black uppercase tracking-wider flex items-center justify-center gap-2 transition-all active:scale-[0.99] disabled:opacity-50 disabled:pointer-events-none cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                <span>Invite Player</span>
              </button>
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
