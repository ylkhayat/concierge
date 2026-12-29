// The rail's foot, over You: one place, empty while all is well. It says that the page lost Concierge (Offline), that it is
// older than it (Reload), or that an update is under way. What is wrong with Concierge itself is in the Inbox, under
// Setup; a version to take and a machine that is down are a dot on You, with the word beside it and a row of its menu.
import { AlertTriangle, Check, RefreshCw, WifiOff } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useAct } from '../../act.ts'
import { takeNewer } from '../../fresh.ts'
import { Spinner } from '../../design/Spinner.tsx'
import { api } from '../../lib.ts'
import { useLoad } from '../../components/Load.tsx'
import { Button } from '../../design/Button.tsx'
import { useConnected } from '../../live.ts'
import { refresh, useApi } from '../../query.ts'
import { sha, VERSION } from '../../version.ts'
import { NavParts } from './Rail.tsx'
import { meWord, troubleOf, type Trouble } from './statusState.ts'

type UpdateView = {
  version?: string
  deployed?: string
  latest?: { sha: string }
  status?: { busy?: boolean; text?: string }
}
const behindOf = (u?: UpdateView) => {
  const runs = u?.version ? sha(u.version) : u?.deployed
  return !!u?.latest && !!runs && !u.latest.sha.startsWith(runs) && !runs.startsWith(u.latest.sha)
}
/**
 * Update, from the rail: one press looks for a newer version and takes it at once (no Settings page in between), says
 * so while it builds and restarts, and the page reloads onto it when it is in. `current`: just looked, nothing newer.
 */
export function useUpdate() {
  const u = useApi<UpdateView>('/update', { staleTime: 60_000 }).data
  const [current, setCurrent] = useState(false)
  const act = useAct(async () => {
    const r = (await api('/update?check=1')) as UpdateView
    if (r.status?.busy) return
    if (behindOf(r)) await api('/update', {})
    else {
      setCurrent(true)
      setTimeout(() => setCurrent(false), 4000)
    }
    refresh('/update')
  })
  const busy = act.pending || !!u?.status?.busy
  const [watched, setWatched] = useState(false)
  useEffect(() => {
    if (!busy) return
    setWatched(true)
    // only while an update is under way: its steps are not on the live channel, so it is read again after each answer
    const t = setTimeout(() => refresh('/update'), 3000)
    return () => clearTimeout(t)
  }, [busy, u])
  const stale = !!u?.version && u.version !== VERSION
  useEffect(() => {
    if (watched && stale && !busy) takeNewer()
  }, [watched, stale, busy])
  const connected = useConnected()
  const down = (useLoad()?.machines ?? []).filter((m) => !m.up).map((m) => m.name)
  return {
    trouble: troubleOf({ connected, stale }),
    /** the machines that do not answer */
    down,
    busy,
    current,
    behind: behindOf(u),
    says: u?.status?.text,
    error: act.error,
    run: () => void act.run(),
  }
}

/** What the dot on you says; none: no dot. */
export const meWordOf = (up: ReturnType<typeof useUpdate>) =>
  meWord({ down: up.down.length, behind: up.behind && !up.busy })

/** Pressing it: a reload; nothing helps offline but waiting. */
export const fixOf = (t: Trouble) => (t.id === 'reload' ? takeNewer : undefined)

export function StatusSlot({
  up,
  side,
}: {
  up: ReturnType<typeof useUpdate>
  /** the labelled sidebar: the word is drawn beside the icon */
  side: boolean
}) {
  const t = up.trouble
  const tipSide = side ? 'top' : 'right'
  if (up.busy || up.error || (up.current && !t))
    return (
      <div className="status-slot">
        <Button
          variant="ghost"
          label={up.busy ? `Updating: ${up.says ?? 'under way'}` : (up.error ?? 'This is the latest version')}
          tip={up.error ?? (up.busy ? (up.says ?? 'Updating Concierge') : 'This is the latest version')}
          tipSide={tipSide}
          onClick={up.error ? up.run : undefined}
          className="nav-item"
        >
          <NavParts label={up.busy ? 'Updating' : up.error ? 'Update failed' : 'Up to date'}>
            {up.busy ? (
              <Spinner className="size-4" />
            ) : up.error ? (
              <AlertTriangle aria-hidden className="text-fail-text" />
            ) : (
              <Check aria-hidden className="text-ok-text" />
            )}
          </NavParts>
        </Button>
      </div>
    )
  if (!t) return <div aria-hidden className="status-slot" />
  const Icon = t.id === 'offline' ? WifiOff : RefreshCw
  return (
    <div className="status-slot">
      <Button
        variant="ghost"
        label={`${t.word}: ${t.says}`}
        tip={t.says}
        tipSide={tipSide}
        onClick={fixOf(t)}
        className="nav-item"
      >
        {/* the icon wears the tone; the word stays ink */}
        <NavParts label={t.word}>
          <Icon aria-hidden className={t.tone === 'fail' ? 'text-fail-text' : 'text-accent-text'} />
        </NavParts>
      </Button>
    </div>
  )
}
