import { useState, useEffect, useCallback, useMemo } from 'react'
import { Shield, Search, Clock, User, RefreshCw, ArrowDownToLine } from 'lucide-react'
import EmptyState from '../common/EmptyState'
import { MiniMJLoader } from '../AuthLoader'
import { supabase, isSupabaseConfigured } from '../../lib/supabase'

function inferSeverity(action = '') {
  const normalized = String(action || '').toUpperCase()
  if (
    normalized.includes('CANCEL') ||
    normalized.includes('VOID') ||
    normalized.includes('SUSPEND') ||
    normalized.includes('DELETE')
  ) {
    return 'CRITICAL'
  }
  if (
    normalized.includes('REJECT') ||
    normalized.includes('OVERRIDE') ||
    normalized.includes('REUPLOAD') ||
    normalized.includes('CLOSE') ||
    normalized.includes('DISQUALIFY')
  ) {
    return 'WARNING'
  }
  return 'INFO'
}

function formatDetails(raw) {
  if (!raw) return 'No additional metadata recorded.'
  if (typeof raw === 'string') return raw
  try {
    const entries = Object.entries(raw).filter(([, val]) => val !== null && val !== undefined && val !== '')
    if (entries.length === 0) return 'No additional metadata recorded.'
    return entries.map(([key, val]) => `${key}: ${typeof val === 'object' ? JSON.stringify(val) : val}`).join(' • ')
  } catch {
    return String(raw)
  }
}

export default function AdminAuditLogsView() {
  const [searchQuery, setSearchQuery] = useState('')
  const [severityFilter, setSeverityFilter] = useState('ALL')
  const [categoryFilter, setCategoryFilter] = useState('ALL')
  const [auditLogs, setAuditLogs] = useState([])
  const [loading, setLoading] = useState(true)

  const fetchAuditLogs = useCallback(async () => {
    setLoading(true)
    try {
      if (!isSupabaseConfigured) {
        setAuditLogs([])
        return
      }

      const [
        { data: matchLogs, error: matchErr },
        { data: evidenceLogs, error: evErr },
        { data: roleRows },
      ] = await Promise.all([
        supabase
          .from('match_operations_audit_log')
          .select('id, tournament_id, match_id, action, actor_id, details, created_at')
          .order('created_at', { ascending: false })
          .limit(100),
        supabase
          .from('player_evidence_audit_logs')
          .select('id, evidence_id, previous_status, new_status, admin_id, rejection_reason, created_at')
          .order('created_at', { ascending: false })
          .limit(100),
        supabase.from('user_roles').select('user_id, email, username'),
      ])

      if (matchErr) console.warn('[AdminAuditLogs match_operations_audit_log Notice]:', matchErr.message)
      if (evErr) console.warn('[AdminAuditLogs player_evidence_audit_logs Notice]:', evErr.message)

      const actorLookup = {}
      ;(roleRows || []).forEach((r) => {
        if (r?.user_id) {
          actorLookup[String(r.user_id)] = r.email || r.username || String(r.user_id)
        }
      })

      const normalizedMatchLogs = (matchLogs || []).map((row) => ({
        id: `match-${row.id}`,
        createdAt: row.created_at || '',
        timestamp: row.created_at ? new Date(row.created_at).toLocaleString() : '—',
        actor: row.actor_id ? actorLookup[String(row.actor_id)] || `UID:${String(row.actor_id).slice(0, 8)}` : 'System / RPC',
        action: row.action || 'MATCH_OPERATION',
        category: 'MATCH',
        severity: inferSeverity(row.action),
        details: [
          row.tournament_id ? `Tournament: ${row.tournament_id}` : null,
          formatDetails(row.details),
        ]
          .filter(Boolean)
          .join(' • '),
      }))

      const normalizedEvidenceLogs = (evidenceLogs || []).map((row) => {
        const actionName = `IDENTITY_${String(row.new_status || 'UPDATED').toUpperCase()}`
        return {
          id: `evidence-${row.id}`,
          createdAt: row.created_at || '',
          timestamp: row.created_at ? new Date(row.created_at).toLocaleString() : '—',
          actor: row.admin_id ? actorLookup[String(row.admin_id)] || `UID:${String(row.admin_id).slice(0, 8)}` : 'Admin Reviewer',
          action: actionName,
          category: 'IDENTITY',
          severity: inferSeverity(row.new_status),
          details: `Proof ${String(row.evidence_id || '').slice(0, 8)}: ${row.previous_status || 'PENDING'} → ${row.new_status}${row.rejection_reason ? ` • Reason: ${row.rejection_reason}` : ''}`,
        }
      })

      const merged = [...normalizedMatchLogs, ...normalizedEvidenceLogs].sort((a, b) =>
        String(b.createdAt).localeCompare(String(a.createdAt))
      )
      setAuditLogs(merged)
    } catch (err) {
      console.warn('[AdminAuditLogs Fetch Exception]:', err)
      setAuditLogs([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    Promise.resolve().then(() => {
      if (!cancelled) fetchAuditLogs()
    })
    return () => {
      cancelled = true
    }
  }, [fetchAuditLogs])

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return auditLogs.filter((log) => {
      const matchesSearch =
        !q ||
        log.action.toLowerCase().includes(q) ||
        log.details.toLowerCase().includes(q) ||
        log.actor.toLowerCase().includes(q)
      const matchesSeverity = severityFilter === 'ALL' || log.severity === severityFilter
      const matchesCategory = categoryFilter === 'ALL' || log.category === categoryFilter
      return matchesSearch && matchesSeverity && matchesCategory
    })
  }, [auditLogs, searchQuery, severityFilter, categoryFilter])

  const getSeverityBadge = (severity) => {
    switch (severity) {
      case 'CRITICAL':
        return 'bg-red-950/40 text-red-400 border-red-500/40'
      case 'WARNING':
        return 'bg-[#f29a38]/10 text-[#f29a38] border-[#f29a38]/40'
      default:
        return 'bg-[#f5c518]/10 text-[#f5c518] border-[#f5c518]/40'
    }
  }

  const exportAuditCSV = () => {
    if (filteredLogs.length === 0) return
    const headers = ['ID,Timestamp,Actor,Action,Category,Severity,Details']
    const rows = filteredLogs.map((l) =>
      `"${l.id}","${l.timestamp}","${String(l.actor).replace(/"/g, '""')}","${l.action}","${l.category}","${l.severity}","${String(l.details).replace(/"/g, '""')}"`
    )
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers, ...rows].join('\n')
    const encodedUri = encodeURI(csvContent)
    const link = document.createElement('a')
    link.setAttribute('href', encodedUri)
    link.setAttribute('download', `mj_esports_audit_logs_${Date.now()}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }

  return (
    <div className="space-y-6">

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[#141414] border border-white/10 rounded-none p-4 shadow-xl">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-none bg-[#f5c518]/10 border border-[#f5c518]/30 flex items-center justify-center text-[#f5c518] shrink-0">
            <Shield className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-headline text-base font-black text-white uppercase tracking-wider">
              Administrative Audit Telemetry
            </h2>
            <p className="text-xs text-[#a3a3a3] font-mono">
              Live database audit trail from match operations &amp; identity review logs
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={fetchAuditLogs}
            disabled={loading}
            className="min-h-[44px] min-w-[44px] p-2.5 bg-[#090909] hover:bg-[#181818] text-[#a3a3a3] hover:text-[#f5c518] border border-white/10 rounded-none transition-all cursor-pointer flex items-center justify-center disabled:opacity-50"
            title="Refresh Audit Logs"
            aria-label="Refresh Audit Logs"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={exportAuditCSV}
            disabled={filteredLogs.length === 0}
            className="min-h-[44px] px-4 py-2 bg-[#090909] hover:bg-white/10 text-[#f5c518] border border-white/10 hover:border-[#f5c518] rounded-none text-xs font-mono font-bold uppercase transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
          >
            <ArrowDownToLine className="w-4 h-4" />
            <span>Export Audit CSV</span>
          </button>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-[#141414] p-4 rounded-none border border-white/10">
        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-[#a3a3a3] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search audit actions or actors..."
            className="w-full min-h-[44px] bg-[#090909] border border-white/10 rounded-none pl-9 pr-3 py-2 text-xs text-white placeholder-[#a3a3a3] focus:border-[#f5c518] focus:outline-none font-mono"
          />
        </div>

        <div className="flex flex-col sm:flex-row items-center gap-3 w-full sm:w-auto">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="min-h-[44px] bg-[#090909] border border-white/10 rounded-none px-3 py-2 text-xs text-white focus:border-[#f5c518] focus:outline-none font-mono w-full sm:w-auto cursor-pointer"
          >
            <option value="ALL">All Categories</option>
            <option value="MATCH">Match Ops</option>
            <option value="IDENTITY">Identity Review</option>
          </select>

          <select
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value)}
            className="min-h-[44px] bg-[#090909] border border-white/10 rounded-none px-3 py-2 text-xs text-white focus:border-[#f5c518] focus:outline-none font-mono w-full sm:w-auto cursor-pointer"
          >
            <option value="ALL">All Severities</option>
            <option value="INFO">Info</option>
            <option value="WARNING">Warning</option>
            <option value="CRITICAL">Critical</option>
          </select>
        </div>
      </div>

      {/* Audit Log Table / Cards */}
      {loading ? (
        <div className="bg-[#141414] border border-white/10 rounded-none p-10 text-center space-y-2 text-[#a3a3a3] font-mono text-xs">
          <MiniMJLoader size="lg" variant="amber" className="mx-auto" label="Loading database audit logs" />
          <p>Loading database audit logs...</p>
        </div>
      ) : filteredLogs.length === 0 ? (
        <EmptyState
          type="search"
          sentence={
            auditLogs.length === 0
              ? 'No database audit records have been logged yet.'
              : 'No administrative audit records match your filter criteria.'
          }
          ctaText={auditLogs.length === 0 ? 'Refresh Audit Logs' : 'Reset Audit Filters'}
          onCtaClick={() => {
            if (auditLogs.length === 0) {
              fetchAuditLogs()
            } else {
              setSearchQuery('')
              setSeverityFilter('ALL')
              setCategoryFilter('ALL')
            }
          }}
        />
      ) : (
        <div className="space-y-3">
          {filteredLogs.map((log) => (
            <div
              key={log.id}
              className="bg-[#141414] border border-white/10 hover:border-[#f5c518]/40 rounded-none p-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 transition-all shadow-md font-mono"
            >
              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`px-2.5 py-0.5 rounded-none text-[10px] font-bold border ${getSeverityBadge(log.severity)}`}>
                    {log.severity}
                  </span>
                  <span className="font-extrabold text-xs text-white uppercase">{log.action}</span>
                  <span className="text-[10px] text-[#a3a3a3]">&bull; {log.category}</span>
                </div>
                <p className="text-xs text-[#a3a3a3] leading-relaxed break-words">{log.details}</p>
                <div className="flex items-center gap-4 flex-wrap text-[10px] text-[#a3a3a3] pt-1">
                  <span className="flex items-center gap-1">
                    <User className="w-3 h-3 text-[#f5c518]" />
                    {log.actor}
                  </span>
                  <span className="flex items-center gap-1">
                    <Clock className="w-3 h-3 text-[#a3a3a3]" />
                    {log.timestamp}
                  </span>
                </div>
              </div>

              <div className="shrink-0">
                <span className="text-[10px] text-emerald-400 font-bold bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-1 rounded-none">
                  VERIFIED LOG
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

    </div>
  )
}
