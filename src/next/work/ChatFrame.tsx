// The chat frame: the app's one chat box, under the whole stage of the work page, the same in every mode. One place (the
// foot of the main column), one width (the page's content column: it starts where the title and the tabs start and ends
// where the header's controls end), one structure:
//   [ mode chip · send-to / the question ............ answer link · publish · model · ? ]   <- header row
//   [ your words (growing upward, over the page)                                 [Send] ]   <- the input and its slot
// The mode (chatModes.ts) sets `data-mode`: CSS turns that into the tint (200ms), and `data-off` dims the controls the mode
// does not light, keeping their room. Answering ("Answer") and "Pick for me" are states of this box, not other boxes. The
// composer inside (components/NextSteps.tsx) is the page's, kept alive with it across tabs and modes (it is never under a
// pane); pages kept alive behind (Open.tsx) draw the same frame in the same place.
import { CloudOff, PenLine, Reply } from 'lucide-react'
import { createContext, useContext, useRef, type ReactNode, type RefObject } from 'react'
import { Button } from '../../design/Button.tsx'
import { openRepoSettings } from '../../away.ts'
import { BesideAsk, BesideSend, InsteadOfSend, ModeChip, ModelBody, ModelSlot } from '../../components/NextSteps.tsx'
import { PUBLISH_KEY, PublishSwitch } from '../../components/PublishSwitch.tsx'
import { offOf, type Mode } from './chatModes.ts'
import { ModelPick } from './ModelPick.tsx'
import { useModelChoice, type ModelPickState } from './useModelChoice.ts'

/** SLOT for the model switcher (branch feat/model-pick: <ModelPick /> with useModelChoice). Mount it here, nowhere else: the
 *  composer draws whatever this holds in the header row, right side, between the publishing switch and the "?" keys, in
 *  Advanced only. Null (Basic, or not built yet): the control is not drawn and the row keeps its shape. */
const MODEL_SLOT: ReactNode = <PickHere />
// what the page's item is, for the dropdown: Auto names the account its work goes to ('owner/repo#12' is a PR, else a ticket)
const Picked = createContext<{ model: ModelPickState; work: 'revise' | 'exec'; repo?: string } | undefined>(undefined)
function PickHere() {
  const p = useContext(Picked)
  return p && <ModelPick model={p.model} work={p.work} repo={p.repo} />
}

export function ChatFrame({
  frame,
  subject,
  mode,
  label,
  basic,
  ask,
  stop,
  held,
  box,
}: {
  frame: RefObject<HTMLElement | null> // the page (the box's field is found from it)
  subject: string // the PR or ticket shown: the model picked is kept for it
  mode: Mode
  label?: string // what the page calls the mode (its tab's name: 'Experience' for the domain of a designer)
  basic: boolean
  ask?: { q: string; on: boolean; set: (on: boolean) => void } // what the agent asked: while `on` the box is its answer box
  stop?: ReactNode // Stop, where Send is while the box is empty (the agent is running)
  held?: string // why no machine can work on its application now: the box says so instead
  box: ReactNode // the composer
}) {
  const model = useModelChoice(subject)
  const now = useRef(model)
  now.current = model
  const pr = subject.includes('#')
  const picked = {
    model,
    work: pr ? ('revise' as const) : ('exec' as const),
    repo: pr ? subject.split('#')[0] : undefined,
  }
  return (
    <Picked.Provider value={picked}>
      <ModelBody.Provider value={() => now.current.body}>
        <footer className="work-foot chat-frame" data-mode={mode.id} data-off={offOf(mode) || undefined}>
          <InsteadOfSend.Provider value={stop}>
            <BesideSend.Provider value={basic ? <></> : <PublishSwitch keys={PUBLISH_KEY} className="work-publish" />}>
              <ModelSlot.Provider value={basic ? null : MODEL_SLOT}>
                <ModeChip.Provider
                  value={
                    <span className="work-mode" data-chip>
                      <mode.icon aria-hidden className="size-3.5 shrink-0" />
                      <span>{label ?? mode.label}</span>
                    </span>
                  }
                >
                  <BesideAsk.Provider
                    value={
                      ask ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={ask.on ? PenLine : Reply}
                          label={ask.on ? 'Tell the agent something else instead' : 'Answer its question instead'}
                          className="work-ask-switch"
                          onClick={() => {
                            ask.set(!ask.on)
                            requestAnimationFrame(() =>
                              frame.current
                                ?.querySelector<HTMLTextAreaElement>('textarea[data-composer]')
                                ?.focus({ preventScroll: true }),
                            )
                          }}
                        />
                      ) : null
                    }
                  >
                    <div className="work-foot-in">
                      {held ? (
                        <p className="work-held">
                          <CloudOff aria-hidden className="size-3.5 shrink-0 text-wait-text" />
                          <span className="min-w-0 flex-1">
                            Actions are off: no machine can work on this now ({held}).
                          </span>
                          <Button variant="ghost" size="sm" className="work-held-go" onClick={openRepoSettings}>
                            Where it’s allowed
                          </Button>
                        </p>
                      ) : (
                        <div
                          className="work-box"
                          data-asking={ask?.on ? '' : undefined}
                          role={ask?.on ? 'group' : undefined}
                          aria-label={ask?.on ? `Your answer to the agent’s question: ${ask.q}` : undefined}
                        >
                          {box}
                        </div>
                      )}
                    </div>
                  </BesideAsk.Provider>
                </ModeChip.Provider>
              </ModelSlot.Provider>
            </BesideSend.Provider>
          </InsteadOfSend.Provider>
        </footer>
      </ModelBody.Provider>
    </Picked.Provider>
  )
}
