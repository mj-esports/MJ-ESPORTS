import { Link } from 'react-router-dom'
import { Trophy, Home, FileQuestion } from 'lucide-react'

export default function NotFoundPage() {
  return (
    <div className="min-h-[75vh] flex items-center justify-center p-6 bg-[#090909] text-center selection:bg-[#f5c518] selection:text-[#090909]">
      <div className="max-w-md w-full bg-[#141414] border border-white/10 border-t-2 border-t-[#f5c518] rounded-none p-8 space-y-6 shadow-[0_20px_50px_rgba(0,0,0,0.85)] relative overflow-hidden">

        <div className="absolute top-0 left-0 w-2.5 h-2.5 border-t-2 border-l-2 border-[#f5c518]/70 pointer-events-none" />
        <div className="absolute top-0 right-0 w-2.5 h-2.5 border-t-2 border-r-2 border-[#f5c518]/70 pointer-events-none" />

        <div className="w-16 h-16 rounded-none bg-[#181818] border border-[#f29a38]/40 flex items-center justify-center mx-auto text-[#f29a38]">
          <FileQuestion className="w-8 h-8" />
        </div>

        <div className="space-y-2.5">
          <span className="px-3 py-1 rounded-none text-[10px] font-mono font-extrabold uppercase tracking-widest bg-[#181818] text-[#f5c518] border border-[#f5c518]/30 inline-block">
            ERROR 404 &bull; PAGE NOT FOUND
          </span>
          <h1 className="font-headline text-3xl sm:text-4xl font-black text-white uppercase tracking-tight leading-none pt-1">
            ZONE OUT OF <span className="text-[#f5c518] italic">BOUNDS.</span>
          </h1>
          <p className="text-xs text-[#a3a3a3] leading-relaxed font-sans">
            The Free Fire India arena page or route you requested does not exist or has been relocated.
          </p>
        </div>

        <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3 text-xs font-headline font-bold uppercase tracking-wider">
          <Link
            to="/"
            className="w-full sm:w-auto px-5 py-3 bg-[#f5c518] text-[#090909] rounded-none font-black flex items-center justify-center gap-2 hover:bg-[#ffdc4b] active:bg-[#f29a38] transition-all min-h-[44px]"
          >
            <Home className="w-4 h-4" />
            <span>Return to Arena</span>
          </Link>

          <Link
            to="/tournaments"
            className="w-full sm:w-auto px-5 py-3 bg-[#181818] border border-white/15 text-white hover:text-[#f5c518] hover:border-[#f5c518]/60 rounded-none flex items-center justify-center gap-2 transition-colors min-h-[44px]"
          >
            <Trophy className="w-4 h-4 text-[#f29a38]" />
            <span>View Tournaments</span>
          </Link>
        </div>

      </div>
    </div>
  )
}
