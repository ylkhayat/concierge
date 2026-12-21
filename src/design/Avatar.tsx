// A person or an agent, as a small round: their picture, or their initials on a quiet fill when there is none (or it
// fails to load). Three sizes: 16 (in a row's meta), 20 (default), 28 (a header). Its recipe is in design/frame.css.
import { useState } from 'react'
import { initialsOf } from './initials.ts'

export function Avatar({
  name,
  src,
  size = 'md',
  className = '',
}: {
  name: string
  src?: string
  size?: 'sm' | 'md' | 'lg'
  className?: string
}) {
  const [failed, setFailed] = useState<string>()
  return (
    <span role="img" aria-label={name} data-size={size} className={`avatar ${className}`}>
      {src && failed !== src ? <img src={src} alt="" onError={() => setFailed(src)} /> : initialsOf(name)}
    </span>
  )
}
