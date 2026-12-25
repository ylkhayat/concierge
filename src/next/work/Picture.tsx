import { useEffect } from 'react'
// What the work pages add around the Board: its peek beside the Activity (where it stands, in a few facts), and what the
// cards (Intent and Understanding, whose lines the map is made of) need on the map itself.
import { cardOf, type Intent, type Understanding } from '../../../server/card.ts'
import type { CardView } from '../../../server/discussions.ts'
import { COST, tileOf } from '../../thread/cards.ts'

export type FactTone = 'ok' | 'wait' | 'fail' | 'run' | 'idle'
/** One thing about where it stands, in a few words: its tone is its dot. */
export type Fact = { k: string; tone: FactTone; text: string }

/** The facts worth a line: an empty one ("No run yet", "No PR yet") says nothing, so it is not a row. */
export const peekFacts = (facts: Fact[]): Fact[] =>
  facts.filter((f) => !(f.tone === 'idle' && /^No /.test(f.text))).slice(0, 4)

/** The details those lines already say (by name, Meta.tsx): a line with the run's time or cost is its "Run time". */
export const peekSays = (facts: Fact[]): string[] =>
  peekFacts(facts).some((f) => /\d\s?(s|m|h)\b|\$\d/.test(f.text)) ? ['Run time'] : []

/** The Board in a few words, at the activity's right: where it stands. */
export function PicturePeek({ facts }: { facts: Fact[] }) {
  return (
    <>
      <div className="work-peek-head">
        <span>Board</span>
      </div>
      <ul className="work-peek-facts">
        {facts.map((f) => (
          <li key={f.k} data-tone={f.tone}>
            <i aria-hidden />
            {f.text}
          </li>
        ))}
      </ul>
    </>
  )
}

/** A card's structured view, which the map is made of: as its agent wrote it, else made from its fields. */
export const viewOf = <T extends Intent | Understanding>(c?: CardView): T | undefined =>
  c?.brief ? ((c.brief.view ?? cardOf(c.topic, c.brief)) as T) : undefined

/** The map's root carries the one way to write the cards again when they are out of date or failed (a missing card has
 *  its own "Write it" on the map). */
export function againOf(
  d: { intent?: CardView; understanding?: CardView } | undefined,
  write: { run: () => unknown },
  basic: boolean,
): { label: string; go: () => void; icon: 'run' } | undefined {
  const states = [tileOf(d?.intent).state, tileOf(d?.understanding).state]
  if (states.includes('writing') || !(d?.intent?.brief || d?.understanding?.brief)) return undefined
  if (!states.includes('failed') && !states.includes('stale')) return undefined
  return {
    label: states.includes('failed') ? 'Try again' : basic ? 'Write both again' : `Write both again · ${COST}`,
    go: () => void write.run(),
    icon: 'run',
  }
}

// ponytail: asked for once per subject in this tab; a restart of the page may ask again, which the server answers from
// what it has. If opening boards ever costs too much, queue the cards ahead on the server (as explainAhead.ts does).
const asked = new Set<string>()
/** The Board writes its own map: opened with no card written (and none being written or failed), it asks for both, once.
 *  Nobody presses "Write it" to see what a piece of work is. */
export function useWriteAhead(
  subject: string,
  on: boolean,
  d: { intent?: CardView; understanding?: CardView } | undefined,
  write: { run: () => unknown },
) {
  const none =
    !!d &&
    !d.intent?.brief &&
    !d.understanding?.brief &&
    ![tileOf(d.intent).state, tileOf(d.understanding).state].some((x) => x === 'writing' || x === 'failed')
  useEffect(() => {
    if (!on || !none || asked.has(subject)) return
    asked.add(subject)
    void write.run()
  }, [on, none, subject]) // eslint-disable-line react-hooks/exhaustive-deps
}
