import { useState, useEffect, useCallback } from 'react'
import { useParams, useLocation } from 'react-router-dom'
import { useTournaments } from '../contexts/TournamentContext'
import AdminHeader from '../components/admin/AdminHeader'
import AdminSidebar, { NAV_ITEMS } from '../components/admin/AdminSidebar'
import CommandCenterView from '../components/admin/CommandCenterView'
import FinanceDashboardView from '../components/admin/FinanceDashboardView'
import TournamentCenterView from '../components/admin/TournamentCenterView'
import PaymentVerificationView from '../components/admin/PaymentVerificationView'
import MatchControlView from '../components/admin/MatchControlView'
import PlayerDirectoryView from '../components/admin/PlayerDirectoryView'
import TeamsView from '../components/admin/TeamsView'
import ReportsView from '../components/admin/ReportsView'
import AnalyticsView from '../components/admin/AnalyticsView'
import SettingsView from '../components/admin/SettingsView'
import AdminNotificationsView from '../components/admin/AdminNotificationsView'
import AdminAuditLogsView from '../components/admin/AdminAuditLogsView'
import MatchResultsWorkspaceView from '../components/admin/results/MatchResultsWorkspaceView'

export default function AdminDashboardPage({ defaultTab }) {
  const {
    tournaments,
    createTournament,
    editTournament,
    deleteTournament,
    updateTournamentStatus,
    updateRegistrationStatus,
    updateTournamentScores,
  } = useTournaments()

  const params = useParams()
  const location = useLocation()

  const resolveTab = useCallback(() => {
    if (defaultTab) return defaultTab
    if (params.tab) {
      const normalizedParam = params.tab.toLowerCase()
      if (normalizedParam === 'overview' || normalizedParam === 'command-center') return 'dashboard'
      if (normalizedParam === 'match-control') return 'matches'
      if (normalizedParam === 'leaderboards' || normalizedParam === 'leaderboard') return 'results'
      if (normalizedParam === 'payments') return 'finance'
      if (normalizedParam === 'analytics') return 'reports'
      if (normalizedParam === 'audit' || normalizedParam === 'audit-logs') return 'audit-logs'
      if (normalizedParam === 'notifications') return 'notifications'
      const found = NAV_ITEMS.find((item) => item.id === normalizedParam)
      if (found) return found.id
    }
    const searchParams = new URLSearchParams(location.search)
    const tabQuery = searchParams.get('tab')
    if (tabQuery) {
      const normalizedQuery = tabQuery.toLowerCase()
      if (normalizedQuery === 'overview' || normalizedQuery === 'command-center') return 'dashboard'
      if (normalizedQuery === 'match-control') return 'matches'
      if (normalizedQuery === 'leaderboards' || normalizedQuery === 'leaderboard') return 'results'
      if (normalizedQuery === 'payments') return 'finance'
      if (normalizedQuery === 'analytics') return 'reports'
      if (normalizedQuery === 'audit' || normalizedQuery === 'audit-logs') return 'audit-logs'
      if (normalizedQuery === 'notifications') return 'notifications'
      const found = NAV_ITEMS.find((item) => item.id === normalizedQuery)
      if (found) return found.id
    }
    return 'dashboard'
  }, [defaultTab, params.tab, location.search])

  const [activeTab, setActiveTab] = useState(resolveTab)
  const [selectedTournamentIdForTab, setSelectedTournamentIdForTab] = useState(null)
  const [mobileOpen, setMobileOpen] = useState(false)

  const handleTabChange = (tab, tournamentId = null) => {
    setActiveTab(tab)
    if (tournamentId) {
      setSelectedTournamentIdForTab(tournamentId)
    }
  }

  // Sub-tab states for advanced options inside pages
  const [playersSubTab, setPlayersSubTab] = useState('directory') // 'directory' | 'teams'
  const [paymentsSubTab, setPaymentsSubTab] = useState('finance') // 'finance' | 'verification'
  const [reportsSubTab, setReportsSubTab] = useState('reports') // 'reports' | 'telemetry'

  useEffect(() => {
    let cancelled = false
    Promise.resolve().then(() => {
      if (cancelled) return
      const target = resolveTab()
      setActiveTab((prev) => (prev === target ? prev : target))
    })
    return () => {
      cancelled = true
    }
  }, [resolveTab])

  const activeNavItem = NAV_ITEMS.find((item) => item.id === activeTab) || NAV_ITEMS[0]

  return (
    <div className="min-h-screen bg-[#090909] text-[#a3a3a3] font-body selection:bg-[#f5c518] selection:text-[#090909] flex flex-col antialiased">

      {/* 2026 Figma Admin Top Header */}
      <AdminHeader
        pageTitle={activeNavItem.label}
        onOpenMobileSidebar={() => setMobileOpen(true)}
      />

      <div className="flex flex-1">
        {/* 2026 Figma Left Sidebar & Mobile Drawer */}
        <AdminSidebar
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          mobileOpen={mobileOpen}
          setMobileOpen={setMobileOpen}
          tournaments={tournaments}
        />

        {/* Main Admin Content Area */}
        <main className="flex-1 p-3 sm:p-6 lg:p-8 space-y-5 sm:space-y-6 max-w-7xl mx-auto w-full box-border min-w-0 overflow-x-hidden">

          {/* Sub-Tab Header for Console Views */}
          {activeTab !== 'dashboard' && activeTab !== 'tournaments' && activeTab !== 'matches' && activeTab !== 'results' && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#141414] border border-white/10 border-t-2 border-t-[#f5c518] rounded-none p-4 sm:p-5">
              <div className="flex items-center gap-3.5">
                <div className="w-9 h-9 rounded-none bg-[#181818] border border-[#f5c518]/35 flex items-center justify-center text-[#f5c518] shrink-0">
                  <activeNavItem.icon className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="font-headline text-lg sm:text-xl font-black text-white uppercase tracking-tight leading-none">
                    {activeNavItem.label} <span className="text-[#f5c518] italic">CONSOLE.</span>
                  </h2>
                  <p className="text-[11px] text-[#a3a3a3] font-sans mt-1">
                    Free Fire India operational controls &amp; real-time management
                  </p>
                </div>
              </div>

              {/* Sub-Tab Navigation for Specific Tabs */}
              {activeTab === 'players' && (
                <div className="flex items-center bg-[#181818] p-1 rounded-none border border-white/10 text-xs font-headline font-bold uppercase tracking-wider">
                  <button
                    onClick={() => setPlayersSubTab('directory')}
                    className={`px-3.5 py-1.5 rounded-none transition-all cursor-pointer min-h-[44px] sm:min-h-[38px] ${
                      playersSubTab === 'directory'
                        ? 'bg-[#f5c518] text-[#090909] font-black'
                        : 'text-[#a3a3a3] hover:text-white'
                    }`}
                  >
                    Directory
                  </button>
                  <button
                    onClick={() => setPlayersSubTab('teams')}
                    className={`px-3.5 py-1.5 rounded-none transition-all cursor-pointer min-h-[44px] sm:min-h-[38px] ${
                      playersSubTab === 'teams'
                        ? 'bg-[#f5c518] text-[#090909] font-black'
                        : 'text-[#a3a3a3] hover:text-white'
                    }`}
                  >
                    Teams
                  </button>
                </div>
              )}

              {activeTab === 'finance' && (
                <div className="flex items-center bg-[#181818] p-1 rounded-none border border-white/10 text-xs font-headline font-bold uppercase tracking-wider">
                  <button
                    onClick={() => setPaymentsSubTab('finance')}
                    className={`px-3.5 py-1.5 rounded-none transition-all cursor-pointer min-h-[44px] sm:min-h-[38px] ${
                      paymentsSubTab === 'finance'
                        ? 'bg-[#f5c518] text-[#090909] font-black'
                        : 'text-[#a3a3a3] hover:text-white'
                    }`}
                  >
                    Finance Dashboard
                  </button>
                  <button
                    onClick={() => setPaymentsSubTab('verification')}
                    className={`px-3.5 py-1.5 rounded-none transition-all cursor-pointer min-h-[44px] sm:min-h-[38px] ${
                      paymentsSubTab === 'verification'
                        ? 'bg-[#f5c518] text-[#090909] font-black'
                        : 'text-[#a3a3a3] hover:text-white'
                    }`}
                  >
                    Payment Verification
                  </button>
                </div>
              )}

              {activeTab === 'reports' && (
                <div className="flex items-center bg-[#181818] p-1 rounded-none border border-white/10 text-xs font-headline font-bold uppercase tracking-wider">
                  <button
                    onClick={() => setReportsSubTab('reports')}
                    className={`px-3.5 py-1.5 rounded-none transition-all cursor-pointer min-h-[44px] sm:min-h-[38px] ${
                      reportsSubTab === 'reports'
                        ? 'bg-[#f5c518] text-[#090909] font-black'
                        : 'text-[#a3a3a3] hover:text-white'
                    }`}
                  >
                    Reports
                  </button>
                  <button
                    onClick={() => setReportsSubTab('telemetry')}
                    className={`px-3.5 py-1.5 rounded-none transition-all cursor-pointer min-h-[44px] sm:min-h-[38px] ${
                      reportsSubTab === 'telemetry'
                        ? 'bg-[#f5c518] text-[#090909] font-black'
                        : 'text-[#a3a3a3] hover:text-white'
                    }`}
                  >
                    Telemetry
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Main View Container */}
          <div className="space-y-6">
            {/* Overview / Command Center (Stitch UI-2A) */}
            {(activeTab === 'dashboard' || activeTab === 'overview' || activeTab === 'command-center') && (
              <CommandCenterView tournaments={tournaments} setActiveTab={handleTabChange} />
            )}

            {/* Tournaments Management */}
            {activeTab === 'tournaments' && (
              <TournamentCenterView
                tournaments={tournaments}
                createTournament={createTournament}
                editTournament={editTournament}
                deleteTournament={deleteTournament}
                updateTournamentStatus={updateTournamentStatus}
              />
            )}

            {/* Match Control */}
            {activeTab === 'matches' && (
              <MatchControlView
                tournaments={tournaments}
                setActiveTab={handleTabChange}
                initialTournamentId={selectedTournamentIdForTab}
              />
            )}

            {/* Match Results & Standings (Authoritative Results Workspace) */}
            {activeTab === 'results' && (
              <MatchResultsWorkspaceView
                tournaments={tournaments}
                updateTournamentScores={updateTournamentScores}
                updateTournamentStatus={updateTournamentStatus}
                editTournament={editTournament}
                setActiveTab={handleTabChange}
                initialTournamentId={selectedTournamentIdForTab}
              />
            )}

            {/* Players & Teams */}
            {activeTab === 'players' && (
              <>
                {playersSubTab === 'directory' && <PlayerDirectoryView tournaments={tournaments} />}
                {playersSubTab === 'teams' && <TeamsView tournaments={tournaments} />}
              </>
            )}

            {/* Finance Management */}
            {activeTab === 'finance' && (
              <>
                {paymentsSubTab === 'finance' && <FinanceDashboardView tournaments={tournaments} />}
                {paymentsSubTab === 'verification' && (
                  <PaymentVerificationView
                    tournaments={tournaments}
                    updateRegistrationStatus={updateRegistrationStatus}
                  />
                )}
              </>
            )}

            {/* Reports & Telemetry */}
            {activeTab === 'reports' && (
              <>
                {reportsSubTab === 'reports' && <ReportsView tournaments={tournaments} />}
                {reportsSubTab === 'telemetry' && <AnalyticsView tournaments={tournaments} />}
              </>
            )}

            {/* Broadcast Notifications */}
            {activeTab === 'notifications' && <AdminNotificationsView />}

            {/* Audit Logs */}
            {activeTab === 'audit-logs' && <AdminAuditLogsView />}

            {/* System Settings */}
            {activeTab === 'settings' && <SettingsView />}
          </div>

        </main>
      </div>

    </div>
  )
}

