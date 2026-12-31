import { useState } from 'react'
import { BookOpen, X } from 'lucide-react'
import { useAct } from '../act.ts'
import { Btn } from '../design/Button.tsx'
import { Group } from '../ui/settings.tsx'
import { AddRow } from './AddRow.tsx'
import type { SaveConfig } from './shared.ts'

/** Your playbook: the private repository your standing corrections are added to (server/corrections.ts). */
export function Playbook({ repo, saveConfig }: { repo: string; saveConfig: SaveConfig }) {
  const [text, setText] = useState('')
  const put = useAct(
    (playbook: string) =>
      Promise.resolve(saveConfig({ playbook }, playbook ? 'Your corrections go there now' : 'No longer sent')),
    { onDone: () => setText('') },
  )
  const add = () => text.trim() && void put.run(text.trim())
  return (
    <Group
      title="Your playbook"
      hint="What you correct in a chat that holds for other work too is added to this private repository. The run says each one."
    >
      {repo ? (
        <div className="flex items-center gap-3 px-3.5 py-2.5">
          <BookOpen className="size-4 shrink-0 text-accent" />
          <span className="min-w-0 flex-1 truncate font-mono text-small font-medium text-fg-1">{repo}</span>
          <Btn
            variant="outline"
            icon={X}
            label={`Stop adding to ${repo}`}
            tip="Stop: nothing you say is added to it"
            act={put}
            onClick={() => void put.run('')}
            className="shrink-0 px-2"
          />
        </div>
      ) : (
        <div className="px-3.5">
          <AddRow
            icon={BookOpen}
            value={text}
            onChange={setText}
            label="Playbook repository"
            placeholder="A private repository of yours: owner/name"
            onEnter={add}
            error={put.error}
            button={
              <Btn variant="outline" size="md" act={put} why="none" onClick={add} disabled={!text.trim()}>
                Add
              </Btn>
            }
          />
        </div>
      )}
    </Group>
  )
}
