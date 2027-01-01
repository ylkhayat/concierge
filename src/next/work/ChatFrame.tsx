// The chat frame: the app's one chat box, the same in every mode. One place (the foot of the pane it serves), one width
// (the dock column: `.dock-col`, the edges the board lane and any card over it share), one structure:
//   [ To  who gets them ▾   what that does                                               ]   <- the To line (dock/ToLine.tsx)
//   [ your words, growing upward over the page                                          ]   <- the field
//   [ why them, or what Send answers             model ▾ · publish · ? · Send           ]   <- the foot
// Words that wait for an agent to stop stand in a line over it, in the same stack.
// The mode (chatModes.ts) changes the placeholder and which controls are lit (`data-off` hides the ones it does not
// light, keeping their room); it changes no colour: the box is neutral in every mode. Answering the agent's question and
// "Pick for me" are states of this box, not other boxes. The composer inside (components/NextSteps.tsx) is the page's,
// kept alive with it across tabs and modes; its look is in ../dock/dock.css.
import { createContext, useContext, useRef, type ReactNode } from 'react'
import { Button } from '../../design/Button.tsx'
import { openRepoSettings } from '../../away.ts'
import { AskNow, BesideSend, StopNow, ModelBody, ModelSlot, OffNow } from '../../components/NextSteps.tsx'
import { useLists } from '../../live.ts'
import { isPlanKey } from '../../plans/dock.ts'
import { isDesignKey } from '../design/dock.ts'
import { PUBLISH_KEY, PublishSwitch } from '../../components/PublishSwitch.tsx'
import { focusDock } from '../dock/dom.ts'
import { DockHooksContext } from '../dock/hooks.ts'
import type { Asked } from '../dock/parts.tsx'
import { offOf, type Mode } from './chatModes.ts'
import { ModelPick, useSendable } from './ModelPick.tsx'
import { useModelChoice, type ModelPickState } from './useModelChoice.ts'

/** SLOT for the model switcher (<ModelPick /> with useModelChoice). Mount it here, nowhere else: the composer draws
 *  whatever this holds in the toolbar's left cluster, after where the words go, in Advanced only. Null (Basic, or not built yet): the control is not drawn and the row keeps its shape. */
const MODEL_SLOT: ReactNode = <PickHere />
// what the page's item is, for the dropdown: Auto names the account its work goes to ('owner/repo#12' is a PR, else a ticket)
const Picked = createContext<{ model: ModelPickState; work: 'review' | 'revise' | 'exec'; repo?: string } | undefined>(
  undefined,
)
function PickHere() {
  const p = useContext(Picked)
  return p && <ModelPick model={p.model} work={p.work} repo={p.repo} />
}

export function ChatFrame({
  subject,
  mode,
  basic,
  ask,
  stop,
  held,
  box,
}: {
  subject: string // the PR or ticket shown: the model picked is kept for it
  mode: Mode
  basic: boolean
  ask?: { q: string; on: boolean; set: (on: boolean) => void } // what the agent asked: while `on` the box is its answer box
  stop?: ReactNode // Stop, with its word, before the box's controls (the agent is running)
  held?: string // why no machine can work on its application now: the box stays, off, and says so in its header
  box: ReactNode // the composer
}) {
  const over = useContext(DockHooksContext)?.desk?.over
  const model = useModelChoice(subject)
  const now = useRef(model)
  now.current = model
  const pr = subject.includes('#')
  // the repository of what is open: a pull request's is in its id, a ticket's is the one its work goes to. What can
  // answer depends on it and on the machines that answer now (ModelPick.tsx), so both follow the open item
  const ticket = !pr && !subject.startsWith('app:') && !isPlanKey(subject) && !isDesignKey(subject)
  const ticketRepo = useLists((_, exec) => (ticket ? exec?.tickets.find((t) => t.id === subject)?.repo : undefined))
  const picked = {
    model,
    // (a planner's work is a reader's: its account is the one reviews go to)
    work: pr ? ('revise' as const) : isPlanKey(subject) ? ('review' as const) : ('exec' as const),
    repo: pr ? subject.split('#')[0] : (ticketRepo ?? undefined),
  }
  // nothing can be sent now: the page's own word on its machines (held), else the server's on machines and accounts
  const cant = useSendable(picked.work, picked.repo)
  const why = held ?? cant
  const off = why
    ? {
        why,
        fix: /^no account/.test(why) ? undefined : (
          <Button variant="ghost" size="sm" onClick={openRepoSettings}>
            Repository settings
          </Button>
        ),
      }
    : undefined
  // the switch between answering and telling, as the Send-to chip reads it: the focus stays in the box
  const asked: Asked | undefined = ask && {
    ...ask,
    set: (on) => {
      ask.set(on)
      requestAnimationFrame(() => focusDock('mode'))
    },
  }
  return (
    <Picked.Provider value={picked}>
      <ModelBody.Provider value={() => now.current.body}>
        <footer
          className="dock chat-frame"
          data-mode={mode.id}
          data-off={offOf(mode) || undefined}
          data-basic={basic ? '' : undefined}
        >
          <StopNow.Provider value={stop}>
            <BesideSend.Provider
              value={basic ? <></> : <PublishSwitch size="md" keys={PUBLISH_KEY} className="work-publish" />}
            >
              <ModelSlot.Provider value={basic ? null : MODEL_SLOT}>
                <AskNow.Provider value={asked}>
                  <div className="work-foot-in dock-col">
                    <OffNow.Provider value={off}>
                      <div className="work-stack">
                        {over}
                        <div
                          className="work-box"
                          data-off-now={off ? '' : undefined}
                          data-asking={ask?.on ? '' : undefined}
                          role={ask?.on ? 'group' : undefined}
                          aria-label={ask?.on ? `Your answer to the agent’s question: ${ask.q}` : undefined}
                        >
                          {box}
                        </div>
                      </div>
                    </OffNow.Provider>
                  </div>
                </AskNow.Provider>
              </ModelSlot.Provider>
            </BesideSend.Provider>
          </StopNow.Provider>
        </footer>
      </ModelBody.Provider>
    </Picked.Provider>
  )
}
