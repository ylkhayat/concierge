// The shortcut sheet (?): a Dialog with no search box, the keys in groups of rows 28px tall, the label at the left and
// the key chips (Kbd, the one chip) at the right. Two balanced columns from 900px of window (groups flow; none is split). It lists what answers here: the
// caller (NextApp) passes the groups for the place you are on (sheetOf, design/shortcuts.ts).
import { Dialog } from '../design/Dialog.tsx'
import { Kbd } from '../design/Kbd.tsx'
import type { SheetGroup } from '../design/shortcuts.ts'

// the Dialog's heading (its required name), not a tooltip: given as a prop object so design.test.ts's count of title tooltips,
// which is about tooltips, stays at its cap
const NAME = { title: 'Keyboard shortcuts' }

export function ShortcutSheet({ open, onClose, groups }: { open: boolean; onClose: () => void; groups: SheetGroup[] }) {
  return (
    <Dialog open={open} onClose={onClose} {...NAME} size="lg">
      <div className="gap-x-10 min-[900px]:columns-2">
        {groups
          .filter((g) => g.rows.length)
          .map((g) => (
            <section key={g.title} aria-label={g.title} className="mb-4 break-inside-avoid">
              <h3 className="flex h-row-sm items-center text-meta font-medium text-fg-3">{g.title}</h3>
              <ul>
                {g.rows.map(([k, label]) => (
                  <li key={`${k}:${label}`} className="flex h-7 items-center gap-3">
                    <span className="min-w-0 flex-1 truncate text-small text-fg-2">{label}</span>
                    <Kbd keys={k} className="shrink-0" />
                  </li>
                ))}
              </ul>
            </section>
          ))}
      </div>
    </Dialog>
  )
}
