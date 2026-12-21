import {
  ArrowRight,
  Palette,
  Workflow,
  GitPullRequestArrow,
  Layers,
  RotateCcw,
  ShieldCheck,
  Rocket,
  Settings2,
  Sparkles,
  Wand,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import type { SetupView } from '../../server/index.ts'
import { api, designNow, type Health } from '../lib.ts'
import { useApi } from '../query.ts'
import { ROLES, useRole, type Role, type RolesView } from '../role.ts'
import { Skeleton } from '../components/Connections.tsx'
import { inSettings } from '../copy.ts'
import { shortcuts } from '../shortcuts.ts'
import { VIEWS, viewsFor } from '../views.ts'
import { Group, Row } from '../ui/settings.tsx'
import { Button } from '../design/Button.tsx'
import { Kbd } from '../design/Kbd.tsx'
import { SectionLabel } from '../next/kit/Row.tsx'
import { Aside } from './Aside.tsx'
import { type SettingsTab, home } from './shared.ts'
import { type ProvidersView } from './Accounts.tsx'

/** The places a role sees, by name: the new design's (Inbox, Work, Agents, ...) or the old one's views. */
const NEXT_PLACE: Record<string, string> = {
  review: 'Inbox',
  exec: 'Work',
  running: 'Agents',
  plans: 'Plans',
  design: 'Design',
  standup: 'Standup',
  skills: 'Skills',
}
function placesOf(rail: string[]): string[] {
  const cap = (k: string) => `${k.charAt(0).toUpperCase()}${k.slice(1)}`
  if (designNow() !== 'next') return rail.map((k) => VIEWS.find((x) => x.key === k)?.label ?? cap(k))
  const names = rail.map((k) => NEXT_PLACE[k] ?? cap(k))
  return [...new Set([...names, ...(rail.includes('review') || rail.includes('exec') ? ['Codebase'] : [])])]
}

export function About({ setup, onSetup }: { setup?: SetupView; onSetup: () => void }) {
  const role = useRole()
  const next = designNow() === 'next'
  // the new design's places have their own chords (g i, g w, g u); the rest is the same sheet
  const keys = (
    next
      ? shortcuts(
          viewsFor(role, ['review', 'exec']).filter((v) => !['review', 'exec', 'running'].includes(v.key)),
          true,
        )
          .flatMap(([k, d]) =>
            k === 'g h'
              ? [
                  ['g i', 'Inbox'],
                  ['g w', 'Work'],
                  ['g u', 'Agents'],
                  [k, d],
                ]
              : [[k, d]],
          )
          .map(([k, d]) => [k, d.replace('(Review, Ship)', '(Inbox, Work)')])
      : shortcuts(viewsFor(role, ['review', 'exec']), true)
  ).filter(([k]) => k !== '?' && k !== '⌘K')
  return (
    <>
      <Group title="Setup">
        <Row icon={RotateCcw} title="Run setup again" hint="Tools, repositories, skills and preferences, step by step.">
          <Button variant="outline" onClick={onSetup} className="shrink-0">
            Open
          </Button>
        </Row>
        {setup && (
          <Row
            icon={Settings2}
            title="Settings file"
            hint={<span className="font-mono">{home(setup.configFile)}</span>}
          />
        )}
      </Group>
      <Aside>
        <Keyboard keys={keys} />
      </Aside>
      <p className="flex items-center gap-1.5 text-small text-fg-3">
        <ShieldCheck className="size-3.5" />
        Concierge runs on your own machines. It talks only to the services you connect: GitHub, your agent accounts, and
        what is under Connections.
      </p>
    </>
  )
}

const KEY_GROUPS = ['Go to', 'Lists', 'Work page', 'Board'] as const
const groupOf = (k: string, d: string): (typeof KEY_GROUPS)[number] =>
  /^g [a-z0-9]$/.test(k) && k !== 'g h'
    ? 'Go to'
    : /Board|picture|Home \/ End/.test(d)
      ? 'Board'
      : /PR|ticket|crit|session|GitHub|agent|Publishing/.test(d) && !/Walk the rows|list/.test(d)
        ? 'Work page'
        : 'Lists'

/** Every key, in groups, one column: a fixed key column that never wraps, then what it does. */
function Keyboard({ keys }: { keys: string[][] }) {
  return (
    <section aria-label="Keyboard">
      {KEY_GROUPS.map((g) => {
        const rows = keys.filter(([k, d]) => groupOf(k, d) === g)
        if (!rows.length) return null
        return (
          <div key={g}>
            <SectionLabel className="!px-0">{g}</SectionLabel>
            <ul>
              {rows.map(([k, d]) => (
                <li key={`${k}-${d}`} className="flex items-start gap-3 py-1.5 text-small">
                  <span className="flex w-28 shrink-0 flex-nowrap items-center gap-1 whitespace-nowrap">
                    {k.split(', ').map((part) => (
                      <Kbd key={part} keys={part} />
                    ))}
                  </span>
                  <span className="min-w-0 flex-1 text-fg-2">{d}</span>
                </li>
              ))}
            </ul>
          </div>
        )
      })}
    </section>
  )
}

/**
 * How it works, per role: what starts each flow, what it runs (that role's slot, else the developer's), on which
 * account, and what comes of it. One tab per role you joined; it opens on the one you work as.
 */
export function HowItWorks({
  setup,
  health,
  go,
}: {
  setup?: SetupView
  health?: Health
  go: (t: SettingsTab) => void
}) {
  const [routing, setRouting] = useState<ProvidersView['routing']>([])
  useEffect(() => {
    api('/providers').then(
      (v: ProvidersView) => setRouting(v.routing),
      () => {},
    )
  }, [])
  const roles = useApi<RolesView>('/roles')
  const working = useRole()
  const [shown, setShown] = useState<Role>(working)
  if (!setup) return <Skeleton rows={4} />
  const joined = roles.data?.joined ?? ['developer' as Role]
  const role = joined.includes(shown) ? shown : joined[0]
  const own = roles.data?.setups[role]?.slots ?? {}
  const slot = (k: 'review' | 'revise' | 'exec' | 'plan', base: string) => (role !== 'developer' && own[k]) || base
  const owned = Object.values(roles.data?.owners ?? {}),
    mine = owned.filter((o) => o === role).length,
    shared = owned.filter((o) => o === 'shared').length
  const who = (w: string) => routing.find((r) => r.work === w)?.label ?? '…'
  type Step = { k: string; v: string; at: SettingsTab; mono?: boolean; tip: string }
  const flows: { name: string; icon: LucideIcon; on: boolean; steps: Step[] }[] = [
    {
      name: 'Review someone’s PR',
      icon: GitPullRequestArrow,
      on: setup.config.workspaces.includes('review'),
      steps: [
        {
          k: 'When',
          v: health?.autoStart
            ? 'your review is requested'
            : designNow() === 'next'
              ? 'you start it on the pull request'
              : 'you press Run review',
          at: 'workflows',
          tip: 'Auto-review starts it as soon as your review is requested; off, it waits for you.',
        },
        {
          k: 'Runs',
          v: slot('review', setup.config.review) || 'no command',
          at: role === 'developer' ? 'workflows' : 'roles',
          mono: true,
          tip: 'The slash command the agent runs. {number} becomes the PR number.',
        },
        {
          k: 'On',
          v: who('review'),
          at: 'accounts',
          tip: 'The account that takes reviews; when it is limited the next in the fallback order does.',
        },
        {
          k: 'Then',
          v: 'findings in crit; you post them, or approve, as the skill proposes',
          at: 'workflows',
          tip: 'Nothing reaches GitHub until you pick in the Next panel.',
        },
      ],
    },
    {
      name: 'Revise your PR',
      icon: Wand,
      on: setup.config.workspaces.includes('review'),
      steps: [
        {
          k: 'When',
          v: 'you press Revise, after new feedback',
          at: 'workflows',
          tip: 'Your own PR got review threads; Revise brings them into crit.',
        },
        {
          k: 'Runs',
          v: slot('revise', setup.config.revise) || 'no command',
          at: role === 'developer' ? 'workflows' : 'roles',
          mono: true,
          tip: '{repo} and {number} are filled in.',
        },
        { k: 'On', v: who('revise'), at: 'accounts', tip: 'The account that works on your PRs.' },
        {
          k: 'Then',
          v: 'threads in crit, fixes drafted; Push & reply publishes',
          at: 'workflows',
          tip: 'It never pushes or replies before you press Push & reply.',
        },
      ],
    },
    {
      name: 'Ship a ticket',
      icon: Rocket,
      on: setup.config.workspaces.includes('exec'),
      steps: [
        {
          k: 'When',
          v: 'you press Run on a ticket',
          at: 'workflows',
          tip: 'Pick several to have them stacked in the order picked.',
        },
        {
          k: 'Runs',
          v: slot('exec', setup.config.exec?.command ?? '') || 'no command',
          at: role === 'developer' ? 'workflows' : 'roles',
          mono: true,
          tip: '{ids} becomes the picked tickets. Always unattended; questions go to Linear and show as Needs you.',
        },
        { k: 'On', v: who('exec'), at: 'accounts', tip: 'The account that ships tickets.' },
        {
          k: 'Then',
          v: 'a branch, a commit and a PR per ticket, stacked',
          at: 'workflows',
          tip: 'In its own worktree, with the tools allowed in Ship settings.',
        },
      ],
    },
    {
      name: 'Talk about it',
      icon: Workflow,
      on: true,
      steps: [
        {
          k: 'When',
          v: 'you write in the box under a PR or a ticket',
          at: 'workflows',
          tip: 'One box for everything: it reads where your words go as you type, and Tab picks another.',
        },
        {
          k: 'Goes to',
          v: 'Build: the agent · Intent or Understanding: read-only',
          at: 'workflows',
          tip: 'An instruction goes to the coding agent; scope and decisions to Intent; questions to Understanding. Anything unclear goes to Understanding, which changes nothing.',
        },
        {
          k: 'On',
          v: `${who('review')} (Sonnet for the discussions)`,
          at: 'accounts',
          tip: 'The discussions run on the review account, with the smaller model: many short turns.',
        },
        {
          k: 'Then',
          v: 'one conversation, each turn in its lane’s colour; a decision record for Intent',
          at: 'workflows',
          tip: 'A discussion’s steer for the agent is yours to send.',
        },
      ],
    },
    {
      name: 'Explain, next steps, standup',
      icon: Sparkles,
      on: role === 'developer',
      steps: [
        {
          k: 'When',
          v: 'after a review or a push, and when you open Standup',
          at: 'workflows',
          tip: 'Explanations follow new commits; the small calls run when a run ends.',
        },
        { k: 'Runs', v: 'built in', at: 'workflows', tip: 'Concierge’s own prompts, no skill needed.' },
        { k: 'On', v: who('small'), at: 'accounts', tip: 'Quick calls use the small model of this account.' },
        {
          k: 'Then',
          v: 'the Explain tab, the Next panel, your standup',
          at: 'spend',
          tip: 'Explanations have their own budget under Spend.',
        },
      ],
    },
    {
      name: 'Plan a project',
      icon: Layers,
      on: role === 'product',
      steps: [
        {
          k: 'When',
          v: 'you write a brief, or pick a Linear project, in Plans',
          at: 'roles',
          tip: 'A new project, or one that exists: its vision, tickets and timeline come in.',
        },
        {
          k: 'Runs',
          v: slot('plan', roles.data?.base.plan ?? '…'),
          at: 'workflows',
          mono: true,
          tip: `The planning skill: the one in ${inSettings('skills', 'What each feature runs')}, or another picked per plan.`,
        },
        {
          k: 'On',
          v: `${who('review')} (Sonnet)`,
          at: 'accounts',
          tip: 'The planner streams its reply; each change to the map lands as it writes.',
        },
        {
          k: 'Then',
          v: 'a live map you edit; Create in Linear when you say so. Not its lead: tickets only',
          at: 'roles',
          tip: 'If you lead the project, the agent may propose a new vision, applied only when you accept it.',
        },
      ],
    },
    {
      name: role === 'design' ? 'Read the experience' : 'Read the domain',
      icon: Palette,
      on: role !== 'developer',
      steps: [
        {
          k: 'When',
          v: 'you open a PR or a ticket',
          at: 'roles',
          tip:
            role === 'design'
              ? 'The Experience tab: the journey and the screens first.'
              : 'The Domain tab, first in the panel.',
        },
        {
          k: 'Runs',
          v: 'built in',
          at: 'roles',
          tip: 'From what is already known: the explanation, the description, the tickets. Nothing technical.',
        },
        {
          k: 'On',
          v: `${who('small')} (Sonnet)`,
          at: 'accounts',
          tip: 'One short call per change, kept until the next push.',
        },
        {
          k: 'Then',
          v:
            role === 'design'
              ? 'the journey, the screens and their states, the words'
              : 'a context map, the journey, rules, events, the words',
          at: 'roles',
          tip: 'Drawn the way domain-driven design does: event-storming notes.',
        },
      ],
    },
  ]
  return (
    <div className="space-y-3">
      {joined.length > 1 && (
        <div role="tablist" aria-label="Role" className="inline-flex rounded-ctl bg-hover p-1">
          {joined.map((r) => {
            const R = ROLES[r]
            return (
              <Button
                variant="bare"
                key={r}
                role="tab"
                aria-selected={r === role}
                onClick={() => setShown(r)}
                className={`flex items-center gap-1.5 rounded-ctl px-3 py-1 text-small font-medium ${r === role ? 'sel' : 'text-fg-3 hover:text-fg-1'}`}
              >
                <R.icon className="size-3.5" />
                {R.label}
                {r === working && <span className="text-micro text-fg-4">· now</span>}
              </Button>
            )
          })}
        </div>
      )}
      <p className="text-small text-fg-2">
        As <b className="font-semibold text-fg-1">{ROLES[role].label}</b> you see{' '}
        {placesOf(ROLES[role].rail).join(', ')}.
        {mine + shared > 0 && ` ${mine} skill${mine === 1 ? '' : 's'} of its own, ${shared} shared.`}
        {role !== 'developer' && !Object.keys(own).length && (
          <>
            {' '}
            It runs the developer’s commands until you give it its own{' '}
            <Button variant="bare" onClick={() => go('roles')} className="text-accent-text hover:underline">
              under Roles
            </Button>
            .
          </>
        )}
      </p>
      {flows
        .filter((f) => f.on && SHOWN[role](f.name, own))
        .map((f) => (
          <section key={f.name} className="card p-4">
            <h3 className="mb-3 flex items-center gap-2 text-body font-semibold">
              <f.icon className="size-4 text-accent-text" />
              {f.name}
            </h3>
            <ol className="grid gap-2 sm:grid-cols-2 xl:grid-cols-[repeat(4,minmax(0,1fr))]">
              {f.steps.map((x, i) => (
                <li key={x.k} className="relative">
                  <Button
                    variant="bare"
                    onClick={() => go(x.at)}
                    tip={x.tip}
                    className="group h-full w-full rounded-ctl bg-hover px-3 py-2 text-left transition-colors hover:bg-active"
                  >
                    <span className="block label text-fg-4">{x.k}</span>
                    <span
                      className={`mt-0.5 block text-small leading-snug text-fg-1 ${x.mono ? 'break-all font-mono' : ''}`}
                    >
                      {x.v}
                    </span>
                  </Button>
                  {i < f.steps.length - 1 && (
                    <ArrowRight
                      aria-hidden
                      className="absolute -right-2 top-1/2 z-10 hidden size-3 -translate-y-1/2 text-fg-4 xl:block"
                    />
                  )}
                </li>
              ))}
            </ol>
          </section>
        ))}
      <p className="text-small text-fg-3">Each step opens where it is set; hover one for what it means.</p>
    </div>
  )
}

/**
 * What runs when: one line per workflow, from what starts it to what comes out, each step a link to where it is set.
 * Read from the live settings, so it is also the quickest way to check a change did what you meant.
 */
// which flows each role sees: its own work, and Ship or Revise only once the role sets its own command for them
export const SHOWN: Record<Role, (name: string, own: Partial<Record<string, string>>) => boolean> = {
  developer: (n) => !['Plan a project', 'Read the domain', 'Read the experience'].includes(n),
  product: (n, own) =>
    ['Plan a project', 'Read the domain', 'Talk about it'].includes(n) || (n === 'Ship a ticket' && !!own.exec),
  design: (n, own) =>
    ['Review someone’s PR', 'Read the experience', 'Talk about it'].includes(n) ||
    (n === 'Revise your PR' && !!own.revise),
}
