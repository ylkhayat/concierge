// The model dropdown for the chat box's control row: which account and model answers the message you are about to send.
// Auto (the default) is what Settings routes to; picking by hand is for this message only. Shown only in Advanced; in
// Basic it renders nothing and Auto is always used (src/level.ts useBasic).
//
// Mount it with its hook (useModelChoice.ts, where how the send request takes the choice is written down):
//
//   const model = useModelChoice(item.id)
//   <ModelPick model={model} work="revise" repo={pr.repo} keys="m" />
//
// props
//   model  what useModelChoice(id) returned: the choice, its setter, the request field, whether it is Basic
//   work   what the message starts, so Auto names the account that work would go to now: 'review' (someone else's PR),
//          'revise' (your PR, the default) or 'exec' (a ticket)
//   repo   the repository, for a repository kept to one account
//   keys   its shortcut when the composer binds one (shown in the tip; this file binds none)
//   className  layout only (margins); the width is fixed here
//
// Zero layout shift: the button is one fixed width (w-48) in Advanced from the first paint, whatever it says and whether
// the list has loaded, so changing the choice moves nothing; the list is a popover over the page. Rows grouped by the
// tool (Claude Code, Codex, Gemini, Copilot, Ollama), Auto first with what it would pick now at the row's end.
import { useQuery } from '@tanstack/react-query'
import { Bot, Brain, Gem, Server, Sparkles, Terminal, type LucideIcon } from 'lucide-react'
import { useEffect } from 'react'
import { Select, type SelectOption } from '../../design/Menu.tsx'
import { api } from '../../lib.ts'
import { AUTO, choiceOf, rowsOf, stillThere, valueOf, viaOf, type Kind, type ModelsView } from './modelPick.ts'
import type { ModelPickState } from './useModelChoice.ts'

const ICON: Record<Kind, LucideIcon> = { claude: Brain, openai: Terminal, gemini: Gem, copilot: Bot, llama: Server }

export function ModelPick({
  model,
  work = 'revise',
  repo,
  keys,
  className = '',
}: {
  model: ModelPickState
  work?: 'review' | 'revise' | 'exec'
  repo?: string
  keys?: string
  className?: string
}) {
  const { data } = useQuery<ModelsView>({
    queryKey: ['/models', work, repo ?? ''],
    queryFn: () => api(`/models?work=${work}${repo ? `&repo=${encodeURIComponent(repo)}` : ''}`),
    staleTime: 30_000,
    enabled: !model.basic,
  })
  // a choice kept from before that is not offered now (the account signed out, was removed) is Auto again
  useEffect(() => {
    if (!stillThere(model.choice, data)) model.setChoice(undefined)
  }, [data, model])
  if (model.basic) return null
  const options: SelectOption<string>[] = rowsOf(data).map((r) => ({
    value: r.value,
    label: r.label,
    // a quiet word on the row's line; why an account is off goes under its name instead, so the name is never cut
    ...(r.disabled ? { hint: r.hint } : { aside: r.hint }),
    disabled: r.disabled,
    group: r.group,
    short: r.short,
    icon: r.kind && r.value !== AUTO ? ICON[r.kind] : Sparkles,
  }))
  const now = valueOf(model.choice)
  const chosen = options.find((o) => o.value === now)
  return (
    <Select
      label="Model"
      size="sm"
      value={chosen ? now : AUTO}
      options={options}
      onChange={(v) => model.setChoice(choiceOf(v))}
      className={`w-48 shrink-0 ${className}`}
      side="top"
      keys={keys}
      tip={
        model.choice
          ? `This message runs on ${chosen?.short ?? 'your pick'}. Auto goes back to Settings' choice.`
          : data
            ? `Auto: ${viaOf(data.auto.label)}, as Settings routes it. Pick a model for this message.`
            : 'Auto: as Settings routes it. Pick a model for this message.'
      }
    />
  )
}
