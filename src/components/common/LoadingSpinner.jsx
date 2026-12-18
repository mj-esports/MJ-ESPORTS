import { MiniMJLoader } from '../AuthLoader'

/**
 * Compact inline MJ ESPORTS upright "F" loading emblem.
 * Sizes: sm (16px), md (20px), lg (24px), xl (32px)
 * Variants: amber (#FFC107), orange (#FF8C00), emerald (#10b981), rose (#ef4444), dark (#090909), white (#ffffff)
 */
export default function LoadingSpinner({
  size = 'md',
  variant = 'amber',
  className = '',
  label,
}) {
  const spinnerEl = (
    <MiniMJLoader
      size={size}
      variant={variant}
      label={label}
      className={className}
    />
  )

  if (label) {
    return (
      <div className="inline-flex items-center gap-2" role="status">
        {spinnerEl}
        <span className="text-current font-label-caps uppercase tracking-wider">{label}</span>
      </div>
    )
  }

  return spinnerEl
}
