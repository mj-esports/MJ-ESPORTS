export const CardSkeleton = ({ count = 3, height = 'min-h-[340px]' }) => (
  <div
    role="status"
    aria-busy="true"
    aria-label="Loading tournaments"
    className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 animate-pulse"
  >
    {Array.from({ length: count }).map((_, i) => (
      <div
        key={`card-skel-${i}`}
        className={`${height} bg-[#141414] border border-white/10 rounded-none flex flex-col overflow-hidden`}
      >
        <div className="h-40 bg-[#181818] border-b border-white/10 w-full relative p-3 flex items-start justify-between">
          <div className="h-5 bg-[#27272a] rounded-none w-24" />
          <div className="h-5 bg-[#27272a] rounded-none w-20" />
        </div>
        <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between space-y-4">
          <div className="space-y-2.5">
            <div className="h-3 bg-[#181818] rounded-none w-1/3" />
            <div className="h-6 bg-[#181818] rounded-none w-5/6" />
          </div>
          <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-white/10">
            <div className="h-10 bg-[#181818] rounded-none" />
            <div className="h-10 bg-[#181818] rounded-none" />
          </div>
          <div className="space-y-2">
            <div className="h-2 bg-[#181818] rounded-none w-full" />
            <div className="h-11 bg-[#181818] border border-white/10 rounded-none w-full" />
          </div>
        </div>
      </div>
    ))}
  </div>
)

export const TableSkeleton = ({ rows = 5 }) => (
  <div
    role="status"
    aria-busy="true"
    aria-label="Loading table rows"
    className="space-y-2.5 animate-pulse bg-[#141414] border border-white/10 rounded-none p-4 sm:p-5"
  >
    <div className="h-10 bg-[#181818] border border-white/10 rounded-none w-full" />
    {Array.from({ length: rows }).map((_, i) => (
      <div key={`table-skel-row-${i}`} className="h-12 bg-[#181818] border border-white/5 rounded-none w-full" />
    ))}
  </div>
)

export const ProfileSkeleton = () => (
  <div
    role="status"
    aria-busy="true"
    aria-label="Loading player profile"
    className="space-y-6 animate-pulse"
  >
    <div className="h-44 bg-[#141414] border border-white/10 rounded-none p-6 flex flex-col justify-between">
      <div className="flex items-center gap-4">
        <div className="w-16 h-16 bg-[#181818] border border-white/10 rounded-none shrink-0" />
        <div className="space-y-2 flex-1">
          <div className="h-6 bg-[#181818] rounded-none w-48" />
          <div className="h-4 bg-[#181818] rounded-none w-32" />
        </div>
      </div>
      <div className="h-3 bg-[#181818] rounded-none w-2/3" />
    </div>
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
      <div className="h-28 bg-[#141414] border border-white/10 rounded-none p-4 space-y-3">
        <div className="h-3 bg-[#181818] rounded-none w-1/2" />
        <div className="h-7 bg-[#181818] rounded-none w-1/3" />
      </div>
      <div className="h-28 bg-[#141414] border border-white/10 rounded-none p-4 space-y-3">
        <div className="h-3 bg-[#181818] rounded-none w-1/2" />
        <div className="h-7 bg-[#181818] rounded-none w-1/3" />
      </div>
      <div className="h-28 bg-[#141414] border border-white/10 rounded-none p-4 space-y-3">
        <div className="h-3 bg-[#181818] rounded-none w-1/2" />
        <div className="h-7 bg-[#181818] rounded-none w-1/3" />
      </div>
    </div>
  </div>
)

export const MetricsSkeleton = ({ count = 7 }) => (
  <div
    role="status"
    aria-busy="true"
    aria-label="Loading performance metrics"
    className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 gap-3 animate-pulse"
  >
    {Array.from({ length: count }).map((_, i) => (
      <div key={`metrics-skel-${i}`} className="h-24 bg-[#141414] border border-white/10 rounded-none p-4 space-y-3">
        <div className="h-3 bg-[#181818] rounded-none w-2/3" />
        <div className="h-6 bg-[#181818] rounded-none w-1/2" />
      </div>
    ))}
  </div>
)

export const DetailSkeleton = () => (
  <div
    role="status"
    aria-busy="true"
    aria-label="Loading tournament details"
    className="space-y-6 animate-pulse"
  >
    <div className="h-52 sm:h-60 bg-[#141414] border border-white/10 rounded-none p-5 sm:p-8 flex flex-col justify-end space-y-3">
      <div className="h-4 bg-[#181818] rounded-none w-32" />
      <div className="h-9 bg-[#181818] rounded-none w-3/4 max-w-md" />
      <div className="h-4 bg-[#181818] rounded-none w-56" />
    </div>
    <div className="grid grid-cols-2 lg:grid-cols-4 border border-white/10 bg-[#141414]">
      {[0, 1, 2, 3].map((idx) => (
        <div key={`detail-fact-skel-${idx}`} className="p-4 border-b lg:border-b-0 border-r border-white/10 last:border-r-0 space-y-2">
          <div className="h-3 bg-[#181818] rounded-none w-20" />
          <div className="h-5 bg-[#181818] rounded-none w-24" />
        </div>
      ))}
    </div>
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <div className="lg:col-span-8 space-y-4">
        <div className="h-44 bg-[#141414] border border-white/10 rounded-none p-5 space-y-3">
          <div className="h-5 bg-[#181818] rounded-none w-48" />
          <div className="h-24 bg-[#181818] rounded-none w-full" />
        </div>
        <div className="h-56 bg-[#141414] border border-white/10 rounded-none p-5 space-y-3">
          <div className="h-5 bg-[#181818] rounded-none w-40" />
          <div className="grid grid-cols-2 gap-2.5">
            <div className="h-16 bg-[#181818] rounded-none" />
            <div className="h-16 bg-[#181818] rounded-none" />
          </div>
        </div>
      </div>
      <div className="lg:col-span-4 h-80 bg-[#141414] border border-white/10 rounded-none p-5 space-y-4">
        <div className="h-4 bg-[#181818] rounded-none w-32" />
        <div className="h-12 bg-[#181818] rounded-none w-full" />
        <div className="h-12 bg-[#181818] rounded-none w-full" />
        <div className="h-11 bg-[#181818] rounded-none w-full mt-auto" />
      </div>
    </div>
  </div>
)

export default function SkeletonLoader({ type = 'card', count = 3 }) {
  if (type === 'table') return <TableSkeleton rows={count} />
  if (type === 'profile') return <ProfileSkeleton />
  if (type === 'metrics') return <MetricsSkeleton count={count} />
  if (type === 'detail') return <DetailSkeleton />
  return <CardSkeleton count={count} />
}
