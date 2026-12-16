// Integrations, each on a page of its own: what it does, whether it is connected, its setup in order, and what it may
// write. GitHub and Linear are the two Concierge works with; the tools the agents themselves reach (MCP servers and
// connectors) are the third page. One page shows at a time, chosen on top.
import { ArrowLeftRight, Radio, type LucideIcon } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import type { HooksView } from '../../server/routes/hooks.ts'
import type { SetupView } from '../../server/index.ts'
import { Connections } from '../components/Connections.tsx'
import { LinearAgent, SharedKeys } from '../components/MachinesSettings.tsx'
import { Tabs } from '../components/Tabs.tsx'
import { Button } from '../design/Button.tsx'
import { api } from '../lib.ts'
import { adv, useBasic } from '../level.ts'
import { ago } from '../time.ts'
import { Toggle } from '../ui/settings.tsx'
import type { SaveConfig, SettingsTab } from './shared.ts'

type Page = 'github' | 'linear' | 'tools'
const KEY = 'settings:integration'
const LIST = 'divide-y divide-line overflow-hidden rounded-ctl ring-1 ring-line'

/** One setting of an integration: its icon, its name, what it does in a line, and its one control. */
const Line = ({
  icon: Icon,
  name,
  hint,
  children,
}: {
  icon: LucideIcon
  name: string
  hint: string
  children: ReactNode
}) => (
  <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-2.5">
    <span className="flex size-7 shrink-0 items-center justify-center rounded-ctl bg-fill text-fg-3">
      <Icon className="size-3.5" aria-hidden />
    </span>
    <div className="min-w-0 flex-1 basis-48">
      <div className="text-small font-medium">{name}</div>
      <div className="text-meta leading-snug text-fg-3">{hint}</div>
    </div>
    {children}
  </div>
)

/** What an integration is for and what it may write, in two lines on top of its page. */
const Lead = ({ does, writes }: { does: string; writes: string }) => (
  <div className="space-y-0.5 px-0.5 text-small">
    <p className="text-fg-1">{does}</p>
    <p className="text-fg-3">{writes}</p>
  </div>
)

function GitHub({ go }: { go: (t: SettingsTab) => void }) {
  const [h, setH] = useState<HooksView>()
  useEffect(() => {
    void api('/hooks').then(setH, () => {})
  }, [])
  const live = h?.repos.filter((r) => r.live).length ?? 0
  return (
    <>
      <Lead
        does="Concierge reads your pull requests, their reviews and their checks."
        writes="It writes (reviews, replies, pushes) only when you publish, or when publishing is on."
      />
      <SharedKeys only={(n) => n === 'GITHUB_TOKEN'} heading="Sign-in" />
      <div className={LIST}>
        <Line
          icon={Radio}
          name="Live updates"
          hint={
            !h
              ? 'Reading…'
              : h.funnel.on && h.listening
                ? `GitHub tells Concierge at once: ${live} of ${h.repos.length} repositories${h.lastAt ? ` · last ${ago(new Date(h.lastAt).toISOString())}` : ''}`
                : 'Off: Concierge asks GitHub every minute instead'
          }
        >
          <Button variant="outline" size="sm" onClick={() => go('machines')}>
            {h?.funnel.on ? 'Manage' : 'Set up'}
          </Button>
        </Line>
      </div>
    </>
  )
}

function Linear({ setup, saveConfig }: { setup?: SetupView; saveConfig: SaveConfig }) {
  const x = setup?.config.exec
  const basic = useBasic()
  return (
    <>
      <Lead
        does="Concierge reads the tickets assigned to you and ships them as pull requests."
        writes="It moves a ticket’s status as the work moves, and comments only when you publish."
      />
      <SharedKeys only={(n) => n === 'LINEAR_API_KEY'} heading="Key" />
      {x && !basic && (
        <div className={LIST}>
          <Line
            icon={ArrowLeftRight}
            name="Status follows the work"
            hint="A ticket goes to In Progress when its run starts, In Review when its pull request opens, Done when it merges. Forward only."
          >
            <Toggle
              label="Status follows the work"
              on={x.syncStatus !== false}
              onChange={(v) =>
                saveConfig(
                  { exec: { ...x, syncStatus: v } },
                  v ? 'Linear statuses follow the work' : 'Linear statuses left alone',
                )
              }
            />
          </Line>
        </div>
      )}
      {!basic && (
        <LinearAgent>
          <SharedKeys
            only={(n) => n.startsWith('LINEAR_APP_')}
            heading="Its three keys"
            hint="From the application’s page in Linear."
          />
        </LinearAgent>
      )}
    </>
  )
}

export function Integrations({
  setup,
  saveConfig,
  go,
  toast,
}: {
  setup?: SetupView
  saveConfig: SaveConfig
  go: (t: SettingsTab) => void
  toast: (msg: string, kind?: 'ok' | 'error') => void
}) {
  const basic = useBasic()
  const [picked, setAt] = useState<Page>(() => (sessionStorage.getItem(KEY) as Page | null) ?? 'github')
  const at = basic && picked === 'tools' ? 'github' : picked
  const pick = (p: Page) => {
    setAt(p)
    try {
      sessionStorage.setItem(KEY, p)
    } catch {}
  }
  const pages: Record<Page, ReactNode> = {
    github: <GitHub go={go} />,
    linear: <Linear setup={setup} saveConfig={saveConfig} />,
    tools: <Connections toast={toast} />,
  }
  return (
    <div className="space-y-5">
      <Tabs
        as="tab"
        label="Integration"
        value={at}
        onChange={pick}
        options={[
          { id: 'github', label: 'GitHub' },
          { id: 'linear', label: 'Linear' },
          ...adv<{ id: Page; label: string }>(basic, { id: 'tools', label: 'Agent tools' }),
        ]}
      />
      {pages[at]}
    </div>
  )
}
