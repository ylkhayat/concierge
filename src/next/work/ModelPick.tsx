// Who answers the message you are about to send, as ONE chip in the chat box's toolbar: "Auto", or the provider and its
// model ("Claude Code · Sonnet"), with how much of that account's session is used. It opens one menu of two sections:
// who answers (Auto, or one of your accounts, each with what is used of it and when it restarts), then on
// which model (that account's). Auto (the default) is what Settings routes to; a pick by hand is kept for the work that
// is open until Auto is picked again (useModelChoice.ts). Shown only in Advanced; in Basic Auto is always used.
//
// What can be picked is not a fixed list: it depends on the repository of what is open and on the machines that answer
// now (an account signed in only on a machine that is off, or not on any machine that repository runs on, is off, saying
// why). The server decides (GET /models?work&repo, server/routes/models.ts with machines.ts whyNowhere); this reads it
// again whenever the open item changes (its repository is in the query's key) and whenever the server says something
// moved (live.ts stales '/models' on each health beat: a machine joining or leaving, a sign-in, a limit). A pick kept in
// memory that stops being possible goes back to Auto at once; one the server keeps stays, and says why it can't run now
// (a run that starts meanwhile goes to the app's choice).
//
// Zero layout shift: the chip is there from the first paint saying "Auto", whether or not the list has loaded; it is
// the last-but-one of the toolbar's left cluster, so a longer name takes its room from the status line, never from a
// control. The menu is a popover over the page. `useSendable` is the same read for the frame: why nothing can be sent now.
import { useQuery } from '@tanstack/react-query'
import { Bot, Brain, Check, ChevronDown, Gem, Cpu, Server, Terminal, type LucideIcon } from 'lucide-react'
import { useEffect } from 'react'
import { Menu, type MenuItem } from '../../design/Menu.tsx'
import { api } from '../../lib.ts'
import { chipOf, sectionsOf, type ChipRow } from '../dock/modelChip.ts'
import { headingOf, seatNow, stillThere, type Kind, type ModelsView } from './modelPick.ts'
import type { ModelPickState } from './useModelChoice.ts'

const ICON: Record<Kind, LucideIcon> = {
  claude: Brain,
  openai: Terminal,
  gemini: Gem,
  copilot: Bot,
  llama: Server,
  opencode: Cpu,
}
// a row that is not the chosen one keeps the mark's room, so every label of a section starts at one x
const NoMark = (() => <svg aria-hidden className="size-3.5 shrink-0" />) as unknown as LucideIcon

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
    if (!model.own && !stillThere(model.choice, data)) model.setChoice(undefined)
  }, [data, model])
  if (model.basic) return null
  const chip = chipOf(data, model.choice)
  const Icon = chip.kind ? ICON[chip.kind] : Cpu
  const { who, model: models, why } = sectionsOf(data, model.choice)
  const { share, says } = seatNow(data, model.choice)
  const row = (r: ChipRow, rest: LucideIcon): MenuItem => ({
    id: r.id,
    label: r.label,
    icon: r.on ? Check : rest,
    hint: r.disabled && r.id.startsWith('model:') ? why : r.hint,
    disabled: r.disabled,
    onSelect: () => model.setChoice(r.choice),
  })
  return (
    <Menu
      variant="chip"
      data-size="md"
      data-look="ghost"
      side="top"
      align="start"
      label={`Model: ${chip.label}${says ? `, ${says}` : ''}`}
      tip={model.own?.error ?? says}
      keys={keys}
      disabled={!!data?.off}
      className={`dock-model ${className}`}
      items={[
        { heading: headingOf(model.own?.covers) },
        ...who.map((r) => row(r, r.kind ? ICON[r.kind] : Cpu)),
        { heading: 'On which model' },
        ...models.map((r) => row(r, NoMark)),
      ]}
    >
      <Icon aria-hidden />
      <span className="chip-text">{chip.label}</span>
      {share && <span className="tabular-nums text-fg-4">{share}</span>}
      <ChevronDown aria-hidden className="text-fg-4" />
    </Menu>
  )
}
