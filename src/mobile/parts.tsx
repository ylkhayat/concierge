// What the phone's pages share: the rules its lists sort by, the counts on its tabs, what a row offers when swiped, and
// the pieces of a detail page (what the agent is doing, what it left running, what it said), the menu sheet and the
// tour sheet.
import { Bot, Megaphone, Monitor, Play, RefreshCw, Square, Sparkles, GitPullRequest, Zap } from 'lucide-react'
import { GithubMark, LinearMark } from '../design/Brand.tsx'
import { useEffect, useState } from 'react'
import type { Overlay } from '../../server/explain.ts'
import { useAct } from '../act.ts'
import { Why } from '../design/Btn.tsx'
import { Spinner } from '../design/Spinner.tsx'
import { Empty } from '../design/Empty.tsx'
import { Swap } from '../design/Swap.tsx'
import { ago, api, enc, type Activity, type PrView, type TicketView, useDeck } from '../lib.ts'
import { groupOf } from '../components/ExecList.tsx'
import { waiting } from '../components/PrList.tsx'
import type { Rules } from '../desk.ts'
import { Md } from '../components/Md.tsx'
import { plain } from '../components/ActivityFeed.tsx'
import { List as BackgroundList, useBackground } from '../components/Background.tsx'
import { Tour } from '../components/Tour.tsx'
import { startRun } from '../planHold.ts'
import { Cell, Group, Segmented, Tap, type RowAct } from './kit.tsx'
import { Sheet } from './Sheet.tsx'
import type { Detent } from './gesture.ts'
import { back, type At } from './nav.ts'

export type Toast = (m: string, tone?: 'ok' | 'error') => void
export type Open = At

export const kept = <T,>(k: string, d: T): T => {
  try {
    const v = localStorage.getItem(k)
    return v ? (JSON.parse(v) as T) : d
  } catch {
    return d
  }
}
export const keep = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v))
  } catch {
    /* private window */
  }
}
export const RULES: Rules = { waiting, ticketGroup: (t) => groupOf(t).id }
export const busyPr = (p: PrView) => p.status === 'preparing' || p.status === 'queued' || p.status === 'posting'
export const repoOf = (p: { repo: string }) => p.repo.split('/')[1] ?? p.repo

// --- what a row offers when swiped left: the same writes its page offers ----------------------------------------------

/** A PR row's actions: Stop while an agent works on it; otherwise Merge on GitHub when merging is its next step, Explain when it
 *  has no explanation, and GitHub. */
export function usePrActs(pr: PrView, toast: Toast): RowAct[] {
  const stopping = useAct(() => api(`/prs/${enc(pr.id)}/cancel`, {}))
  const explaining = useAct(() => api(`/prs/${enc(pr.id)}/explain`, {}))
  if (pr.closed) return [{ key: 'gh', label: 'GitHub', icon: GithubMark, tone: 'plain', href: pr.url }]
  if (busyPr(pr))
    return [{ key: 'stop', label: 'Stop', icon: Square, tone: 'stop', run: () => void stopping.elsewhere(toast)() }]
  const acts: RowAct[] = []
  if (pr.flow.next === 'merge')
    acts.push({ key: 'merge', label: 'Merge on GitHub', icon: GitPullRequest, tone: 'ok', href: pr.url })
  if (!pr.explain || pr.explain.state === 'failed')
    acts.push({
      key: 'explain',
      label: 'Explain',
      icon: Sparkles,
      tone: 'go',
      run: () => void explaining.elsewhere(toast, 'Explaining this PR')(),
    })
  if (pr.flow.next !== 'merge') acts.push({ key: 'gh', label: 'GitHub', icon: GithubMark, tone: 'plain', href: pr.url })
  return acts
}

/** A ticket row's actions: Stop while its agent works, Run when it can start one, and Linear. */
export function useTicketActs(t: TicketView, toast: Toast): RowAct[] {
  const stopping = useAct(() => api(`/exec/${t.run!.id}/cancel`, {}))
  const starting = useAct(() => startRun({ ids: [t.id] }))
  const acts: RowAct[] = []
  if (t.busy && t.run)
    acts.push({ key: 'stop', label: 'Stop', icon: Square, tone: 'stop', run: () => void stopping.elsewhere(toast)() })
  else if (t.repo && !(groupOf(t).id === 'needs-you' && t.lastComment) && t.bucket !== 'closed')
    acts.push({
      key: 'run',
      label: t.run ? 'Again' : 'Run',
      icon: Play,
      tone: 'go',
      run: () => void starting.elsewhere(toast, `Running ${t.id}`)(),
    })
  acts.push({ key: 'linear', label: 'Linear', icon: LinearMark, tone: 'plain', href: t.url })
  return acts
}

// --- a detail page's pieces --------------------------------------------------------------------------------------------

/** What the agent left running in the background, when there is any. */
export function Bg({ base, count, live, toast }: { base: string; count: number; live: boolean; toast: Toast }) {
  const v = useBackground(base, count, live)
  if (!v || (!v.tasks.length && !v.procs.length)) return null
  return (
    <section>
      <h3 className="ios-group-h ios-foot">Running in the background</h3>
      <div className="ios-card">
        <BackgroundList v={v} base={base} toast={toast} />
      </div>
    </section>
  )
}

/** What an agent is doing right now: its last few steps, the newest at the bottom. */
export function Live({ feed }: { feed: Activity[] }) {
  const since = feed.findLastIndex((a) => a.kind === 'section')
  const steps = feed
    .slice(since + 1)
    .filter((a) => a.kind === 'tool' || a.kind === 'text')
    .slice(-4)
  return (
    <div className="ios-tinted" data-tone="run">
      <ol className="space-y-1.5">
        {steps.length ? (
          steps.map((a, i) => (
            <li key={i} className={`ios-clamp2 ios-sub ${i === steps.length - 1 ? '' : 'ios-dim'}`}>
              {a.kind === 'tool' && <span className="mr-1.5 font-mono text-run-text ios-foot">{a.tool}</span>}
              {a.kind === 'tool' ? a.text : plain(a.text)}
            </li>
          ))
        ) : (
          <li className="ios-sub ios-dim">Starting…</li>
        )}
      </ol>
    </div>
  )
}

/** The agent's last message, folded to a few lines; a tap shows it all. */
export function Said({ text, at, now }: { text: string; at?: string; now: number }) {
  const [open, setOpen] = useState(false)
  return (
    <section>
      <h3 className="ios-group-h ios-foot">
        <Bot className="size-3.5" aria-hidden />
        <span>What the agent said</span>
        <span className="ml-auto">{ago(at, now)}</span>
      </h3>
      <div className="ios-card">
        <div
          className={
            open ? '' : 'max-h-28 overflow-hidden [mask-image:linear-gradient(to_bottom,black_60%,transparent)]'
          }
        >
          <Md text={text} className="!text-reading [&_p]:!my-1" />
        </div>
        <Tap onClick={() => setOpen(!open)} className="mt-1 ios-sub ios-tint font-semibold">
          <Swap on={open} alt="Show less">
            Show all
          </Swap>
        </Tap>
      </div>
    </section>
  )
}

/** The chat bar of an open item, over the tab bar: a tap opens its composer in a sheet. */
export function ChatBar({ placeholder, onOpen }: { placeholder: string; onOpen: () => void }) {
  return (
    <div className="ios-chatbar">
      <Tap className="ios-chatpill ios-body" onClick={onOpen}>
        <Bot aria-hidden />
        <span className="ios-one">{placeholder}</span>
      </Tap>
    </div>
  )
}

// --- the menu: Standup, sync, auto-review, appearance, the desktop view, what today cost ---------------------------------------

export function MenuSheet({
  open,
  health,
  theme,
  setTheme,
  onStandup,
}: {
  open: boolean
  health: ReturnType<typeof useDeck>['health']
  theme: 'system' | 'light' | 'dark'
  setTheme: (t: 'system' | 'light' | 'dark') => void
  onStandup: () => void
}) {
  // both are writes: pending on their row, once, and a failure said under it
  const refresh = useAct(() => api('/poll', {}))
  // the server's answer is shown at once; the live health then says the same
  const [autoSaid, setAutoSaid] = useState<boolean>()
  useEffect(() => setAutoSaid(undefined), [health?.autoStart])
  const autoOn = autoSaid ?? health?.autoStart
  const auto = useAct((): Promise<{ autoStart: boolean }> => api('/auto-start', { on: !autoOn }), {
    apply: (h) => setAutoSaid(h.autoStart),
  })
  // half of a small phone would cut its last choice
  const detents: Detent[] = innerHeight < 720 ? ['full'] : ['half', 'full']
  return (
    <Sheet open={open} heading="Concierge" detents={detents}>
      <div className="-mt-4">
        <Group
          footer={
            health
              ? `AI spend today $${health.spentToday.toFixed(2)}${health.settings.dailyBudgetUsd ? ` of $${health.settings.dailyBudgetUsd}` : ''}`
              : undefined
          }
        >
          <Cell icon={Megaphone} text="Standup" onClick={onStandup} />
          <li className="ios-cell">
            <Tap act={refresh} busy={false} done={false} className="ios-face">
              <span className="ios-lead ios-lead-icon">
                {refresh.pending ? <Spinner /> : <RefreshCw aria-hidden />}
              </span>
              <span className="ios-main">
                <span className="ios-text ios-body">Refresh</span>
                <span className="ios-trail ios-sub">
                  {health?.lastPollAt ? `synced ${ago(health.lastPollAt, Date.now())}` : ''}
                </span>
              </span>
            </Tap>
            <Why className="px-4 pb-2">{refresh.error}</Why>
          </li>
          <li className="ios-cell">
            <Tap
              act={auto}
              busy={false}
              done={false}
              disabled={!health}
              role="switch"
              aria-checked={!!autoOn}
              className="ios-face"
            >
              <span className="ios-lead ios-lead-icon">
                <Zap aria-hidden />
              </span>
              <span className="ios-main">
                <span className="ios-text ios-body">Auto-review</span>
                <span className="ios-switch" data-on={autoOn ? '' : undefined} aria-hidden />
              </span>
            </Tap>
            <Why className="px-4 pb-2">{auto.error}</Why>
          </li>
          <Cell icon={Monitor} text="The full desktop view" href="/?desktop=1" chevron />
        </Group>
        <section className="ios-group">
          <h3 className="ios-group-h ios-foot">Appearance</h3>
          <Segmented
            value={theme}
            onChange={setTheme}
            options={[
              { id: 'system', label: 'Automatic' },
              { id: 'light', label: 'Light' },
              { id: 'dark', label: 'Dark' },
            ]}
          />
        </section>
      </div>
    </Sheet>
  )
}

/** The guided tour of a PR's explanation, in a sheet of its own at full height: swipe or tap through its steps. */
export function TourSheet({ pr, prs, toast }: { pr?: PrView; prs: PrView[]; toast: Toast }) {
  return (
    <Sheet
      open={!!pr}
      detents={['full']}
      label={pr?.title}
      heading={
        pr && (
          <span className="block ios-one">
            <span className="ios-dim">#{pr.number}</span> {pr.title}
          </span>
        )
      }
    >
      {pr && <TourBody pr={pr} prs={prs} toast={toast} onFinish={{ label: 'Done', go: back }} />}
    </Sheet>
  )
}

/** A PR's tour, read from its explanation (a sheet's, or the Read page's). */
export function TourBody({
  pr,
  prs,
  toast,
  onFinish,
}: {
  pr: PrView
  prs: PrView[]
  toast: Toast
  onFinish: { label: string; go: () => void }
}) {
  const [o, setO] = useState<Overlay | null>()
  const explaining = useAct(() => api(`/prs/${enc(pr.id)}/explain`, {}))
  useEffect(() => {
    api(`/prs/${enc(pr.id)}/explain`).then(
      (d: { overlay?: Overlay }) => setO(d.overlay ?? null),
      () => setO(null),
    )
  }, [pr.id, pr.explain?.endedAt])
  return (
    <div data-noswipe className="h-full min-h-0">
      {o === undefined ? (
        <div className="flex h-40 items-center justify-center">
          <Spinner size="lg" className="text-fg-3" />
        </div>
      ) : o === null ? (
        <Empty className="py-16" title="This explanation couldn't be loaded" />
      ) : (
        <Tour
          pr={pr}
          o={o}
          onExplain={() => void explaining.elsewhere(toast, 'Explaining the latest push')()}
          busy={pr.explain?.state === 'running'}
          prs={prs}
          toast={toast}
          onFinish={onFinish}
        />
      )}
    </div>
  )
}
