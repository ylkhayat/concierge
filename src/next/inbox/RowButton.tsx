// A row's one button, and the same one in the pane beside: both show the one press there is (acts.ts), so pressing
// either, or Enter, moves both. It says what it does, then that it is being sent, then that it went through; one that
// can't be taken back is asked once more, with the wash of the kit's Confirm.
import { Check, Upload } from 'lucide-react'
import { Button } from '../../design/Button.tsx'
import { Spinner } from '../../design/Spinner.tsx'
import { letGo, press, usePressed } from './acts.ts'
import type { Verb } from './verb.ts'
import type { Item } from './waiting.ts'

/** Presses the row's button, from wherever: a write is sent, a page is opened. */
export function doVerb(item: Item, verb: Verb, open: (item: Item) => void, keyboard: boolean) {
  if (verb.off) return
  if (verb.href) window.open(verb.href, '_blank', 'noopener')
  else if (verb.write) press(item.key, verb, item.state.state, keyboard)
  else open(item)
}

export function RowButton({
  item,
  verb,
  onOpen,
  size = 'sm',
  reach = true,
}: {
  item: Item
  verb: Verb
  onOpen: (item: Item) => void
  size?: 'sm' | 'md'
  /** the tab key stops at it (a long list of rows stops at the row you are on only) */
  reach?: boolean
}) {
  const now = usePressed(item.key, item.state.state)
  const words = [
    ['rest', verb.word, verb.look === 'publish' && <Upload aria-hidden className="size-3.5" />],
    ['sure', verb.sure],
    ['pending', verb.busy, <Spinner className="size-3" />],
    ['done', verb.done, <Check aria-hidden className="size-3.5" />],
  ] as const
  return (
    <Button
      variant={verb.look === 'soft' ? 'ghost' : 'quiet'}
      size={size}
      data-look={verb.look}
      busy={false} // (it draws its own moments: the ring over the words would hide what they say)
      data-press={now.phase === 'rest' && now.error ? 'failed' : now.phase}
      data-armed={now.phase === 'sure' || undefined}
      aria-label={`${verb[now.phase === 'pending' ? 'busy' : now.phase === 'done' ? 'done' : now.phase === 'sure' ? 'sure' : 'word']}: ${item.ref}`}
      aria-disabled={!!verb.off || undefined}
      tabIndex={reach ? undefined : -1}
      tip={verb.off ?? verb.tip}
      className={`wact ${now.phase === 'sure' ? 'isolate overflow-hidden' : ''} ${verb.off ? 'opacity-50' : ''}`}
      onClick={(e) => doVerb(item, verb, onOpen, e.detail === 0)}
      onBlur={() => void letGo(item.key)}
    >
      {now.phase === 'sure' && <span aria-hidden className={`arm-drain ${now.held ? 'arm-held' : ''}`} />}
      <span className="swap">
        {words.map(
          ([phase, said, mark]) =>
            said && (
              <span key={phase} data-off={phase === now.phase ? undefined : ''} aria-hidden={phase !== now.phase}>
                {mark}
                {said}
              </span>
            ),
        )}
      </span>
    </Button>
  )
}
