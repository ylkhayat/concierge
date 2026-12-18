// The chat frame's modes, in one table (ChatFrame.tsx draws them). The box is the same box in every mode: same place, same
// size, same rows. A mode changes only its tint (the border, the glow and the Send button take it, over 200ms), its label
// and placeholder, and which of its controls are lit. A control that a mode does not light keeps its room (it is only
// dimmed and inert), so no mode switch ever moves anything. Pure, so it is tested on its own (chatModes.test.ts).
import {
  Activity,
  Compass,
  BookOpen,
  FileText,
  History,
  Layers,
  LayoutDashboard,
  ListChecks,
  Palette,
  Shapes,
  SquareKanban,
  Waypoints,
  Workflow,
  type LucideIcon,
} from 'lucide-react'

/** What a mode asks of the page's tabs: the three slides and the panes beside them (Check, Stack, Domain, and the ones
 *  that open from a menu or a link: the description, the ticket, how it changed direction). */
export type ModeId =
  | 'activity'
  | 'board'
  | 'explain'
  | 'check'
  | 'stack'
  | 'domain'
  | 'description'
  | 'ticket'
  | 'turns'
  | 'plan'
  | 'design'
  | 'app'
  | 'conductor'
/** Each control of the box's header row, right side: where your words go, the answer link, the publishing switch, the
 *  model, the keys. The model's slot is filled by the model switcher (ChatFrame.tsx MODEL_SLOT); absent in Basic. */
export type Control = 'to' | 'ask' | 'publish' | 'model' | 'hints'
/** The tints are tokens (tokens.css `--tint-<name>`). */
export type Tint = 'agent' | 'board' | 'explain' | 'check' | 'stack' | 'domain' | 'design' | 'conductor'

export type Mode = {
  id: ModeId
  label: string // the chip at the left of the box's header row
  icon: LucideIcon
  tint: Tint
  placeholder: string // what the empty box says (the page's own words for answering, a closed PR and the handed ticket win over it)
  controls: readonly Control[] // the ones lit in this mode
}

const ALL: readonly Control[] = ['to', 'ask', 'publish', 'model', 'hints']
export const MODES: Record<ModeId, Mode> = {
  activity: {
    id: 'activity',
    label: 'Activity',
    icon: Activity,
    tint: 'agent',
    placeholder: 'Tell the agent…',
    controls: ALL,
  },
  board: {
    id: 'board',
    label: 'Board',
    icon: LayoutDashboard,
    tint: 'board',
    placeholder: 'Ask about the board…',
    controls: ALL,
  },
  explain: {
    id: 'explain',
    label: 'Explain',
    icon: BookOpen,
    tint: 'explain',
    placeholder: 'Ask about this change…',
    controls: ['to', 'ask', 'model', 'hints'],
  },
  check: {
    id: 'check',
    label: 'Check',
    icon: ListChecks,
    tint: 'check',
    placeholder: 'Ask about a finding…',
    controls: ['to', 'ask', 'publish', 'model', 'hints'],
  },
  stack: {
    id: 'stack',
    label: 'Stack',
    icon: Layers,
    tint: 'stack',
    placeholder: 'Tell the stack’s agent…',
    controls: ['to', 'ask', 'publish', 'model', 'hints'],
  },
  domain: {
    id: 'domain',
    label: 'Domain',
    icon: Shapes,
    tint: 'domain',
    placeholder: 'Ask about the domain…',
    controls: ['to', 'ask', 'model', 'hints'],
  },
  description: {
    id: 'description',
    label: 'Description',
    icon: FileText,
    tint: 'explain',
    placeholder: 'Ask about the description…',
    controls: ['to', 'ask', 'model', 'hints'],
  },
  ticket: {
    id: 'ticket',
    label: 'Ticket',
    icon: SquareKanban,
    tint: 'stack',
    placeholder: 'Ask about the ticket…',
    controls: ['to', 'ask', 'model', 'hints'],
  },
  turns: {
    id: 'turns',
    label: 'Direction',
    icon: History,
    tint: 'explain',
    placeholder: 'Ask about the turns…',
    controls: ['to', 'ask', 'model', 'hints'],
  },
  // a plan (Plans, src/plans/view.tsx) and a new plan: words go to the planner, which drafts changes on the plan. Where they go is
  // said (not chosen), no model switcher yet (the planner's route takes none), and no publishing: the plan is applied from its page
  plan: {
    id: 'plan',
    label: 'Plan',
    icon: Waypoints,
    tint: 'stack',
    placeholder: 'Tell the planner…',
    controls: ['to', 'hints'],
  },
  // Design (src/next/design/dock.ts): words go to the designer (what the screens or the tokens should show, or a change that comes back
  // as a PR). Where they go is said, no model switcher (the design routes take none), no publishing: a PR is made from the page
  design: {
    id: 'design',
    label: 'Design',
    icon: Palette,
    tint: 'design',
    placeholder: 'Tell the designer…',
    controls: ['to', 'hints'],
  },
  // where no page has the box (the lists, Agents, Standup…): it goes places ("/", "open PR 104") and asks the assistant
  // (src/next/dock/assistant.ts); the model switcher (Advanced) is the assistant's
  app: {
    id: 'app',
    label: 'Ask or go',
    icon: Compass,
    tint: 'agent',
    placeholder: 'Ask anything, or go: type / for places, or say “open PR 104”',
    controls: ['to', 'model', 'hints'],
  },
  // the dock's "Send to: Conductor" (src/next/conductor): words are a goal, a plan is drafted for you to approve. The plan, its
  // Approve and its Stop everything are the card above the box (ConductorCard.tsx), so the box lights only where it goes and the keys
  conductor: {
    id: 'conductor',
    label: 'Conductor',
    icon: Workflow,
    tint: 'conductor',
    placeholder: 'Say what to get done: “ship AI-1659”, “review my queue”…',
    controls: ['to', 'hints'],
  },
}
export const TINTS: readonly Tint[] = ['agent', 'board', 'explain', 'check', 'stack', 'domain', 'design', 'conductor']

/** The mode of what is shown: the pane that is open, else the slide. A pane the table does not know (a stack's own tabs)
 *  is the stack's mode. */
export function modeOf(slide: string, pane?: string): Mode {
  const id = pane ?? slide
  return MODES[id as ModeId] ?? MODES.stack
}

/** The controls a mode leaves unlit, as the frame says them (`data-off`): CSS dims those and keeps their room. */
export const offOf = (m: Mode): string =>
  (['to', 'ask', 'publish', 'model', 'hints'] as const).filter((c) => !m.controls.includes(c)).join(' ')
