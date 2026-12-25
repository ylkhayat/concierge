// What a written thing rests on, for any page (server: deps.ts restsOn). A page that shows something written from other
// things wraps it in <RestsScope> with what its response carries (`rests`, `stale`) and how to write it again. Inside,
// any part reads that with useRests(): `outdated` is the class for the box that holds the content, <Outdated /> the
// small mark with what moved and the way to update, <RestsOn /> the whole list, each a way to where it is changed.
import { createContext, useContext, type ReactNode } from 'react'
import { ActBtn, Button } from '../../design/Button.tsx'
import { Chip } from '../../design/Chip.tsx'
import { Pop } from './Pop.tsx'

export type Rest = {
  id: string
  kind: string
  label: string
  value?: string
  state: 'same' | 'changed' | 'new'
  where?: { settings?: string; plan?: string; properties?: true; url?: string; reread?: true }
}
type Scope = {
  rests: Rest[]
  stale: boolean
  /** what is written, in a word: "agreement", "map" */
  what: string
  busy?: boolean
  /** write it again from what is there now */
  update?: () => Promise<unknown>
  /** nothing needs to change: stop marking these */
  keep?: () => Promise<unknown>
  /** where a dependency is changed, when it is the page's own to open (a plan, its properties, a re-read) */
  go?: (r: Rest) => void
}
const Ctx = createContext<Scope | undefined>(undefined)
export function RestsScope({ children, ...value }: Scope & { children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
/** The scope a part is in, with the class for a box whose content is out of date ('' when it is not). */
export function useRests() {
  const s = useContext(Ctx)
  return { ...s, rests: s?.rests ?? [], stale: !!s?.stale, outdated: s?.stale ? 'outdated' : '' }
}
const TIP = {
  settings: 'Opens its setting',
  plan: 'Opens that plan',
  properties: 'Opens the properties',
  url: 'Opens it in the tracker',
  reread: 'Reads it again',
} as const
const tipOf = (r: Rest) => TIP[(Object.keys(r.where ?? {})[0] ?? '') as keyof typeof TIP]
const wordsOf = (r: Rest) =>
  `${r.label}${r.value ? `: ${r.value}` : ''}${r.state === 'same' ? '' : r.state === 'new' ? ' · new' : ' · changed'}`
/** Go where a dependency is changed: a setting and a link are the same everywhere; the rest is the page's. */
function goTo(r: Rest, go?: (r: Rest) => void, from?: string) {
  const w = r.where
  if (w?.settings) dispatchEvent(new CustomEvent('concierge:settings', { detail: { page: w.settings, from } }))
  else if (w?.url) open(w.url, '_blank', 'noreferrer')
  else go?.(r)
}
/** One thing the content rests on, as a chip that leads to where it is changed (the scope knows how). */
export function RestChip({ r }: { r: Rest }) {
  const s = useContext(Ctx)
  return <One r={r} go={s?.go} what={s?.what} />
}
function One({ r, go, what }: { r: Rest; go?: (r: Rest) => void; what?: string }) {
  return (
    <Chip
      dot={r.state === 'changed' ? 'wait' : r.state === 'new' ? 'run' : undefined}
      disabled={!r.where}
      tip={tipOf(r)}
      onClick={() => goTo(r, go, what && `the ${what}`)}
    >
      {wordsOf(r)}
    </Chip>
  )
}
function Actions({ s }: { s: Scope }) {
  return (
    <>
      {s.keep && (
        <ActBtn variant="ghost" size="sm" tip="Nothing here needs to change: stop marking these" run={s.keep}>
          It still holds
        </ActBtn>
      )}
      {s.update && (
        <ActBtn variant="primary" size="sm" disabled={s.busy} run={s.update}>
          Update the {s.what}
        </ActBtn>
      )}
    </>
  )
}

/**
 * The small mark for content that is out of date: nothing when it is not. It opens what moved, each a way to where it
 * is changed, and the way to write the content again.
 */
export function Outdated() {
  const s = useContext(Ctx)
  if (!s?.stale) return null
  const moved = s.rests.filter((r) => r.state !== 'same')
  return (
    <Pop
      name={`Why the ${s.what} is out of date`}
      place={{ side: 'bottom', align: 'start' }}
      label={
        <span className="inline-flex items-center gap-1.5 text-meta font-medium text-outdated-text">
          <span aria-hidden className="size-1.5 rounded-full bg-outdated" />
          Out of date
        </span>
      }
    >
      <div className="flex flex-col gap-2 px-3 py-2">
        <p className="text-meta text-fg-3">Changed since this was written:</p>
        <div className="flex flex-wrap gap-1.5">
          {moved.map((r) => (
            <One key={r.id} r={r} go={s.go} what={s.what} />
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Actions s={s} />
        </div>
      </div>
    </Pop>
  )
}

/** Everything the content rests on, each a way to where it is changed; what moved is said above them, with the way on. */
export function RestsOn({
  bare,
}: {
  /** the chips alone: what moved is said elsewhere on the page (<Outdated />) */ bare?: boolean
}) {
  const s = useContext(Ctx)
  if (!s?.rests.length) return null
  const moved = s.rests.filter((r) => r.state !== 'same')
  return (
    <>
      {!bare && !!moved.length && (
        <p className="mb-2 flex flex-wrap items-center gap-2 rounded-ctl bg-outdated/8 px-2.5 py-1.5 text-meta text-fg-2 ring-1 ring-outdated/30">
          <span className="min-w-0 flex-1">
            Changed since this was written: {moved.map((r) => r.label).join(', ')}. The {s.what} may no longer hold.
          </span>
          <Actions s={s} />
        </p>
      )}
      <div className={`flex items-center gap-1.5 ${bare ? '' : 'flex-wrap'}`}>
        {s.rests.map((r) => (
          <One key={r.id} r={r} go={s.go} what={s.what} />
        ))}
      </div>
    </>
  )
}
/** The same as ONE control, for a page's head: how many things the content rests on (a dot when one moved); opened, each
 *  is there with its way to where it is changed. It takes one place whatever their number: nothing scrolls sideways. */
export function RestsPop() {
  const s = useContext(Ctx)
  if (!s?.rests.length) return null
  const moved = s.rests.filter((r) => r.state !== 'same').length
  return (
    <Pop
      name={`What the ${s.what} rests on`}
      place={{ side: 'bottom', align: 'end' }}
      label={
        <span className="inline-flex items-center gap-1.5 text-meta text-fg-3">
          {moved > 0 && <span aria-hidden className="size-1.5 rounded-full bg-outdated" />}
          Rests on {s.rests.length}
        </span>
      }
    >
      <div className="flex flex-col gap-2 px-3 py-2">
        <p className="text-meta text-fg-3">
          What the {s.what} was written from. Each opens where it is changed{moved ? `; ${moved} moved since` : ''}.
        </p>
        <div className="flex flex-wrap gap-1.5">
          {s.rests.map((r) => (
            <One key={r.id} r={r} go={s.go} what={s.what} />
          ))}
        </div>
      </div>
    </Pop>
  )
}
/** A plain button form of the same, for a page that has no room for the list. */
export function UpdateBtn() {
  const s = useContext(Ctx)
  return s?.stale && s.update ? (
    <Button variant="outline" size="sm" disabled={s.busy} onClick={() => void s.update!()}>
      Update the {s.what}
    </Button>
  ) : null
}
