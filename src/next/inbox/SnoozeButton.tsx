// The two ways to put a row away, as controls on it. Snooze: until it changes (the usual one, first), tomorrow, or
// Monday; H opens it on the row you are on. In a list as narrow as a phone's, both are behind one button (AwayMenu).
import { AlarmClock, Archive, Ellipsis } from 'lucide-react'
import { Menu, type MenuItem } from '../../design/Menu.tsx'
import { K } from '../../design/shortcuts.ts'
import { snoozeChoices } from './away.ts'
import { putAway } from './awayStore.ts'
import type { Item } from './waiting.ts'

const choices = (item: Item, now: number) =>
  snoozeChoices(new Date(now)).map((c) => ({ id: c.id, label: c.label, onSelect: () => void putAway(item, c) }))

type Of = { item: Item; now: number; reach?: boolean }
export const SnoozeButton = ({ item, now, reach = true }: Of) => (
  <Menu
    variant="ghost"
    size="sm"
    align="end"
    icon={AlarmClock}
    label="Snooze"
    keys={K.inboxSnooze}
    tabIndex={reach ? undefined : -1}
    data-snooze={item.key}
    items={choices(item, now).map((c, i): MenuItem => ({ ...c, ...(i === 0 && { keys: K.listOpen }) }))}
  />
)

export const AwayMenu = ({ item, now }: Of) => (
  <Menu
    variant="ghost"
    size="sm"
    align="end"
    icon={Ellipsis}
    label={`Set aside or snooze ${item.ref}`}
    data-snooze={item.key}
    items={[
      { id: 'aside', label: 'Set aside', icon: Archive, onSelect: () => void putAway(item, 'aside') },
      { heading: 'Snooze' },
      ...choices(item, now).map((c): MenuItem => ({ ...c, icon: AlarmClock })),
    ]}
  />
)
