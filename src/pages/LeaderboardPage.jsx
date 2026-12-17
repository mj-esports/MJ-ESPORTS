import { useState, useEffect, useCallback, useMemo, lazy, Suspense } from 'react'
import { Link } from 'react-router-dom'
import { Trophy, Download, Swords, User, Search, Crown, Medal } from 'lucide-react'
import { supabase, isSupabaseConfigured } from '../lib/supabase.js'
import { useAuth } from '../contexts/AuthContext'
import { TableSkeleton } from '../components/common/SkeletonLoader.jsx'
import EmptyState from '../components/common/EmptyState.jsx'
import {
  isPerKillTournament,
  isPlacementPlusKillTournament,
  isWinnerTakesAllTournament,
  extractPerKillAmount,
  extractWinnerPrizeAmount,
  extractPlacementPrizes,
  calculateTournamentTeamPayout,
} from '../utils/tournamentPrizeUtils.js'

const PublicTeamProfileModal = lazy(() => import('../components/team/PublicTeamProfileModal.jsx'))

const FORMAT_FILTERS = ['All', 'Solo', 'Duo', 'Squad']

export default function LeaderboardPage() {
  const { user, profile } = useAuth()
  const [tournamentsList, setTournamentsList] = useState([])
  const [profilesList, setProfilesList] = useState([])
  const [publicAvatarsList, setPublicAvatarsList] = useState([])
  const [registrationsList, setRegistrationsList] = useState([])

  const [rankingMode, setRankingMode] = useState('tournament') // 'tournament' | 'global'
  const [selectedTournamentId, setSelectedTournamentId] = useState(null)
  const [formatFilter, setFormatFilter] = useState('All')
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedTeamModal, setSelectedTeamModal] = useState(null)
  const [loading, setLoading] = useState(true)
  const [failedAvatars, setFailedAvatars] = useState(() => new Set())

  const markAvatarFailed = (key) => {
    setFailedAvatars((prev) => {
      if (prev.has(key)) return prev
      const next = new Set(prev)
      next.add(key)
      return next
    })
  }

  // Fetch live tournaments, profiles, and registrations data from Supabase
  const fetchData = useCallback(async () => {
    try {
      if (isSupabaseConfigured) {
        const [tournRes, profRes, regRes] = await Promise.allSettled([
          supabase
            .from('tournaments')
            .select('id, title, game, format, prize_pool, status, teams_list, created_at')
            .order('created_at', { ascending: false }),
          supabase
            .from('profiles')
            .select('id, username, avatar_url, email, game_uid'),
          supabase
            .from('tournament_registrations')
            .select('id, tournament_id, team_name, captain_name, free_fire_uid, email, user_id, status'),
        ])

        let fetchedTournaments = []
        if (tournRes.status === 'fulfilled' && tournRes.value.data) {
          fetchedTournaments = tournRes.value.data
          setTournamentsList(fetchedTournaments)
        } else if (tournRes.status === 'fulfilled' && tournRes.value.error) {
          console.warn('[Leaderboard Supabase Fetch Notice]:', tournRes.value.error.message)
          setTournamentsList([])
        }

        if (profRes.status === 'fulfilled' && Array.isArray(profRes.value.data)) {
          setProfilesList(profRes.value.data)
        } else if (profRes.status === 'fulfilled' && profRes.value.error) {
          console.warn('[Leaderboard Profiles Fetch Notice]:', profRes.value.error.message)
        }

        if (regRes.status === 'fulfilled' && Array.isArray(regRes.value.data)) {
          setRegistrationsList(regRes.value.data)
        } else if (regRes.status === 'fulfilled' && regRes.value.error) {
          console.warn('[Leaderboard Registrations Fetch Notice]:', regRes.value.error.message)
        }

        const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
        const extractedUserIds = new Set()

        fetchedTournaments.forEach((t) => {
          const teams = Array.isArray(t.teams_list) ? t.teams_list : Array.isArray(t.teamsList) ? t.teamsList : []
          teams.forEach((team) => {
            if (!team) return
            const uid = team.userId || team.user_id || team.captainId || team.captain_id || null
            if (uid && typeof uid === 'string' && uuidRegex.test(uid.trim())) {
              extractedUserIds.add(uid.trim())
            }
            if (Array.isArray(team.roster)) {
              team.roster.forEach((m) => {
                if (m?.userId && typeof m.userId === 'string' && uuidRegex.test(m.userId.trim())) {
                  extractedUserIds.add(m.userId.trim())
                }
              })
            }
          })
        })

        if (extractedUserIds.size > 0) {
          try {
            const { data: avatarRows, error: rpcErr } = await supabase.rpc('get_public_profile_avatars', {
              user_ids: Array.from(extractedUserIds),
            })
            if (!rpcErr && Array.isArray(avatarRows)) {
              setPublicAvatarsList(avatarRows)
            } else if (rpcErr) {
              console.warn('[Leaderboard Public Avatars RPC Notice]:', rpcErr.message)
            }
          } catch (rpcEx) {
            console.warn('[Leaderboard Public Avatars RPC Exception]:', rpcEx)
          }
        }
      } else {
        setTournamentsList([])
      }
    } catch (err) {
      console.warn('[Leaderboard Fetch Notice]:', err)
      setTournamentsList([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let isMounted = true
    Promise.resolve()
      .then(() => {
        if (isMounted) return fetchData()
      })
      .catch(() => {})

    if (isSupabaseConfigured) {
      const channel = supabase
        .channel('stitch_leaderboard_realtime')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'tournaments' }, () => fetchData())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => fetchData())
        .subscribe()

      return () => {
        isMounted = false
        supabase.removeChannel(channel)
      }
    }

    return () => {
      isMounted = false
    }
  }, [fetchData])

  // Fast authoritative lookup map for user and player avatars
  const profileMap = useMemo(() => {
    const map = {}

    publicAvatarsList.forEach((pa) => {
      if (!pa) return
      const avatar = pa.avatar_url || pa.avatarUrl || null
      if (avatar && typeof avatar === 'string' && avatar.trim() && pa.id) {
        map[String(pa.id).trim()] = avatar.trim()
      }
    })

    profilesList.forEach((p) => {
      if (!p) return
      const avatar = p.avatar_url || p.avatarUrl || null
      if (avatar && typeof avatar === 'string' && avatar.trim()) {
        const cleanAvatar = avatar.trim()
        if (p.id) map[String(p.id).trim()] = cleanAvatar
        if (p.username) map[p.username.toLowerCase().trim()] = cleanAvatar
        if (p.game_uid) map[String(p.game_uid).trim()] = cleanAvatar
        if (p.email) map[p.email.toLowerCase().trim()] = cleanAvatar
      }
    })

    registrationsList.forEach((r) => {
      if (!r) return
      const userUuid = r.user_id ? String(r.user_id).trim() : null
      const existingAvatar = userUuid ? map[userUuid] : null
      const avatar = r.avatar_url || r.avatarUrl || existingAvatar || null

      if (avatar && typeof avatar === 'string' && avatar.trim()) {
        const cleanAvatar = avatar.trim()
        if (r.captain_name) {
          const capKey = r.captain_name.toLowerCase().trim()
          if (!map[capKey]) map[capKey] = cleanAvatar
        }
        if (r.team_name) {
          const teamKey = r.team_name.toLowerCase().trim()
          if (!map[teamKey]) map[teamKey] = cleanAvatar
        }
        if (r.free_fire_uid) {
          const ffKey = String(r.free_fire_uid).trim()
          if (!map[ffKey]) map[ffKey] = cleanAvatar
        }
        if (r.email) {
          const emailKey = r.email.toLowerCase().trim()
          if (!map[emailKey]) map[emailKey] = cleanAvatar
        }
      }
    })

    return map
  }, [publicAvatarsList, profilesList, registrationsList])

  // Fast authoritative lookup map for player display names
  const playerNameMap = useMemo(() => {
    const map = {}

    if (Array.isArray(profilesList)) {
      profilesList.forEach((p) => {
        if (!p || !p.username) return
        const cleanName = p.username.trim()
        if (cleanName) {
          if (p.id) map[String(p.id).trim()] = cleanName
          if (p.game_uid) map[String(p.game_uid).trim()] = cleanName
          if (p.email) map[p.email.toLowerCase().trim()] = cleanName
        }
      })
    }

    if (Array.isArray(registrationsList)) {
      registrationsList.forEach((r) => {
        if (!r) return
        const cap = r.captain_name ? r.captain_name.trim() : ''
        if (cap) {
          if (r.user_id && !map[String(r.user_id).trim()]) map[String(r.user_id).trim()] = cap
          if (r.free_fire_uid && !map[String(r.free_fire_uid).trim()]) map[String(r.free_fire_uid).trim()] = cap
          if (r.email && !map[r.email.toLowerCase().trim()]) map[r.email.toLowerCase().trim()] = cap
        }
      })
    }

    if (user?.id) {
      const activeName = (user?.user_metadata?.username || profile?.username || '').trim()
      if (activeName) {
        map[String(user.id).trim()] = activeName
        const userUid = user?.user_metadata?.freeFireUid || user?.user_metadata?.game_uid || profile?.game_uid
        if (userUid) map[String(userUid).trim()] = activeName
        if (user.email) map[user.email.toLowerCase().trim()] = activeName
      }
    }

    return map
  }, [profilesList, registrationsList, user, profile])

  // Tournaments filtered by optional format pill
  const formatScopedTournaments = useMemo(() => {
    if (formatFilter === 'All') return tournamentsList
    return tournamentsList.filter((t) => {
      const fmt = String(t.format || t.mode || '').toLowerCase()
      return fmt.includes(formatFilter.toLowerCase())
    })
  }, [tournamentsList, formatFilter])

  // Currently active/selected tournament
  const activeTournament = useMemo(() => {
    const pool = formatScopedTournaments.length > 0 ? formatScopedTournaments : tournamentsList
    if (selectedTournamentId) {
      return pool.find((t) => t.id === selectedTournamentId) || pool[0] || null
    }
    const scoredTourn = pool.find((t) => {
      const teams = Array.isArray(t.teams_list) ? t.teams_list : Array.isArray(t.teamsList) ? t.teamsList : []
      return teams.some((tm) => Number(tm.kills || 0) > 0 || Number(tm.points || 0) > 0)
    })
    return scoredTourn || pool[0] || null
  }, [formatScopedTournaments, tournamentsList, selectedTournamentId])

  const activePrizeType = useMemo(() => {
    if (!activeTournament) return 'placement'
    if (isPerKillTournament(activeTournament)) return 'per_kill'
    if (isPlacementPlusKillTournament(activeTournament)) return 'placement_kill'
    if (isWinnerTakesAllTournament(activeTournament)) return 'winner_takes_all'
    return 'placement'
  }, [activeTournament])

  // Dynamic Prize Pool summary derived strictly from activeTournament
  const prizePoolSummary = useMemo(() => {
    if (!activeTournament) {
      return {
        isPerKill: false,
        isWinnerTakesAll: false,
        isPlacementKill: false,
        totalFormatted: '₹0',
        firstFormatted: 'Pending Event',
        secondFormatted: 'Active Competition Hub',
        thirdFormatted: 'Verified Pool',
      }
    }

    if (activePrizeType === 'per_kill') {
      const perKillAmount = extractPerKillAmount(activeTournament) || 30
      return {
        isPerKill: true,
        isWinnerTakesAll: false,
        isPlacementKill: false,
        perKillAmount,
        totalFormatted: `₹${perKillAmount} / KILL`,
        firstFormatted: `₹${perKillAmount} / Kill`,
        secondFormatted: `Kills × ₹${perKillAmount}`,
        thirdFormatted: 'No Rank Cuts',
        firstAmount: `Per Kill ₹${perKillAmount}`,
        secondAmount: `Per Kill ₹${perKillAmount}`,
        thirdAmount: `Per Kill ₹${perKillAmount}`,
      }
    }

    if (activePrizeType === 'winner_takes_all') {
      const winnerAmount = extractWinnerPrizeAmount(activeTournament) || 0
      return {
        isPerKill: false,
        isWinnerTakesAll: true,
        isPlacementKill: false,
        totalFormatted: `₹${winnerAmount.toLocaleString('en-IN')}`,
        firstFormatted: `₹${winnerAmount.toLocaleString('en-IN')}`,
        secondFormatted: '₹0',
        thirdFormatted: '₹0',
        firstAmount: `₹${winnerAmount.toLocaleString('en-IN')}`,
        secondAmount: '₹0',
        thirdAmount: '₹0',
        firstPlacePrize: winnerAmount,
        secondPlacePrize: 0,
        thirdPlacePrize: 0,
      }
    }

    if (activePrizeType === 'placement_kill') {
      const perKillAmount = extractPerKillAmount(activeTournament) || 20
      const placementPrizes = extractPlacementPrizes(activeTournament)
      return {
        isPerKill: false,
        isWinnerTakesAll: false,
        isPlacementKill: true,
        perKillAmount,
        totalFormatted: `Placement + ₹${perKillAmount}/k`,
        firstFormatted: `₹${placementPrizes.first || 0} + ₹${perKillAmount}/k`,
        secondFormatted: `₹${placementPrizes.second || 0} + ₹${perKillAmount}/k`,
        thirdFormatted: `₹${placementPrizes.third || 0} + ₹${perKillAmount}/k`,
        firstAmount: `₹${placementPrizes.first || 0}`,
        secondAmount: `₹${placementPrizes.second || 0}`,
        thirdAmount: `₹${placementPrizes.third || 0}`,
        firstPlacePrize: placementPrizes.first,
        secondPlacePrize: placementPrizes.second,
        thirdPlacePrize: placementPrizes.third,
      }
    }

    const raw = String(activeTournament.prize_pool || activeTournament.prizePool || '0').replace(/[^0-9]/g, '')
    let totalPoolNum = parseInt(raw, 10)
    if (isNaN(totalPoolNum) || totalPoolNum < 0) totalPoolNum = 0

    const firstPlacePrize = Math.round(totalPoolNum * 0.6)
    const secondPlacePrize = Math.round(totalPoolNum * 0.25)
    const thirdPlacePrize = Math.max(0, totalPoolNum - firstPlacePrize - secondPlacePrize)

    return {
      isPerKill: false,
      isWinnerTakesAll: false,
      isPlacementKill: false,
      totalFormatted: `₹${totalPoolNum.toLocaleString('en-IN')}`,
      firstFormatted: `60% (₹${firstPlacePrize.toLocaleString('en-IN')})`,
      secondFormatted: `25% (₹${secondPlacePrize.toLocaleString('en-IN')})`,
      thirdFormatted: `15% (₹${thirdPlacePrize.toLocaleString('en-IN')})`,
      firstAmount: `₹${firstPlacePrize.toLocaleString('en-IN')}`,
      secondAmount: `₹${secondPlacePrize.toLocaleString('en-IN')}`,
      thirdAmount: `₹${thirdPlacePrize.toLocaleString('en-IN')}`,
      firstPlacePrize,
      secondPlacePrize,
      thirdPlacePrize,
    }
  }, [activeTournament, activePrizeType])

  // Standings aggregated across selected tournament or global Free Fire India pool
  const standings = useMemo(() => {
    const targetTournaments =
      rankingMode === 'global'
        ? formatScopedTournaments.filter((t) => t && t.status !== 'Cancelled')
        : activeTournament
          ? [activeTournament]
          : []

    if (targetTournaments.length === 0) return []

    const statsMap = {}

    targetTournaments.forEach((tourn) => {
      const teams = Array.isArray(tourn.teams_list)
        ? tourn.teams_list
        : Array.isArray(tourn.teamsList)
          ? tourn.teamsList
          : []

      const isSoloTournament = tourn.format === 'Solo' || tourn.mode === 'Solo' || tourn.game === 'Solo'

      teams.forEach((team) => {
        if (!team) return
        const rawName = team.team || team.teamName || team.team_name || team.name || team.captain || 'Team Apex'
        const rawPlayer = team.captain || team.captain_name || team.player || team.name || 'Player'

        const userId =
          team.userId ||
          team.user_id ||
          team.captainId ||
          team.captain_id ||
          (Array.isArray(team.roster) && team.roster[0]?.userId ? team.roster[0].userId : null) ||
          null

        const captainUid =
          team.freeFireUid ||
          team.free_fire_uid ||
          team.game_uid ||
          team.gameUid ||
          team.captainUid ||
          team.captain_uid ||
          (Array.isArray(team.roster) && team.roster[0]?.uid ? team.roster[0].uid : null) ||
          null

        const teamEmail = team.email ? String(team.email).toLowerCase().trim() : ''

        const userIdKey = userId ? String(userId).trim() : ''
        const uidKey = captainUid ? String(captainUid).trim() : ''

        const resolvedPlayer =
          (userIdKey && playerNameMap[userIdKey]) ||
          (uidKey && playerNameMap[uidKey]) ||
          (teamEmail && playerNameMap[teamEmail]) ||
          rawPlayer

        const isPlayerAsTeam = !team.team || team.team === team.captain || rawName === rawPlayer || isSoloTournament
        const resolvedTeamName = isPlayerAsTeam ? resolvedPlayer : rawName

        const kills = Math.max(0, Number(team.kills || team.finishes || 0))
        const points = Number(team.points || team.score || 0)
        const rank = Number(team.rank || team.position || 0)
        const isWinner = rank === 1
        const hasMatchActivity = kills > 0 || points > 0 || isWinner || rank > 0

        const playerKey = resolvedPlayer ? resolvedPlayer.toLowerCase().trim() : ''
        const teamKey = resolvedTeamName ? resolvedTeamName.toLowerCase().trim() : ''
        const rawPlayerKey = rawPlayer ? rawPlayer.toLowerCase().trim() : ''
        const rawTeamKey = rawName ? rawName.toLowerCase().trim() : ''

        const resolvedAvatar =
          (userIdKey && profileMap[userIdKey] ? profileMap[userIdKey] : null) ||
          (uidKey && profileMap[uidKey] ? profileMap[uidKey] : null) ||
          (playerKey && profileMap[playerKey] ? profileMap[playerKey] : null) ||
          (teamKey && profileMap[teamKey] ? profileMap[teamKey] : null) ||
          (rawPlayerKey && profileMap[rawPlayerKey] ? profileMap[rawPlayerKey] : null) ||
          (rawTeamKey && profileMap[rawTeamKey] ? profileMap[rawTeamKey] : null) ||
          team.avatar_url ||
          team.avatar ||
          team.avatarUrl ||
          team.logoUrl ||
          team.logo_url ||
          null

        const groupKey = userIdKey || uidKey || teamKey || 'team-apex'

        if (!statsMap[groupKey]) {
          statsMap[groupKey] = {
            team: resolvedTeamName,
            player: resolvedPlayer,
            userId,
            gameUid: captainUid,
            matches: 0,
            wins: 0,
            points: 0,
            kills: 0,
            avatar: resolvedAvatar,
          }
        }

        if (hasMatchActivity) {
          statsMap[groupKey].matches += 1
        }
        if (isWinner) statsMap[groupKey].wins += 1
        statsMap[groupKey].points += points
        statsMap[groupKey].kills += kills
        if (resolvedAvatar) {
          statsMap[groupKey].avatar = resolvedAvatar
        }
      })
    })

    const sortedList = Object.values(statsMap)
      .filter(
        (item) =>
          !(
            item.points === 0 &&
            item.kills === 0 &&
            item.wins === 0 &&
            item.matches === 0 &&
            (item.payoutAmount || 0) === 0
          )
      )
      .sort(
        (a, b) => b.points - a.points || b.wins - a.wins || b.kills - a.kills || a.team.localeCompare(b.team)
      )

    return sortedList.slice(0, 50).map((item, index) => {
      const rank = index + 1
      const winRate = item.matches > 0 ? `${((item.wins / item.matches) * 100).toFixed(1)}%` : '0.0%'
      const payoutResult =
        rankingMode === 'tournament' && activeTournament
          ? calculateTournamentTeamPayout(item, rank, activeTournament, prizePoolSummary)
          : { formatted: '—', amount: 0, placementAmount: 0, killPayout: 0 }

      return {
        ...item,
        rank,
        winRate,
        payout: payoutResult.formatted,
        payoutAmount: payoutResult.amount,
        placementAmount: payoutResult.placementAmount || 0,
        killPayout: payoutResult.killPayout || 0,
      }
    })
  }, [rankingMode, formatScopedTournaments, activeTournament, prizePoolSummary, profileMap, playerNameMap])

  const filteredStandings = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    if (!query) return standings
    return standings.filter(
      (row) =>
        row.team.toLowerCase().includes(query) ||
        row.player.toLowerCase().includes(query) ||
        (row.gameUid && String(row.gameUid).toLowerCase().includes(query))
    )
  }, [standings, searchQuery])

  const handleDownloadCsv = () => {
    if (filteredStandings.length === 0) return
    const payoutCol =
      rankingMode === 'global'
        ? 'WinRate'
        : activePrizeType === 'per_kill'
          ? 'Earned'
          : activePrizeType === 'placement_kill'
            ? 'TotalPayout'
            : activePrizeType === 'winner_takes_all'
              ? 'Prize'
              : 'Payout'

    const headers = [`Rank,Team,Captain,Matches,Wins,Kills,TotalPoints,${payoutCol}\n`]
    const rows = filteredStandings.map(
      (s) =>
        `${s.rank},"${s.team}","${s.player}",${s.matches},${s.wins},${s.kills},${s.points},"${
          rankingMode === 'global' ? s.winRate : s.payout
        }"\n`
    )
    const blob = new Blob([...headers, ...rows], { type: 'text/csv' })
    const url = window.URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    const slug =
      rankingMode === 'global'
        ? 'Global_Standings'
        : (activeTournament?.title || 'Standings').replace(/\s+/g, '_')
    a.download = `MJ_ESPORTS_${slug}_2026.csv`
    a.click()
  }

  const podiumSlots = useMemo(() => {
    if (standings.length === 0) return []
    if (standings.length >= 3) {
      return [
        { place: 2, player: standings[1], tier: 'SILVER' },
        { place: 1, player: standings[0], tier: 'GOLD' },
        { place: 3, player: standings[2], tier: 'BRONZE' },
      ]
    }
    return standings.map((player, idx) => ({
      place: idx + 1,
      player,
      tier: idx === 0 ? 'GOLD' : 'SILVER',
    }))
  }, [standings])

  return (
    <div className="w-full min-h-screen bg-[#090909] text-[#A3A3A3] pb-6 sm:pb-8 font-body antialiased selection:bg-[#f5c518] selection:text-[#090909] overflow-x-hidden">
      {/* 1. 2026 FIGMA LEADERBOARD HERO */}
      <section className="border-b border-white/10 bg-[#090909]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-8 sm:pt-8 sm:pb-10">
          <nav
            aria-label="Breadcrumb"
            className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.16em] text-[#71717A] mb-5"
          >
            <Link to="/" className="hover:text-[#f5c518] transition-colors">
              HOME
            </Link>
            <span>/</span>
            <span className="text-white font-bold">LEADERBOARD</span>
          </nav>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-end">
            <div className="lg:col-span-8">
              <div className="flex flex-wrap items-center gap-2.5 mb-3">
                <span className="inline-flex items-center gap-2 text-[11px] font-headline font-bold uppercase tracking-[0.2em] text-[#A3A3A3]">
                  <span className="w-6 h-[2px] bg-[#f5c518]" aria-hidden="true" />
                  <span>COMPETITIVE STANDINGS</span>
                </span>
                <span className="px-2.5 py-0.5 bg-[#141414] border border-[#f5c518]/40 text-[#f5c518] text-[10px] font-headline font-bold uppercase tracking-[0.16em] rounded-none">
                  FREE FIRE INDIA
                </span>
              </div>

              <h1 className="font-headline font-black text-4xl xs:text-5xl sm:text-6xl uppercase tracking-tight text-white leading-[0.9]">
                ARENA
                <br className="sm:hidden" /> <em className="text-[#f5c518] italic">LEADERBOARD.</em>
              </h1>
              <p className="mt-3 text-xs sm:text-sm text-[#A3A3A3] max-w-xl font-sans leading-relaxed">
                Verified Free Fire India tournament points, eliminations, win records, and prize payouts. Click any ranked team to inspect player credentials.
              </p>
            </div>

            {/* Active Standings Status Card */}
            <div className="lg:col-span-4 bg-[#141414] border border-white/10 border-t-2 border-t-[#f5c518] p-4 sm:p-5 rounded-none space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#f5c518] font-bold">
                  ACTIVE STANDINGS
                </span>
                <Trophy className="w-4 h-4 text-[#f5c518]" />
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-white/10">
                <div className="min-w-0">
                  <span className="text-[9px] font-mono uppercase text-[#71717A] block">SCOPE</span>
                  <strong className="font-headline font-bold text-base text-white uppercase truncate block">
                    {rankingMode === 'global'
                      ? 'GLOBAL ARENA'
                      : activeTournament?.title || 'ALL EVENTS'}
                  </strong>
                </div>
                <div className="min-w-0 border-l border-white/10 pl-3">
                  <span className="text-[9px] font-mono uppercase text-[#71717A] block">
                    {rankingMode === 'global' ? 'COMPETITORS' : 'PRIZE MODEL'}
                  </span>
                  <strong className="font-headline font-bold text-base text-[#f5c518] truncate block">
                    {rankingMode === 'global'
                      ? `${standings.length} Ranked`
                      : prizePoolSummary.totalFormatted}
                  </strong>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-7 space-y-8">
        {/* 2. 3-PLACE PODIUM PEDESTAL (.lb-podium) */}
        {standings.length > 0 && (
          <section aria-labelledby="podium-heading" className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-[10px] font-headline font-bold uppercase tracking-[0.2em] text-[#f5c518]">
                  ARENA LEADERS
                </p>
                <h2
                  id="podium-heading"
                  className="font-headline font-black text-2xl sm:text-3xl text-white uppercase tracking-tight"
                >
                  TOP COMPETITORS
                </h2>
              </div>
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#71717A]">
                {rankingMode === 'global' ? 'Cumulative Standings' : activeTournament?.title || 'Event Standings'}
              </span>
            </div>

            <div
              className={`grid gap-4 items-end ${
                podiumSlots.length >= 3
                  ? 'grid-cols-1 md:grid-cols-3'
                  : podiumSlots.length === 2
                    ? 'grid-cols-1 sm:grid-cols-2'
                    : 'grid-cols-1 max-w-md mx-auto'
              }`}
            >
              {podiumSlots.map(({ place, player, tier }) => {
                const isGold = place === 1
                const isSilver = place === 2
                const avatarKey = `${place}-${player.team}`
                const hasValidAvatar = player.avatar && !failedAvatars.has(avatarKey)

                return (
                  <article
                    key={`podium-${place}-${player.team}`}
                    onClick={() => setSelectedTeamModal(player)}
                    className={`bg-[#141414] border rounded-none p-5 sm:p-6 cursor-pointer transition-all flex flex-col justify-between relative ${
                      isGold
                        ? 'border-[#f5c518] border-t-4 border-t-[#f5c518] md:min-h-[290px] order-first md:order-none'
                        : isSilver
                          ? 'border-white/20 border-t-2 border-t-[#D4D4D8] hover:border-[#f5c518]/60 md:min-h-[255px]'
                          : 'border-[#f29a38]/40 border-t-2 border-t-[#f29a38] hover:border-[#f29a38] md:min-h-[235px]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-4">
                      <span
                        className={`font-headline font-black text-2xl leading-none ${
                          isGold ? 'text-[#f5c518]' : isSilver ? 'text-[#D4D4D8]' : 'text-[#f29a38]'
                        }`}
                      >
                        0{place}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-headline font-bold uppercase tracking-wider border rounded-none ${
                          isGold
                            ? 'bg-[#f5c518] text-[#090909] border-[#f5c518]'
                            : isSilver
                              ? 'bg-[#181818] text-[#D4D4D8] border-white/20'
                              : 'bg-[#f29a38]/15 text-[#f29a38] border-[#f29a38]/40'
                        }`}
                      >
                        {isGold ? <Crown className="w-3 h-3" /> : <Medal className="w-3 h-3" />}
                        <span>{tier}</span>
                      </span>
                    </div>

                    <div className="flex items-center gap-3.5 min-w-0 my-1">
                      <div
                        className={`w-12 h-12 rounded-none bg-[#181818] border overflow-hidden flex items-center justify-center shrink-0 ${
                          isGold ? 'border-[#f5c518]' : 'border-white/20'
                        }`}
                      >
                        {hasValidAvatar ? (
                          <img
                            src={player.avatar}
                            alt={`${player.player} avatar`}
                            className="w-full h-full object-cover rounded-none"
                            onError={() => markAvatarFailed(avatarKey)}
                          />
                        ) : (
                          <User className={`w-5 h-5 ${isGold ? 'text-[#f5c518]' : 'text-[#A3A3A3]'}`} />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <h3
                          className={`font-headline font-extrabold text-xl uppercase truncate ${
                            isGold ? 'text-[#f5c518]' : 'text-white'
                          }`}
                          title={player.team}
                        >
                          {player.team}
                        </h3>
                        <p className="text-xs font-mono text-[#A3A3A3] truncate" title={player.player}>
                          {player.player}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-4 mt-4 border-t border-white/10 text-center">
                      <div>
                        <strong className={`font-mono text-sm sm:text-base font-black block ${isGold ? 'text-[#f5c518]' : 'text-white'}`}>
                          {player.points}
                        </strong>
                        <span className="text-[9px] font-mono uppercase text-[#71717A]">PTS</span>
                      </div>
                      <div className="border-x border-white/10">
                        <strong className="font-mono text-sm sm:text-base font-bold text-[#f29a38] block">
                          {player.kills}
                        </strong>
                        <span className="text-[9px] font-mono uppercase text-[#71717A]">KILLS</span>
                      </div>
                      <div>
                        <strong className="font-mono text-sm sm:text-base font-bold text-[#10b981] block truncate">
                          {rankingMode === 'global' ? `${player.wins}W` : player.payout}
                        </strong>
                        <span className="text-[9px] font-mono uppercase text-[#71717A]">
                          {rankingMode === 'global' ? 'WINS' : 'PAYOUT'}
                        </span>
                      </div>
                    </div>
                  </article>
                )
              })}
            </div>
          </section>
        )}

        {/* 3. FILTER TOOLBAR & STANDINGS TABLE */}
        <section aria-labelledby="standings-heading" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Swords className="w-4 h-4 text-[#f5c518] shrink-0" />
              <h2
                id="standings-heading"
                className="font-headline text-xl sm:text-2xl font-extrabold text-white uppercase tracking-wide truncate"
              >
                PLAYER STANDINGS
              </h2>
            </div>
            <span className="text-xs font-mono text-[#A3A3A3]">
              {filteredStandings.length} {filteredStandings.length === 1 ? 'Competitor' : 'Competitors'}
            </span>
          </div>

          {/* Filter Strip */}
          <div className="bg-[#141414] border border-white/10 p-3.5 sm:p-4 rounded-none space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              {/* Ranking Mode Switch + Format Filter */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center bg-[#090909] border border-white/10 p-1 rounded-none gap-1">
                  {[
                    { id: 'tournament', label: 'Tournament Ranking' },
                    { id: 'global', label: 'Global Ranking' },
                  ].map((modeOpt) => (
                    <button
                      type="button"
                      key={modeOpt.id}
                      onClick={() => setRankingMode(modeOpt.id)}
                      className={`px-3.5 py-2 text-xs font-headline font-bold uppercase tracking-wider rounded-none transition-colors cursor-pointer min-h-[44px] sm:min-h-[40px] ${
                        rankingMode === modeOpt.id
                          ? 'bg-[#f5c518] text-[#090909]'
                          : 'text-[#A3A3A3] hover:text-white'
                      }`}
                    >
                      {modeOpt.label}
                    </button>
                  ))}
                </div>

                {/* Format Pills */}
                <div className="flex items-center gap-1.5 overflow-x-auto max-w-full [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {FORMAT_FILTERS.map((fmt) => (
                    <button
                      type="button"
                      key={fmt}
                      onClick={() => setFormatFilter(fmt)}
                      className={`px-3 py-2 text-[11px] font-headline font-bold uppercase tracking-wider rounded-none border transition-colors cursor-pointer min-h-[44px] sm:min-h-[40px] shrink-0 ${
                        formatFilter === fmt
                          ? 'bg-[#181818] border-[#f5c518] text-[#f5c518]'
                          : 'bg-[#090909] border-white/10 text-[#A3A3A3] hover:text-white'
                      }`}
                    >
                      {fmt}
                    </button>
                  ))}
                </div>
              </div>

              {/* Search Players Input */}
              <div className="relative w-full lg:w-72">
                <Search className="w-4 h-4 text-[#71717A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search team, captain or UID..."
                  aria-label="Search players"
                  className="w-full bg-[#090909] border border-white/15 rounded-none pl-10 pr-4 py-2 text-xs text-white placeholder-[#71717A] focus:border-[#f5c518] focus:outline-none h-[44px] font-body"
                />
              </div>
            </div>

            {/* Horizontal Event Selector Pills when viewing Tournament Ranking */}
            {rankingMode === 'tournament' && formatScopedTournaments.length > 1 && (
              <div className="pt-2 border-t border-white/10 flex items-center gap-2 overflow-x-auto max-w-full [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                <span className="text-[10px] text-[#71717A] font-mono uppercase shrink-0 mr-1">
                  EVENT:
                </span>
                {formatScopedTournaments.map((t) => {
                  const isSelected = activeTournament?.id === t.id
                  return (
                    <button
                      type="button"
                      key={`tourn-tab-${t.id}`}
                      onClick={() => setSelectedTournamentId(t.id)}
                      className={`px-3 py-1.5 rounded-none text-xs font-headline font-bold uppercase tracking-wider transition-colors whitespace-nowrap cursor-pointer min-h-[44px] sm:min-h-[38px] shrink-0 ${
                        isSelected
                          ? 'bg-[#f5c518] text-[#090909] font-extrabold'
                          : 'bg-[#090909] text-[#A3A3A3] border border-white/10 hover:text-white hover:border-[#f5c518]/50'
                      }`}
                    >
                      {t.title || 'Tournament'}
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {/* Standings Table & Mobile Rows */}
          {loading ? (
            <div className="p-4 bg-[#141414] rounded-none border border-white/10">
              <TableSkeleton rows={5} />
            </div>
          ) : filteredStandings.length === 0 ? (
            <EmptyState
              type="leaderboard"
              sentence={
                searchQuery.trim()
                  ? `No competitors matched "${searchQuery}".`
                  : 'No leaderboard data available for this selection yet.'
              }
            />
          ) : (
            <div className="bg-[#141414] border border-white/10 rounded-none overflow-hidden">
              <div className="overflow-x-auto">
                {/* Desktop Header */}
              <div className="hidden md:grid grid-cols-[64px_1.8fr_80px_80px_100px_90px_110px] items-center px-6 py-3 border-b border-white/10 bg-[#181818]/60 text-[10px] font-mono uppercase tracking-wider text-[#71717A]">
                <span>RANK</span>
                <span>TEAM / CAPTAIN</span>
                <span className="text-center">MATCHES</span>
                <span className="text-center">WINS</span>
                <span className="text-center">KILLS</span>
                <span className="text-right">POINTS</span>
                <span className="text-right">{rankingMode === 'global' ? 'WIN RATE' : 'PAYOUT'}</span>
              </div>

              <div className="divide-y divide-white/5">
                {filteredStandings.map((s) => {
                  const isRank1 = s.rank === 1
                  const isRank2 = s.rank === 2
                  const isRank3 = s.rank === 3

                  return (
                    <div
                      key={`standings-card-${s.rank}-${s.team}-${s.player}`}
                      onClick={() => setSelectedTeamModal(s)}
                      className="px-4 sm:px-6 py-3.5 hover:bg-[#181818] transition-colors cursor-pointer group"
                    >
                      {/* Desktop Grid Row */}
                      <div className="hidden md:grid grid-cols-[64px_1.8fr_80px_80px_100px_90px_110px] items-center text-xs">
                        <strong
                          className={`font-headline font-black text-base ${
                            isRank1
                              ? 'text-[#f5c518]'
                              : isRank2
                                ? 'text-[#D4D4D8]'
                                : isRank3
                                  ? 'text-[#f29a38]'
                                  : 'text-[#71717A]'
                          }`}
                        >
                          #{String(s.rank).padStart(2, '0')}
                        </strong>

                        <div className="min-w-0 pr-3">
                          <span
                            className={`font-headline font-bold text-sm uppercase tracking-wide truncate block ${
                              isRank1 ? 'text-[#f5c518]' : 'text-white group-hover:text-[#f5c518]'
                            }`}
                          >
                            {s.team}
                          </span>
                          <span className="text-[11px] font-mono text-[#71717A] truncate block">
                            {s.player}
                          </span>
                        </div>

                        <span className="text-center font-mono text-[#D4D4D8]">{s.matches}</span>
                        <span className="text-center font-mono text-[#D4D4D8]">{s.wins}</span>
                        <span className="text-center font-mono font-bold text-[#f29a38]">{s.kills}</span>
                        <strong className="text-right font-mono font-black text-white">
                          {s.points}
                        </strong>
                        <span
                          className={`text-right font-mono font-bold ${
                            rankingMode === 'global'
                              ? 'text-[#A3A3A3]'
                              : isRank1
                                ? 'text-[#f5c518]'
                                : 'text-[#10b981]'
                          }`}
                        >
                          {rankingMode === 'global' ? s.winRate : s.payout}
                        </span>
                      </div>

                      {/* Mobile Compact Breakdown Row (390px-safe) */}
                      <div className="flex md:hidden items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div
                            className={`w-8 h-8 rounded-none border font-headline font-bold text-xs flex items-center justify-center shrink-0 ${
                              isRank1
                                ? 'border-[#f5c518] text-[#f5c518] bg-[#f5c518]/15'
                                : isRank2
                                  ? 'border-white/40 text-white bg-white/10'
                                  : isRank3
                                    ? 'border-[#f29a38] text-[#f29a38] bg-[#f29a38]/15'
                                    : 'border-white/15 text-[#A3A3A3] bg-[#090909]'
                            }`}
                          >
                            #{s.rank}
                          </div>

                          <div className="min-w-0 flex-1">
                            <p
                              className={`font-headline font-bold text-sm uppercase truncate ${
                                isRank1 ? 'text-[#f5c518]' : 'text-white'
                              }`}
                            >
                              {s.team}
                            </p>
                            <p className="text-[11px] font-mono text-[#71717A] truncate">
                              {s.player} • {s.matches}M • {s.wins}W
                            </p>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <p className="font-mono font-bold text-xs text-white">
                            {s.points} PTS
                          </p>
                          <p className="font-mono text-[11px] text-[#f29a38]">
                            {s.kills} Kills
                          </p>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
              </div>
            </div>
          )}
        </section>

        {/* 4. DOWNLOAD CSV */}
        {filteredStandings.length > 0 && (
          <div className="pt-2 pb-2 flex items-center justify-center">
            <button
              type="button"
              onClick={handleDownloadCsv}
              className="text-xs font-headline font-bold text-[#f5c518] hover:text-[#090909] hover:bg-[#f5c518] transition-colors flex items-center justify-center gap-2 bg-[#141414] px-6 py-3 rounded-none border border-white/15 hover:border-[#f5c518] cursor-pointer uppercase tracking-[0.14em] min-h-[44px]"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>Download Full CSV</span>
            </button>
          </div>
        )}
      </main>

      {selectedTeamModal && (
        <Suspense fallback={null}>
          <PublicTeamProfileModal
            team={selectedTeamModal}
            onClose={() => setSelectedTeamModal(null)}
          />
        </Suspense>
      )}
    </div>
  )
}
