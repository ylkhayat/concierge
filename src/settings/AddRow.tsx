// "Add one": a field and its button on one row, the same on every page that has one (Workspaces, Skills sources). The
// field takes the room; the button is one fixed width, so the right edges of two rows below each other agree.
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { SearchField } from '../design/SearchField.tsx'
import { Why } from '../design/Button.tsx'

export function AddRow({
  icon,
  value,
  onChange,
  label,
  placeholder,
  onEnter,
  button,
  error,
}: {
  icon: LucideIcon
  value: string
  onChange: (v: string) => void
  /** what is added, for a screen reader */
  label: string
  placeholder: string
  onEnter: () => void
  /** the kit button ("Add"); it is given the fixed width */
  button: ReactNode
  error?: string
}) {
  return (
    <>
      <div className="flex items-center gap-2 py-2">
        <SearchField
          className="min-w-0 flex-1"
          icon={icon}
          value={value}
          onChange={onChange}
          spellCheck={false}
          label={label}
          placeholder={placeholder}
          onKeyDown={(e) => e.key === 'Enter' && onEnter()}
        />
        <span className="flex w-16 shrink-0 [&>*]:w-full">{button}</span>
      </div>
      <Why>{error}</Why>
    </>
  )
}
