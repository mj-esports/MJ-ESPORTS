import { useEffect } from "react";
import { motion } from "framer-motion";
import { useSupportEmail } from "../utils/socialLinks";

export default function AuthLoader({ statusText = "LOADING AUTHENTICATION..." }) {
  const supportEmail = useSupportEmail();
  useEffect(() => {
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-[#050505] text-white select-none overflow-hidden"
      role="status"
      aria-live="polite"
    >
      {/* Top Header */}
      <header className="w-full flex items-center justify-between px-5 py-4 border-b border-white/10 bg-[#0a0a0a]">
        <div className="flex items-center gap-3">
          <picture className="shrink-0 flex items-center justify-center">
            <source type="image/webp" srcSet="/mj-esports-logo.webp" />
            <img
              src="/mj-esports-logo.png"
              alt="MJ ESPORTS"
              style={{ borderRadius: '50%' }}
              className="w-9 h-9 rounded-full object-cover mix-blend-screen shrink-0"
            />
          </picture>
          <div>
            <h1 className="text-sm font-extrabold tracking-wider text-amber-400">
              MJ ESPORTS
            </h1>
            <p className="text-[10px] font-semibold tracking-widest text-amber-500/80">
              FREE FIRE INDIA ARENA
            </p>
          </div>
        </div>
        <a
          href={`mailto:${supportEmail}?subject=MJ%20ESPORTS%20Support%20Request`}
          aria-label="Contact MJ ESPORTS Support via Email"
          className="px-3.5 py-1.5 text-xs font-semibold tracking-wider text-zinc-300 hover:text-amber-400 border border-white/15 hover:border-amber-400/50 rounded bg-white/5 transition-colors"
        >
          SUPPORT
        </a>
      </header>

      {/* Center Animated Upright "F" Logo Sequence */}
      <main className="flex flex-col items-center justify-center px-6">
        <div className="relative w-44 h-44 flex items-center justify-center">
          {/* Ambient Gold Glow */}
          <motion.div
            className="absolute inset-4 rounded-full bg-amber-500/20 blur-3xl"
            animate={{
              opacity: [0.15, 0.7, 0.25],
              scale: [0.9, 1.15, 0.95],
            }}
            transition={{
              duration: 2.4,
              repeat: Infinity,
              ease: "easeInOut",
            }}
          />

          {/* Base Dimmed Bronze Logo */}
          <MJLogoSVG className="w-36 h-36 relative z-10" isLit={false} />

          {/* Lit Bright Gold Logo Overlay */}
          <motion.div
            className="absolute inset-0 flex items-center justify-center z-20"
            animate={{
              opacity: [0, 0.15, 1, 1, 0],
              scale: [0.98, 1, 1.03, 1, 0.98],
            }}
            transition={{
              duration: 2.4,
              repeat: Infinity,
              times: [0, 0.35, 0.6, 0.85, 1],
              ease: "easeInOut",
            }}
          >
            <MJLogoSVG
              className="w-36 h-36 drop-shadow-[0_0_20px_rgba(255,193,7,0.55)]"
              isLit
            />
          </motion.div>

          {/* Neon Purple (bottom-left) & Gold (top-right) Edge Trace */}
          <NeonTraceOverlay />
        </div>

        {/* Status Text */}
        <motion.p
          className="mt-6 text-xs font-medium tracking-[0.25em] text-zinc-400 uppercase text-center"
          animate={{ opacity: [0.45, 1, 0.45] }}
          transition={{ duration: 1.8, repeat: Infinity, ease: "easeInOut" }}
        >
          {statusText}
        </motion.p>

        {/* Sleek Purple-to-Gold Progress Bar */}
        <div className="mt-4 w-52 h-[2.5px] bg-zinc-900 rounded-full overflow-hidden">
          <motion.div
            className="h-full bg-gradient-to-r from-purple-500 via-amber-400 to-yellow-300"
            initial={{ x: "-100%" }}
            animate={{ x: "100%" }}
            transition={{
              duration: 1.6,
              repeat: Infinity,
              ease: "easeInOut",
            }}
          />
        </div>
      </main>

      {/* Fixed Bottom Footer */}
      <footer className="w-full py-4 text-center text-[11px] tracking-wider text-zinc-500">
        © 2026 MJ ESPORTS. All rights reserved.
      </footer>
    </div>
  );
}

function MJLogoSVG({ className = "", isLit = true, fillColor }) {
  const fill = fillColor || (isLit ? "#FFC107" : "#594108");

  return (
    <svg
      viewBox="0 0 200 200"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
    >
      <g transform="rotate(-90 100 100)">
        {/* Back Serrated Wing (3 teeth — now on the left side) */}
        <path
          d="M46 28 L72 36 L72 47 L83 39 L83 50 L94 42 L94 53 L138 66 Q146 69 146 78 L146 136 L133 128 L133 82 L46 55 Q41 53 41 47 L41 33 Q41 27 46 28 Z"
          fill={fill}
        />
        {/* Front "F" Pillar Shape (now standing upright facing right) */}
        <path
          d="M34 52 L124 79 Q132 82 132 91 L132 158 L113 146 L113 102 L99 98 L99 138 L80 126 L80 86 L34 72 Q29 70 29 64 L29 57 Q29 51 34 52 Z"
          fill={fill}
        />
      </g>
    </svg>
  );
}

const MINI_VARIANT_COLORS = {
  amber: "#FFC107",
  gold: "#FFC107",
  cyan: "#FFC107",
  orange: "#FF8C00",
  emerald: "#10B981",
  rose: "#EF4444",
  dark: "#090909",
  white: "#FFFFFF",
};

const MINI_SIZE_CLASSES = {
  sm: "w-4 h-4",
  md: "w-5 h-5",
  lg: "w-6 h-6",
  xl: "w-8 h-8",
};

export function MiniMJLoader({
  size,
  className = "",
  variant = "amber",
  label,
}) {
  const fillColor = MINI_VARIANT_COLORS[variant] || MINI_VARIANT_COLORS.amber;
  const resolvedSizeClass = size ? MINI_SIZE_CLASSES[size] || "w-4 h-4" : className ? "" : "w-4 h-4";
  const glowStyle =
    variant === "dark"
      ? undefined
      : { filter: `drop-shadow(0 0 6px ${fillColor}88)` };

  return (
    <motion.span
      className={`inline-flex items-center justify-center shrink-0 ${resolvedSizeClass} ${className}`.trim()}
      role="status"
      aria-label={label || "Loading"}
      animate={{
        opacity: [0.5, 1, 0.5],
        scale: [0.94, 1.06, 0.94],
      }}
      transition={{
        duration: 1.4,
        repeat: Infinity,
        ease: "easeInOut",
      }}
      style={glowStyle}
    >
      <MJLogoSVG className="w-full h-full" fillColor={fillColor} />
      <span className="sr-only">{label || "Loading..."}</span>
    </motion.span>
  );
}

function NeonTraceOverlay() {
  return (
    <svg
      viewBox="0 0 200 200"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="w-36 h-36 absolute z-30 pointer-events-none"
    >
      <g transform="rotate(-90 100 100)">
        {/* Electric Purple Bottom-Left Edge Streak */}
        <motion.path
          d="M29 55 L29 66 Q29 71 35 73 L76 85"
          stroke="#8B5CF6"
          strokeWidth="4"
          strokeLinecap="round"
          initial={{ pathLength: 0, opacity: 0 }}
          animate={{
            pathLength: [0, 1, 1, 0],
            opacity: [0, 1, 0.85, 0],
          }}
          transition={{
            duration: 2.4,
            repeat: Infinity,
            times: [0, 0.35, 0.65, 1],
            ease: "easeInOut",
          }}
          style={{ filter: "drop-shadow(0 0 8px #8B5CF6)" }}
        />

        {/* Bright Gold Inner Corner Streak */}
        <motion.path
          d="M104 73 L125 79 Q132 82 132 90 L132 114"
          stroke="#FBBF24"
          strokeWidth="3.5"
          strokeLinecap="round"
          initial={{ pathLength: 0, opacity: 0 }}
          animate={{
            pathLength: [0, 1, 1, 0],
            opacity: [0, 1, 0.85, 0],
          }}
          transition={{
            duration: 2.4,
            repeat: Infinity,
            times: [0.1, 0.45, 0.75, 1],
            ease: "easeInOut",
          }}
          style={{ filter: "drop-shadow(0 0 7px #FBBF24)" }}
        />
      </g>
    </svg>
  );
}
