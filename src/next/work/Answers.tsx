// The agent asked one thing and listed its answers. The page's main slot holds one button (the slot is one button
// wide at every size): Answer, which opens the answers in the agent's own words, never cut, its pick first and
// marked. An answer is sent as your words, the same as typing it in the box below, which stays the way to say
// anything else.
import { Check, CornerDownLeft } from 'lucide-react'
import { Menu } from '../../design/Menu.tsx'
import type { Answer } from '../../now.ts'

export function Answers({
  answers,
  send,
  failed,
}: {
  answers: Answer[]
  send: (text: string) => Promise<unknown>
  /** a send that failed (a menu row has no place to say it) */
  failed: (why: string) => void
}) {
  const sorted = [...answers].sort((a, b) => Number(b.recommended) - Number(a.recommended))
  return (
    <Menu
      variant="primary"
      size="sm"
      icon={CornerDownLeft}
      tip="Answer the agent’s question with one of the answers it listed"
      side="bottom"
      align="end"
      items={[
        { heading: 'Answer with' },
        ...sorted.map((a, i) => ({
          id: `answer:${i}`,
          label: a.label,
          hint: a.recommended ? 'its pick' : undefined,
          icon: a.recommended ? Check : CornerDownLeft,
          onSelect: () => void send(a.say).catch((e: Error) => failed(e.message)),
        })),
      ]}
    >
      Answer
    </Menu>
  )
}
