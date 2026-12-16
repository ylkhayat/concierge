// Explain, the right-most slide of Activity · Board · Explain. Opening it is the request: with no explanation for this push, none
// running and none failed, it starts one (the same POST the old Start button made, once: switching away and back does not ask
// again), and the slide shows the map building (ExplainMap: every box in place as a skeleton, its words arriving in it). An
// explanation for an older push is shown at once with a quiet "Update": a paid run is never started over one that exists.
// "All views" opens the whole Explain (the tour, business, technical and norms views) in place of the map, and back.
import { BookOpen, LayoutDashboard, RefreshCw, TriangleAlert } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Overlay, Skeleton } from '../../../server/explain.ts'
import { Button } from '../../design/Button.tsx'
import { Tip } from '../../design/Tip.tsx'
import { useAct } from '../../act.ts'
import { useBasic } from '../../level.ts'
import { api, enc, type PrView } from '../../lib.ts'
import { explainPath, keepSame, useApi } from '../../query.ts'
import Explain, { readableStep, type Data } from '../../components/Explain.tsx'
import { Turns } from '../../components/PrDetail.tsx'
import { ExplainMap, type Pick } from './ExplainMap.tsx'
import { askedKey, clearAsked, doneOf, markAsked, partsOf, shouldStart, wasAsked } from './explainMap.ts'
import './explainmap.css'

type Props = {
  pr: PrView
  toast: (m: string, tone?: 'ok' | 'error') => void
  prs: PrView[]
  onSelect?: (id: string) => void
  active: boolean
  developer: boolean
  viewKey: number
  onTurns?: () => void
}

export default function ExplainSlide({ pr, toast, prs, onSelect, active, developer, viewKey, onTurns }: Props) {
  const key = askedKey(pr)
  const task = pr.explain
  const busy = task?.state === 'running' || task?.state === 'queued'
  const start = useAct((o: { fresh?: boolean }) => api(`/prs/${enc(pr.id)}/explain`, o))
  const [, tick] = useState(0)
  const askedHere = wasAsked(key)
  const q = useApi<Data>(explainPath(pr), { placeholderData: keepSame(`/prs/${enc(pr.id)}/explain`) })
  const o: Overlay | undefined = q.data?.overlay,
    skeleton: Skeleton | undefined = q.data?.skeleton
  const loaded = q.data !== undefined || q.isError
  const parts = partsOf(o),
    complete = parts.users && parts.code && parts.turns
  const basic = useBasic()
  const [full, setFull] = useState(false)
  const [pick, setPick] = useState<Pick>()
  // a view the discussion points to opens the whole Explain on it
  const seen = useRef(viewKey)
  useEffect(() => {
    if (viewKey !== seen.current) {
      seen.current = viewKey
      setFull(true)
    }
  }, [viewKey])
  // the request: opened, read, none to show or wait for
  useEffect(() => {
    if (!shouldStart({ active, loaded, overlay: !!o, state: task?.state, repo: !!pr.repoPath, asked: wasAsked(key) }))
      return
    markAsked(key)
    tick((n) => n + 1)
    void start.run({})
  }, [active, loaded, !!o, task?.state, key]) // eslint-disable-line react-hooks/exhaustive-deps
  // once it is there (or has failed) it is no longer "asked for": the next push may ask again
  useEffect(() => {
    if (complete) clearAsked(key)
  }, [complete, key]) // eslint-disable-line react-hooks/exhaustive-deps

  // (asked for and not all in yet; not the act's own `pending`: a development double-mount stops it before it settles)
  const building = busy || (askedHere && !complete && !start.error && task?.state !== 'failed')
  const failed = start.error || (task?.state === 'failed' ? task.error || 'It could not be explained' : undefined)
  const stale = !!o && (q.data?.stale || (!!pr.headSha && o.headSha !== pr.headSha)) && !building
  const again = (fresh = false) => {
    markAsked(key)
    tick((n) => n + 1)
    start.reset()
    void start.run({ fresh })
  }
  const status = building
    ? `${task?.step ? readableStep(task.step) : 'Reading the code'}…`
    : failed
      ? 'Not explained'
      : stale
        ? 'Out of date for the latest push'
        : o
          ? 'Explained'
          : !pr.repoPath
            ? `${pr.repo} isn’t on this machine`
            : 'Opening…'
  const left = o?.tour?.outOfScope?.length ?? 0

  return (
    <div className="xs" aria-label="Explain">
      <div className="xs-head">
        <BookOpen aria-hidden className="size-3.5 shrink-0 text-fg-3" />
        {failed && <TriangleAlert aria-hidden className="size-3.5 shrink-0 text-wait-text" />}
        <span className="xs-status" data-running={building ? '' : undefined} role="status">
          {status}
        </span>
        {o && !building && !failed && (
          <span className="xs-facts">
            {o.iteration > 1 ? (
              <Button
                variant="ghost"
                size="sm"
                className="xs-chip"
                aria-pressed={pick?.k === 'pushes'}
                onClick={() => setPick(pick?.k === 'pushes' ? undefined : { k: 'pushes' })}
              >
                v{o.iteration}
              </Button>
            ) : (
              <span>v{o.iteration}</span>
            )}
            <span>{o.asked} files read</span>
            {left > 0 ? (
              <Button
                variant="ghost"
                size="sm"
                className="xs-chip"
                aria-pressed={pick?.k === 'left'}
                onClick={() => setPick(pick?.k === 'left' ? undefined : { k: 'left' })}
              >
                {left} left out
              </Button>
            ) : (
              <span>nothing left out</span>
            )}
          </span>
        )}
        {building && (
          <span className="xs-prog" aria-hidden>
            {[parts.users, parts.code, parts.turns].map((p, i) => (
              <i key={i} data-on={p ? '' : undefined} />
            ))}
            <span className="sr-only">{doneOf(parts)} of 3 parts in</span>
          </span>
        )}
        {failed && !building && (
          <Tip focusable side="bottom" align="start" text={String(failed)} className="xs-why-tip">
            <span className="xs-why">{String(failed)}</span>
          </Tip>
        )}
        <span className="xs-sp" />
        {failed && !building && (
          <Button variant="ghost" size="sm" icon={RefreshCw} onClick={() => again()}>
            Try again
          </Button>
        )}
        {stale && (
          <Button variant="ghost" size="sm" icon={RefreshCw} onClick={() => again()}>
            Update
          </Button>
        )}
        {o && !basic && (
          <Button
            variant="ghost"
            size="sm"
            icon={LayoutDashboard}
            aria-pressed={full}
            label={full ? 'Back to the map' : 'All views'}
            tipSide="bottom"
            onClick={() => setFull((f) => !f)}
          />
        )}
      </div>
      {full && o && !basic ? (
        <div className="xs-full">
          <Explain
            key={`${viewKey}:${developer}`}
            pr={pr}
            toast={toast}
            prs={prs}
            onSelect={onSelect}
            lean
            lenses={developer ? undefined : ['tour', 'business']}
            onTurns={developer ? onTurns : undefined}
          />
        </div>
      ) : (
        <ExplainMap
          o={o}
          skeleton={skeleton}
          building={building}
          pick={pick}
          setPick={setPick}
          active={active}
          turns={o ? () => <Turns pr={pr} /> : undefined}
        />
      )}
    </div>
  )
}
