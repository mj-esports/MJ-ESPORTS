import { useTournaments } from '../contexts/TournamentContext'
import FinanceDashboardView from '../components/admin/FinanceDashboardView'

export default function AdminFinancePage() {
  const { tournaments } = useTournaments()

  return (
    <div className="min-h-screen bg-[#090909] text-white font-body antialiased selection:bg-[#f5c518] selection:text-[#090909]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
        <div className="bg-[#141414] border border-white/10 border-t-2 border-t-[#f5c518] rounded-none p-5 sm:p-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-[11px] font-headline font-bold uppercase tracking-[0.2em] text-[#a3a3a3]">
              <span className="w-5 h-[2px] bg-[#f5c518]" aria-hidden="true" />
              <span>TREASURY &amp; SETTLEMENTS</span>
            </div>
            <h1 className="font-headline text-3xl sm:text-4xl font-black text-white uppercase tracking-tight leading-none">
              FINANCE <em className="text-[#f5c518] italic">OPERATIONS.</em>
            </h1>
            <p className="text-xs text-[#a3a3a3] font-sans">
              Free Fire India prize settlements, ledger reconciliation, and payout governance.
            </p>
          </div>
          <span className="self-start sm:self-auto px-3 py-1.5 rounded-none bg-[#181818] border border-[#f29a38]/35 text-[10px] font-mono font-bold text-[#f29a38] tracking-wider uppercase">
            FREE FIRE INDIA ONLY
          </span>
        </div>

        <div className="bg-[#141414] border border-white/10 rounded-none p-4 sm:p-6">
          <FinanceDashboardView tournaments={tournaments} />
        </div>
      </div>
    </div>
  )
}
