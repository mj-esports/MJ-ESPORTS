import { Link, useLocation } from 'react-router-dom'
import {
  User,
  Edit3,
  BarChart3,
  Clock,
  Award,
  Users,
  Wallet,
  Settings,
} from 'lucide-react'

const HUB_NAV_ITEMS = [
  { label: 'Overview', path: '/profile', icon: User },
  { label: 'Edit Profile', path: '/profile/edit', icon: Edit3 },
  { label: 'Statistics', path: '/profile/statistics', icon: BarChart3 },
  { label: 'History', path: '/profile/history', icon: Clock },
  { label: 'Achievements', path: '/profile/achievements', icon: Award },
  { label: 'My Team', path: '/profile/team', icon: Users },
  { label: 'Wallet', path: '/wallet', icon: Wallet },
  { label: 'Settings', path: '/settings', icon: Settings },
]

/**
 * Shared responsive horizontal sub-navigation bar for MJ ESPORTS Player Hub views.
 * Enforces sharp 0px corners, 44px touch targets, and #f5c518 active indicator.
 */
export default function PlayerHubNav() {
  const { pathname } = useLocation()

  return (
    <nav
      aria-label="Player Hub Navigation"
      className="bg-[#141414] border border-white/10 rounded-none overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden touch-pan-x"
    >
      <div className="flex items-stretch min-w-max">
        {HUB_NAV_ITEMS.map((item) => {
          const Icon = item.icon
          const isActive = pathname === item.path

          return (
            <Link
              key={item.path}
              to={item.path}
              aria-current={isActive ? 'page' : undefined}
              className={`min-h-[44px] px-4 py-2.5 flex items-center gap-2 font-headline text-xs uppercase tracking-[0.12em] whitespace-nowrap transition-colors border-b-2 rounded-none shrink-0 ${
                isActive
                  ? 'bg-[#181818] text-[#f5c518] border-[#f5c518] font-extrabold'
                  : 'text-[#A3A3A3] border-transparent hover:text-white hover:bg-[#181818]/60 font-bold'
              }`}
            >
              <Icon
                className={`w-3.5 h-3.5 shrink-0 ${
                  isActive ? 'text-[#f5c518]' : 'text-[#71717A]'
                }`}
              />
              <span>{item.label}</span>
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
