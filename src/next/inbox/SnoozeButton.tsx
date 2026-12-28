// Snooze, on a row: until it changes (the usual one, first), tomorrow, or Monday. H opens it on the row you are on.
import { AlarmClock } from 'lucide-react'
import { Menu } from '../../design/Menu.tsx'
import { K } from '../../design/shortcuts.ts'
import { snoozeChoices } from './away.ts'
import { putAway } from './awayStore.ts'
import type { Item } from './waiting.ts'

export const SnoozeButton = ({ item, now, reach = true }: { item: Item; now: number; reach?: boolean }) => (
  <Menu
    variant="ghost"
    size="sm"
    align="end"
    icon={AlarmClock}
    label="Snooze"
    keys={K.inboxSnooze}
    tabIndex={reach ? undefined : -1}
    data-snooze={item.key}
    items={snoozeChoices(new Date(now)).map((c, i) => ({
      id: c.id,
      label: c.label,
      ...(i === 0 && { keys: K.listOpen }),
      onSelect: () => void putAway(item, c),
    }))}
  />
)
