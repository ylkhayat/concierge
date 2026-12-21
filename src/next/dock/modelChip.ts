// What the model chip in the chat box says, and the rows of its one menu (ModelPick.tsx draws them). Pure (modelChip.test.ts).
// The chip is one line: "Auto", or the provider and, when one is picked, its model ("Claude Code · Sonnet"). The menu
// is two sections, who answers and on which model, each row one line; the chosen row of each is marked.
import {
  AUTO,
  ITS_OWN,
  modelsOf,
  providersOf,
  type Kind,
  type ModelChoice,
  type ModelsView,
} from '../work/modelPick.ts'

export type ChipRow = {
  id: string
  label: string
  hint?: string
  disabled?: boolean
  on: boolean
  kind?: Kind
  choice: ModelChoice
}

/** The chip's words and whose mark it wears (none: Auto's). */
export function chipOf(v: ModelsView | undefined, c: ModelChoice): { label: string; kind?: Kind } {
  const who = c && providersOf(v).find((r) => r.value === c.account)
  if (!c || !who) return { label: 'Auto' }
  const model = c.model && modelsOf(v, c).rows.find((r) => r.value === c.model)?.label
  return { label: model ? `${who.label} · ${model}` : who.label, kind: who.kind }
}

/** The menu's two sections. A section with nothing to choose (Auto, or a provider that runs its own model) is one row, off, saying what runs. */
export function sectionsOf(
  v: ModelsView | undefined,
  c: ModelChoice,
): { who: ChipRow[]; model: ChipRow[]; why?: string } {
  const account = c && providersOf(v).some((r) => r.value === c.account) ? c.account : undefined
  const who = providersOf(v).map((r): ChipRow => ({
    id: `who:${r.value}`,
    label: r.label,
    hint: r.hint,
    disabled: r.disabled,
    on: r.value === (account ?? AUTO),
    kind: r.value === AUTO ? undefined : r.kind,
    choice: r.value === AUTO ? undefined : { account: r.value },
  }))
  const { rows, fixed } = modelsOf(v, c)
  const model = rows.map((r): ChipRow => ({
    id: `model:${r.value}`,
    label: r.label,
    hint: r.hint,
    disabled: fixed,
    on: r.value === (c?.model ?? ITS_OWN),
    choice: account ? (r.value === ITS_OWN ? { account } : { account, model: r.value }) : undefined,
  }))
  return {
    who,
    model,
    ...(fixed && { why: account ? 'This provider runs its own model' : 'Auto picks the model too' }),
  }
}
