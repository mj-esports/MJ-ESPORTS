import { Link } from 'react-router-dom'
import { ServerCrash, Home, RefreshCw } from 'lucide-react'

export default function ServerErrorPage() {
  const handleReload = () => {
    window.location.reload()
  }

  return (
    <div className="min-h-[75vh] flex items-center justify-center p-6 bg-[#090909] text-center selection:bg-[#f5c518] selection:text-[#090909]">
      <div className="max-w-md w-full bg-[#141414] border border-white/10 border-t-2 border-t-[#ef4444] rounded-none p-8 space-y-6 shadow-[0_20px_50px_rgba(0,0,0,0.85)] relative overflow-hidden">

        <div className="absolute top-0 left-0 w-2.5 h-2.5 border-t-2 border-l-2 border-[#ef4444]/70 pointer-events-none" />
        <div className="absolute top-0 right-0 w-2.5 h-2.5 border-t-2 border-r-2 border-[#ef4444]/70 pointer-events-none" />

        <div className="w-16 h-16 rounded-none bg-[#181818] border border-red-800/70 flex items-center justify-center mx-auto text-red-500">
          <ServerCrash className="w-8 h-8" />
        </div>

        <div className="space-y-2.5">
          <span className="px-3 py-1 rounded-none text-[10px] font-mono font-extrabold uppercase tracking-widest bg-[#181818] text-red-400 border border-red-900/60 inline-block">
            ERROR 500 &bull; SERVER EXCEPTION
          </span>
          <h1 className="font-headline text-3xl sm:text-4xl font-black text-white uppercase tracking-tight leading-none pt-1">
            SYSTEM <span className="text-[#f29a38] italic">DISRUPTION.</span>
          </h1>
          <p className="text-xs text-[#a3a3a3] leading-relaxed font-sans">
            Our Free Fire India match telemetry server encountered an unexpected disruption. The issue has been logged for engineering review.
          </p>
        </div>

        <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3 text-xs font-headline font-bold uppercase tracking-wider">
          <button
            onClick={handleReload}
            className="w-full sm:w-auto px-5 py-3 bg-[#f5c518] text-[#090909] rounded-none font-black flex items-center justify-center gap-2 hover:bg-[#ffdc4b] active:bg-[#f29a38] transition-all cursor-pointer min-h-[44px]"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Reload System</span>
          </button>

          <Link
            to="/"
            className="w-full sm:w-auto px-5 py-3 bg-[#181818] border border-white/15 text-white hover:text-[#f5c518] hover:border-[#f5c518]/60 rounded-none flex items-center justify-center gap-2 transition-colors min-h-[44px]"
          >
            <Home className="w-4 h-4 text-[#f5c518]" />
            <span>Return Arena</span>
          </Link>
        </div>

      </div>
    </div>
  )
}
