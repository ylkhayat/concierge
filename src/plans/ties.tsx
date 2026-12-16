// The other plans this one is tied to (server/planTies.ts): it feeds one, depends on one, runs beside one or replaces
// one. Shown with the brief, because it is part of what the plan is for; the planner is told the same at every turn.
// A tie said by the other plan shows here too, in this plan's words, and is changed on the plan that said it.
import { ArrowRight, GitMerge, Link2, RefreshCw, Replace, X, Split, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import type { Plan } from '../../server/plans.ts'
import type { TieKind } from '../../server/planTies.ts'
import { useAct } from '../act.ts'
import { Button, Why } from '../design/Button.tsx'
import { Menu } from '../design/Menu.tsx'
import { api, designNow } from '../lib.ts'
import { Part, Row } from './panel.tsx'
import { remember, useApi } from '../query.ts'
import type { Summary } from './shared.tsx'

const KIND: Record<TieKind, { label: string; icon: LucideIcon }> = {
  needs: { label: 'Depends on', icon: Link2 },
  feeds: { label: 'Feeds into', icon: ArrowRight },
  parallel: { label: 'In parallel with', icon: Split },
  supersedes: { label: 'Supersedes', icon: Replace },
}
const cap = (s: string) => s[0].toUpperCase() + s.slice(1)

/** Asks the Plans page to open a plan (PlansWorkspace listens): a tied plan is one press away. */
export const OPEN_PLAN = 'concierge:plan'
export const openPlan = (id: string) => dispatchEvent(new CustomEvent(OPEN_PLAN, { detail: id }))

type Standing = NonNullable<NonNullable<Plan['tied']>[number]['standing']>
const TRACKER = { linear: 'Linear', github: 'GitHub' }
/** How far a plan is in its tracker, in the room a narrow card has: "3/8"; a plan with no tickets there says so. */
function Progress({ s, of }: { s?: Standing; of: string }) {
  if (!s) return null
  if (s.state === 'draft') return <span className="shrink-0 text-micro text-fg-4">Draft</span>
  return (
    <span
      aria-label={`${of}: ${s.done} of ${s.total} done`}
      className={`shrink-0 text-micro tabular-nums ${s.state === 'done' ? 'text-ok-text' : 'text-fg-3'}`}
    >
      {s.done}/{s.total}
    </span>
  )
}
/** What the plan can do now, in a line: from the ties and from its tracker (server/planFlow.ts). */
function nowOf(p: Plan): { text: string; tone: string } | undefined {
  const f = p.flow
  if (!f) return undefined
  if (f.replacedBy) return { text: `Superseded by ${f.replacedBy.title}`, tone: 'text-warn-text' }
  if (f.now === 'waiting')
    return {
      text: `Waits for ${f.waits.map((w) => `${w.title} (${w.standing.state === 'draft' ? 'draft' : `${w.standing.done}/${w.standing.total}`})`).join(', ')}`,
      tone: 'text-warn-text',
    }
  if (f.now === 'done') return { text: 'Done', tone: 'text-ok-text' }
  if (f.now === 'ready' && (f.opens.length || (p.tied ?? []).length))
    return { text: 'Nothing to wait for', tone: 'text-ok-text' }
  return undefined
}

export function Ties({ p }: { p: Plan }) {
  const others = (useApi<{ plans: Summary[] }>('/plans').data?.plans ?? []).filter((x) => x.id !== p.id)
  const [kind, setKind] = useState<TieKind>('needs')
  const save = useAct((ties: NonNullable<Plan['ties']>) => api(`/plans/${encodeURIComponent(p.id)}`, { ties }))
  const read = useAct(() => api(`/plans/${encodeURIComponent(p.id)}/tracker`, {}) as Promise<Plan>, {
    apply: (r) => remember(`/plans/${p.id}`, r),
  })
  const now = nowOf(p)
  const mine = p.ties ?? [],
    tied = p.tied ?? []
  const free = others.filter((x) => !mine.some((t) => t.to === x.id))
  if (!others.length && !tied.length) return null
  const untie = (t: (typeof tied)[number]) =>
    (t.own ?? t.mine) && (
      <Button
        variant="ghost"
        size="sm"
        icon={X}
        label={`Untie ${t.title}`}
        disabled={save.pending}
        onClick={() => void save.run(mine.filter((x) => x.to !== t.id))}
      />
    )
  const tieKind = (
    <Menu
      variant="outline"
      size="sm"
      label="How it is tied"
      items={(Object.keys(KIND) as TieKind[]).map((k) => ({
        id: k,
        label: KIND[k].label,
        icon: KIND[k].icon,
        onSelect: () => setKind(k),
      }))}
    >
      {KIND[kind].label}
    </Menu>
  )
  const tieTo = (
    <Menu
      variant="outline"
      size="sm"
      label="The plan to tie it to"
      items={free.map((x) => ({
        id: x.id,
        label: x.title,
        onSelect: () => void save.run([...mine, { to: x.id, kind }]),
      }))}
    >
      Pick a plan
    </Menu>
  )
  // the new design: a part of the panel, one line per tie (what it says and the plan at the start, how far that plan
  // is and Untie at the end), and one line to tie another
  if (designNow() === 'next')
    return (
      <Part
        name="Tied to"
        aside={
          tied.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              icon={RefreshCw}
              label="Read Linear and GitHub now"
              busy={read.pending}
              onClick={() => void read.run()}
            />
          )
        }
      >
        {now && <p className={`mb-1.5 text-small ${now.tone}`}>{now.text}</p>}
        <Why>{read.error}</Why>
        {tied.map((t) => {
          const Icon = t.mine ? KIND[t.kind].icon : GitMerge
          return (
            <Row
              key={`${t.id}:${t.mine}`}
              lead={<Icon aria-hidden className="size-3.5 shrink-0 text-fg-3" />}
              label={
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => openPlan(t.id)}
                  className="-ml-2 max-w-full !justify-start truncate font-normal"
                >
                  <span className="text-fg-3">{cap(t.says)}</span> <span className="text-fg-1">{t.title}</span>
                </Button>
              }
              under={
                t.from && (
                  <span className="block truncate">
                    From {TRACKER[t.from]}: {t.why}
                  </span>
                )
              }
            >
              <Progress s={t.standing} of={t.title} />
              {untie(t)}
            </Row>
          )
        })}
        {free.length > 0 && (
          <Row label={tied.length ? 'Tie another' : 'Tie it to a plan'}>
            {tieKind}
            {tieTo}
          </Row>
        )}
        <Why>{save.error}</Why>
      </Part>
    )
  return (
    <section className="card px-3.5 py-3">
      <div className="mb-1.5 flex min-h-6 items-center gap-2">
        <p className="label shrink-0 text-fg-4">Tied to</p>
        {now && <p className={`min-w-0 flex-1 truncate text-small ${now.tone}`}>{now.text}</p>}
        {tied.length > 0 && (
          <Button
            variant="ghost"
            size="sm"
            icon={RefreshCw}
            label="Read Linear and GitHub now"
            busy={read.pending}
            onClick={() => void read.run()}
            className="ml-auto"
          />
        )}
      </div>
      <Why>{read.error}</Why>
      {tied.length > 0 && (
        <ul className="mb-2 space-y-0.5">
          {tied.map((t) => {
            const Icon = t.mine ? KIND[t.kind].icon : GitMerge
            return (
              <li key={`${t.id}:${t.mine}`} className="text-small">
                <div className="flex min-h-8 items-center gap-2">
                  <Icon aria-hidden className="size-3.5 shrink-0 text-fg-3" />
                  <span className="shrink-0 text-fg-3">{cap(t.says)}</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => openPlan(t.id)}
                    className="min-w-0 flex-1 justify-start"
                  >
                    <span className="truncate">{t.title}</span>
                  </Button>
                  <Progress s={t.standing} of={t.title} />
                  {(t.own ?? t.mine) && (
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={X}
                      label={`Untie ${t.title}`}
                      disabled={save.pending}
                      onClick={() => void save.run(mine.filter((x) => x.to !== t.id))}
                    />
                  )}
                </div>
                {t.from && (
                  <p className="truncate pb-1 pl-5.5 text-micro text-fg-4">
                    From {TRACKER[t.from]}: {t.why}
                  </p>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {free.length > 0 && (
        <div className="flex items-center gap-1.5">
          <Menu
            variant="outline"
            size="sm"
            label="How it is tied"
            items={(Object.keys(KIND) as TieKind[]).map((k) => ({
              id: k,
              label: KIND[k].label,
              icon: KIND[k].icon,
              onSelect: () => setKind(k),
            }))}
          >
            {KIND[kind].label}
          </Menu>
          <Menu
            variant="outline"
            size="sm"
            label="The plan to tie it to"
            items={free.map((x) => ({
              id: x.id,
              label: x.title,
              onSelect: () => void save.run([...mine, { to: x.id, kind }]),
            }))}
          >
            Pick a plan
          </Menu>
          <Why>{save.error}</Why>
        </div>
      )}
    </section>
  )
}
