// Design's say in the dock: renders nothing, binds the app's one chat box to what is open in Design (a PR's captures, a
// repository's map, its components, its tokens) while that page is shown. The page keeps the log of the conversation and the live
// preview; the box is the shell's, the same node as on Work and Plans. Words go to the existing design routes through `ship`
// (a rejected send puts the words back in the box); the page's Stop stands where Send is while the box is empty and the agent works.
import { Square } from 'lucide-react'
import { useRef } from 'react'
import { useAct, type Act } from '../../act.ts'
import { api } from '../../lib.ts'
import { Btn } from '../../design/Button.tsx'
import { NextSteps } from '../../components/NextSteps.tsx'
import { useBasic } from '../../level.ts'
import { MODES } from '../work/chatModes.ts'
import { useRegisterDock } from '../dock/register.ts'
import { designKey, designOwner, placeholderOf, SENDS_TO, type DesignKind } from './dock.ts'

const LABEL: Record<DesignKind, string> = { pr: 'Captures', map: 'Map', components: 'Components', tokens: 'Tokens' }

export function DesignDock({
  kind,
  id,
  ship,
  stop,
  toast,
}: {
  kind: DesignKind
  id: string // the PR's id, or the repository
  ship: (words: string) => Promise<unknown> // to the design route; rejects when it did not go
  stop?: Act // the agent is working: Stop, in Send's place
  toast: (m: string, tone?: 'ok' | 'error') => void
}) {
  const basic = useBasic()
  const key = designKey(kind, id)
  useRegisterDock({
    id: designOwner(kind, id),
    key,
    mode: MODES.design,
    label: LABEL[kind],
    subject: `Design: ${LABEL[kind]}`,
    basic,
    stop: stop && (
      <Btn
        variant="outline"
        tone="danger"
        size="md"
        icon={Square}
        label="Stop"
        tip="Stop"
        tipSide="top"
        why="above"
        className="work-send"
        act={stop}
      />
    ),
    box: (
      <NextSteps
        thread={key}
        replyUrl=""
        shipTo={ship}
        sendsTo={SENDS_TO}
        stepper
        toast={toast}
        placeholder={placeholderOf(kind)}
      />
    ),
    place: key,
  })
  return null
}

/** The words to a design route (`{ say }`), as the box sends them: a write like any (src/act.ts: one at a time, its error kept), but a
 *  send that failed REJECTS, so the box gives the words back and says why under it. */
export function useShip<T>(
  path: string,
  o: { before?: (words: string) => void; onDone?: (v: T) => void; onError?: (e: Error) => void } = {},
) {
  const failed = useRef<Error>(undefined)
  const act = useAct((words: string): Promise<T> => (o.before?.(words), api(path, { say: words })), {
    onDone: o.onDone,
    onError: (e) => {
      failed.current = e
      o.onError?.(e)
    },
  })
  return (words: string) =>
    act.run(words).then((v) => {
      if (v === undefined) throw failed.current ?? new Error('It did not go')
      return v
    })
}
