import React, { useState } from 'react'
import Sidebar from '../components/admin-v2/Sidebar'
import TopHeader from '../components/admin-v2/TopHeader'
import DashboardHome from '../components/admin-v2/DashboardHome'
import TournamentMenu from '../components/admin-v2/TournamentMenu'
import UsersMenu from '../components/admin-v2/UsersMenu'
import WalletMenu from '../components/admin-v2/WalletMenu'
import SettingsMenu from '../components/admin-v2/SettingsMenu'

export default function AdminDashboardV2() {
  const [activeTab, setActiveTab] = useState('dashboard')
  const [sidebarOpen, setSidebarOpen] = useState(false)

  const renderActiveView = () => {
    switch (activeTab) {
      case 'dashboard':
        return <DashboardHome />
      case 'tournaments':
        return <TournamentMenu />
      case 'users':
        return <UsersMenu />
      case 'wallet':
        return <WalletMenu />
      case 'settings':
        return <SettingsMenu />
      default:
        return <DashboardHome />
    }
  }

  return (
    <div className="min-h-screen bg-[#090909] text-white font-body selection:bg-[#f5c518] selection:text-[#090909] antialiased">
      {/* Sidebar Navigation */}
      <Sidebar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        isOpen={sidebarOpen}
        setIsOpen={setSidebarOpen}
      />

      {/* Main Container */}
      <div className="lg:pl-64 flex flex-col min-h-screen">
        {/* Top Header */}
        <TopHeader activeTab={activeTab} setIsOpen={setSidebarOpen} />

        {/* Content Area */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-5">
          <div className="bg-[#141414] border border-white/10 border-t-2 border-t-[#f5c518] rounded-none px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="w-4 h-[2px] bg-[#f5c518]" aria-hidden="true" />
              <h1 className="font-headline text-lg sm:text-xl font-black text-white uppercase tracking-tight leading-none">
                ADMIN <span className="text-[#f5c518] italic">COMMAND.</span>
              </h1>
            </div>
            <span className="px-2.5 py-1 rounded-none bg-[#181818] border border-[#f29a38]/35 text-[10px] font-mono font-bold text-[#f29a38] uppercase tracking-wider">
              FREE FIRE INDIA ONLY
            </span>
          </div>

          <div className="bg-[#141414] border border-white/10 rounded-none p-4 sm:p-6">
            {renderActiveView()}
          </div>
        </main>
      </div>
    </div>
  )
}
