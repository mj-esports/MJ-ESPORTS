import { Link } from 'react-router-dom'
import { ShieldAlert, Home, User } from 'lucide-react'

export default function AccessDeniedPage() {
  return (
    <div className="min-h-[75vh] flex items-center justify-center px-4 py-12 bg-[#090909] selection:bg-[#f5c518] selection:text-[#090909]">
      <div className="max-w-md w-full bg-[#141414] border border-white/10 border-t-2 border-t-[#ef4444] rounded-none p-8 text-center space-y-6 shadow-[0_20px_50px_rgba(0,0,0,0.85)] relative overflow-hidden">

        <div className="absolute top-0 left-0 w-2.5 h-2.5 border-t-2 border-l-2 border-[#ef4444]/70 pointer-events-none" />
        <div className="absolute top-0 right-0 w-2.5 h-2.5 border-t-2 border-r-2 border-[#ef4444]/70 pointer-events-none" />

        {/* Icon & Status */}
        <div className="w-16 h-16 rounded-none bg-[#181818] border border-red-500/40 flex items-center justify-center mx-auto text-red-500">
          <ShieldAlert className="w-8 h-8" />
        </div>

        <div className="space-y-2.5">
          <span className="px-3 py-1 rounded-none text-[10px] font-mono font-extrabold uppercase tracking-widest bg-[#181818] text-red-400 border border-red-900/60 inline-block">
            ERROR 403 &bull; RESTRICTED AREA
          </span>
          <h1 className="font-headline text-3xl sm:text-4xl font-black text-white tracking-tight uppercase leading-none pt-1">
            ACCESS <span className="text-[#ef4444] italic">DENIED.</span>
          </h1>
          <p className="text-[#a3a3a3] text-xs leading-relaxed max-w-sm mx-auto font-sans">
            You do not have permission to access this Free Fire India arena page. Administrative privileges are required for Host Control operations.
          </p>
        </div>

        {/* Action Buttons */}
        <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3 font-headline">
          <Link
            to="/"
            className="w-full sm:w-auto px-5 py-3 rounded-none bg-[#181818] hover:bg-[#222222] border border-white/15 hover:border-[#f5c518]/60 text-white hover:text-[#f5c518] font-bold text-xs flex items-center justify-center gap-2 min-h-[44px] flex-1 uppercase tracking-wider transition-colors"
          >
            <Home className="w-4 h-4 text-[#f5c518]" />
            <span>Go Home</span>
          </Link>

          <Link
            to="/dashboard"
            className="w-full sm:w-auto px-5 py-3 rounded-none bg-[#f5c518] hover:bg-[#ffdc4b] active:bg-[#f29a38] text-[#090909] font-black text-xs flex items-center justify-center gap-2 min-h-[44px] flex-1 uppercase tracking-wider transition-all"
          >
            <User className="w-4 h-4" />
            <span>Return to Dashboard</span>
          </Link>
        </div>

      </div>
    </div>
  )
}
