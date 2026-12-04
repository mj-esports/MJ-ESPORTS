import { useState, useMemo } from 'react'
import {
  ShieldCheck,
  CheckCircle2,
  XCircle,
  Search
} from 'lucide-react'

export default function TournamentEligibilityAuditor({ users = [] }) {
  const [searchQuery, setSearchQuery] = useState('')

  // Calculate audit results for each player
  const auditedPlayers = useMemo(() => {
    return users.map((u) => {
      const isIdentityVerified =
        u.verificationStatus === 'Verified' ||
        u.verificationStatus === 'VERIFIED'

      const hasValidUid = Boolean(u.gameUid && u.gameUid !== 'N/A')
      const isRegistered = (u.registrationHistory || []).length > 0
      const isTeamValid = Boolean(u.username || u.gameIgn)

      const isFullyEligible = isIdentityVerified && hasValidUid && isRegistered

      return {
        ...u,
        isIdentityVerified,
        hasValidUid,
        isRegistered,
        isTeamValid,
        isFullyEligible,
      }
    })
  }, [users])

  const filteredAuditedPlayers = useMemo(() => {
    return auditedPlayers.filter((p) => {
      const q = searchQuery.toLowerCase()
      return (
        (p.username || '').toLowerCase().includes(q) ||
        (p.email || '').toLowerCase().includes(q) ||
        (p.gameUid || '').toLowerCase().includes(q)
      )
    })
  }, [auditedPlayers, searchQuery])

  return (
    <div className="space-y-4 font-mono">

      {/* Header */}
      <div className="bg-[#141414] border border-white/10 rounded-none p-4 shadow-xl flex items-center justify-between">
        <div>
          <h3 className="font-headline text-sm font-bold text-white uppercase tracking-wide flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#f5c518]" />
            <span>TOURNAMENT ELIGIBILITY AUDITOR</span>
          </h3>
          <p className="text-xs text-[#a3a3a3] mt-0.5">
            Automated compliance check for Verified Game Identity and Tournament Registrations.
          </p>
        </div>
        <span className="px-2.5 py-0.5 rounded-none text-[10px] font-bold bg-[#f5c518]/10 text-[#f5c518] border border-[#f5c518]/30 uppercase">
          READ-ONLY AUDIT
        </span>
      </div>

      {/* Search Bar */}
      <div className="bg-[#141414] border border-white/10 rounded-none p-4 shadow-xl">
        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 text-[#a3a3a3] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Audit Player Username or Game UID..."
            className="w-full min-h-[44px] bg-[#090909] border border-white/10 rounded-none pl-9 pr-3 py-2 text-xs text-white focus:border-[#f5c518] focus:outline-none"
          />
        </div>
      </div>

      {/* Audit Results Table */}
      <div className="bg-[#141414] border border-white/10 rounded-none overflow-hidden shadow-xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#090909] border-b border-white/10 text-[#a3a3a3] uppercase text-[10px]">
              <tr>
                <th className="p-3">PLAYER IDENTITY</th>
                <th className="p-3">GAME UID</th>
                <th className="p-3">1. IDENTITY VERIFIED</th>
                <th className="p-3">2. REGISTERED</th>
                <th className="p-3">3. ROSTER VALID</th>
                <th className="p-3 text-right">OVERALL ELIGIBILITY</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {filteredAuditedPlayers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-[#a3a3a3]">
                    No player records found for eligibility audit.
                  </td>
                </tr>
              ) : (
                filteredAuditedPlayers.map((p) => (
                  <tr key={p.id} className="hover:bg-[#090909]/50 transition-colors">
                    <td className="p-3">
                      <span className="font-bold text-white block">{p.username}</span>
                      <span className="text-[10px] text-[#a3a3a3] block">{p.email}</span>
                    </td>

                    <td className="p-3 font-bold text-[#f5c518]">
                      {p.gameUid || 'N/A'}
                    </td>

                    <td className="p-3">
                      {p.isIdentityVerified ? (
                        <span className="text-emerald-400 font-bold flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" /> VERIFIED
                        </span>
                      ) : (
                        <span className="text-red-400 font-bold flex items-center gap-1">
                          <XCircle className="w-3.5 h-3.5" /> PENDING
                        </span>
                      )}
                    </td>

                    <td className="p-3">
                      {p.isRegistered ? (
                        <span className="text-emerald-400 font-bold flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" /> YES
                        </span>
                      ) : (
                        <span className="text-[#a3a3a3] flex items-center gap-1">
                          <XCircle className="w-3.5 h-3.5" /> NO
                        </span>
                      )}
                    </td>

                    <td className="p-3">
                      {p.isTeamValid ? (
                        <span className="text-emerald-400 font-bold flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" /> VALID
                        </span>
                      ) : (
                        <span className="text-red-400 font-bold flex items-center gap-1">
                          <XCircle className="w-3.5 h-3.5" /> INVALID
                        </span>
                      )}
                    </td>

                    <td className="p-3 text-right">
                      {p.isFullyEligible ? (
                        <span className="px-2.5 py-1 bg-emerald-500/10 text-emerald-400 border border-emerald-500/40 rounded-none font-bold text-[10px] uppercase">
                          ELIGIBLE ✓
                        </span>
                      ) : (
                        <span className="px-2.5 py-1 bg-red-950 text-red-400 border border-red-500/40 rounded-none font-bold text-[10px] uppercase">
                          NOT ELIGIBLE ✕
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

    </div>
  )
}
