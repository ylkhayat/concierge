// Settings, Preferences: what reaches you outside the page (src/next/shell/notify.ts), and whether this browser lets it.
import { BellRing, CircleX, Hand } from 'lucide-react'
import { sendTest, setNotify, usePermission, usePrefs, type Permission } from '../next/shell/notify.ts'
import { Button } from '../design/Button.tsx'
import { Group, Row, Toggle } from '../ui/settings.tsx'

const SAYS: Record<Permission, string> = {
  granted: 'It allows notifications. They reach you while Concierge is open in a tab. A phone gets none.',
  default: 'It asks you the first time you switch one on.',
  denied: 'It blocks them. Allow them in the site settings of the address bar, then switch one on.',
  unsupported: 'It has no notifications. In front of Concierge you still get a short message.',
}
export function Notifications() {
  const prefs = usePrefs(),
    can = usePermission(),
    on = can === 'granted'
  return (
    <Group title="Notifications" hint="For two reasons only. Saved in this browser.">
      <Row
        icon={Hand}
        title="Something new waits on you"
        hint="A question, a review, new threads, red CI, a machine that asks to join."
      >
        <Toggle label="Something new waits on you" on={on && prefs.waits} onChange={(v) => setNotify('waits', v)} />
      </Row>
      <Row
        icon={CircleX}
        title="Something you started failed"
        hint="A run or a Publish of yours, also when you set its item aside."
      >
        <Toggle label="Something you started failed" on={on && prefs.failed} onChange={(v) => setNotify('failed', v)} />
      </Row>
      <Row icon={BellRing} title="This browser" hint={SAYS[can]}>
        <Button variant="quiet" size="sm" disabled={!on} onClick={sendTest}>
          Send a test
        </Button>
      </Row>
    </Group>
  )
}
