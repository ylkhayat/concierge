// Deciding on a review, in one place: the dialog the page's "Post review" opens. Your note once, then the three ways to
// end it as buttons: the one the page recommends (accent), the other two quiet. Nothing reaches GitHub before a press.
import { Check, CheckCheck, Send } from 'lucide-react'
import { useState } from 'react'
import { useAct } from '../../act.ts'
import { Button } from '../../design/Button.tsx'
import { Dialog } from '../../design/Dialog.tsx'
import { Stack } from '../../design/layout/Stack.tsx'
import { useDraft } from '../../draft.ts'
import { api, enc, type PrView } from '../../lib.ts'
import { named } from './parts.tsx'

export type Verdict = { event: 'COMMENT' | 'APPROVE'; drop?: boolean }
type Choice = Verdict & { id: string; label: string; hint: string; icon: typeof Send }

/** The ways to end a review of `found` findings, the page's own order: comments, approve with them, approve without. */
export function choicesOf(found: number): Choice[] {
  if (!found)
    return [
      {
        id: 'approve',
        event: 'APPROVE',
        drop: true,
        label: 'Approve',
        hint: 'Approves with only your note',
        icon: CheckCheck,
      },
      {
        id: 'note',
        event: 'COMMENT',
        drop: true,
        label: 'Post a note',
        hint: 'A comment review with only your note; needs words',
        icon: Send,
      },
    ]
  return [
    {
      id: 'comments',
      event: 'COMMENT',
      label: `Post the ${found} as comments`,
      hint: 'A comment review: your note first, each finding on its line. No verdict',
      icon: Send,
    },
    {
      id: 'approve',
      event: 'APPROVE',
      label: 'Approve, with the findings',
      hint: 'Approves, and posts the findings as comments',
      icon: CheckCheck,
    },
    {
      id: 'quiet',
      event: 'APPROVE',
      drop: true,
      label: 'Approve without them',
      hint: 'Approves with only your note. The findings stay here, unposted',
      icon: Check,
    },
  ]
}

/** What the page recommends for a review with `found` findings of which `blocking` block. */
export const recommended = (found: number, blocking: number): Verdict =>
  !found ? { event: 'APPROVE', drop: true } : blocking ? { event: 'COMMENT' } : { event: 'APPROVE' }

const same = (a: Verdict, b: Verdict) => a.event === b.event && !!a.drop === !!b.drop

export function PostDialog({
  pr,
  found,
  dropped = 0,
  pick,
  onClose,
  toast,
}: {
  pr: PrView
  found: number // the findings that go out, as the button that opened this says them
  dropped?: number // the ones you left out
  pick?: Verdict
  onClose: () => void
  toast: (m: string, tone?: 'ok' | 'error') => void
}) {
  const [note, setNote] = useDraft(`submit:${pr.id}`)
  const [gif, setGif] = useState(''),
    [which, setWhich] = useState('')
  const all = choicesOf(found)
  const first = all.find((c) => pick && same(c, pick)) ?? all[0]
  const rest = all.filter((c) => c !== first)
  const send = useAct(
    (c: Choice) =>
      api(`/prs/${enc(pr.id)}/submit`, {
        event: c.event,
        note,
        gif: c.event === 'APPROVE' ? gif : '',
        findings: c.drop ? 'drop' : 'post',
      }),
    {
      onDone: () => {
        toast('Sent: the agent is posting it to GitHub')
        onClose()
      },
    },
  )
  const needsNote = (c: Choice) => c.event === 'COMMENT' && !!c.drop && !note.trim()
  const button = (c: Choice, primary: boolean) => (
    <Button
      key={c.id}
      variant={primary ? 'primary' : 'quiet'}
      icon={c.icon}
      tip={needsNote(c) ? 'Write your note first' : c.hint}
      disabled={needsNote(c)}
      busy={send.pending && which === c.id}
      onClick={() => {
        setWhich(c.id)
        void send.run(c)
      }}
    >
      {c.label}
    </Button>
  )
  return (
    <Dialog
      {...named(
        `Decide on #${pr.number}`,
        found
          ? `${found} finding${found === 1 ? '' : 's'} from the review${dropped ? `, ${dropped} dropped` : ''}. Nothing reaches GitHub before you press one of the three.`
          : `${dropped ? 'You dropped every finding of the review' : 'The review found nothing to flag'}. Nothing reaches GitHub before you press.`,
      )}
      open
      onClose={onClose}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          {rest.map((c) => button(c, false))}
          {button(first, true)}
        </>
      }
    >
      <Stack gap={3}>
        <label className="block space-y-1.5">
          <span className="text-small font-medium text-fg-2">
            Your note <span className="font-normal text-fg-3">(optional, opens the review body)</span>
          </span>
          <textarea
            data-autofocus
            rows={4}
            maxLength={4000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="field w-full resize-y"
            placeholder="A few things to look at before this goes in."
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-small font-medium text-fg-2">
            GIF URL <span className="font-normal text-fg-3">(optional, with an approval)</span>
          </span>
          <input
            type="url"
            pattern="https://.*"
            value={gif}
            onChange={(e) => setGif(e.target.value)}
            className="field w-full"
            placeholder="https://media.giphy.com/…"
          />
        </label>
        {send.error && (
          <p role="alert" className="text-small text-fail-text">
            {send.error}
          </p>
        )}
      </Stack>
    </Dialog>
  )
}
