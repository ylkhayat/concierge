// What the board needs besides the map: the moves worth trying (Plays), whether the plan is ready (Readiness: what it must
// cover, whether the team and time hold it, its risks) and whether its tickets follow the workspace's rules (RulesBar).
import { CheckCircle2, Zap, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { AREAS, coverage, obligations, resources, type Compliance, type Obligation } from '../../server/readiness.ts'
import { applyAll, LATER } from '../../server/planOps.ts'
import type { Op, Plan } from '../../server/plans.ts'
import { Tabs } from '../components/Tabs.tsx'
import type { ColorBy } from '../components/PlanStream.tsx'
import { inSettings } from '../copy.ts'
import { ActBtn, Btn, Button } from '../design/Button.tsx'
import { Menu, type MenuItem } from '../design/Menu.tsx'
import { Tip } from '../design/Tip.tsx'
import { api, designNow } from '../lib.ts'
import { impact } from '../planDiff.ts'
import { playsFor } from '../planPlays.ts'
import { refresh, remember, useApi } from '../query.ts'
import { PlanRow } from './bar.tsx'
import type { Toast } from './shared.tsx'

/**
 * Strategic plays: each proposes moves for the scenario (Apply still decides). Pointing at one says what it would do
 * to the date and the scope before it is tried; the planner's own plays ask it to propose a scenario. Then how the
 * pebbles are coloured: by epic, by who works them, or by MoSCoW.
 */
export function Plays({
  p,
  whatIf,
  people,
  pace,
  busy,
  onTry,
  onAsk,
  colorBy,
  onColorBy,
}: {
  p: Plan
  whatIf: Plan
  people: number
  pace: number
  busy?: boolean
  onTry: (ops: Op[]) => void
  onAsk: (text: string) => void
  colorBy: ColorBy
  onColorBy: (c: ColorBy) => void
}) {
  const plays = playsFor(whatIf, people, pace)
  const preview = (ops: Op[]) => {
    const i = impact(whatIf, applyAll(whatIf, ops), people, pace)
    // one short line: the date, what it cuts, whether it then fits
    return [
      i.days
        ? `${Math.abs(i.days)} day${Math.abs(i.days) === 1 ? '' : 's'} ${i.days < 0 ? 'earlier' : 'later'}`
        : 'same date',
      i.cut.length && `cuts ${i.cut.reduce((a, x) => a + x.points, 0)} pt`,
      i.fitsAfter !== undefined && (i.fitsAfter ? 'fits' : 'still over'),
    ]
      .filter(Boolean)
      .join(' · ')
  }
  const ASK: [string, string, string][] = [
    [
      'mvp',
      'MVP slice',
      'Propose a scenario (one propose op, moves only, apply nothing): the smallest slice that still proves the goal for its users. Rank it first and cut the rest to Later. Say in two sentences what the MVP proves and what waits.',
    ],
    [
      'value',
      'Sequence by value',
      'Propose a scenario (one propose op, moves only, apply nothing): order the work by value to users and risk reduced per point (RICE), so every week delivers something usable. Say in two sentences how you ordered it.',
    ],
  ]
  const chip =
    'inline-flex items-center gap-1.5 rounded-full bg-fill px-2.5 py-1 text-meta font-medium text-fg-2 transition-colors hover:bg-accent-soft hover:text-accent-text disabled:opacity-40'
  // one menu, not five chips: what each move would do to the date is its second line (it was a hover-only tip)
  const items: MenuItem[] = [
    { heading: 'Try it in the draft' },
    ...plays.map((x): MenuItem => ({
      id: x.id,
      label: x.label,
      icon: Zap,
      hint: preview(x.ops),
      onSelect: () => onTry(x.ops),
    })),
    { separator: true },
    { heading: 'Ask the planner' },
    ...ASK.map(([id, label, text]): MenuItem => ({
      id,
      label,
      icon: Sparkles,
      hint: 'It proposes a scenario to try',
      disabled: busy,
      onSelect: () => onAsk(text),
    })),
  ]
  // the new design's Plan panel: a line each, the control at the line's end (bar.tsx PlanRow)
  if (designNow() === 'next')
    return (
      <>
        <PlanRow label="Colour by">
          <Tabs
            size="sm"
            label="Colour the tickets by"
            value={colorBy}
            onChange={onColorBy}
            options={[
              { id: 'epic', label: 'Epic' },
              { id: 'owner', label: 'Owner' },
              { id: 'moscow', label: 'Priority' },
            ]}
          />
        </PlanRow>
        <PlanRow label="Moves" hint="tried in the draft">
          <Menu variant="outline" size="sm" icon={Zap} items={items} align="end">
            Try one
          </Menu>
        </PlanRow>
      </>
    )
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-small">
      <Menu variant="bare" items={items} align="end" className={chip}>
        <Zap className="size-3" />
        Moves
      </Menu>
      <span className="inline-flex items-center gap-1.5">
        <span className="label text-fg-4">Colour</span>
        <Tabs
          size="sm"
          label="Colour the tickets by"
          value={colorBy}
          onChange={onColorBy}
          options={[
            { id: 'epic', label: 'Epic' },
            { id: 'owner', label: 'Owner' },
            { id: 'moscow', label: 'Priority' },
          ]}
        />
      </span>
    </div>
  )
}

/**
 * Readiness: what this plan must cover (Settings → Compliance), area by area, and whether the team and
 * the time hold the work. Each tile says where it stands; a click lists what it holds: what is covered and by which
 * ticket, and for what isn't, a ticket to add or the planner to ask. Then the risks, highest first.
 */
export function Readiness({
  whatIf,
  company,
  checksOff,
  org,
  teamKey,
  people,
  pace,
  points,
  onAsk,
  onAdd,
  onSelect,
}: {
  whatIf: Plan
  company?: Compliance
  checksOff?: boolean
  org?: string
  teamKey?: string
  people: number
  pace: number
  points: number
  onAsk: (t: string) => void
  onAdd: (ob: Obligation) => void
  onSelect: (id: string) => void
}) {
  const [open, setOpen] = useState<string>()
  const obs = obligations(company, whatIf),
    cov = coverage(whatIf, obs)
  const res = resources(whatIf, company, people, pace, points, obs, teamKey)
  const risks = whatIf.nodes
    .filter((n) => n.risk && n.parent !== LATER)
    .sort((a, b) => b.risk!.likelihood * b.risk!.impact - a.risk!.likelihood * a.risk!.impact)
  const areas = AREAS.map((a) => ({ ...a, items: cov.filter((x) => x.ob.area === a.id) })).filter((a) => a.items.length)
  if (!areas.length && !risks.length && !company) return null
  const lane = (h: number) => `oklch(0.66 0.14 ${h})`
  const over = res.capacity !== undefined && res.demand > res.capacity
  const high = risks.filter((n) => n.risk!.likelihood * n.risk!.impact >= 6).length
  const pills = [
    // checks off for its organization: said, not just gone (one place turns them back on)
    ...(checksOff
      ? [
          {
            id: 'off',
            name: 'Compliance',
            status: 'off',
            color: 'var(--fg-4)',
            hint: `Off for ${org ?? 'this organization'}: ${inSettings('compliance')} turns it on`,
          },
        ]
      : []),
    ...areas.map((a) => {
      const done = a.items.filter((x) => x.by).length,
        all = done === a.items.length
      return {
        id: a.id,
        name: a.label,
        status: `${done}/${a.items.length}`,
        color: all ? 'var(--st-ok)' : lane(a.hue),
        hint: all
          ? 'Every obligation has its ticket'
          : `Missing: ${a.items
              .filter((x) => !x.by)
              .map((x) => x.ob.title)
              .join(', ')}`,
      }
    }),
    {
      id: 'resources',
      name: 'Resources',
      status: res.capacity !== undefined ? `${res.demand}/${res.capacity} pt` : `${res.demand} pt`,
      color: over ? 'var(--st-fail)' : res.missing.length ? 'var(--st-wait)' : lane(70),
      hint: res.missing.length
        ? `No ${res.missing.join(', ')} on the team`
        : over
          ? `${res.demand - res.capacity!} pt more than the appetite holds`
          : 'The team holds the work',
    },
    {
      id: 'risks',
      name: 'Risks',
      status: risks.length ? `${risks.length}${high ? ` · ${high} high` : ''}` : 'none',
      color: high ? 'var(--st-fail)' : lane(25),
      hint: risks[0] ? risks[0].risk!.note || risks[0].title : 'Ask the planner for the riskiest assumptions',
    },
  ]
  const nx = designNow() === 'next'
  return (
    <div className="relative">
      {/* one line: each area with how much is covered; a click opens what it misses (over the map, under the bar) */}
      {nx && (
        // the new design's Plan panel: two columns of lines, each area at its line's start and how it stands at its end
        <div className="-mx-1.5 grid grid-cols-2 gap-x-4">
          {pills.map((x) => (
            <Button
              variant="ghost"
              size="sm"
              key={x.id}
              onClick={() => setOpen(open === x.id ? undefined : x.id)}
              aria-expanded={open === x.id}
              tip={x.hint}
              className={`flex w-full !justify-between gap-2 !px-1.5 font-normal ${open === x.id ? 'bg-fill' : ''}`}
            >
              <span className="flex min-w-0 items-center gap-2 text-fg-2">
                <span className="size-1.5 shrink-0 rounded-full" style={{ background: x.color }} />
                <span className="truncate">{x.name}</span>
              </span>
              <span className="shrink-0 font-medium tabular-nums text-fg-1">{x.status}</span>
            </Button>
          ))}
        </div>
      )}
      <div className={nx ? 'hidden' : 'flex flex-wrap items-center gap-1.5'}>
        <span className="label mr-1 text-fg-4">Readiness</span>
        {pills.map((x) => (
          <Button
            variant="bare"
            key={x.id}
            onClick={() => setOpen(open === x.id ? undefined : x.id)}
            aria-expanded={open === x.id}
            tip={x.hint}
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-meta transition-colors ${open === x.id ? 'bg-accent-soft text-fg-1 ring-1 ring-accent/30' : 'bg-fill text-fg-2 hover:bg-fill-strong hover:text-fg-1'}`}
          >
            <span className="size-1.5 rounded-full" style={{ background: x.color }} />
            {x.name}
            <span className="font-medium tabular-nums text-fg-1">{x.status}</span>
          </Button>
        ))}
      </div>
      {open && (
        <div
          className={
            nx
              ? 'mt-2 max-h-72 overflow-y-auto rounded-ctl bg-fill p-3'
              : 'absolute right-0 top-full z-30 mt-2 max-h-72 w-[min(560px,80vw)] overflow-y-auto rounded-card bg-surface-1 p-3 shadow-e3 ring-1 ring-line animate-[detail-in_180ms_var(--ease-out)]'
          }
        >
          {open === 'off' ? (
            <p className="text-small text-fg-2">
              Compliance checks are off for <b className="text-fg-1">{org ?? 'this organization'}</b>: nothing in this
              plan is checked for privacy law, certifications or required reviews.{' '}
              <Button
                variant="bare"
                onClick={() => {
                  if (org) {
                    const u = new URL(location.href)
                    u.searchParams.set('org', org)
                    history.replaceState(history.state, '', u)
                  }
                  dispatchEvent(new CustomEvent('concierge:settings', { detail: 'compliance' }))
                }}
                className="font-medium text-accent-text hover:underline"
              >
                Turn them on
              </Button>
            </p>
          ) : open === 'resources' ? (
            <div className="space-y-1.5 text-small text-fg-2">
              <p>
                In scope: <b className="text-fg-1">{res.demand} pt</b>. The team finishes about{' '}
                <b className="text-fg-1">{res.weekly} pt a week</b>
                {res.capacity !== undefined && (
                  <>
                    , <b className="text-fg-1">{res.capacity} pt</b> inside the appetite
                  </>
                )}
                .
              </p>
              {res.people.length ? (
                <p className="text-meta text-fg-3">
                  {whatIf.members?.length
                    ? 'The project’s people'
                    : teamKey
                      ? `The ${teamKey} team`
                      : 'Everyone in the profile'}
                  :{' '}
                  {res.people
                    .map(
                      ({ m, share }) =>
                        `${m.name} (${m.role}, ${m.pace ?? pace}/wk${share < 1 ? `, ${Math.round(share * 100)}% here: also on ${(m.teams ?? []).filter((t) => t !== teamKey).join(', ')}` : ''})`,
                    )
                    .join(' · ')}
                </p>
              ) : (
                <p className="text-meta text-fg-3">
                  No one under Capacity in {inSettings('compliance')}: counted as {people} at {pace} pt a week.
                </p>
              )}
              {res.missing.length > 0 && (
                <p className="text-wait-text">
                  The work needs {res.missing.join(', ')}, and nobody on the team has that role or review.
                </p>
              )}
            </div>
          ) : open === 'risks' ? (
            risks.length ? (
              <ul className="space-y-1">
                {risks.map((n) => (
                  <li key={n.id}>
                    <Button
                      variant="bare"
                      onClick={() => onSelect(n.id)}
                      className="flex w-full items-start gap-2 rounded-ctl px-1.5 py-1 text-left text-small hover:bg-hover"
                    >
                      <span
                        className={`mt-0.5 shrink-0 rounded px-1.5 text-micro font-semibold ${n.risk!.likelihood * n.risk!.impact >= 6 ? 'bg-fail/15 text-fail-text' : 'bg-wait/15 text-wait-text'}`}
                      >
                        {n.risk!.likelihood}×{n.risk!.impact}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-fg-1">{n.risk!.note || n.title}</span>
                        <span className="block text-meta text-fg-3">{n.title}</span>
                      </span>
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="flex items-center gap-2 text-small text-fg-3">
                No risks logged yet.
                <Btn
                  variant="quiet"
                  size="sm"
                  onClick={() =>
                    onAsk(
                      'List the riskiest assumptions in this plan: set "risk" (likelihood, impact, note) on the tickets that carry them, and add a mitigation ticket for each high one.',
                    )
                  }
                >
                  Ask the planner
                </Btn>
              </div>
            )
          ) : (
            <ul className="space-y-1">
              {cov
                .filter((x) => x.ob.area === open)
                .map(({ ob, by }) => (
                  <li key={ob.id} className="flex items-start gap-2 text-small">
                    {by ? (
                      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-ok-text" />
                    ) : (
                      <span className="mt-1 size-3 shrink-0 rounded-full border border-dashed border-wait" />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium text-fg-1">{ob.title}</span>
                      <span className="block text-meta text-fg-3">
                        {by ? (
                          <>
                            Covered by{' '}
                            <Button
                              variant="bare"
                              onClick={() => onSelect(by.id)}
                              className="text-accent-text hover:underline"
                            >
                              {by.created?.identifier ?? by.title}
                            </Button>
                          </>
                        ) : (
                          ob.why
                        )}
                      </span>
                    </span>
                    {!by && (
                      <span className="inline-flex shrink-0 gap-1">
                        <Btn variant="quiet" size="sm" onClick={() => onAdd(ob)}>
                          Add a ticket
                        </Btn>
                        <Btn
                          variant="quiet"
                          size="sm"
                          onClick={() =>
                            onAsk(
                              `Cover "${ob.title}" (${ob.id}) in the plan: ${ob.why}. Add the tickets it needs where they belong, mark them covers:["${ob.id}"], estimate them, and say in a sentence what you added.`,
                            )
                          }
                        >
                          Ask the planner
                        </Btn>
                      </span>
                    )}
                  </li>
                ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

type Off = { id: string; title: string; why: 'priority' | 'status' | 'title'; now: string; want: string }
/**
 * The plan's tickets in Linear that don't follow its workspace's rules (the plan's Change panel): one line saying what,
 * and Fix, which puts the priority and status changes in the draft and asks the planner to rename the long names.
 */
type Fixed = { plan: Plan; added: number; titles: { id: string; title: string }[]; max: number }
export function RulesBar({
  p,
  toast,
  say,
  path,
  compact,
}: {
  p: Plan
  toast: Toast
  say: (text: string) => unknown
  path: string
  /** the new design: one short line at the end of the lane's tabs, in place of a bar of its own that comes and goes */
  compact?: boolean
}) {
  const q = useApi<{ off: Off[]; drafted: number }>(
    `/plans/${p.id}/rules?v=${encodeURIComponent(`${p.at}|${p.scenario?.at ?? ''}|${p.scenario?.ops.length ?? 0}`)}`,
    { staleTime: 30_000 },
  )
  const off = q.data?.off ?? [],
    drafted = q.data?.drafted ?? 0
  if (!off.length && !drafted) return null
  const count = (w: Off['why']) => off.filter((o) => o.why === w)
  const parts = [
    count('priority').length && `${count('priority').length} at a priority you don't allow`,
    count('status').length && `${count('status').length} in the wrong status`,
    count('title').length && `${count('title').length} with a name too long`,
  ].filter(Boolean)
  const tickets = new Set(off.map((o) => o.id)).size
  // Fix puts the priority and status changes in the draft, and asks the planner to rename the long names
  const fix = (r: Fixed) => {
    remember(path, r.plan)
    refresh(`/plans/${p.id}/rules`)
    if (!r.added && !r.titles.length) return toast('Synced from Linear: everything there follows your rules')
    if (r.titles.length)
      void say(
        `Rename these tickets in Linear (op linear) to at most ${r.max} characters, plain words saying what is done, no person's name:\n${r.titles.map((t) => `- ${t.id}: ${t.title}`).join('\n')}`,
      )
    toast(
      r.titles.length
        ? 'Priority and status fixes are in the draft; the planner is renaming the long names'
        : 'The fixes are in the draft: Apply writes them to Linear',
    )
  }
  if (compact)
    return (
      <span className="ml-auto flex min-w-0 items-center gap-1.5 whitespace-nowrap text-small">
        <Tip
          text={[
            off.map((o) => `${o.id}: ${o.why} ${o.now} → ${o.want}`).join(' · '),
            drafted ? `${drafted} fixed in the draft: Apply writes ${drafted === 1 ? 'it' : 'them'} to Linear` : '',
          ]
            .filter(Boolean)
            .join(' · ')}
          focusable
          className="min-w-0 truncate font-medium text-wait-text"
        >
          {off.length ? `${tickets} off your rules` : `${drafted} rule fix${drafted === 1 ? '' : 'es'} drafted`}
        </Tip>
        {off.length > 0 && (
          <ActBtn
            variant="quiet"
            size="sm"
            run={() => api(`/plans/${p.id}/rules/fix`, {}) as Promise<Fixed>}
            onDone={fix}
          >
            Fix in the draft
          </ActBtn>
        )}
      </span>
    )
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-wait/7 px-4 py-2 text-small">
      {off.length > 0 && (
        <>
          <span className="font-medium text-wait-text">
            {tickets} ticket{tickets === 1 ? '' : 's'} {drafted ? 'still' : 'in Linear'} don't follow your rules
          </span>
          <Tip
            text={off.map((o) => `${o.id}: ${o.why} ${o.now} → ${o.want}`).join(' · ')}
            focusable
            className="text-fg-3"
          >
            {parts.join(' · ')}
          </Tip>
        </>
      )}
      {drafted > 0 && (
        <span className="text-fg-3">
          {off.length ? '· ' : ''}
          {drafted} fixed in the draft: Apply writes {drafted === 1 ? 'it' : 'them'} to Linear
        </span>
      )}
      {off.length > 0 && (
        <ActBtn
          variant="quiet"
          size="sm"
          run={() => api(`/plans/${p.id}/rules/fix`, {}) as Promise<Fixed>}
          onDone={fix}
          className="ml-auto"
        >
          Fix in the draft
        </ActBtn>
      )}
    </div>
  )
}

/** The plan with the obligations it doesn't cover yet among its unexplored angles (the planner's own first). */
const OB_AREA = {
  compliance: 'compliance',
  security: 'security',
  operations: 'rollout',
  quality: 'accessibility',
} as const
export function withObligations(p: Plan, company?: Compliance): Plan {
  // compliance off for its organization: neither its obligations nor the planner's compliance and security angles
  if (company?.off)
    return p.gaps?.length ? { ...p, gaps: p.gaps.filter((g) => g.area !== 'compliance' && g.area !== 'security') } : p
  const open = coverage(p, obligations(company, p))
    .filter((x) => !x.by)
    .map(({ ob }) => ({ id: `ob:${ob.id}`, area: OB_AREA[ob.area], title: ob.title, why: ob.why }))
  const mine = p.gaps ?? []
  return open.length
    ? {
        ...p,
        gaps: [
          ...mine,
          ...open.filter((o) => !mine.some((g) => g.title.toLowerCase().includes(o.title.toLowerCase().split(' ')[0]))),
        ].slice(0, 10),
      }
    : p
}
