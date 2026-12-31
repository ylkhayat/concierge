// Basic and Advanced. Everyone starts in Basic: Concierge decides what a power user would set (the skill each feature
// runs, commands, account routing, budgets past the daily one, rules) and its pages show the condensed app. Advanced
// shows every customization. A setting made in Advanced keeps working in Basic: it is listed as custom ("Kept from
// Advanced", customs()), with a way back to automatic (resetOf). Pure but for levelOf and the notes, which read the config.
import { config, DEFAULTS, type UserConfig } from './config.ts'
import type { Settings } from './store.ts'

export type Level = 'basic' | 'advanced'
export const levelOf = (): Level => (config.level === 'advanced' ? 'advanced' : 'basic')

/** Where a knob is set: its Settings page (copy.ts) and tab. */
type Place = { page: string; sub?: string }
/** A patch back to automatic: the config's keys (undefined: dropped) and the settings' (state.settings). */
export type Reset = { config?: Record<string, unknown>; settings?: Partial<Settings> }

type Knob = Place & {
  id: string
  label: string
  /** set away from automatic: what it is now, in a few words; undefined when automatic */
  value: (u: UserConfig, s: Partial<Settings>) => string | undefined
  reset: (u: UserConfig) => Reset
}

const n = (o?: object) => (o ? Object.keys(o).length : 0)
const list = (xs: string[], most = 3) =>
  xs.slice(0, most).join(', ') + (xs.length > most ? ` +${xs.length - most}` : '')
const usd = (x: number) => `$${x}`

const KNOBS: Knob[] = [
  {
    id: 'skills',
    label: 'Features on a skill you picked',
    page: 'skills',
    sub: 'features',
    value: (u) => {
      const set = Object.entries(u.skills ?? {}).filter(([, v]) => v?.trim())
      return set.length ? list(set.map(([k, v]) => `${k}: ${v}`)) : undefined
    },
    reset: () => ({ config: { skills: undefined } }),
  },
  {
    id: 'commands',
    label: 'Review and revise commands',
    page: 'workflows',
    value: (u) => {
      const own = (['review', 'revise'] as const).filter(
        (k) => u.agent?.[k]?.command && u.agent[k]!.command !== DEFAULTS.agent[k].command,
      )
      return own.length ? list(own.map((k) => `${k}: ${u.agent![k]!.command}`)) : undefined
    },
    reset: (u) => ({ config: { agent: { ...u.agent, review: undefined, revise: undefined } } }),
  },
  {
    id: 'stack',
    label: 'Stack command',
    page: 'workflows',
    value: (u) => u.agent?.stack || undefined,
    reset: (u) => ({ config: { agent: { ...u.agent, stack: undefined } } }),
  },
  {
    id: 'routing',
    label: 'Who does what',
    page: 'accounts',
    value: (u) => {
      const use = Object.entries(u.providers?.use ?? {})
      const order = u.providers?.fallback ?? []
      if (!use.length && !order.length) return undefined
      return [use.length ? list(use.map(([w, a]) => `${w} on ${a}`)) : '', order.length ? `order ${list(order)}` : '']
        .filter(Boolean)
        .join('; ')
    },
    reset: (u) => ({ config: { providers: { ...u.providers, use: undefined, fallback: undefined } } }),
  },
  {
    id: 'models',
    label: 'Models per account',
    page: 'accounts',
    value: (u) => (n(u.providers?.models) ? list(Object.keys(u.providers!.models!)) : undefined),
    reset: (u) => ({ config: { providers: { ...u.providers, models: undefined } } }),
  },
  {
    id: 'accountBudgets',
    label: 'Daily budget per account',
    page: 'accounts',
    value: (u) =>
      n(u.providers?.budgets)
        ? list(Object.entries(u.providers!.budgets!).map(([a, x]) => `${a} ${usd(x)}`))
        : undefined,
    reset: (u) => ({ config: { providers: { ...u.providers, budgets: undefined } } }),
  },
  {
    id: 'pause',
    label: 'Pause agents at',
    page: 'accounts',
    value: (u) =>
      u.providers?.stopAt !== undefined && u.providers.stopAt !== 95 ? `${u.providers.stopAt}%` : undefined, // a whole percent (routes/accounts.ts)
    reset: (u) => ({ config: { providers: { ...u.providers, stopAt: undefined } } }),
  },
  {
    id: 'repoAccounts',
    label: 'Repositories pinned to an account',
    page: 'repos',
    value: (u) =>
      n(u.repoAccounts) ? list(Object.entries(u.repoAccounts!).map(([r, a]) => `${r} on ${a}`)) : undefined,
    reset: () => ({ config: { repoAccounts: undefined } }),
  },
  {
    id: 'explainBudget',
    label: 'Most one explanation may spend',
    page: 'limits',
    value: (u) =>
      u.explainBudgetUsd !== undefined && u.explainBudgetUsd !== DEFAULTS.explainBudgetUsd
        ? usd(u.explainBudgetUsd)
        : undefined,
    reset: () => ({ config: { explainBudgetUsd: undefined } }),
  },
  {
    id: 'explainTier',
    label: 'Model that writes explanations',
    page: 'limits',
    // Basic is Auto: the large model writes the tour, the small one the detail of a modest change (explainParts.ts chooseTier)
    value: (u) => (u.explainTier && u.explainTier !== 'auto' ? `${u.explainTier} model` : undefined),
    reset: () => ({ config: { explainTier: undefined } }),
  },
  {
    id: 'explainAhead',
    label: 'Explain ahead of time',
    page: 'limits',
    value: (u) => (u.explainAhead === false ? 'off' : undefined),
    reset: () => ({ config: { explainAhead: undefined } }),
  },
  {
    id: 'assistantCap',
    label: 'Most the assistant may spend a day',
    page: 'limits',
    value: (u) => (u.assistantCapUsd !== undefined && u.assistantCapUsd !== 0.5 ? usd(u.assistantCapUsd) : undefined),
    reset: () => ({ config: { assistantCapUsd: undefined } }),
  },
  {
    id: 'replyCaps',
    label: 'Most one reply may spend',
    page: 'limits',
    value: (u) =>
      n(u.replyCaps) ? list(Object.entries(u.replyCaps!).map(([k, x]) => `${k} ${usd(x as number)}`)) : undefined,
    reset: () => ({ config: { replyCaps: undefined } }),
  },
  {
    id: 'replan',
    label: 'Re-planning, per piece of work',
    page: 'limits',
    value: (_, s) => (s.replanCapUsd !== undefined && s.replanCapUsd !== 3 ? usd(s.replanCapUsd) : undefined),
    reset: () => ({ settings: { replanCapUsd: undefined } }),
  },
  {
    id: 'conductorCaps',
    label: 'Most one conductor may spend and start',
    page: 'limits',
    value: (u) =>
      (u.conductorCapUsd !== undefined && u.conductorCapUsd !== 2) ||
      (u.conductorMaxRuns !== undefined && u.conductorMaxRuns !== 6)
        ? `${usd(u.conductorCapUsd ?? 2)}, ${u.conductorMaxRuns ?? 6} runs`
        : undefined,
    reset: () => ({ config: { conductorCapUsd: undefined, conductorMaxRuns: undefined } }),
  },
  {
    id: 'parallel',
    label: 'Parallel runs',
    page: 'limits',
    value: (_, s) => (s.maxJobs !== undefined && s.maxJobs !== DEFAULTS.maxJobs ? `${s.maxJobs} at once` : undefined),
    reset: () => ({ settings: { maxJobs: DEFAULTS.maxJobs } }),
  },
  {
    id: 'tools',
    label: 'Allowed tools',
    page: 'limits',
    value: (u) =>
      u.exec?.allowedTools || u.agent?.allowedTools
        ? `${(u.exec?.allowedTools ?? u.agent?.allowedTools ?? []).length} tools, set by you`
        : undefined,
    reset: (u) => ({
      config: { exec: { ...u.exec, allowedTools: undefined }, agent: { ...u.agent, allowedTools: undefined } },
    }),
  },
  {
    id: 'planRules',
    label: 'Planning rules',
    page: 'compliance',
    value: (u) => (n(u.planRules) ? list(Object.keys(u.planRules!)) : undefined),
    reset: () => ({ config: { planRules: undefined } }),
  },
  {
    id: 'compliance',
    label: 'Compliance profile',
    page: 'compliance',
    value: (u) => {
      const orgs = Object.entries(u.orgs ?? {}).filter(([, o]) => o?.compliance)
      return u.compliance || orgs.length
        ? list([...(u.compliance ? ['shared'] : []), ...orgs.map(([k]) => k)])
        : undefined
    },
    reset: () => ({}), // a profile is facts about the company, not a tuning: kept, and only shown
  },
  {
    id: 'ciGate',
    label: 'The check that decides CI',
    page: 'repos',
    value: (u) => (n(u.ciGate) ? list(Object.entries(u.ciGate!).map(([r, c]) => `${r}: ${c}`)) : undefined),
    reset: () => ({ config: { ciGate: undefined } }),
  },
  {
    id: 'mergeOnGreen',
    label: 'Merge on green',
    page: 'repos',
    value: (u) => (u.mergeOnGreen?.length ? list(u.mergeOnGreen) : undefined),
    reset: () => ({ config: { mergeOnGreen: undefined } }),
  },
  {
    id: 'startIn',
    label: 'Runs start in a subfolder',
    page: 'repos',
    value: (u) => (n(u.startIn) ? list(Object.keys(u.startIn!)) : undefined),
    reset: () => ({ config: { startIn: undefined } }),
  },
  {
    id: 'visuals',
    label: 'Screens captured for PRs',
    page: 'repos',
    value: (u) => {
      const on = [
        ...Object.entries(u.visuals?.orgs ?? {}).filter(([, m]) => m !== 'off'),
        ...Object.entries(u.visuals?.repos ?? {}).filter(([, m]) => m !== 'off'),
      ]
      return on.length ? list(on.map(([k, m]) => `${k}: ${m}`)) : undefined
    },
    reset: () => ({ config: { visuals: undefined } }),
  },
  {
    id: 'reviewIn',
    label: 'Where you read reviews',
    page: 'workflows',
    value: (u) => (u.reviewIn ? (u.reviewIn === 'crit' ? 'crit' : 'Concierge') : undefined),
    reset: () => ({ config: { reviewIn: undefined } }),
  },
  {
    id: 'statusSync',
    label: 'Linear status follows the work',
    page: 'connections',
    value: (u) => (u.exec?.syncStatus === false ? 'off' : undefined),
    reset: (u) => ({ config: { exec: { ...u.exec, syncStatus: undefined } } }),
  },
  {
    // Basic infers each kind's set from what its runs used (connectorSets.ts); one set or added here is yours
    id: 'connectorSets',
    label: 'Connectors per kind of run',
    page: 'connections',
    value: (u) => {
      const set = Object.entries(u.connections?.sets ?? {}).flatMap(([k, byRepo]) =>
        Object.entries(byRepo ?? {}).map(([r, s]) => `${k}${r === '*' ? '' : ` in ${r}`}: ${s.length}`),
      )
      return set.length ? list(set) : undefined
    },
    reset: (u) => ({ config: { connections: { ...u.connections, sets: undefined } } }),
  },
  {
    // the same for the skills each kind's runs list (skillSets.ts); one added from what a run asked for is yours
    id: 'skillSets',
    label: 'Skills per kind of run',
    page: 'connections',
    value: (u) => {
      const set = Object.entries(u.connections?.skillSets ?? {}).flatMap(([k, byRepo]) =>
        Object.entries(byRepo ?? {}).map(([r, s]) => `${k}${r === '*' ? '' : ` in ${r}`}: ${s.length}`),
      )
      return set.length ? list(set) : undefined
    },
    reset: (u) => ({ config: { connections: { ...u.connections, skillSets: undefined } } }),
  },
  {
    // where your standing corrections go (corrections.ts)
    id: 'playbook',
    label: 'Your playbook',
    page: 'skills',
    value: (u) => u.playbook || undefined,
    reset: () => ({ config: { playbook: undefined } }),
  },
  {
    // what Analyse may spend a month on its own (skillAuto.ts): $10 unless set
    id: 'skillAutoBudget',
    label: 'Analysis budget a month',
    page: 'skills',
    value: (u) =>
      u.skillAutoBudgetUsd !== undefined && u.skillAutoBudgetUsd !== 10 ? usd(u.skillAutoBudgetUsd) : undefined,
    reset: () => ({ config: { skillAutoBudgetUsd: undefined } }),
  },
  {
    // what Analyse took out of a kind's runs, never used by them (runTrim.ts); each step's Undo puts its own back
    id: 'runTrims',
    label: 'Taken out of runs by Analyse',
    page: 'connections',
    value: (u) => {
      const t = Object.entries(u.connections?.trims ?? {}).map(
        ([k, x]) => `${k}: ${(x?.servers?.length ?? 0) + (x?.skills?.length ?? 0)}`,
      )
      return t.length ? list(t) : undefined
    },
    reset: (u) => ({ config: { connections: { ...u.connections, trims: undefined } } }),
  },
  {
    id: 'connections',
    label: 'What each connection is used for',
    page: 'connections',
    value: (u) =>
      n(u.connections?.use) || n(u.connections?.scope) || u.connections?.talk?.length
        ? list([
            ...Object.keys(u.connections?.use ?? {}),
            ...Object.keys(u.connections?.scope ?? {}),
            ...(u.connections?.talk ?? []),
          ])
        : undefined,
    reset: (u) => ({
      config: { connections: { ...u.connections, use: undefined, scope: undefined, talk: undefined } },
    }),
  },
]

export type Custom = Place & { id: string; label: string; value: string; resettable: boolean }

/** The settings made away from automatic: kept and in effect in Basic too, listed so they can be seen and undone. */
export function customs(u: UserConfig, s: Partial<Settings>): Custom[] {
  return KNOBS.flatMap((k) => {
    const value = k.value(u, s)
    return value === undefined
      ? []
      : [{ id: k.id, label: k.label, page: k.page, sub: k.sub, value, resettable: k.id !== 'compliance' }]
  })
}

/** The patch that takes one knob back to automatic; undefined for one that isn't a knob. */
export const resetOf = (id: string, u: UserConfig): Reset | undefined => KNOBS.find((k) => k.id === id)?.reset(u)

/** Added to every agent run: how much the person wants to tune. */
export const levelNote = (l: Level = levelOf()) =>
  l === 'basic'
    ? '\n\nThe person uses Concierge in Basic: decide what you can yourself, explain in plain words, and never ask them to change a setting or configuration.'
    : '\n\nThe person uses Concierge in Advanced: when a setting of theirs would change how this goes (a skill, a budget, a rule, an account), name it.'

/** Added to the planner's prompt: Basic decides method, capacity and rules; Advanced may ask about them. */
export const planLevelNote = (l: Level = levelOf()) =>
  l === 'basic'
    ? 'The product manager uses Concierge in Basic: decide the method, capacity, pace and rules yourself (a project ships in about 3 weeks), and ask at most two questions, only about the product.'
    : 'The product manager uses Concierge in Advanced: you may ask about method, capacity, pace, rules and appetite when they change the plan, and propose what-if moves.'
