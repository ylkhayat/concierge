// A search or filter field: 28px, a magnifier inside at the left, a way to clear at the right once there is text
// (its place is kept, so typing moves nothing). `look="ghost"`: no hairline until pointed at or focused, for a field
// in a list's own bar. Escape clears it, then leaves it. Its recipe is in design/frame.css.
import { Search, X, type LucideIcon } from 'lucide-react'
import type { InputHTMLAttributes, Ref } from 'react'
import { IconButton } from './Button.tsx'

export function SearchField({
  value,
  onChange,
  label,
  placeholder = label,
  icon: Icon = Search,
  look = 'line',
  className = '',
  ref,
  ...input
}: {
  value: string
  onChange: (v: string) => void
  /** what is searched, for a screen reader (and the placeholder, unless one is given) */
  label: string
  icon?: LucideIcon
  look?: 'line' | 'ghost'
  ref?: Ref<HTMLInputElement>
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'>) {
  return (
    <span data-look={look} className={`search ${className}`}>
      <Icon aria-hidden />
      <input
        {...input}
        ref={ref}
        type="text"
        role="searchbox"
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          input.onKeyDown?.(e)
          if (e.key === 'Escape' && value) {
            e.stopPropagation()
            onChange('')
          }
        }}
      />
      <IconButton
        icon={X}
        size="sm"
        label="Clear"
        tabIndex={value ? 0 : -1}
        aria-hidden={!value}
        onClick={() => onChange('')}
        className={`absolute right-0.5 ${value ? '' : 'invisible'}`}
      />
    </span>
  )
}
