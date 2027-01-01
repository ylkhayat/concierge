// What the model picker knows, without a screen: the shape GET /models answers (server/modelChoice.ts ModelsView), the
// choice a person makes, the request field it becomes, and the options the dropdown lists. Kept apart from the
// component and the hook so it is tested as plain functions (modelPick.test.ts).
//
// Auto (no choice) is the default and the only thing Basic ever uses: Concierge picks the account and the model from
// Settings. A choice on a pull request, a ticket or a plan is that work's, kept by the server until it is Auto again
// (server/ownPick.ts); anywhere else (the assistant, a plan not made yet) it is kept here and goes with the message.
import { nearest, pct, seatSays, type Windows } from '../../accountWords.ts'

export type Kind = 'claude' | 'openai' | 'llama' | 'copilot' | 'gemini' | 'opencode'
export type ModelsView = {
  advanced: boolean
  /** why nothing can be sent for this repository now (no machine, or no account where it runs) */
  off?: string
  auto: { account: string; kind: Kind; model?: string; label: string }
  accounts: {
    id: string
    label: string
    kind: Kind
    tool: string
    usable: boolean
    why?: string
    takesModel: boolean
    default?: string
    windows?: Windows
    until?: number
    models: { id: string; label: string; tier?: string; name: string }[]
  }[]
}
/** A pick by hand: an account and, when it has a list, one of its models. None: Auto. */
export type ModelChoice = { account: string; model?: string } | undefined

/** What goes in the send request for a choice: `{ model: { account, model } }`, to spread in; nothing for Auto, and
 *  nothing at all in Basic, whatever was chosen before. */
export const bodyOf = (
  choice: ModelChoice,
  basic: boolean,
): { model: { account: string; model?: string } } | undefined =>
  !choice || basic ? undefined : { model: { account: choice.account, ...(choice.model && { model: choice.model }) } }

export const AUTO = 'auto'
const SEP = '\t'
/** A choice as the dropdown's value, and back. */
export const valueOf = (c: ModelChoice) => (c ? `${c.account}${SEP}${c.model ?? ''}` : AUTO)
export const choiceOf = (v: string): ModelChoice => {
  if (v === AUTO) return undefined
  const [account, model] = v.split(SEP)
  return model ? { account, model } : { account }
}

/** An account in a word: its tool, or its own name where that tool has several. */
export const nameOf = (v: ModelsView, a: ModelsView['accounts'][number]) =>
  v.accounts.some((x) => x.kind === a.kind && x.id !== a.id) ? a.label : a.tool

export type Row = {
  value: string
  label: string
  /** a quiet line beside or under it */
  hint?: string
  disabled?: boolean
  kind?: Kind
}

/**
 * The first dropdown, who answers: Auto with what it would pick now beside it, then each account by name, with what is
 * used of it and when that restarts. One that can't take this work now (signed out, at its limit, not on a machine this
 * repository runs on, that machine off) is listed off, saying why: the list is what exists, the state is what is true now.
 */
export function providersOf(v: ModelsView | undefined): Row[] {
  if (!v) return [{ value: AUTO, label: 'Auto' }]
  const lead = v.accounts.find((a) => a.id === v.auto.account),
    model = v.auto.label.split(' · ')[1]
  const hint = lead ? [nameOf(v, lead), model].filter(Boolean).join(' · ') : v.auto.label
  return [
    { value: AUTO, label: 'Auto', hint, kind: v.auto.kind },
    ...v.accounts.map((a): Row => ({
      value: a.id,
      label: nameOf(v, a),
      kind: a.kind,
      ...(!a.usable && { disabled: true }),
      hint: seatSays(a),
    })),
  ]
}

/** No model named: the account runs what it would for this work. */
export const ITS_OWN = ''
/**
 * The second dropdown, on which model: the chosen account's own default first (named), then its models. With Auto, or an
 * account that can't list its models, there is nothing to choose: one row saying what will run, and `fixed`.
 */
export function modelsOf(v: ModelsView | undefined, c: ModelChoice): { rows: Row[]; fixed: boolean } {
  const a = c && v?.accounts.find((x) => x.id === c.account)
  if (!a) {
    const auto = v?.accounts.find((x) => x.id === v.auto.account)
    const name = auto?.models.find((m) => m.id === v?.auto.model)?.label ?? v?.auto.model
    return { rows: [{ value: ITS_OWN, label: name ?? 'Auto' }], fixed: true }
  }
  const own = a.models.find((m) => m.id === a.default)?.label ?? a.default
  const first: Row = { value: ITS_OWN, label: own ? `Default (${own})` : 'Default' }
  if (!a.takesModel) return { rows: [first], fixed: true }
  return { rows: [first, ...a.models.map((m): Row => ({ value: m.id, label: m.label, hint: m.tier }))], fixed: false }
}

/** Whether a kept choice still exists in what the server lists now (an account signed out or removed meanwhile): a
 *  choice that is gone is Auto again, rather than a send the server refuses. */
export const stillThere = (c: ModelChoice, v: ModelsView | undefined) =>
  !c ||
  !v ||
  v.accounts.some((a) => a.id === c.account && a.usable && (!c.model || a.models.some((m) => m.id === c.model)))

/** The account that would answer: how much is used of it, beside the chip's name ("41%"), and all there is to say of it. */
export function seatNow(v: ModelsView | undefined, c: ModelChoice): { share?: string; says?: string } {
  const a = v?.accounts.find((x) => x.id === (c?.account ?? v.auto.account))
  if (!v || !a) return {}
  const n = nearest(a.windows, Date.now())
  return { share: n && pct(n.w.used), says: [nameOf(v, a), seatSays(a)].filter(Boolean).join(': ') }
}

/** What a choice is kept for on the server, from the key of what is open; none: it has no work of its own yet. */
export const workKeyOf = (subject: string): string | undefined => {
  if (subject === 'plan:new' || /^(app|design):/.test(subject)) return undefined
  if (subject.startsWith('plan:')) return subject
  return subject.includes('#') ? `pr:${subject}` : `ticket:${subject}`
}

/** What the pick of a piece of work is for, as the menu's heading: "Who answers on #12, #14 and AI-3". */
export function headingOf(covers: string[] | undefined): string {
  if (!covers?.length) return 'Who answers'
  const shown = covers.length > 4 ? [...covers.slice(0, 3), `${covers.length - 3} more`] : covers
  return `Who answers on ${shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}` : shown[0]}`
}

// --- the choices made where there is no work to keep them on, by page, in memory only
const kept = new Map<string, ModelChoice>()
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((f) => f())
export const keptFor = (id: string): ModelChoice => kept.get(id)
export function keep(id: string, c: ModelChoice) {
  if (valueOf(kept.get(id)) === valueOf(c)) return
  if (c) kept.set(id, c)
  else kept.delete(id)
  tell()
}
/** Every choice back to Auto: what Basic does. */
export function forgetAll() {
  if (!kept.size) return
  kept.clear()
  tell()
}
export function subscribe(f: () => void) {
  listeners.add(f)
  return () => void listeners.delete(f)
}
