import { useEffect } from 'react'
import { X, Lock, Unlock, Award, CheckCircle2, Info } from 'lucide-react'

/**
 * Responsive dark-gold sharp-edge Trophy Inspector modal for inspecting an achievement's
 * unlock criteria, live authoritative progress, tier points, and current status.
 */
export default function TrophyDetailsModal({ isOpen, achievement, onClose }) {
  useEffect(() => {
    if (!isOpen || !achievement) return undefined

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        onClose?.()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, achievement, onClose])

  if (!isOpen || !achievement) return null

  const Icon = achievement.icon || Award
  const isUnlocked = Boolean(achievement.unlocked)
  const target = Math.max(1, Number(achievement.progressTarget || 1))
  const current = Math.max(0, Number(achievement.progressCurrent || 0))
  const progressPct = Math.min(100, Math.round((current / target) * 100))

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="trophy-details-modal-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose?.()
        }
      }}
    >
      <div className="bg-[#111215] border border-[#27272A] border-t-2 border-t-[#FFB900] rounded-none w-full max-w-md max-h-[90vh] overflow-y-auto p-4 sm:p-6 space-y-4 font-mono text-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#27272A] pb-3.5">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`w-11 h-11 rounded-none border flex items-center justify-center shrink-0 ${
                isUnlocked
                  ? achievement.color || 'text-[#FFB900] border-[#FFB900]/40 bg-[#FFB900]/10'
                  : 'text-[#71717A] border-[#27272A] bg-[#18181B]'
              }`}
            >
              <Icon className="w-5 h-5" />
            </div>

            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-bold uppercase tracking-widest text-[#FFB900]">
                  TROPHY DETAILS
                </span>
                {isUnlocked ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-none text-[9px] font-bold uppercase bg-[#10B981]/15 text-[#10B981] border border-[#10B981]/30">
                    <Unlock className="w-2.5 h-2.5" />
                    <span>UNLOCKED</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-none text-[9px] font-bold uppercase bg-[#18181B] text-[#A1A1AA] border border-[#27272A]">
                    <Lock className="w-2.5 h-2.5" />
                    <span>LOCKED</span>
                  </span>
                )}
              </div>

              <h2
                id="trophy-details-modal-title"
                className="font-['Barlow_Condensed',sans-serif] text-xl sm:text-2xl font-black uppercase tracking-[0.04em] text-white break-words leading-tight"
              >
                {achievement.title}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close trophy details modal"
            className="min-w-[44px] min-h-[44px] -mr-1 -mt-1 rounded-none flex items-center justify-center bg-[#18181B] border border-[#27272A] text-[#A1A1AA] hover:text-white hover:border-[#FFB900]/50 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Description */}
        <p className="text-xs text-[#A1A1AA] font-sans leading-relaxed">
          {achievement.description}
        </p>

        {/* Unlock Criteria */}
        <div className="p-3 bg-[#18181B] border border-[#27272A] rounded-none space-y-1">
          <span className="text-[9px] font-bold uppercase tracking-wider text-[#71717A] block">
            UNLOCK CRITERIA
          </span>
          <p className="text-xs font-sans text-white font-medium">
            {achievement.criteriaLabel || achievement.description}
          </p>
        </div>

        {/* Live Progress */}
        <div className="p-3 bg-[#18181B] border border-[#27272A] rounded-none space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#A1A1AA]">
              LIVE PROGRESS
            </span>
            <span
              className={`font-bold tabular-nums ${
                isUnlocked ? 'text-[#10B981]' : 'text-[#FFB900]'
              }`}
            >
              {achievement.progressText} ({progressPct}%)
            </span>
          </div>

          <div className="w-full h-2 bg-[#090909] border border-[#27272A] rounded-none overflow-hidden">
            <div
              className={`h-full transition-all duration-300 rounded-none ${
                isUnlocked ? 'bg-[#10B981]' : 'bg-[#FFB900]'
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* Status & Tier Points Grid */}
        <div className="grid grid-cols-2 gap-2.5 text-xs">
          <div className="p-3 bg-[#18181B] border border-[#27272A] rounded-none flex flex-col justify-between gap-1">
            <span className="text-[9px] uppercase tracking-wider text-[#71717A]">
              CURRENT STATUS
            </span>
            <span
              className={`font-black uppercase flex items-center gap-1.5 ${
                isUnlocked ? 'text-[#10B981]' : 'text-[#A1A1AA]'
              }`}
            >
              {isUnlocked ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>UNLOCKED</span>
                </>
              ) : (
                <>
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span>LOCKED</span>
                </>
              )}
            </span>
          </div>

          <div className="p-3 bg-[#18181B] border border-[#27272A] rounded-none flex flex-col justify-between gap-1">
            <span className="text-[9px] uppercase tracking-wider text-[#71717A]">
              COMPLETION REWARD
            </span>
            <span className="font-black text-[#FFB900] tabular-nums">
              +{achievement.points} XP
            </span>
          </div>
        </div>

        {/* Authoritative Timestamp Note */}
        <div className="p-3 bg-[#090909] border border-[#27272A] rounded-none flex items-start gap-2 text-[11px] text-[#A1A1AA] font-sans leading-relaxed">
          <Info className="w-3.5 h-3.5 text-[#FFB900] shrink-0 mt-0.5" />
          <span>
            {isUnlocked
              ? 'Derived live from confirmed Free Fire India tournament results. Individual badge unlock timestamps are not stored in the database.'
              : 'Automatically unlocks once your Free Fire India tournament results meet the milestone criteria.'}
          </span>
        </div>

        {/* Action */}
        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[44px] py-2.5 px-4 rounded-none bg-[#FFB900] hover:bg-[#FFC933] text-black font-['Barlow_Condensed',sans-serif] font-black uppercase text-sm tracking-[0.06em] transition-colors cursor-pointer"
        >
          CLOSE INSPECTOR
        </button>
      </div>
    </div>
  )
}
