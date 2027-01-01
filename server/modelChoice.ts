// The model of one run, picked by hand in the chat box (Advanced) instead of Auto. Auto is what Settings says: the
// account routing (providers.ts providerFor: the account picked for the work, a repository's pin, the fallback order)
// and the model that account runs for it (tierModel for Claude Code, modelOf for the others). A pick overrides that for
// one piece of work (ownPick.ts) or, where there is none, for one message, and is never written to the config: it rides
// on each run (`pick` on a job or an ExecRun) and is carried to the process as one flag (providers.ts PICK_FLAG, so a
// worker on another machine starts it the same way).
//
// This file is the one place that decides what a pick means: `resolve` (pure) turns Auto and a choice into the account
// and model a run will use, or refuses it in words; `modelsView` is what the picker lists (GET /models); `picked` and
// `scoped` carry a validated pick from a route to the place that makes the run (sessions.ts enqueue, execRuns.ts
// enqueueExec) without threading a parameter through every function between.
import { AsyncLocalStorage } from 'node:async_hooks'
import type { Kind, ProviderId } from './providers.ts'
import type { Usage } from './usage.ts'

/** What the page sends with a message: absent is Auto. account: one of the accounts; provider: any account of that kind
 *  (the one Auto uses if it is of that kind, else the first that can run); model: one of that account's models. */
export type Choice = { account?: string; provider?: Kind; model?: string }
/** A choice that holds: this run goes to `account`, on `model` (none: the account's own default for the work). */
export type Pick = { account: ProviderId; model?: string }
export type Option = { id: string; label: string; tier?: string }
/** What the picker and `resolve` know of an account. */
export type AccountView = {
  id: ProviderId
  label: string
  kind: Kind
  usable: boolean
  /** why it can't take a run now, in words (signed out, over its limit, Ollama down) */
  why?: string
  /** its models: none listed means the tool can't tell (a Copilot that never ran here), so only its default can be had */
  models: Option[]
  /** what the account runs for this work when not picked by hand (what Auto would use there) */
  default?: string
  /** how much of its session and week is used, and when they start over; `until`: when it can take work again */
  windows?: Partial<Record<'five' | 'seven', Usage['five']>>
  until?: number
}
export type Auto = { account: ProviderId; model?: string }
export type Refused = {
  ok: false
  status: 422
  code: 'unknown-account' | 'wrong-provider' | 'signed-out' | 'unknown-model' | 'no-model-pick' | 'nothing-usable'
  error: string
}
export type Resolved = { ok: true; auto: boolean; account: ProviderId; model?: string } | Refused

/** The tool's name, in words (the account is "Claude", the tool Claude Code). */
export const TOOL: Record<Kind, string> = {
  claude: 'Claude Code',
  openai: 'Codex',
  gemini: 'Gemini',
  copilot: 'Copilot',
  llama: 'Ollama',
  opencode: 'opencode',
}
/** A few words on where a Claude model stands, beside its name. */
export const TIER: Record<string, string> = { opus: 'deepest', sonnet: 'balanced', haiku: 'fastest' }

const refuse = (code: Refused['code'], error: string): Refused => ({ ok: false, status: 422, code, error })

/** Whether a tool can be told a model for one run. Every kind starts with its model on the command line (Claude Code and
 *  Ollama `--model`, Codex `-m`, Gemini `-m` and Copilot `--model` over ACP), so all can; an account whose models can't
 *  be listed is held to its default (below), because a name could not be checked. */
export const takesModel = (a: AccountView) => a.models.length > 0

/**
 * What a run goes to: Auto as it is, unless the choice names an account, a provider or a model. Nothing is
 * started from a refused choice; the words say what to do instead.
 */
export function resolve(auto: Auto, choice: Choice | undefined, accounts: AccountView[]): Resolved {
  const same = { ok: true as const, auto: true, account: auto.account, model: auto.model }
  if (!choice || (!choice.account && !choice.provider && !choice.model)) return same
  const byId = (id: string) => accounts.find((a) => a.id === id)
  // which account: the one named; else the one Auto uses when it is of the provider; else the first of that provider that can run
  let acct: AccountView | undefined
  if (choice.account) {
    acct = byId(choice.account)
    if (!acct) return refuse('unknown-account', `There is no account called "${choice.account}".`)
    if (choice.provider && acct.kind !== choice.provider)
      return refuse('wrong-provider', `${acct.label} is ${TOOL[acct.kind]}, not ${TOOL[choice.provider]}.`)
  } else if (choice.provider) {
    const of = accounts.filter((a) => a.kind === choice.provider)
    if (!of.length) return refuse('unknown-account', `No ${TOOL[choice.provider]} account is set up.`)
    acct = of.find((a) => a.id === auto.account && a.usable) ?? of.find((a) => a.usable) ?? of[0]
  } else acct = byId(auto.account) // only a model: on the account Auto picks
  if (!acct) return refuse('unknown-account', 'Auto picks an account that is not set up.')
  if (!acct.usable)
    return refuse(
      'signed-out',
      `${acct.label} can't take a run now${acct.why ? `: ${acct.why}` : ''}. Pick another, or Auto.`,
    )
  if (!choice.model) {
    // an account alone: it runs what it would run for this work
    return { ok: true, auto: acct.id === auto.account, account: acct.id, model: acct.default }
  }
  if (!takesModel(acct))
    return refuse(
      'no-model-pick',
      `${acct.label} can't list its models, so a model can't be picked by hand there: pick the account alone, or Auto.`,
    )
  if (!acct.models.some((m) => m.id === choice.model))
    return refuse('unknown-model', `${acct.label} has no model "${choice.model}".`)
  return {
    ok: true,
    auto: acct.id === auto.account && choice.model === auto.model,
    account: acct.id,
    model: choice.model,
  }
}

/** A model in words: "Sonnet", "GPT-5 Codex"; its id when the account doesn't name it. */
export const modelLabel = (a: AccountView | undefined, id: string | undefined) =>
  !id ? undefined : (a?.models.find((m) => m.id === id)?.label ?? id)
/** "Claude Code · Sonnet": the tool, the account when its tool has several, the model. */
export function nameOf(a: AccountView, id: string | undefined, several: boolean) {
  const m = modelLabel(a, id)
  return `${TOOL[a.kind]}${several ? ` (${a.label})` : ''}${m ? ` · ${m}` : ''}`
}

export type ModelsView = {
  /** Advanced shows the picker; in Basic Auto is always used and nothing is listed */
  advanced: boolean
  /** why nothing can be sent for this repository now (no machine, or no account where it runs): the box is off, saying so */
  off?: string
  /** what Auto would pick right now for this work, so the picker can say "Auto (Sonnet via Claude Code)" */
  auto: { account: ProviderId; kind: Kind; model?: string; label: string }
  accounts: {
    id: ProviderId
    label: string
    kind: Kind
    tool: string
    usable: boolean
    why?: string
    takesModel: boolean
    default?: string
    windows?: AccountView['windows']
    until?: number
    models: (Option & { name: string })[]
  }[]
}

/** The picker's options from the real accounts (providers.ts, in server/routes/models.ts), as plain data. */
export function modelsView(advanced: boolean, auto: Auto, accounts: AccountView[], off?: string): ModelsView {
  const a = accounts.find((x) => x.id === auto.account)
  const several = (k: Kind) => accounts.filter((x) => x.kind === k).length > 1
  return {
    advanced,
    ...(off && { off }),
    auto: {
      account: auto.account,
      kind: a?.kind ?? 'claude',
      model: auto.model,
      label: a ? nameOf(a, auto.model, several(a.kind)) : auto.account,
    },
    accounts: advanced
      ? accounts.map((x) => ({
          id: x.id,
          label: x.label,
          kind: x.kind,
          tool: TOOL[x.kind],
          usable: x.usable,
          ...(x.why && { why: x.why }),
          takesModel: takesModel(x),
          ...(x.default && { default: x.default }),
          ...(x.windows && { windows: x.windows }),
          ...(x.until && { until: x.until }),
          models: x.models.map((m) => ({
            ...m,
            name: `${TOOL[x.kind]}${several(x.kind) ? ` (${x.label})` : ''} · ${m.label}`,
          })),
        }))
      : [],
  }
}

// --- carrying a validated pick from the route that took it to the run it starts
type Scope = { pick: Pick; used: boolean }
const scope = new AsyncLocalStorage<Scope>()
/**
 * Run `fn` (a route's work for one message) with a pick in force. `used` says afterwards whether a run was made that
 * took it: words told to a run already working, or held for a queued one, keep that run's model and leave it unused.
 */
export async function scoped<T>(pick: Pick | undefined, fn: () => T | Promise<T>): Promise<{ out: T; used: boolean }> {
  if (!pick) return { out: await fn(), used: false }
  const s: Scope = { pick, used: false }
  const out = await scope.run(s, async () => fn())
  return { out, used: s.used }
}
/** The pick of the message being handled, taken by the one place that makes a run from it (enqueue, enqueueExec). */
export function takenPick(): Pick | undefined {
  const s = scope.getStore()
  if (!s) return undefined
  s.used = true
  return s.pick
}
