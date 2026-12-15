// The one key chip. A shortcut said as a string ("g 1", "mod+k", "shift+?", "Enter", "[") is drawn as small caps:
// the keys of a chord side by side and close, the steps of a sequence ("g" then "1") a little apart, alternatives
// ("j / k") with a faint slash between. `mod` is ⌘ on a Mac and Ctrl elsewhere. Said once here, so every key in the app
// looks the same and reads the same to a screen reader (the words, not the glyphs).
import { Fragment, type CSSProperties } from 'react'
import { onMac, parseAlternatives, parseKeys, sayKeys } from './keys.ts'

export { parseKeys, parseAlternatives, sayKeys } from './keys.ts'

/** The new design is the one that wears the chips; the old one keeps its plain text. */
export const nextOn = () => typeof document !== 'undefined' && document.documentElement.dataset.design === 'next'

export function Kbd({ keys, className = '', style }: { keys: string; className?: string; style?: CSSProperties }) {
  const mac = onMac()
  const alts = parseAlternatives(keys)
  return (
    <span role="img" aria-label={sayKeys(keys, mac)} className={`kbd-group ${className}`} style={style}>
      {alts.map((a, i) => (
        <Fragment key={i}>
          {i > 0 && (
            <span aria-hidden className="kbd-or">
              /
            </span>
          )}
          <span aria-hidden className="kbd-seq">
            {parseKeys(a, mac).map((c, j) => (
              <span key={j} className="kbd-chord">
                {c.map((k, n) => (
                  <kbd key={n} className="kbd" data-wide={k.label.length > 1 ? '' : undefined}>
                    {k.label}
                  </kbd>
                ))}
              </span>
            ))}
          </span>
        </Fragment>
      ))}
    </span>
  )
}
