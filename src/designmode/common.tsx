// What the Design parts share: the shapes the server answers, a few words about a capture's standing, the narrow-window hook.
import { useEffect, useState } from 'react'
import { SkeletonBox } from '../design/Skeleton.tsx'
import { designNow } from '../lib.ts'
import type { Kind, VisualSet, VisualsMode, UiCheck } from '../../server/visuals.ts'
import type { VisualsTask } from '../../server/store.ts'

export type Toast = import('../toast.ts').Say
export type Override = 'on' | 'off' | undefined
export type VisualsPr = {
  id: string
  repo: string
  number: number
  title: string
  url: string
  author: string
  mine: boolean
  draft: boolean
  headSha: string
  mode: VisualsMode
  override: Override
  ui?: UiCheck
  wanted: boolean
  task?: VisualsTask
  tickets: string[]
}
export type ListPr = VisualsPr & {
  latest?: { sha: string; at: string; summary?: string; count: number; thumb?: string }
}
export type RepoRow = {
  repo: string
  mode: VisualsMode
  task?: VisualsTask & { prUrl?: string }
  baseline?: { sha: string; at: string; count: number; thumb?: string; screens?: number; domains?: number }
  fromApp: boolean
}
export type List = {
  joined: boolean
  repos: RepoRow[]
  prs: ListPr[]
  tickets: { id: string; title: string; labels: string[]; url: string; prs: string[] }[]
}
export type Full = VisualsPr & { sets: VisualSet[] }

/** A screenshot's address (served per PR, commit and file name). */
export const baselineKey = (repo: string) => `repo:${repo}`
export const shotUrl = (pr: string, sha: string, f: string) =>
  `/api/visuals/image?pr=${encodeURIComponent(pr)}&sha=${sha}&f=${encodeURIComponent(f)}`
export const busy = (t?: VisualsTask) => t?.state === 'queued' || t?.state === 'running'
export const modeWord: Record<VisualsMode, string> = {
  off: 'off',
  auto: 'when it changes what people see',
  always: 'always',
}

/** Where a PR's visuals stand, in a few words: being captured, captured for this commit, or why not. */
export function standing(p: VisualsPr, latestSha?: string): { text: string; tone: 'run' | 'ok' | 'wait' | 'idle' } {
  const t = p.task
  if (t?.state === 'running') return { text: t.machine ? `Capturing on ${t.machine}…` : 'Capturing…', tone: 'run' }
  if (t?.state === 'queued') return { text: 'Waiting for a machine with its checkout', tone: 'run' }
  if (latestSha === p.headSha) return { text: 'Captured for its latest commit', tone: 'ok' }
  if (t?.state === 'failed' && t.headSha === p.headSha)
    return { text: `Didn't capture: ${t.error ?? 'it failed'}`, tone: 'wait' }
  if (t?.state === 'done' && t.headSha === p.headSha && t.machine)
    return { text: `Captured on ${t.machine}: its screenshots are on their way here`, tone: 'run' }
  if (!p.wanted)
    return {
      text:
        p.override === 'off'
          ? 'Turned off for this PR'
          : p.mode === 'off'
            ? 'Visuals are off for its repository'
            : 'It doesn’t change what people see',
      tone: 'idle',
    }
  if (!p.mine) return { text: 'Someone else’s PR: capture it yourself (it runs their code)', tone: 'idle' }
  return { text: latestSha ? 'A new commit: captured again shortly' : 'Captured shortly', tone: 'wait' }
}
export const TONE = { run: 'text-run-text', ok: 'text-ok-text', wait: 'text-wait-text', idle: 'text-fg-3' }

/** Narrower than the room a side column needs (1024px; the new design, with its rail and its list column, 1600px): the conversation is a sheet, not a column. */
export function useNarrow() {
  const q = designNow() === 'next' ? '(max-width: 1599px)' : '(max-width: 1023px)'
  const [n, setN] = useState(() => matchMedia(q).matches)
  useEffect(() => {
    const m = matchMedia(q)
    const f = () => setN(m.matches)
    m.addEventListener('change', f)
    return () => m.removeEventListener('change', f)
  }, [])
  return n
}

export const KIND_LABEL: Record<Kind, string> = { component: 'Component', layout: 'Layout', screen: 'Screen' }
export const KindChip = ({ kind }: { kind: Kind }) => (
  <span className="rounded-full bg-fill px-1.5 py-px text-micro font-medium text-fg-2">{KIND_LABEL[kind]}</span>
)
export const away = (d: number) => (d <= 1 ? 'uses it directly' : `${d} imports away`)

/** A page being read: the shape of what lands (its header card, then the block under it), at their heights, so it lands on it. */
export const PageLoading = ({ fill }: { fill?: boolean }) => (
  <div aria-busy="true" aria-label="Loading" className="space-y-3 p-4">
    <SkeletonBox className="h-22 rounded-card" />
    <SkeletonBox
      className={fill ? 'h-[calc(100dvh/var(--z,1)-11rem)] min-h-96 rounded-chip' : 'h-72 rounded-card'}
      delay={90}
    />
  </div>
)
/** The list's rows being read: each at the height a row of it has (a PR's three lines, a project's two). */
export const NavLoading = ({ rows, tall = true }: { rows: number; tall?: boolean }) => (
  <div aria-busy="true" aria-label="Loading the list" className="space-y-1 px-1">
    {Array.from({ length: rows }, (_, i) => (
      <SkeletonBox key={i} className={`rounded-ctl ${tall ? 'h-15.5' : 'h-13'}`} delay={i * 90} />
    ))}
  </div>
)
/** The body of a view being read, under a header that is already there. */
export const BodyLoading = () => <SkeletonBox className="h-72 rounded-card" />
