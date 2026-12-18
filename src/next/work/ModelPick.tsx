// Who answers the message you are about to send, as two dropdowns in the chat box's control row: the provider (Auto, or
// one of your accounts by its tool) and the model (that account's). Auto (the default) is what Settings routes to; a pick
// by hand is for this message only. Shown only in Advanced; in Basic it renders nothing and Auto is always used.
//
// What can be picked is not a fixed list: it depends on the repository of what is open and on the machines that answer
// now (an account signed in only on a machine that is off, or not on any machine that repository runs on, is off, saying
// why). The server decides (GET /models?work&repo, server/routes/models.ts with machines.ts whyNowhere); this reads it
// again whenever the open item changes (its repository is in the query's key) and whenever the server says something
// moved (live.ts stales '/models' on each health beat: a machine joining or leaving, a sign-in, a limit). A pick that
// stops being possible goes back to Auto at once, so what the box shows is always something that can be sent.
//
// Zero layout shift: both buttons have one fixed width from the first paint, whatever they say and whether the list has
// loaded; the lists are popovers over the page. `useSendable` is the same read for the frame: why nothing can be sent now.
import { useQuery } from '@tanstack/react-query'
import { Bot, Brain, Gem, Server, Sparkles, Terminal, type LucideIcon } from 'lucide-react'
import { useEffect } from 'react'
import { Select, type SelectOption } from '../../design/Menu.tsx'
import { api } from '../../lib.ts'
import { AUTO, ITS_OWN, modelsOf, providersOf, stillThere, viaOf, type Kind, type ModelsView } from './modelPick.ts'
import type { ModelPickState } from './useModelChoice.ts'

const ICON: Record<Kind, LucideIcon> = { claude: Brain, openai: Terminal, gemini: Gem, copilot: Bot, llama: Server }

type Work = 'review' | 'revise' | 'exec'
/** What the server lists for this work and repository, kept fresh (the comment on top says by what). */
function useModels(work: Work, repo: string | undefined, on: boolean) {
  return useQuery<ModelsView>({
    queryKey: ['/models', work, repo ?? ''],
    queryFn: () => api(`/models?work=${work}${repo ? `&repo=${encodeURIComponent(repo)}` : ''}`),
    staleTime: 30_000,
    enabled: on,
  }).data
}
/** Why nothing can be sent for this repository now (no machine can work on it, or no account runs where it does); none when something can. */
export const useSendable = (work: Work, repo: string | undefined) => useModels(work, repo, !!repo)?.off

export function ModelPick({
  model,
  work = 'revise',
  repo,
  keys,
  className = '',
}: {
  model: ModelPickState
  work?: Work
  repo?: string
  keys?: string
  className?: string
}) {
  const data = useModels(work, repo, !model.basic)
  // a choice kept from before that can't be had now (the account signed out, its machine went off, another repository
  // is open where it doesn't run) is Auto again
  useEffect(() => {
    if (!stillThere(model.choice, data)) model.setChoice(undefined)
  }, [data, model])
  if (model.basic) return null
  const off = !!data?.off
  const who: SelectOption<string>[] = providersOf(data).map((r) => ({
    value: r.value,
    label: r.label,
    ...(r.disabled ? { hint: r.hint } : { aside: r.hint }),
    disabled: r.disabled,
    icon: r.kind && r.value !== AUTO ? ICON[r.kind] : Sparkles,
  }))
  const { rows, fixed } = modelsOf(data, model.choice)
  const account = model.choice?.account
  return (
    <span className={`flex shrink-0 items-center gap-1 ${className}`}>
      <Select
        label="Provider"
        size="sm"
        value={account && who.some((o) => o.value === account) ? account : AUTO}
        options={who}
        onChange={(v) => model.setChoice(v === AUTO ? undefined : { account: v })}
        className="w-32 shrink-0"
        side="top"
        keys={keys}
        disabled={off}
        tip={
          off
            ? undefined
            : account
              ? 'This message runs on the provider you picked. Auto goes back to Settings’ choice.'
              : data
                ? `Auto: ${viaOf(data.auto.label)}, as Settings routes it. Pick who answers this message.`
                : 'Auto: as Settings routes it. Pick who answers this message.'
        }
      />
      <Select
        label="Model"
        size="sm"
        value={model.choice?.model ?? ITS_OWN}
        options={rows.map((r) => ({ value: r.value, label: r.label, aside: r.hint }))}
        onChange={(v) => account && model.setChoice(v === ITS_OWN ? { account } : { account, model: v })}
        className="w-32 shrink-0"
        side="top"
        disabled={off || fixed}
        tip={
          off
            ? undefined
            : fixed
              ? account
                ? 'This provider runs its own model'
                : 'Auto picks the model too'
              : 'The model this message runs on'
        }
      />
    </span>
  )
}
