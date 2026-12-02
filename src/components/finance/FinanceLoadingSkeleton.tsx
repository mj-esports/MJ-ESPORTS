import React from 'react'

export const FinanceLoadingSkeleton: React.FC = () => {
  return (
    <div className="space-y-6 animate-pulse">
      {/* Metric Cards Skeleton */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={`skel-card-${i}`} className="h-28 bg-[#141414] border border-white/10 rounded-none" />
        ))}
      </div>

      {/* Chart Skeleton */}
      <div className="h-60 bg-[#141414] border border-white/10 rounded-none" />

      {/* Table Skeleton */}
      <div className="h-72 bg-[#141414] border border-white/10 rounded-none" />
    </div>
  )
}
