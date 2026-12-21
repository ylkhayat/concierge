// A status mark: 6px, its colour from what it means (tone.ts), never from a colour's name. `live`: work is going on,
// a ring breathes out of it (still under reduced motion). It is decoration beside words that say the state; alone
// (a row's gutter) give it `label`, which a screen reader hears and a pointer never needs. `hollow`: it waits (on a check,
// in a queue): the tone's ring with nothing inside.
import { TONE, type Tone } from './tone.ts'

export const Dot = ({
  tone = 'idle',
  live,
  hollow,
  label,
  className = '',
}: {
  tone?: Tone
  live?: boolean
  hollow?: boolean
  label?: string
  className?: string
}) => (
  <span
    role={label ? 'img' : undefined}
    aria-label={label}
    aria-hidden={label ? undefined : true}
    data-live={live || undefined}
    data-hollow={hollow || undefined}
    className={`dot ${hollow ? TONE[tone].text : TONE[tone].dot} ${className}`}
  />
)
