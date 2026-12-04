import { useState, useMemo } from 'react'
import { Search, Filter, Gamepad2 } from 'lucide-react'

export default function PlayerDirectoryTable({ users = [], onSelectPlayer }) {
  const [searchQuery, setSearchQuery] = useState('')
  const [gameFilter, setGameFilter] = useState('ALL')
  const [statusFilter, setStatusFilter] = useState('ALL')

  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      const q = searchQuery.toLowerCase()
      const matchesSearch =
        (u.username || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.gameUid || '').toLowerCase().includes(q) ||
        (u.gameIgn || u.username || '').toLowerCase().includes(q)

      const matchesGame =
        gameFilter === 'ALL' || (u.game || '').toUpperCase().replace(/\s+/g, '').includes(gameFilter)

      const matchesStatus =
        statusFilter === 'ALL' || (u.verificationStatus || '').toUpperCase() === statusFilter

      return matchesSearch && matchesGame && matchesStatus
    })
  }, [users, searchQuery, gameFilter, statusFilter])

  return (
    <div className="space-y-4 font-mono">

      {/* Search & Filter Controls */}
      <div className="bg-[#141414] border border-white/10 rounded-none p-4 shadow-xl flex flex-col md:flex-row items-center justify-between gap-3">
        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 text-[#a3a3a3] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search Username, Email, Game UID..."
            className="w-full min-h-[44px] bg-[#090909] border border-white/10 rounded-none pl-9 pr-3 py-2 text-xs text-white placeholder-[#a3a3a3] focus:border-[#f5c518] focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-2 flex-wrap w-full md:w-auto">
          <div className="flex items-center gap-1 bg-[#090909] border border-white/10 rounded-none px-3 min-h-[44px] text-xs text-white">
            <Gamepad2 className="w-3.5 h-3.5 text-[#f5c518]" />
            <select
              value={gameFilter}
              onChange={(e) => setGameFilter(e.target.value)}
              className="bg-transparent text-xs text-white focus:outline-none cursor-pointer py-2"
            >
              <option value="ALL" className="bg-[#141414]">All Games</option>
              <option value="FREEFIRE" className="bg-[#141414]">Free Fire India</option>
            </select>
          </div>

          <div className="flex items-center gap-1 bg-[#090909] border border-white/10 rounded-none px-3 min-h-[44px] text-xs text-white">
            <Filter className="w-3.5 h-3.5 text-[#f5c518]" />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="bg-transparent text-xs text-white focus:outline-none cursor-pointer py-2"
            >
              <option value="ALL" className="bg-[#141414]">All Statuses</option>
              <option value="VERIFIED" className="bg-[#141414]">VERIFIED</option>
              <option value="PENDING" className="bg-[#141414]">PENDING</option>
              <option value="UNVERIFIED" className="bg-[#141414]">UNVERIFIED</option>
              <option value="REJECTED" className="bg-[#141414]">REJECTED</option>
              <option value="SUSPENDED" className="bg-[#141414]">SUSPENDED</option>
            </select>
          </div>
        </div>
      </div>

      {/* Directory Table */}
      <div className="bg-[#141414] border border-white/10 rounded-none overflow-hidden shadow-xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#090909] border-b border-white/10 text-[#a3a3a3] uppercase text-[10px] tracking-wider">
              <tr>
                <th className="p-3">MJ ACCOUNT</th>
                <th className="p-3">GAME IDENTITY</th>
                <th className="p-3">GAME UID</th>
                <th className="p-3">STATUS</th>
                <th className="p-3">MATCHES / KILLS</th>
                <th className="p-3 text-right">ACTION</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-[#a3a3a3]">
                    No player accounts found matching filter parameters.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u) => {
                  const status = (u.verificationStatus || 'Pending').toUpperCase()
                  const statusColor =
                    status === 'VERIFIED'
                      ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                      : status === 'PENDING'
                        ? 'bg-[#f29a38]/10 text-[#f29a38] border-[#f29a38]/30'
                        : status === 'SUSPENDED' || status === 'REJECTED'
                          ? 'bg-red-950 text-red-400 border-red-500/40'
                          : 'bg-[#181818] text-[#a3a3a3] border-white/10'

                  return (
                    <tr key={u.id} className="hover:bg-[#181818] transition-colors">
                      <td className="p-3">
                        <div className="flex items-center gap-2.5">
                          <div className="w-7 h-7 rounded-none bg-[#090909] border border-white/10 flex items-center justify-center text-[#f5c518] font-bold">
                            {(u.username || 'P')[0].toUpperCase()}
                          </div>
                          <div>
                            <span className="font-bold text-white block leading-tight">{u.username}</span>
                            <span className="text-[10px] text-[#a3a3a3] block">{u.email}</span>
                          </div>
                        </div>
                      </td>

                      <td className="p-3">
                        <span className="text-white font-bold block">{u.gameIgn || u.username}</span>
                        <span className="text-[10px] text-[#f5c518] block">{u.game || 'Free Fire India'}</span>
                      </td>

                      <td className="p-3 font-mono font-bold text-emerald-400">
                        {u.gameUid || 'N/A'}
                      </td>

                      <td className="p-3">
                        <span className={`px-2 py-0.5 rounded-none text-[9px] font-bold border ${statusColor}`}>
                          {status}
                        </span>
                      </td>

                      <td className="p-3 text-[#a3a3a3] font-mono">
                        <span>{u.matchesPlayed != null ? `${u.matchesPlayed} Played` : '—'}</span>
                        <span className="text-[10px] text-[#a3a3a3] block">
                          Kills: {u.kills != null ? u.kills : '—'}
                        </span>
                      </td>

                      <td className="p-3 text-right">
                        <button
                          onClick={() => onSelectPlayer(u)}
                          className="min-h-[44px] sm:min-h-0 px-3 py-1.5 bg-[#090909] hover:bg-[#f5c518] text-[#f5c518] hover:text-[#090909] border border-[#f5c518]/30 rounded-none text-[10px] font-bold uppercase transition-all cursor-pointer"
                        >
                          INSPECT
                        </button>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

    </div>
  )
}
