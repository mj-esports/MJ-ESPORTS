import { CheckCircle2, Circle, ChevronRight } from 'lucide-react'
import { normalizeLifecycleStatus } from '../../../constants/tournamentLifecycle'

const OPERATIONAL_LIFECYCLE_STAGES = [
  { id: 'CREATE', label: 'CREATE', stages: ['Draft'] },
  { id: 'REGISTRATION', label: 'REGISTRATION', stages: ['Published', 'Registration Open', 'Registration Closed'] },
  { id: 'CHECK_IN', label: 'CHECK-IN', stages: ['Check-in Open', 'Check-in Closed'] },
  { id: 'ROOM', label: 'ROOM', stages: ['Room Released'] },
  { id: 'LIVE', label: 'LIVE', stages: ['Live'] },
  { id: 'RESULTS', label: 'RESULTS', stages: ['Results Pending'] },
  { id: 'COMPLETE', label: 'COMPLETE', stages: ['Completed', 'Prize Distributed', 'Archived'] },
]

export default function TournamentLifecycleTracker({ currentStatus = 'Draft' }) {
  const canonical = normalizeLifecycleStatus(currentStatus)

  // Find active stage index in operational steps
  const activeStepIndex = OPERATIONAL_LIFECYCLE_STAGES.findIndex((step) =>
    step.stages.includes(canonical)
  )

  return (
    <div className="bg-[#090909] border border-white/10 rounded-none p-4 space-y-3 shadow-xl">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-mono font-bold text-[#a3a3a3] uppercase tracking-wider">
          TOURNAMENT LIFECYCLE PROGRESSION
        </span>
        <span className="px-2.5 py-0.5 rounded-none text-[10px] font-mono font-extrabold bg-[#f5c518]/10 text-[#f5c518] border border-[#f5c518]/30 uppercase">
          STAGE: {canonical}
        </span>
      </div>

      {/* Visual Stepper Tracker */}
      <div className="flex items-center justify-between gap-1 overflow-x-auto pb-1 pt-1 text-xs font-mono">
        {OPERATIONAL_LIFECYCLE_STAGES.map((step, idx) => {
          const isCompleted = activeStepIndex > idx
          const isCurrent = activeStepIndex === idx

          return (
            <div key={step.id} className="flex items-center gap-1 shrink-0">
              <div
                className={`px-3 py-1.5 rounded-none border flex items-center gap-1.5 transition-all ${
                  isCurrent
                    ? 'bg-[#f5c518] text-black border-[#f5c518] font-extrabold '
                    : isCompleted
                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/40 font-bold'
                    : 'bg-[#141414] text-[#a3a3a3] border-white/10 font-semibold'
                }`}
              >
                {isCompleted ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                ) : isCurrent ? (
                  <div className="w-2 h-2 rounded-none bg-black animate-ping" />
                ) : (
                  <Circle className="w-3 h-3 text-[#a3a3a3]" />
                )}
                <span>{step.label}</span>
              </div>

              {idx < OPERATIONAL_LIFECYCLE_STAGES.length - 1 && (
                <ChevronRight className="w-3.5 h-3.5 text-white/15 shrink-0" />
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
