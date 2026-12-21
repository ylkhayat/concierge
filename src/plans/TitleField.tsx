// A page's name, edited where it stands: it takes the room its words need (so what follows it in the head follows the
// words, not a fixed share), is cut with an ellipsis when the head runs out of room, and is saved when you leave it.
import { useEffect, useState } from 'react'

export function TitleField({
  value,
  onSave,
  label,
  className = '',
}: {
  value: string
  onSave: (v: string) => void
  label: string
  className?: string
}) {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  return (
    // the field lies over a copy of its own words, which gives the box its width
    <span className={`title-field ${className}`}>
      <span aria-hidden className="title-field-copy">
        {text || ' '}
      </span>
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => text.trim() && text !== value && onSave(text.trim())}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') {
            setText(value)
            e.currentTarget.blur()
          }
        }}
        aria-label={label}
        className="title-field-input"
      />
    </span>
  )
}
