// The kit on one page (dev server: /?gallery=design): every primitive of src/design in every state, on a card in the
// theme you are in (the switch is at the top; &theme=dark, &only=<section id> and &open=<dialog|sheet|panel> in the
// address for a screenshot). What to use for which job is said under each heading, and in dev/overhaul/design.md.
import { useState, type ReactNode } from 'react'
import {
  Archive,
  Bot,
  CircleAlert,
  CircleCheck,
  CircleDot,
  Copy,
  Ellipsis,
  ExternalLink,
  GitBranch,
  Inbox,
  Pencil,
  Play,
  RefreshCw,
  Rocket,
  Search,
  Server,
  Square,
  Trash2,
} from 'lucide-react'
import { Chip } from '../components/Chip.tsx'
import { StatusBadge } from '../components/StatusBadge.tsx'
import type { PrFacts } from '../../shared/workState.ts'
import { Tabs } from '../components/Tabs.tsx'
import { Badge } from '../design/Badge.tsx'
import { Button } from '../design/Button.tsx'
import { Confirm } from '../design/Confirm.tsx'
import { Dialog, Sheet } from '../design/Dialog.tsx'
import { Empty } from '../design/Empty.tsx'
import { LANE, LANES } from '../design/lane.ts'
import { Menu, Select } from '../design/Menu.tsx'
import { Meter, StepMeter } from '../design/Meter.tsx'
import { Skeleton, SkeletonBox } from '../design/Skeleton.tsx'
import { Spinner, Waiting } from '../design/Spinner.tsx'
import { StateBadge } from '../design/StateBadge.tsx'
import { HoverCard, Tip } from '../design/Tip.tsx'
import { Kbd } from '../design/Kbd.tsx'
import { TONE, TONES } from '../design/tone.ts'
import { Pick, PickPill } from '../ui/Pick.tsx'

const q = new URLSearchParams(location.search)
const only = q.get('only')

const Part = ({ id, title, use, children }: { id: string; title: string; use: ReactNode; children: ReactNode }) =>
  only && only !== id ? null : (
    <section id={id} className="space-y-3">
      <div>
        <h2 className="text-title font-semibold text-fg-1">{title}</h2>
        <p className="mt-0.5 max-w-3xl text-small text-fg-3">{use}</p>
      </div>
      <div className="card space-y-4 p-4">{children}</div>
    </section>
  )
const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="grid gap-2 sm:grid-cols-[9rem_1fr] sm:items-center">
    <span className="label text-fg-4">{label}</span>
    <div className="flex min-w-0 flex-wrap items-center gap-2">{children}</div>
  </div>
)
const wait = (ms: number, fail?: string) => () =>
  new Promise<void>((ok, no) => setTimeout(() => (fail ? no(new Error(fail)) : ok()), ms))
const VARIANTS = ['primary', 'quiet', 'outline', 'ghost'] as const

function Buttons() {
  return (
    <Part
      id="button"
      title="Button"
      use={
        <>
          The one button (<code>design/Button.tsx</code>; <code>Btn</code> is the same component). One <b>primary</b>{' '}
          per view; <b>quiet</b> for the rest; <b>outline</b> in a row of settings; <b>ghost</b> in dense rows;{' '}
          <b>bare</b> keeps the states and takes the caller's look. Icon-only needs <code>label</code>: its name and its
          tooltip, on hover and on focus.
        </>
      }
    >
      {VARIANTS.map((v) => (
        <Row key={v} label={v}>
          <Button variant={v} size="sm">
            Small
          </Button>
          <Button variant={v}>Default</Button>
          <Button variant={v} size="lg">
            Large
          </Button>
          <Button variant={v} icon={Play}>
            With icon
          </Button>
          <Button variant={v} size="sm" icon={RefreshCw} label="Refresh" />
          <Button variant={v} icon={RefreshCw} label="Refresh" />
          <Button variant={v} size="lg" icon={RefreshCw} label="Refresh" />
          <Button variant={v} disabled>
            Disabled
          </Button>
        </Row>
      ))}
      <Row label="pending">
        {VARIANTS.map((v) => (
          <Button key={v} variant={v} busy>
            Publish
          </Button>
        ))}
        <Button variant="quiet" icon={Play} busy>
          Run
        </Button>
        <Button variant="ghost" icon={RefreshCw} label="Refresh" busy />
      </Row>
      <Row label="done">
        {VARIANTS.map((v) => (
          <Button key={v} variant={v} busy={false} done>
            Publish
          </Button>
        ))}
        <Button variant="quiet" icon={Play} busy={false} done>
          Run
        </Button>
      </Row>
      <Row label="failed">
        <Button variant="primary" busy={false} error="The push was refused: main moved">
          Publish
        </Button>
      </Row>
      <Row label="danger">
        {VARIANTS.map((v) => (
          <Button key={v} variant={v} tone="danger" icon={Trash2}>
            Remove
          </Button>
        ))}
        <Button variant="ghost" tone="danger" icon={Square} label="Stop the run" />
      </Row>
      <Row label="live (click)">
        <LiveBtn />
        <LiveBtn fail />
        <Button variant="quiet" tip="Runs the checks on this machine" keys="⌘↵">
          With a tooltip
        </Button>
        <Button variant="quiet" disabled tip="No machine can run this now">
          Off, and why
        </Button>
        <Button variant="bare" className="text-small text-accent-text underline-offset-2 hover:underline">
          bare: a link in a line
        </Button>
      </Row>
    </Part>
  )
}
function LiveBtn({ fail }: { fail?: boolean }) {
  const [busy, setBusy] = useState(false),
    [done, setDone] = useState(false),
    [error, setError] = useState<string>()
  const go = () => {
    setBusy(true)
    setError(undefined)
    setTimeout(() => {
      setBusy(false)
      if (fail) setError('It failed: no machine answered')
      else {
        setDone(true)
        setTimeout(() => setDone(false), 900)
      }
    }, 1200)
  }
  return (
    <Button variant={fail ? 'quiet' : 'primary'} busy={busy} done={done} error={error} onClick={go}>
      {fail ? 'This one fails' : 'This one works'}
    </Button>
  )
}

function Badges() {
  return (
    <Part
      id="badge"
      title="Badge, StateBadge, Chip"
      use={
        <>
          One tone table (<code>design/tone.ts</code>): idle, run, wait, ok, fail, and accent for what is yours. A{' '}
          <b>Badge</b> only says. A <b>StateBadge</b> says more on hover or focus. A <b>Chip</b> opens its detail on
          click. <b>soft</b> asks for the eye (waits on you, failed); <b>plain</b> is words and an icon.
        </>
      }
    >
      <Row label="soft · meta">
        {TONES.map((t) => (
          <Badge key={t} tone={t}>
            {t}
          </Badge>
        ))}
      </Row>
      <Row label="soft · micro">
        {TONES.map((t) => (
          <Badge key={t} tone={t} size="micro">
            {t}
          </Badge>
        ))}
      </Row>
      <Row label="plain">
        {TONES.map((t) => (
          <Badge key={t} tone={t} form="plain" dot>
            {t}
          </Badge>
        ))}
      </Row>
      <Row label="icon, dot, busy">
        <Badge tone="ok" icon={CircleCheck}>
          Approved
        </Badge>
        <Badge tone="fail" icon={CircleAlert}>
          CI failing
        </Badge>
        <Badge tone="wait" dot>
          Ready for you
        </Badge>
        <Badge tone="run" busy>
          Preparing
        </Badge>
        <Badge tone="accent">3 yours</Badge>
      </Row>
      <Row label="tone forms">
        {TONES.map((t) => (
          <span key={t} className="inline-flex items-center gap-1.5 text-meta">
            <span className={`size-1.5 rounded-full ${TONE[t].dot}`} />
            <span className={TONE[t].text}>{t}</span>
            <span className={`h-1.5 w-8 rounded-full ${TONE[t].solid}`} />
          </span>
        ))}
      </Row>
      <Row label="StatusBadge">
        {(['new', 'preparing', 'ready', 'in-review', 'reviewed', 'failed', 'conflict', 'approved'] as const).map(
          (s) => (
            <StatusBadge key={s} pr={demoPr(s)} />
          ),
        )}
      </Row>
      <Row label="… compact">
        <StatusBadge pr={demoPr('ready')} compact />
        <StatusBadge pr={demoPr('failed')} compact />
        <StatusBadge pr={demoPr('preparing')} compact />
        <StatusBadge pr={demoPr('approved')} compact />
        <span className="text-meta text-fg-4">hover one: its word</span>
      </Row>
      <Row label="StateBadge">
        <StateBadge
          tone="ok"
          label="published"
          title="Published 2 fixes"
          at="05:46 PM"
          detail={'Pushed a1b2c3d to feat/export\nReplied on 3 threads'}
          hint="Reviewers were asked again."
        />
        <StateBadge
          tone="fail"
          label="failed"
          title="The rebase stopped"
          at="3m ago"
          detail={
            'CONFLICT (content): Merge conflict in src/export/upload.ts\nCONFLICT (content): Merge conflict in src/export/toast.tsx'
          }
          hint="The agent resolves it on the next round."
        />
        <StateBadge tone="run" label="running" />
        <StateBadge tone="wait" label="asks" />
        <StateBadge tone="idle" label="skipped" />
        <span className="text-meta text-fg-4">the first two explain themselves: hover, or Tab to them</span>
      </Row>
      <Row label="Chip (opens)">
        <Chip icon={GitBranch} label="feat/export" tone="idle">
          <p className="text-small">Three commits ahead of main.</p>
        </Chip>
        <Chip icon={Bot} label="working" tone="run" pulse>
          <p className="text-small">The agent has been at it for 4 minutes.</p>
        </Chip>
        <Chip icon={CircleCheck} label="checks pass" tone="ok">
          <p className="text-small">12 of 12.</p>
        </Chip>
        <Chip icon={CircleDot} label="2 questions" tone="wait">
          <p className="text-small">It needs a decision on the ticket.</p>
        </Chip>
        <Chip icon={CircleAlert} label="CI failing" tone="fail">
          <p className="text-small">typecheck: 2 errors.</p>
        </Chip>
      </Row>
    </Part>
  )
}

function Tips() {
  return (
    <Part
      id="tip"
      title="Tip and HoverCard"
      use={
        <>
          One mechanism (<code>design/Tip.tsx</code>): a popover beside its control, after a short rest of the pointer
          or at once on keyboard focus; Escape, leaving or a press closes it. <b>Tip</b> is a line; <b>HoverCard</b> a
          laid-out card with no controls in it. <code>title=</code> stays for one thing only: the full text of a line
          cut short.
        </>
      }
    >
      <Row label="Tip">
        <Tip text="Copies the branch name">
          <Button variant="quiet" icon={Copy}>
            On a button
          </Button>
        </Tip>
        <Button variant="ghost" icon={Search} label="Search" keys="⌘K" />
        <Tip text="Jumps anywhere" keys="mod+k">
          <Button variant="quiet" icon={Copy}>
            With its key
          </Button>
        </Tip>
        <Tip text="Goes to the inbox" keys="g i" side="bottom">
          <Button variant="outline">A sequence</Button>
        </Tip>
        <span className="flex items-center gap-2 text-small text-fg-3">
          Kbd: <Kbd keys="mod+k" />
          <Kbd keys="g 1" />
          <Kbd keys="shift+?" />
          <Kbd keys="Enter" />
          <Kbd keys="[" />
          <Kbd keys="j / k" />
        </span>
        <Tip text="Opens under it" side="bottom">
          <Button variant="outline">bottom</Button>
        </Tip>
        <Tip text="Opens beside it" side="right">
          <Button variant="outline">right</Button>
        </Tip>
        <Tip text="A word, an icon or a badge that isn't a control takes the focus itself" focusable>
          <span className="text-small text-fg-2 underline decoration-fg-4 decoration-dotted underline-offset-4">
            a word that explains itself
          </span>
        </Tip>
        <Tip text="A long line wraps inside the tooltip instead of running off the page, at 280px.">
          <Button variant="outline">Long</Button>
        </Tip>
      </Row>
      <Row label="HoverCard">
        <HoverCard
          focusable
          card={
            <span className="block space-y-1 p-3">
              <span className="block text-small font-semibold text-fg-1">studio · Mac Studio</span>
              <span className="block text-meta text-fg-2">
                12 cores, 6 agents running, 38% memory used. Took the lease 4 minutes ago.
              </span>
            </span>
          }
        >
          <span className="inline-flex items-center gap-1.5 text-small text-fg-2">
            <Server className="size-3.5" />
            studio
          </span>
        </HoverCard>
        <span className="text-meta text-fg-4">the pointer can go into the card to select its text</span>
      </Row>
      <Row label="title= (the one case)">
        <span
          className="w-56 truncate text-small text-fg-2"
          title="server/routes/exports/handlers/upload-export-with-retries.ts"
        >
          server/routes/exports/handlers/upload-export-with-retries.ts
        </span>
      </Row>
    </Part>
  )
}

function Menus() {
  const [sort, setSort] = useState<'recent' | 'waiting' | 'repo'>('recent')
  const [machine, setMachine] = useState<string>()
  const [said, setSaid] = useState('nothing chosen yet')
  const items = [
    { heading: 'This pull request' },
    {
      id: 'rebase',
      label: 'Rebase on main',
      icon: GitBranch,
      hint: 'Held here until Publish',
      onSelect: () => setSaid('Rebase on main'),
    },
    { id: 'rename', label: 'Rename', icon: Pencil, keys: 'F2', onSelect: () => setSaid('Rename') },
    { id: 'open', label: 'Open in GitHub', icon: ExternalLink, onSelect: () => setSaid('Open in GitHub') },
    {
      id: 'archive',
      label: 'Archive',
      icon: Archive,
      disabled: true,
      hint: 'It has fixes waiting for Publish',
      onSelect: () => setSaid('Archive'),
    },
    { separator: true as const },
    { id: 'remove', label: 'Remove from the list', icon: Trash2, danger: true, onSelect: () => setSaid('Remove') },
  ]
  return (
    <Part
      id="menu"
      title="Menu and Select"
      use={
        <>
          A button that opens a short list (<code>design/Menu.tsx</code>). <b>Menu</b>: things to do. <b>Select</b>: one
          value among several, shown on the button. Enter, Space or an arrow opens it; arrows, Home, End and letters
          move; Enter chooses; Escape or Tab closes and the focus is back on the button. Two to five options that fit on
          a line are a <b>Tabs</b> or a <b>Pick</b> instead.
        </>
      }
    >
      <Row label="Menu">
        <Menu variant="quiet" items={items}>
          Actions
        </Menu>
        <Menu variant="ghost" icon={Ellipsis} label="More actions" align="end" items={items} />
        <span className="text-meta text-fg-3" aria-live="polite">
          Last: {said}
        </span>
      </Row>
      <Row label="Select">
        <Select
          label="Sort by"
          value={sort}
          onChange={setSort}
          options={[
            { value: 'recent', label: 'Most recent' },
            { value: 'waiting', label: 'Waiting longest' },
            { value: 'repo', label: 'Repository' },
          ]}
        />
        <Select
          label="Machine"
          value={machine}
          onChange={setMachine}
          placeholder="Any machine"
          className="w-56"
          options={[
            { value: 'studio', label: 'studio', hint: '12 cores · 6 agents running', icon: Server },
            { value: 'mini', label: 'mini', hint: '8 cores · idle', icon: Server },
            { value: 'air', label: 'air', hint: 'Asleep since 09:12', icon: Server, disabled: true },
          ]}
        />
        <Select
          label="Size"
          size="sm"
          value="s"
          onChange={() => {}}
          options={[
            { value: 's', label: 'Small' },
            { value: 'm', label: 'Medium' },
          ]}
        />
        <Select label="Off" disabled value={undefined} onChange={() => {}} options={[]} />
      </Row>
      <Row label="Tabs (2 to 5, in view)">
        <Tabs
          label="Theme"
          value={sort}
          onChange={setSort}
          options={[
            { id: 'recent', label: 'Recent' },
            { id: 'waiting', label: 'Waiting', dot: 'warn' },
            { id: 'repo', label: 'Repository', title: 'Grouped by repository' },
          ]}
        />
        <Tabs
          label="Size"
          size="sm"
          as="tab"
          value={sort}
          onChange={setSort}
          options={[
            { id: 'recent', label: 'Recent' },
            { id: 'waiting', label: 'Waiting' },
            { id: 'repo', label: 'Repository' },
          ]}
        />
      </Row>
      <PickRows />
    </Part>
  )
}
function PickRows() {
  const [one, setOne] = useState('sonnet'),
    [many, setMany] = useState(['tests']),
    [on, setOn] = useState(true)
  return (
    <>
      <Row label="Pick (one)">
        <Pick
          label="Model"
          value={one}
          onChange={setOne}
          options={[
            { value: 'opus', label: 'Opus' },
            { value: 'sonnet', label: 'Sonnet', hint: 'The default for reviews' },
            { value: 'haiku', label: 'Haiku' },
            { value: 'off', label: 'None', disabled: true },
          ]}
        />
      </Row>
      <Row label="Pick (several)">
        <Pick
          multi
          label="Checks"
          value={many}
          onChange={(v) => setMany(v)}
          options={[
            { value: 'tests', label: 'Tests' },
            { value: 'types', label: 'Types' },
            { value: 'lint', label: 'Lint' },
          ]}
        />
        <PickPill on={on} onClick={() => setOn(!on)} check>
          Mine only
        </PickPill>
      </Row>
    </>
  )
}

function Dialogs() {
  const [open, setOpen] = useState<string | undefined>(q.get('open') ?? undefined)
  const [name, setName] = useState('feat/export-link')
  const close = () => setOpen(undefined)
  const body = (
    <div className="space-y-3">
      <p>The branch is renamed here and on GitHub; open pull requests follow it.</p>
      <label className="block space-y-1">
        <span className="label text-fg-4">Branch name</span>
        <input data-autofocus className="field w-full" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
    </div>
  )
  const long = Array.from({ length: 14 }, (_, i) => (
    <p key={i} className="mb-3">
      Paragraph {i + 1}. The sheet's content scrolls inside it; the header and the actions stay where they are, and the
      page behind doesn't move.
    </p>
  ))
  return (
    <Part
      id="dialog"
      title="Dialog and Sheet"
      use={
        <>
          The browser's modal dialog (<code>design/Dialog.tsx</code>): the page behind is inert, the focus goes in (to{' '}
          <code>data-autofocus</code>, else the dialog), can't leave, and returns to the button on close; Escape and a
          click outside close it. <b>Dialog</b> for what needs the whole attention; <b>Sheet</b> from the bottom on a
          phone (pull down, Back) or from the right for a panel. A yes or no is a <b>Confirm</b>, never a Dialog.
        </>
      }
    >
      <Row label="open one">
        <Button variant="quiet" onClick={() => setOpen('dialog')}>
          Dialog
        </Button>
        <Button variant="quiet" onClick={() => setOpen('small')}>
          Small, must answer
        </Button>
        <Button variant="quiet" onClick={() => setOpen('large')}>
          Large, scrolls
        </Button>
        <Button variant="quiet" onClick={() => setOpen('sheet')}>
          Sheet (bottom)
        </Button>
        <Button variant="quiet" onClick={() => setOpen('panel')}>
          Sheet (right)
        </Button>
      </Row>
      <Dialog
        open={open === 'dialog'}
        onClose={close}
        title="Rename the branch"
        description="feat/export on acme/app"
        footer={
          <>
            <Button variant="quiet" onClick={close}>
              Cancel
            </Button>
            <Button variant="primary" onClick={close}>
              Rename
            </Button>
          </>
        }
      >
        {body}
      </Dialog>
      <Dialog
        open={open === 'small'}
        onClose={close}
        size="sm"
        dismissable={false}
        title="Two machines disagree"
        description="Pick the one whose settings win."
        footer={
          <>
            <Button variant="quiet" onClick={close}>
              Keep studio's
            </Button>
            <Button variant="primary" data-autofocus onClick={close}>
              Keep mini's
            </Button>
          </>
        }
      >
        <p>Escape and a click outside do nothing here: one of the two has to be chosen.</p>
      </Dialog>
      <Dialog
        open={open === 'large'}
        onClose={close}
        size="lg"
        title="What changed in this release"
        footer={
          <Button variant="primary" onClick={close}>
            Done
          </Button>
        }
      >
        {long}
      </Dialog>
      <Sheet
        open={open === 'sheet'}
        onClose={close}
        back
        title="AC-1492"
        description="Exports fail to save after a long upload"
        footer={
          <Button variant="primary" className="w-full" size="lg" onClick={close}>
            Run it
          </Button>
        }
      >
        <p className="mb-3">A sheet from the bottom: pull it down, tap outside, press Escape or the phone's Back.</p>
        <Menu
          variant="quiet"
          items={[
            { id: 'a', label: 'A menu inside a sheet', onSelect: () => {} },
            { id: 'b', label: 'Still on top', onSelect: () => {} },
          ]}
        >
          Menu in a sheet
        </Menu>
      </Sheet>
      <Sheet open={open === 'panel'} onClose={close} edge="right" title="Machine settings" description="studio">
        {long}
      </Sheet>
    </Part>
  )
}

function Status() {
  const [load, setLoad] = useState(true)
  return (
    <Part
      id="status"
      title="Spinner, Meter, Skeleton, Empty"
      use={
        <>
          What is going on, how much, what is on its way, and nothing. One <b>Spinner</b> (also the one a busy button
          draws). One <b>Meter</b>, as a bar or as steps. A <b>Skeleton</b> has the size of what it stands in for, so
          nothing moves when it arrives; a spinner alone only where there is no shape to hold. An <b>Empty</b> is an
          answer, never shown while loading.
        </>
      }
    >
      <Row label="Spinner">
        <Spinner size="xs" />
        <Spinner />
        <Spinner size="md" />
        <Spinner size="lg" />
        <span className="inline-flex items-center gap-1.5 text-small text-run-text">
          <Spinner />
          Rebasing 3 pull requests
        </span>
        <span className="text-accent-text">
          <Spinner size="md" label="Loading the plan" />
        </span>
      </Row>
      <Row label="Waiting">
        <div className="w-40 rounded-ctl bg-fill">
          <Waiting />
        </div>
        <span className="text-meta text-fg-4">a page with no shape yet</span>
      </Row>
      <Row label="Meter (bar)">
        {[
          [12, 'accent'],
          [62, 'accent'],
          [91, 'accent'],
          [100, 'ok'],
        ].map(([v, t]) => (
          <span key={v} className="w-28 space-y-1">
            <Meter label="CPU" value={v as number} hotAt={t === 'accent' ? 0.85 : undefined} tone={t as 'accent'} />
            <span className="block text-micro tabular-nums text-fg-3">
              {v}%{(v as number) >= 85 && t === 'accent' ? ' · hot' : t === 'ok' ? ' · done' : ''}
            </span>
          </span>
        ))}
        <span className="w-40 space-y-1">
          <Meter label="Memory" value={70} part={25} />
          <span className="block text-micro text-fg-3">
            <span className="text-accent-text">25% agents</span> · 70% used
          </span>
        </span>
        <span className="w-28 space-y-1">
          <Meter label="Budget" value={40} size="sm" tone="wait" />
          <span className="block text-micro text-fg-3">small, a tone</span>
        </span>
      </Row>
      <Row label="Meter (steps)">
        <span className="w-28">
          <StepMeter label="Intent" steps={4} value={0} />
        </span>
        <span className="w-28">
          <StepMeter label="Intent" steps={4} value={2} busy />
        </span>
        <span className="w-28">
          <StepMeter label="Intent" steps={4} value={4} tone="ok" />
        </span>
        {LANES.map((l) => (
          <span key={l} className={`w-28 ${LANE[l].set}`}>
            <StepMeter label={LANE[l].label} steps={4} value={3} tone="lane" />
          </span>
        ))}
      </Row>
      <Row label="Skeleton">
        <div className="w-full space-y-2">
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setLoad(!load)}>
              {load ? 'Show what it stands in for' : 'Show the skeleton'}
            </Button>
            <span className="text-meta text-fg-4">the box below keeps its size</span>
          </div>
          <div className="w-full max-w-md rounded-ctl p-3 ring-1 ring-line">
            {load ? (
              <Skeleton lines={3} />
            ) : (
              <p className="text-small leading-normal text-fg-2">
                The export is saved by the desktop app, then a browser tab opens that never loads it. That tab is the
                only pointer to the file, so reporters believe it is lost.
              </p>
            )}
          </div>
          <div className="flex items-center gap-2">
            {load ? (
              <SkeletonBox className="h-5 w-24 rounded-full" />
            ) : (
              <Badge tone="wait" className="w-24 justify-center">
                Ready for you
              </Badge>
            )}
            <Skeleton lines={1} size="meta" className="w-40" />
          </div>
        </div>
      </Row>
      <Row label="Empty">
        <div className="grid w-full gap-3 sm:grid-cols-2">
          <Empty
            icon={Inbox}
            title="No pull requests wait on you"
            hint="New review requests show here as they arrive."
            className="min-h-40 rounded-ctl ring-1 ring-line"
          />
          <Empty
            icon={Rocket}
            title="Nothing is running"
            hint="Start a run from a ticket, or let the drive pick the next one."
            action={
              <Button variant="primary" icon={Play}>
                Run the next ticket
              </Button>
            }
            className="min-h-40 rounded-ctl ring-1 ring-line"
          />
        </div>
        <div className="w-full rounded-ctl py-1 ring-1 ring-line">
          <Empty quiet title="Nothing waits on reviewers" />
        </div>
      </Row>
    </Part>
  )
}

function Confirms() {
  const [n, setN] = useState(3)
  return (
    <Part
      id="confirm"
      title="Confirm"
      use={
        <>
          The one way to ask twice (<code>design/Confirm.tsx</code>): on the control. The first press arms it (its words
          say what will happen, a wash drains for three seconds); the second does it. Escape, leaving it or the wait
          disarm it. From the keyboard it waits for you instead of the clock. It never changes width. In place of{' '}
          <code>useArm</code> and <code>confirm()</code>.
        </>
      }
    >
      <Row label="press once, twice">
        <Confirm
          variant="quiet"
          icon={Trash2}
          tone="danger"
          confirm={`Remove ${n} worktrees`}
          detail="Their branches stay on GitHub."
          run={wait(900)}
          onDone={() => setN((x) => Math.max(0, x - 1))}
        >
          Remove
        </Confirm>
        <Confirm variant="primary" confirm="Publish to 3 reviewers" run={wait(900)}>
          Publish
        </Confirm>
        <Confirm variant="outline" size="sm" confirm="Stop the run" onConfirm={() => {}}>
          Stop
        </Confirm>
        <Confirm
          variant="ghost"
          tone="danger"
          confirm="Sign out everywhere"
          run={wait(700, 'The other machines could not be reached')}
        >
          Sign out
        </Confirm>
      </Row>
    </Part>
  )
}

function Reveals() {
  return (
    <Part
      id="reveal"
      title="Reveal on hover, and on focus"
      use={
        <>
          Controls a row shows only when pointed at (<code>reveal-host</code> on the row, <code>reveal</code> on the
          controls; recipes.css) also show when the keyboard is in the row, when one has the focus, while what one
          opened is open, and always on a touch screen. They keep their place while unseen, so nothing moves. In place
          of <code>opacity-0 group-hover:opacity-100</code>.
        </>
      }
    >
      <ul className="w-full max-w-lg">
        {['feat/export-link', 'fix/upload-retry', 'chore/deps'].map((b) => (
          <li key={b} className="reveal-host hov flex items-center gap-2 rounded-ctl px-2 py-1">
            <Button
              variant="bare"
              className="min-w-0 flex-1 truncate rounded-chip text-left font-mono text-small text-fg-2"
            >
              {b}
            </Button>
            <span className="reveal flex items-center gap-0.5">
              <Button variant="ghost" size="sm" icon={Copy} label="Copy the name" />
              <Button variant="ghost" size="sm" icon={ExternalLink} label="Open in GitHub" />
              <Menu
                variant="ghost"
                size="sm"
                icon={Ellipsis}
                label="More"
                align="end"
                items={[
                  { id: 'r', label: 'Rebase', onSelect: () => {} },
                  { id: 'd', label: 'Remove', danger: true, onSelect: () => {} },
                ]}
              />
            </span>
          </li>
        ))}
      </ul>
    </Part>
  )
}

function Lanes() {
  return (
    <Part
      id="lane"
      title="Lanes and motion"
      use={
        <>
          Ship, Intent and Understanding each have one colour wherever they show (<code>design/lane.ts</code>; tokens{' '}
          <code>--vital-*</code>, light and dark): the tile, the chip over the composer, the turn in the chat. Motion:
          three lengths (<code>--dur-fast</code> 120, <code>--dur</code> 160, <code>--dur-slow</code> 280 ms); it
          signals status or continuity, never decoration, and stops for reduced motion.
        </>
      }
    >
      {LANES.map((l) => (
        <Row key={l} label={l}>
          <span className={`rounded-chip px-1.5 py-0.5 text-small font-semibold ${LANE[l].cls}`}>{LANE[l].label}</span>
          <span className={`text-small font-semibold ${LANE[l].text}`}>{LANE[l].label} as text</span>
          <span className={`size-2 rounded-full ${LANE[l].dot}`} />
          <span className={`rounded-ctl px-2.5 py-1 text-small font-semibold ${LANE[l].fill}`}>Send</span>
          <span className={`border-l-2 pl-2 text-small text-fg-2 ${LANE[l].bar}`}>an edge</span>
          <input
            readOnly
            value="a field's ring"
            className={`w-32 rounded-ctl bg-surface-1 px-2 py-1 text-small outline-none ring-1 ${LANE[l].ring}`}
          />
          <span className={`vital w-40 ${LANE[l].set}`}>
            <span className="block text-micro font-semibold text-lane-text">{LANE[l].label}</span>
            <span className="block text-meta text-fg-2">its tile</span>
          </span>
        </Row>
      ))}
      <Row label="motion">
        <MotionDemo />
      </Row>
    </Part>
  )
}
function MotionDemo() {
  const [k, setK] = useState(0)
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setK(k + 1)}>
        Play
      </Button>
      {(['dur-fast', 'dur', 'dur-slow'] as const).map((d) => (
        <span key={d + k} className="inline-flex items-center gap-1.5 text-meta text-fg-3">
          <span className="h-5 w-16 overflow-hidden rounded-chip bg-fill">
            <span
              className="block h-full w-full origin-left bg-accent"
              style={{ animation: `gallery-grow var(--${d}) var(--ease-out) both` }}
            />
          </span>
          --{d}
        </span>
      ))}
      <style>{'@keyframes gallery-grow { from { transform: scaleX(0) } }'}</style>
    </>
  )
}

const demoPr = (status: string): PrFacts => ({ status, flow: { state: '' } })

export function KitSheet() {
  return (
    <>
      <Buttons />
      <Badges />
      <Tips />
      <Menus />
      <Dialogs />
      <Status />
      <Confirms />
      <Reveals />
      <Lanes />
    </>
  )
}
