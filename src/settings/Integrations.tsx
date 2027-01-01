// Integrations, each on a page of its own: what it does, whether it is connected, its setup in order, and what it may
// write. GitHub and Linear are the two Concierge works with; the tools the agents themselves reach (MCP servers and
// connectors) are the third page. One page shows at a time, chosen on top.
import { Stack } from '../design/layout/Stack.tsx'
import { ArrowLeftRight, Radio, type LucideIcon } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import type { HooksView } from '../../server/routes/hooks.ts'
import type { SetupView } from '../../server/index.ts'
import { Connections } from '../components/Connections.tsx'
import { LinearAgent, SharedKeys } from '../components/MachinesSettings.tsx'
import { SectionLabel } from '../next/kit/Row.tsx'
import { GithubMark, LinearMark } from '../design/Brand.tsx'
import { Button } from '../design/Button.tsx'
import { api } from '../lib.ts'
import { useBasic } from '../level.ts'
import { ago } from '../time.ts'
import { Toggle } from '../ui/settings.tsx'
import type { SaveConfig, SettingsTab } from './shared.ts'

const LIST = 'divide-y divide-line border-y border-line'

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
  <div className="flex min-h-row-md flex-wrap items-center gap-x-3 gap-y-2 py-2">
    <Icon className="size-4 shrink-0 text-fg-4" aria-hidden />
    <div className="min-w-0 flex-1 basis-48">
      <div className="text-small font-medium">{name}</div>
      <div className="truncate text-meta text-fg-3">{hint}</div>
    </div>
    {children}
  </div>
)

/** What an integration is for and what it may write, in two lines on top of its page. */
const Lead = ({ does, writes }: { does: string; writes: string }) => (
  <p className="text-small text-fg-3">
    {does} <span className="text-fg-4">{writes}</span>
  </p>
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
        writes="It writes (reviews, replies, pushes) only when you publish, or when agents may publish."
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

const Named = ({ icon: Mark, children }: { icon: typeof GithubMark; children: string }) => (
  <span className="flex items-center gap-1.5">
    <Mark className="size-3.5" aria-hidden /> {children}
  </span>
)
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
  return (
    <Stack gap={4}>
      <Stack as="section" gap={2} aria-label="GitHub">
        <SectionLabel className="!px-0">
          <Named icon={GithubMark}>GitHub</Named>
        </SectionLabel>
        <GitHub go={go} />
      </Stack>
      <Stack as="section" gap={2} aria-label="Linear">
        <SectionLabel className="!px-0">
          <Named icon={LinearMark}>Linear</Named>
        </SectionLabel>
        <Linear setup={setup} saveConfig={saveConfig} />
      </Stack>
      {!basic && (
        <Stack as="section" gap={2} aria-label="Agent tools">
          <SectionLabel className="!px-0">Agent tools</SectionLabel>
          <Connections toast={toast} />
        </Stack>
      )}
    </Stack>
  )
}
