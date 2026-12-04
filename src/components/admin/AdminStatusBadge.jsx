/**
 * Reusable Admin Status Badge Component
 * Standardized status indicators across MJ ESPORTS Admin Command Center
 */
export default function AdminStatusBadge({ status, size = 'sm', className = '' }) {
  const normalized = String(status || '').trim().toUpperCase()

  let variant = 'default'
  let label = status || 'UNKNOWN'
  let isLive = false
  let isPending = false

  if (normalized === 'LIVE' || normalized === 'LIVE NOW') {
    variant = 'live'
    label = 'LIVE'
    isLive = true
  } else if (
    normalized === 'REGISTRATION OPEN' ||
    normalized === 'OPEN' ||
    normalized === 'REGISTRATIONS OPEN'
  ) {
    variant = 'open'
    label = 'REGISTRATION OPEN'
  } else if (normalized === 'UPCOMING') {
    variant = 'upcoming'
    label = 'UPCOMING'
  } else if (normalized === 'FULL' || normalized === 'ALMOST FULL' || normalized === 'BRACKET LOCKED') {
    variant = 'full'
    label = normalized === 'BRACKET LOCKED' ? 'BRACKET LOCKED' : 'FULL'
  } else if (normalized === 'COMPLETED' || normalized === 'FINISHED') {
    variant = 'completed'
    label = 'COMPLETED'
  } else if (normalized === 'CANCELLED' || normalized === 'CANCELED') {
    variant = 'cancelled'
    label = 'CANCELLED'
  } else if (normalized === 'RESULTS PENDING' || normalized === 'RESULTS_PENDING' || normalized === 'PENDING RESULTS') {
    variant = 'results_pending'
    label = 'RESULTS PENDING'
    isPending = true
  } else if (normalized === 'PENDING') {
    variant = 'pending'
    label = 'PENDING'
    isPending = true
  } else if (normalized === 'FAILED') {
    variant = 'failed'
    label = 'FAILED'
  }

  const stylesByVariant = {
    live: 'bg-[#f29a38]/15 text-[#f29a38] border-[#f29a38]/40 font-headline',
    open: 'bg-[#f5c518]/10 text-[#f5c518] border-[#f5c518]/30 font-headline',
    upcoming: 'bg-[#181818] text-[#f5c518] border-white/10 font-headline',
    full: 'bg-[#f5c518]/10 text-[#f5c518] border-[#f5c518]/40 font-headline',
    results_pending: 'bg-[#f5c518]/15 text-[#f5c518] border-[#f5c518]/40 font-headline',
    completed: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30 font-headline',
    cancelled: 'bg-red-950/40 text-red-400 border-red-900/40 font-headline',
    pending: 'bg-[#f29a38]/10 text-[#f29a38] border-[#f29a38]/30 font-headline',
    failed: 'bg-red-950/40 text-red-400 border-red-900/40 font-headline',
    default: 'bg-[#181818] text-[#a3a3a3] border-white/10 font-headline',
  }

  const sizeStyles = {
    xs: 'px-2 py-0.5 text-[9px] tracking-wider',
    sm: 'px-2.5 py-0.5 text-[10px] tracking-wider',
    md: 'px-3 py-1 text-xs tracking-wider',
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 font-bold uppercase rounded-none border select-none ${
        sizeStyles[size] || sizeStyles.sm
      } ${stylesByVariant[variant] || stylesByVariant.default} ${className}`}
    >
      {isLive && <span className="w-1.5 h-1.5 rounded-none bg-[#f29a38] animate-pulse" />}
      {isPending && <span className="w-1.5 h-1.5 rounded-none bg-[#f29a38] animate-ping" />}
      <span>{label}</span>
    </span>
  )
}
