// Kit on one page (dev server only: /?gallery=kit): every token, and every part of src/design and
// src/next/kit in every state and at each size, on the theme you are in. In the address: &theme=dark|light,
// &only=<section id> for one section, &open=menu|dialog to capture an overlay. &only=stress-<part> (or &only=stress):
// a part under awkward content, checked by the page itself (KitStress.tsx). The contract these parts keep is
// dev/overhaul/v3/foundation.md. The older sheet of the shared primitives stays at /?gallery=design.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  Bot,
  CircleDot,
  Copy,
  Ellipsis,
  ExternalLink,
  Filter,
  GitPullRequest,
  Inbox,
  LayoutGrid,
  List,
  MessageSquare,
  Moon,
  PanelRight,
  Play,
  Plus,
  RefreshCw,
  Settings,
  Sparkles,
  Sun,
  Ticket,
  Trash2,
} from 'lucide-react'
import { Avatar } from '../design/Avatar.tsx'
import { Badge } from '../design/Badge.tsx'
import { BANDS, useBand } from '../design/bands.ts'
import { Button, IconButton } from '../design/Button.tsx'
import { Chip } from '../design/Chip.tsx'
import { Dialog } from '../design/Dialog.tsx'
import { Dot } from '../design/Dot.tsx'
import { Empty, ErrorState } from '../design/Empty.tsx'
import { Kbd } from '../design/Kbd.tsx'
import { KeyHints } from '../design/KeyHints.tsx'
import { Cluster } from '../design/layout/Cluster.tsx'
import { Grid } from '../design/layout/Grid.tsx'
import { Split } from '../design/layout/Split.tsx'
import { Stack } from '../design/layout/Stack.tsx'
import { Menu, Select } from '../design/Menu.tsx'
import { SearchField } from '../design/SearchField.tsx'
import { inContext, K, SHORTCUTS, WHERES } from '../design/shortcuts.ts'
import { Segmented } from '../design/Segmented.tsx'
import { SkeletonRows, SkeletonText } from '../design/Skeleton.tsx'
import { Slot, type SlotState } from '../design/Slot.tsx'
import { Spinner } from '../design/Spinner.tsx'
import { TabBar } from '../design/TabBar.tsx'
import { Tip } from '../design/Tip.tsx'
import { TONES } from '../design/tone.ts'
import { AgentStrip } from '../next/dock/AgentStrip.tsx'
import { orderOf, seat, type Journey, type Routed } from '../next/dock/desk.ts'
import type { Desk } from '../next/dock/useDesk.ts'
import { Bar, Col, Page } from '../next/kit/Page.tsx'
import { PageHead } from '../next/kit/PageHead.tsx'
import { PaneHead, Panes, PaneScroll } from '../next/kit/Panes.tsx'
import { Pattern, type PatternName } from '../next/kit/Pattern.tsx'
import { ListRow, Properties, Property, SectionLabel } from '../next/kit/Row.tsx'
import { StatusLine } from '../next/kit/StatusLine.tsx'
import { KitStress } from './KitStress.tsx'
import { FIT, sticksOut } from './stressCheck.ts'

const q = new URLSearchParams(location.search)
const only = q.get('only')
if (q.get('theme')) document.documentElement.classList.toggle('dark', q.get('theme') === 'dark')

const Part = ({ id, title, use, children }: { id: string; title: string; use: ReactNode; children: ReactNode }) =>
  only && only !== id ? null : (
    <section id={id} className="flex flex-col gap-3">
      <div>
        <h2 className="type-heading">{title}</h2>
        <p className="type-small mt-1 max-w-col-w text-fg-3">{use}</p>
      </div>
      <div className="soft-box flex flex-col gap-4 p-4">{children}</div>
    </section>
  )
const Line = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex min-w-0 items-center gap-4">
    <span className="type-meta w-28 shrink-0 text-fg-4">{label}</span>
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{children}</div>
  </div>
)
const Swatch = ({ name, bg, note }: { name: string; bg: string; note?: string }) => (
  <div className="flex w-32 flex-col gap-1">
    <span className="h-12 rounded-card shadow-e1" style={{ background: `var(--${bg})` }} />
    <span className="type-meta text-fg-2">{name}</span>
    {note && <span className="type-micro font-normal text-fg-4">{note}</span>}
  </div>
)

function Tokens() {
  return (
    <Part
      id="tokens"
      title="Tokens"
      use="The whole scale. Surfaces sit a small step apart; text has four tiers; three corners; three control heights; type on whole pixels with a line box on the 4px grid."
    >
      <Line label="Surfaces">
        <Swatch name="bg-rail" bg="bg-rail" note="the rail, a step dimmer" />
        <Swatch name="bg-app" bg="bg-app" note="the page" />
        <Swatch name="surface-1" bg="surface-1" note="a card, a soft box" />
        <Swatch name="surface-2" bg="surface-2" note="a thumb, raised" />
        <Swatch name="fill" bg="fill" note="a chip, a track" />
        <Swatch name="fill-strong" bg="fill-strong" note="its hover" />
        <Swatch name="overlay" bg="overlay" note="menus, tips, dialogs" />
      </Line>
      <Line label="States">
        <Swatch name="surface-hover" bg="surface-hover" note="hover: a wash" />
        <Swatch name="surface-active" bg="surface-active" note="pressed, open" />
        <Swatch name="sel-fill (.sel)" bg="sel-fill" note="chosen: neutral" />
        <Swatch name="sel-wash (.sel-row)" bg="sel-wash" note="the open item" />
        <Swatch name="accent" bg="accent" note="the one primary" />
      </Line>
      <Line label="Text">
        <span className="type-body text-fg-1">fg-1 Primary: titles, values</span>
        <span className="type-body text-fg-2">fg-2 Secondary: body, labels</span>
        <span className="type-body text-fg-3">fg-3 Meta: ids, ages, hints</span>
        <span className="type-body text-fg-4">fg-4 Placeholders, disabled only</span>
        <span className="type-body text-accent-text">accent-text</span>
      </Line>
      <Line label="Lines">
        <span className="type-meta w-40 border-b border-line pb-2 text-fg-3">line: every separator</span>
        <span className="type-meta w-40 border-b border-line-strong pb-2 text-fg-3">line-strong: a field</span>
      </Line>
      <Line label="Status">
        {TONES.map((t) => (
          <span key={t} className="type-meta flex items-center gap-1.5 text-fg-2">
            <Dot tone={t} /> {t}
          </span>
        ))}
        <span className="type-meta flex items-center gap-1.5 text-fg-2">
          <Dot tone="run" live /> live
        </span>
        <Badge tone="wait">Waiting on you</Badge>
        <Badge tone="fail">Failed</Badge>
        <Badge tone="ok" form="plain" dot>
          Merged
        </Badge>
      </Line>
      <Line label="Type">
        <div className="flex flex-col gap-1">
          <span className="type-title">type-title 18 / 24 · A page's name</span>
          <span className="type-heading">type-heading 16 / 24 · A pane's title</span>
          <span className="type-reading text-fg-1">type-reading 15 / 24 · Running text, capped at 72ch</span>
          <span className="type-body text-fg-1">type-body 14 / 20 · The default</span>
          <span className="type-small text-fg-2">type-small 13 / 20 · Rows, controls, secondary</span>
          <span className="type-meta text-fg-3">type-meta 12 / 16 · Metadata, section labels</span>
          <span className="type-micro text-fg-3">type-micro 11 / 16 · Badges, key chips</span>
          <span className="type-small nums text-fg-2">.nums 1:14:02 · $0.42 · 1,204</span>
        </div>
      </Line>
      <Line label="Corners">
        {[
          ['rounded-ctl 6', 'rounded-ctl'],
          ['rounded-card 8', 'rounded-card'],
          ['rounded-overlay 12', 'rounded-overlay'],
        ].map(([n, c]) => (
          <span key={n} className={`type-meta grid h-12 w-36 place-items-center bg-fill text-fg-2 ${c}`}>
            {n}
          </span>
        ))}
      </Line>
      <Line label="Heights">
        {[
          ['ctl-sm 24', 'h-ctl-sm'],
          ['ctl-md 28', 'h-ctl-md'],
          ['ctl-lg 32', 'h-ctl-lg'],
          ['row-sm 32', 'h-row-sm'],
          ['row 36', 'h-row-md'],
          ['pane-head 36', 'h-pane-head'],
          ['bar 40', 'h-page-bar'],
          ['head 48', 'h-page-head'],
          ['row-2 52', 'h-row-2'],
        ].map(([n, c]) => (
          <span key={n} className={`type-meta grid w-24 place-items-center rounded-ctl bg-fill text-fg-2 ${c}`}>
            {n}
          </span>
        ))}
      </Line>
      <Line label="Elevation">
        {['e1', 'e2', 'e3'].map((e) => (
          <span
            key={e}
            className="type-meta grid h-14 w-36 place-items-center rounded-card bg-surface-1 text-fg-2"
            style={{ boxShadow: `var(--${e})` }}
          >
            {e === 'e1' ? 'e1 a card' : e === 'e2' ? 'e2 a popover' : 'e3 a dialog'}
          </span>
        ))}
      </Line>
    </Part>
  )
}

const VARIANTS = ['primary', 'quiet', 'outline', 'ghost'] as const
const SIZES = ['sm', 'md', 'lg'] as const
function Buttons() {
  return (
    <Part
      id="button"
      title="Button, IconButton"
      use="One button. Sizes are the three control heights: sm 24 (in rows, inline), md 28 (toolbars, headers), lg 32 (the primary, the chat box). One primary per page; ghost with an icon and a label for the rest."
    >
      {VARIANTS.map((v) => (
        <Line key={v} label={v}>
          {SIZES.map((s) => (
            <Button key={s} variant={v} size={s}>
              {s === 'sm' ? 'Small 24' : s === 'md' ? 'Default 28' : 'Large 32'}
            </Button>
          ))}
          <Button variant={v} icon={Play}>
            With icon
          </Button>
          {SIZES.map((s) => (
            <IconButton key={s} variant={v} size={s} icon={RefreshCw} label="Refresh" />
          ))}
          <Button variant={v} disabled>
            Disabled
          </Button>
          <Button variant={v} busy>
            Pending
          </Button>
          <Button variant={v} busy={false} done>
            Done
          </Button>
        </Line>
      ))}
      <Line label="danger">
        <Button variant="quiet" tone="danger" icon={Trash2}>
          Remove
        </Button>
        <Button variant="ghost" tone="danger">
          Stop
        </Button>
        <Button variant="quiet" busy={false} error="The machine is offline">
          Run
        </Button>
      </Line>
      <Line label="with keys">
        <Button variant="ghost" icon={Plus} keys="c" tip="New plan">
          New plan
        </Button>
        <IconButton icon={PanelRight} label="Details" keys="]" />
        <IconButton icon={Settings} label="Settings" keys="g s" />
      </Line>
    </Part>
  )
}

function Choices() {
  const [a, setA] = useState('list'),
    [b, setB] = useState('review'),
    [tab, setTab] = useState('activity'),
    [sel, setSel] = useState('sonnet'),
    [theme, setTheme] = useState('dark'),
    [level, setLevel] = useState('basic'),
    [text, setText] = useState(''),
    [text2, setText2] = useState('billing')
  return (
    <Part
      id="choice"
      title="Segmented, TabBar, Chip, Menu, Select, SearchField"
      use="Two or three values in view: Segmented. A page's panes: TabBar, on the page's bar. One fact or choice on a line: Chip (24, or 28 in a toolbar). More choices: a Menu or a Select; a menu row may hold a Segmented."
    >
      <Line label="Segmented">
        <Segmented
          label="View"
          value={a}
          onChange={setA}
          options={[
            { id: 'list', label: 'List', icon: List },
            { id: 'board', label: 'Board', icon: LayoutGrid },
          ]}
        />
        <Segmented
          label="Which"
          size="sm"
          value={b}
          onChange={setB}
          options={[
            { id: 'review', label: 'To review' },
            { id: 'mine', label: 'Mine' },
            { id: 'all', label: 'All', dot: 'warn' },
          ]}
        />
      </Line>
      <Line label="TabBar">
        <div className="w-full">
          <Bar
            end={
              <StatusLine tone="wait" label="Waiting on you" sentence="The agent asked whether a paused seat counts" />
            }
          >
            <TabBar
              label="Panes"
              value={tab}
              onChange={setTab}
              tabs={[
                { id: 'activity', label: 'Activity', icon: MessageSquare },
                { id: 'board', label: 'Board', icon: LayoutGrid, tone: 'wait', count: 2 },
                { id: 'check', label: 'Check', icon: CircleDot, tone: 'fail' },
                { id: 'ticket', label: 'Ticket', icon: Ticket },
              ]}
            />
          </Bar>
        </div>
      </Line>
      <Line label="Chip">
        <Chip>Draft</Chip>
        <Chip dot="run" live>
          Running
        </Chip>
        <Chip dot="wait">Waiting on you</Chip>
        <Chip icon={GitPullRequest}>acme/app #102</Chip>
        <Chip look="ghost" icon={Filter} onClick={() => {}}>
          Filter
        </Chip>
        <Chip size="md" look="ghost" icon={Sparkles} opens onClick={() => {}} label="Model: Sonnet" keys="mod+/">
          Sonnet
        </Chip>
        <Chip size="md" opens onClick={() => {}}>
          Ask or go
        </Chip>
        <Chip size="md" opens disabled onClick={() => {}}>
          Disabled
        </Chip>
      </Line>
      <Line label="Menu, Select">
        <Menu
          variant="ghost"
          icon={Ellipsis}
          label="More"
          items={[
            { id: 'open', label: 'Open in GitHub', icon: ExternalLink, keys: 'o', onSelect: () => {} },
            {
              id: 'copy',
              label: 'Copy link',
              icon: Copy,
              hint: 'to this pull request',
              keys: 'mod+shift+c',
              onSelect: () => {},
            },
            {
              id: 'off',
              label: 'Rebase',
              icon: RefreshCw,
              hint: 'nothing to rebase',
              disabled: true,
              onSelect: () => {},
            },
            { separator: true },
            {
              segmented: 'Theme',
              value: theme,
              onChange: setTheme,
              options: [
                { id: 'light', label: 'Light', icon: Sun },
                { id: 'dark', label: 'Dark', icon: Moon },
              ],
            },
            {
              segmented: 'Level',
              value: level,
              onChange: setLevel,
              options: [
                { id: 'basic', label: 'Basic' },
                { id: 'advanced', label: 'Advanced' },
              ],
            },
            { separator: true },
            { id: 'rm', label: 'Remove', icon: Trash2, danger: true, onSelect: () => {} },
          ]}
        />
        <Menu
          variant="quiet"
          items={[
            { heading: 'Run with' },
            { id: 'a', label: 'This machine', onSelect: () => {} },
            { id: 'b', label: 'studio-mini', hint: 'idle', onSelect: () => {} },
          ]}
        >
          Run
        </Menu>
        <Select
          label="Model"
          size="md"
          value={sel}
          onChange={setSel}
          className="w-40"
          options={[
            { value: 'auto', label: 'Auto', aside: 'Sonnet now' },
            { value: 'sonnet', label: 'Sonnet', group: 'Claude' },
            { value: 'opus', label: 'Opus', group: 'Claude', aside: 'slower' },
          ]}
        />
      </Line>
      <Line label="SearchField">
        <SearchField label="Filter pull requests" value={text} onChange={setText} className="w-64" />
        <SearchField label="Filter" value={text2} onChange={setText2} className="w-64" />
        <SearchField label="Search" look="ghost" value="" onChange={() => {}} className="w-48" />
        <input className="field w-48" placeholder="field: a text box" />
      </Line>
    </Part>
  )
}

function Small() {
  const [open, setOpen] = useState(q.get('open') === 'dialog')
  return (
    <Part
      id="small"
      title="Kbd, Tip, Dot, Avatar, Spinner, Dialog"
      use="One key chip (filled, 18px). One tooltip: a label and its keys; the first waits 450ms, its neighbours show at once. One overlay material for tips, menus and dialogs; a dialog dims the page and does not blur it."
    >
      <Line label="Kbd">
        <Kbd keys="mod+k" />
        <Kbd keys="g 1" />
        <Kbd keys="j / k" />
        <Kbd keys="shift+?" />
        <Kbd keys="Enter" />
        <Kbd keys="Escape" />
      </Line>
      <Line label="Tip">
        <Tip text="Open the command menu" keys="mod+k">
          <Button variant="quiet">Hover or focus me</Button>
        </Tip>
        <Tip text={'Offline since 14:02\nThe machine stopped answering'}>
          <Button variant="quiet">Two lines</Button>
        </Tip>
        <IconButton icon={Inbox} label="Inbox" keys="g 1" />
        <IconButton icon={Bot} label="Agents" keys="g 2" />
      </Line>
      <Line label="Dot">
        {TONES.map((t) => (
          <Dot key={t} tone={t} label={t} />
        ))}
        <Dot tone="run" live label="running" />
        <Dot tone="wait" live label="waiting" />
      </Line>
      <Line label="Avatar">
        <Avatar name="Ada Lovelace" size="sm" />
        <Avatar name="Ada Lovelace" />
        <Avatar name="Grace Hopper" size="lg" />
        <Avatar name="octocat" src="/nope.png" />
      </Line>
      <Line label="Spinner">
        <Spinner size="xs" />
        <Spinner />
      </Line>
      <Line label="Dialog">
        <Button variant="quiet" onClick={() => setOpen(true)}>
          Open a dialog
        </Button>
        <Dialog
          open={open}
          onClose={() => setOpen(false)}
          title="Keyboard shortcuts"
          description="Every action has a key; tips name it."
          footer={
            <>
              <Button variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" onClick={() => setOpen(false)}>
                Done
              </Button>
            </>
          }
        >
          <div className="px-5 pb-4">
            {[
              ['Command menu', 'mod+k'],
              ['Go to Inbox', 'g 1'],
              ['Next row', 'j'],
            ].map(([d, k]) => (
              <div key={k} className="type-small flex h-row-sm items-center justify-between text-fg-2">
                {d}
                <Kbd keys={k} />
              </div>
            ))}
          </div>
        </Dialog>
      </Line>
    </Part>
  )
}

const ROWS = [
  ['wait', 'Proration skips a paused seat', 'app#102', '21m', 'Asked you a question'],
  [
    'run',
    'Read the diff and check how billing handles a paused seat before it changes the proration path',
    'AC-200',
    '31m',
    'Reviewing',
  ],
  ['fail', 'Exports fail to save after a long upload', 'AC-207', '1h', 'Its run failed'],
  ['ok', 'Admin pauses the seat', 'app#111', '2h', 'Ready to merge'],
  ['idle', 'Teams removed members to save money', 'AC-210', '3d', ''],
] as const
function Rows() {
  const [cur, setCur] = useState(1)
  const rows = (size: 'sm' | 'md' | '2') =>
    ROWS.map(([tone, title, ref, age, why], i) => (
      <ListRow
        key={ref}
        size={size}
        current={cur === i}
        onClick={() => setCur(i)}
        lead={<Dot tone={tone} live={tone === 'run'} />}
        title={title}
        hint={size === '2' ? undefined : why}
        sub={size === '2' ? `${ref} · ${why || 'No run yet'}` : undefined}
        slots={
          size === '2'
            ? [{ w: 32, node: age }]
            : [
                { w: 64, node: ref },
                { w: 32, node: age },
              ]
        }
        actions={<IconButton size="sm" icon={ExternalLink} label="Open in GitHub" />}
      />
    ))
  return (
    <Part
      id="rows"
      title="ListRow, SectionLabel, Property, skeletons"
      use="A row is one line at one height: 36 (32 dense; 52 with a second line). Slots have fixed widths, so nothing shifts when data lands. The open row is a neutral fill. Skeletons are still and stand at the rows' own heights."
    >
      <div className="grid grid-cols-1 gap-4 @wide:grid-cols-3">
        <div className="min-w-0 rounded-card bg-bg-app py-2">
          <SectionLabel count={5}>Needs you · 36px</SectionLabel>
          {rows('md')}
        </div>
        <div className="min-w-0 rounded-card bg-bg-app py-2">
          <SectionLabel count={5} end={<IconButton size="sm" icon={Plus} label="New" />}>
            Dense · 32px
          </SectionLabel>
          {rows('sm')}
        </div>
        <div className="min-w-0 rounded-card bg-bg-app py-2">
          <SectionLabel>Two lines · 52px</SectionLabel>
          {rows('2').slice(0, 3)}
        </div>
        <div className="min-w-0 rounded-card bg-bg-app py-2">
          <SkeletonRows rows={5} label />
        </div>
        <div className="min-w-0 rounded-card bg-bg-app py-2">
          <SkeletonRows rows={5} size="sm" label />
        </div>
        <div className="min-w-0 rounded-card bg-bg-app py-2">
          <SkeletonRows rows={3} size="2" label />
        </div>
        <div className="min-w-0 rounded-card bg-bg-app py-2">
          <SectionLabel>Details</SectionLabel>
          <Properties>
            <Property name="State">
              <Dot tone="wait" /> Waiting on you
            </Property>
            <Property name="Author">
              <Avatar name="Ada Lovelace" size="sm" /> Ada Lovelace
            </Property>
            <Property name="Branch">
              <span className="truncate font-mono text-meta">fix/proration-paused-seat</span>
            </Property>
            <Property name="Cost">
              <span className="nums">$0.42</span>
            </Property>
          </Properties>
        </div>
        <div className="min-w-0 rounded-card bg-bg-app py-2">
          <SectionLabel count={0}>Running</SectionLabel>
          <Empty quiet title="Nothing is running" />
          <SectionLabel>Alerts</SectionLabel>
          <ErrorState quiet title="Couldn't load the alerts" retry={() => {}} />
        </div>
      </div>
    </Part>
  )
}

function States() {
  return (
    <Part
      id="states"
      title="EmptyState, ErrorState, SkeletonText"
      use="Every pane has four states: on its way (a still skeleton at the real size), empty (one line and one action), failed (what failed and Retry), and full. Centred in a pane that holds a list or a board; at the left edge in a reading pane."
    >
      <div className="grid grid-cols-1 gap-4 @wide:grid-cols-4">
        <div className="min-w-0 rounded-card bg-bg-app">
          <Empty
            icon={Inbox}
            title="Nothing waits on you"
            hint="Pull requests and tickets that need an answer show here."
            action={
              <Button variant="quiet" icon={Plus}>
                Start a ticket
              </Button>
            }
          />
        </div>
        <div className="min-w-0 rounded-card bg-bg-app">
          <Empty align="start" title="No description yet" hint="The author has not written one." />
        </div>
        <div className="min-w-0 rounded-card bg-bg-app">
          <ErrorState
            title="Couldn't load the activity"
            error={new Error('The machine stopped answering')}
            retry={() => {}}
          />
        </div>
        <div className="min-w-0 rounded-card bg-bg-app p-4">
          <SkeletonText />
        </div>
      </div>
    </Part>
  )
}

function Heads() {
  const [view, setView] = useState('board')
  return (
    <Part
      id="head"
      title="PageHead, Bar, PaneHead"
      use="One header height on every page (48). Slots in a fixed order: lead, crumb, name, status (said once), tools, help, the one primary, more. The bar under it is 40; a pane's own heading 36."
    >
      <div className="flex flex-col gap-3">
        <div className="rounded-card bg-bg-app">
          <PageHead name="Inbox" sub="12 need you" />
        </div>
        <div className="rounded-card bg-bg-app">
          <PageHead
            crumb="acme/app"
            name="Proration skips a paused seat"
            status={{ tone: 'run', label: 'Reviewing', live: true, sentence: 'Reading the diff, 4 of 9 files' }}
            primary={
              <Button variant="primary" size="lg">
                Merge it
              </Button>
            }
            more={[{ id: 'a', label: 'Open in GitHub', onSelect: () => {} }]}
          />
        </div>
        <div className="rounded-card bg-bg-app">
          <PageHead
            name="Plans"
            tools={
              <Segmented
                label="View"
                size="sm"
                value={view}
                onChange={setView}
                options={[
                  { id: 'board', label: 'Board' },
                  { id: 'tickets', label: 'Tickets' },
                ]}
              />
            }
            help={{ what: 'Plans hold the tickets of a project.', keys: [['c', 'New plan']] }}
            primary={
              <Button variant="primary" icon={Plus}>
                New plan
              </Button>
            }
          />
          <Bar end={<IconButton icon={Filter} label="Filter" />}>
            <SearchField label="Filter plans" look="ghost" value="" onChange={() => {}} className="w-56" />
          </Bar>
          <PaneHead end={<IconButton size="sm" icon={RefreshCw} label="Retry" />}>The picture</PaneHead>
        </div>
      </div>
    </Part>
  )
}

/** A page in a box of a fixed width: the same markup arranges itself by the box (the `stage`), not the window. */
function Frame({ width }: { width: number }) {
  const box = useRef<HTMLDivElement>(null)
  const band = useBand(box)
  const [open, setOpen] = useState(true)
  return (
    <div className="flex shrink-0 flex-col gap-2">
      <span className="type-meta text-fg-3">
        {width}px · <b className="text-fg-1">{band}</b>
      </span>
      <div ref={box} style={{ width }} className="h-96 overflow-hidden rounded-card bg-bg-app shadow-e1">
        <Page
          head={
            <PageHead
              name="Work"
              status={{ tone: 'wait', label: 'Waiting on you', sentence: 'One question open' }}
              primary={<Button variant="primary">Answer</Button>}
            />
          }
        >
          <Panes
            open={open}
            list={
              <>
                <PaneHead>List</PaneHead>
                <PaneScroll>
                  {ROWS.map(([tone, title, ref, age], i) => (
                    <ListRow
                      key={ref}
                      current={i === 1}
                      onClick={() => setOpen(true)}
                      lead={<Dot tone={tone} />}
                      title={title}
                      slots={[{ w: 32, node: age }]}
                    />
                  ))}
                </PaneScroll>
              </>
            }
            side={
              <>
                <PaneHead>Side (from mid)</PaneHead>
                <SkeletonRows rows={4} size="sm" />
              </>
            }
            context={
              <>
                <PaneHead>Context (ultra)</PaneHead>
                <Properties>
                  <Property name="State">Waiting</Property>
                  <Property name="Repo">acme/app</Property>
                </Properties>
              </>
            }
          >
            <PaneHead
              end={<IconButton size="sm" icon={List} label="Back to the list" onClick={() => setOpen(false)} />}
            >
              Main
            </PaneHead>
            <PaneScroll dock className="relative">
              <Col className="py-4">
                <p className="type-reading text-fg-2">
                  What is read sits on a 720px column, centred in its pane; a board or a table would take the whole pane
                  instead.
                </p>
              </Col>
            </PaneScroll>
            <div className="dock-col -mt-28 mb-4 h-24 shrink-0 rounded-overlay bg-surface-1 p-3 shadow-e2">
              <span className="type-small text-fg-4">The chat box: .dock-col, the same edges as what is above it</span>
            </div>
          </Panes>
        </Page>
      </div>
    </div>
  )
}
function Arrangements() {
  if (only && only !== 'frame') return null
  return (
    <section id="frame" className="flex flex-col gap-3">
      <div>
        <h2 className="type-heading">Page, Panes: the four arrangements</h2>
        <p className="type-small mt-1 max-w-3xl text-fg-3">
          The same page in boxes of four widths. Narrow (under {BANDS.mid}): one pane. Mid: main and side. Wide (from{' '}
          {BANDS.wide}): list, main, side. Ultra (from {BANDS.ultra}): and the context pane. By container query on the
          stage; nothing is measured.
        </p>
      </div>
      <div className="flex flex-wrap gap-6">
        {[640, 900, 1300, 1800].map((w) => (
          <Frame key={w} width={w} />
        ))}
      </div>
    </section>
  )
}

// --- each layout part proven once, at every width: the part in boxes of fixed widths, each box a container (so the
// part measures the box, as it will a pane or a card). The page checks itself and says what fails on the console,
// which `pnpm verify:ui` reads as an error of the screen (kit-stack, kit-slot, …):
//   nothing in a box is wider than the box, or starts outside it
//   a Slot's box and what stands under it are where they were once its answer has arrived
// (the widths and the measure are stressCheck.ts's, shared with the stress sections)
const LONG = 'A title long enough that it cannot stand on one line of a narrow card and has to be cut or wrapped'
const WORD = 'packages/billing/src/proration/skipPausedSeatsWhenTheCycleRestarts.integration.test.ts'

/** The part at each width, one box under the other (a box wider than the window scrolls sideways in its own strip). */
function Fits({ id, tall, children }: { id: string; tall?: boolean; children: (w: number) => ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      {FIT.map((w) => (
        <div key={w} className="flex flex-col gap-1">
          <span className="type-meta text-fg-3">{w}px</span>
          <div className="overflow-x-auto">
            <div
              data-fit={`${id} at ${w}`}
              style={{ width: w }}
              className={`@container shrink-0 rounded-card bg-bg-app ${tall ? 'flex h-64' : ''}`}
            >
              {children(w)}
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}
function useFitCheck() {
  useEffect(() => {
    let t = 0
    const said = new Set<string>()
    const check = () => {
      for (const box of document.querySelectorAll<HTMLElement>('[data-fit]')) {
        const out = sticksOut(box)
        const key = `${box.dataset.fit}: ${out}`
        if (out && !said.has(key)) {
          said.add(key)
          console.error(`kit: ${box.dataset.fit}, wider than its box: ${out}`)
        }
      }
    }
    const soon = () => {
      clearTimeout(t)
      t = window.setTimeout(check, 200)
    }
    soon()
    window.addEventListener('resize', soon)
    return () => {
      clearTimeout(t)
      window.removeEventListener('resize', soon)
    }
  }, [])
}

const Tile = ({ children, className = '' }: { children?: ReactNode; className?: string }) => (
  <div className={`type-small rounded-ctl bg-fill px-3 py-2 text-fg-2 ${className}`}>{children}</div>
)

function Stacks() {
  return (
    <Part
      id="stack"
      title="Stack"
      use="Parts one under the other, a step of the scale between them (gap 1, 2, 3, 4, 6, 8: 4 to 32px). The gap is the Stack's: what stands in it has no margin of its own."
    >
      <Fits id="stack">
        {() => (
          <Stack gap={4} className="p-4">
            <Stack gap={1}>
              <h3 className="type-heading truncate">{LONG}</h3>
              <p className="type-small text-fg-3">Short</p>
            </Stack>
            <Stack gap={2}>
              <Tile>gap 2</Tile>
              <Tile className="break-all">{WORD}</Tile>
              <Tile>{LONG}. It wraps, and the Stack grows down, never sideways.</Tile>
            </Stack>
            <Stack gap={3} align="start">
              <Tile>align start</Tile>
              <Button variant="quiet">An action</Button>
            </Stack>
          </Stack>
        )}
      </Fits>
    </Part>
  )
}
function Clusters() {
  return (
    <Part
      id="cluster"
      title="Cluster"
      use="Parts in a row that goes to a next line when the box is too narrow: chips, a card's actions, a name and its facts. wrap={false}: one line, and what may be cut gives way."
    >
      <Fits id="cluster">
        {() => (
          <Stack gap={4} className="p-4">
            <Cluster gap={2}>
              {['Open', 'Waiting on you', 'acme/app', 'billing', 'needs a second review', 'draft', '12 files'].map(
                (c) => (
                  <Chip key={c}>{c}</Chip>
                ),
              )}
            </Cluster>
            <Cluster gap={2} justify="between">
              <span className="type-small truncate text-fg-1">{LONG}</span>
              <Cluster gap={1}>
                <Button variant="quiet">Dismiss</Button>
                <Button variant="primary">Approve</Button>
              </Cluster>
            </Cluster>
            <Cluster gap={2} wrap={false}>
              <Dot tone="run" />
              <span className="type-small min-w-0 flex-1 truncate text-fg-1">{WORD}</span>
              <span className="type-meta shrink-0 text-fg-3">2h</span>
              <IconButton size="sm" icon={Ellipsis} label="More" />
            </Cluster>
          </Stack>
        )}
      </Fits>
    </Part>
  )
}
function Splits() {
  return (
    <Part
      id="split"
      title="Split"
      use="Two parts: one under the other in a narrow box, side by side from `at` (mid 700, wide 1100, ultra 1700 of the box it is in). Two halves, or one side at a width of the tokens (side 320, list 360, context 352) and the other taking the rest."
    >
      <Fits id="split">
        {() => (
          <Stack gap={4} className="p-4">
            <Split gap={4}>
              <Tile>Two halves, always</Tile>
              <Tile className="truncate">{LONG}</Tile>
            </Split>
            <Split gap={4} side="start" at="mid">
              <Tile>side start, from mid</Tile>
              <Tile className="break-all">{WORD}</Tile>
            </Split>
            <Split gap={6} side="end" width="list" at="wide" align="start">
              <Tile>{LONG}. The rest of the box, from wide.</Tile>
              <Tile>side end, the list's width</Tile>
            </Split>
          </Stack>
        )}
      </Fits>
    </Part>
  )
}
const CARDS: [string, string, string][] = [
  ['Health', 'Six axes, the weakest first.', '3 skills'],
  [LONG, 'A body of one line.', '12 skills'],
  ['Cost', `${LONG}. A body of several lines, so this card is the tall one of its line.`, '1 skill'],
  ['Versions', 'A body of one line.', 'None'],
]
function Grids() {
  return (
    <Part
      id="grid"
      title="Grid"
      use="Equal tracks: as many as fit at a least width (side 320, list 360, col 720), or a count per width of the box (cols, mid, wide, ultra). rows: the cards' rows line up across a line (subgrid), whatever each holds."
    >
      <Fits id="grid">
        {() => (
          <Stack gap={6} className="p-4">
            <Grid gap={4} rows={3}>
              {CARDS.map(([head, body, foot]) => (
                <div key={head} className="rounded-card bg-surface-1 p-3 shadow-e1">
                  <h3 className="type-heading pb-1">{head}</h3>
                  <p className="type-small pb-2 text-fg-3">{body}</p>
                  <span className="type-meta self-end text-fg-4">{foot}</span>
                </div>
              ))}
            </Grid>
            <Grid gap={2} cols={1} mid={2} wide={4}>
              {['One', 'two at mid', 'four at wide', WORD].map((t) => (
                <Tile key={t} className="truncate">
                  {t}
                </Tile>
              ))}
            </Grid>
          </Stack>
        )}
      </Fits>
    </Part>
  )
}

const SLOT_ROWS = ROWS_OF(3)
function ROWS_OF(n: number) {
  return Array.from({ length: n }, (_, i) => (
    <ListRow
      key={i}
      lead={<Dot tone={i ? 'idle' : 'wait'} />}
      title={i === 1 ? WORD : 'Proration skips a paused seat'}
      slots={[{ w: 32, node: `${i + 1}h` }]}
    />
  ))
}
function SlotBox({ state, name, long }: { state: SlotState; name: string; long?: boolean }) {
  return (
    <Stack data-slot-probe="" className="min-w-0 rounded-card bg-surface-1 shadow-e1">
      <SectionLabel>{name}</SectionLabel>
      <Slot
        state={state}
        rows={3}
        empty={<Empty quiet title={long ? LONG : 'Nothing waits on you'} />}
        failed={<ErrorState quiet title={long ? LONG : "Couldn't read the list"} retry={() => {}} />}
      >
        {SLOT_ROWS}
      </Slot>
      <p data-slot-probe="" className="type-meta px-pane-pad py-2 text-fg-4">
        What stands under it
      </p>
    </Stack>
  )
}
/** The four states, and the same three arriving (each starts on its way, then gets its answer): nothing may move. */
function Slots() {
  const [arrived, setArrived] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const before = useRef<string[]>([])
  const places = () =>
    [...(root.current?.querySelectorAll<HTMLElement>('[data-slot-probe]') ?? [])].map((e) => {
      const r = e.getBoundingClientRect()
      const top = root.current!.getBoundingClientRect().top
      return [r.top - top, r.height, r.width].map(Math.round).join(' ')
    })
  useEffect(() => {
    const t = setTimeout(() => setArrived(true), 300)
    return () => clearTimeout(t)
  }, [])
  useLayoutEffect(() => {
    if (!arrived) return void (before.current = places())
    const now = places()
    const moved = now.findIndex((p, i) => p !== before.current[i])
    if (moved >= 0)
      console.error(`kit: slot, something moved when its answer arrived: ${before.current[moved]} → ${now[moved]}`)
  }, [arrived])
  const then = (s: SlotState): SlotState => (arrived ? s : 'loading')
  return (
    <Part
      id="slot"
      title="Slot"
      use="One box for a part on its way, empty, failed or there: the four lie in one cell, so the box is as tall as the tallest and nothing under it moves when the answer arrives. The lower line starts on its way and then gets its answer; the page says on the console if anything moved."
    >
      <div ref={root}>
        <Fits id="slot">
          {() => (
            <Stack gap={4} className="p-4">
              <Grid gap={4}>
                <SlotBox state="loading" name="On its way" />
                <SlotBox state="empty" name="Empty" />
                <SlotBox state="failed" name="Failed" long />
                <SlotBox state="ready" name="There" />
              </Grid>
              <Grid gap={4}>
                <SlotBox state={then('ready')} name="Arrives" />
                <SlotBox state={then('empty')} name="Arrives empty" long />
                <SlotBox state={then('failed')} name="Fails" />
              </Grid>
            </Stack>
          )}
        </Fits>
      </div>
    </Part>
  )
}

const PATTERNS: [PatternName, string][] = [
  ['single', 'One column: what is read goes on a Col inside it'],
  ['list-detail', 'A list and its item: one of the two under wide, side by side from there'],
  ['detail-side', 'An item and a side beside it from mid'],
  ['list-detail-side', 'Both: the side from mid, the list beside them from wide'],
  ['dashboard', 'Cards in equal tracks, as many as fit'],
]
function Patterns() {
  const [open, setOpen] = useState(true)
  return (
    <Part
      id="pattern"
      title="Pattern: the arrangements a page picks from"
      use="A page's body is one of five named grids (design/frame.css .pattern); the page fills list, main and side and writes no column of its own. Which areas stand is asked of the stage at 700 / 1100 / 1700."
    >
      <Segmented
        label="Item"
        size="sm"
        value={open ? 'open' : 'list'}
        onChange={(v) => setOpen(v === 'open')}
        options={[
          { id: 'open', label: 'An item is open' },
          { id: 'list', label: 'None is' },
        ]}
      />
      {PATTERNS.map(([is, what]) => (
        <div key={is} className="flex flex-col gap-2">
          <p className="type-small text-fg-2">
            <b className="text-fg-1">{is}</b> · {what}
          </p>
          <Fits id={`pattern ${is}`} tall>
            {() => (
              <Pattern
                is={is}
                open={open}
                list={
                  <>
                    <PaneHead>List</PaneHead>
                    <PaneScroll>{ROWS_OF(4)}</PaneScroll>
                  </>
                }
                side={
                  <>
                    <PaneHead>Side</PaneHead>
                    <Properties>
                      <Property name="State">Waiting</Property>
                      <Property name="Path">{WORD}</Property>
                    </Properties>
                  </>
                }
              >
                {is === 'dashboard' ? (
                  CARDS.map(([head, body]) => (
                    <div key={head} className="rounded-card bg-surface-1 p-3 shadow-e1">
                      <h3 className="type-heading truncate">{head}</h3>
                      <p className="type-small text-fg-3">{body}</p>
                    </div>
                  ))
                ) : (
                  <>
                    <PaneHead>Main</PaneHead>
                    <PaneScroll>
                      <Col className="py-4">
                        <p className="type-reading break-words text-fg-2">
                          {LONG}. {WORD}
                        </p>
                      </Col>
                    </PaneScroll>
                  </>
                )}
              </Pattern>
            )}
          </Fits>
        </div>
      ))}
    </Part>
  )
}

// ── the shortcuts (design/shortcuts.ts), the badges while ⌘ / Ctrl is held (KeyHints.tsx) and the agents strip ──────────
const many = (keys: string) => {
  const alts = keys.split(' / ')
  return alts.length > 4 ? `${alts[0]} / ${alts.at(-1)}` : keys
}
function Keys() {
  return (
    <Part
      id="keys"
      title="Shortcuts"
      use="Every shortcut, from the one registry (design/shortcuts.ts): its keys, what it does, where it answers. One verb per key; the innermost context wins. A control is given its keys from here (keys={K.paneNext}), so a tip, a badge and the ? sheet cannot name a key that moved."
    >
      {WHERES.map(([where, name]) => (
        <section key={where} aria-label={name} className="flex flex-col">
          <h3 className="type-meta flex h-row-sm items-center text-fg-3">{name}</h3>
          <ul className="grid grid-cols-1 gap-x-8 @mid:grid-cols-2 @wide:grid-cols-3">
            {inContext(where).map((id) => {
              const sc = SHORTCUTS[id]
              return (
                <li key={id} className="flex h-7 min-w-0 items-center gap-3">
                  <span className="type-small min-w-0 flex-1 truncate text-fg-2">
                    {sc.does}
                    {sc.page && <span className="text-fg-4"> · {sc.page}</span>}
                    {sc.typing && where === 'everywhere' && <span className="text-fg-4"> · also while typing</span>}
                  </span>
                  {/* (a run of keys, g 1 … g 9: its first and its last) */}
                  <Kbd keys={many(sc.keys)} className="shrink-0" />
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </Part>
  )
}
function Hints() {
  return (
    <Part
      id="hints"
      title="Key badges"
      use="While ⌘ / Ctrl is held, every control on screen that has a shortcut shows it: a small tag on the accent, over the page (nothing moves). On an icon button it hangs from the bottom edge, on a button or a tab from the bottom-right corner, in a row it sits at the right end; never on another badge, never outside the window. Shown here without the key."
    >
      <div id="hints-demo" className="flex flex-col gap-6 pb-2">
        <Line label="Icon buttons">
          <IconButton icon={Ellipsis} label="More actions" keys={K.itemMenu} />
          <IconButton icon={PanelRight} label="The pane after" keys={K.paneNext} />
          <IconButton icon={Inbox} label="Inbox" keys={K.goInbox} />
          <IconButton size="sm" icon={Bot} label="The next agent" keys={K.agentNext} />
        </Line>
        <Line label="Buttons">
          <Button variant="primary" icon={Play} keys={K.itemPrimary}>
            Run revise
          </Button>
          <Button variant="ghost" icon={Copy} keys={K.standupCopy}>
            Copy
          </Button>
          <Button variant="ghost" size="sm" keys={K.dayToday}>
            Today
          </Button>
          <Button variant="quiet" keys={K.palette}>
            Jump
          </Button>
        </Line>
        <Line label="Tabs">
          <TabBar
            label="Panes"
            value="activity"
            onChange={() => {}}
            tabs={[
              { id: 'activity', label: 'Activity', icon: MessageSquare, keys: K.paneActivity },
              { id: 'board', label: 'Board', icon: LayoutGrid, keys: K.paneBoard },
              { id: 'check', label: 'Check', icon: CircleDot, keys: K.paneCheck },
              { id: 'stack', label: 'Stack', icon: List, keys: K.paneStack },
            ]}
          />
        </Line>
        <Line label="A row">
          <Tip keys={K.goSettings}>
            <div className="w-64">
              <ListRow
                size="sm"
                lead={<Settings aria-hidden className="size-4" />}
                title="Settings"
                onClick={() => {}}
              />
            </div>
          </Tip>
        </Line>
      </div>
      <KeyHints demo="#hints-demo" />
    </Part>
  )
}

const AGO = (min: number) => new Date(Date.now() - min * 60_000).toISOString()
const journey = (n: number, more: Partial<Journey> = {}): Journey => ({
  key: `pr:${n}`,
  kind: 'pr',
  id: `acme/app#${n}`,
  label: `PR #${n}`,
  run: `r${n}`,
  state: 'running',
  intent: 'review',
  doing: 'reviewing',
  since: AGO(40 + n),
  tokensPerMin: 1200 + n * 37,
  ...more,
})
const STRIPS: [string, Journey[], Routed[]][] = [
  ['Nobody at work, one message held', [], [HELD()]],
  ['One agent', [journey(102, { state: 'asks', doing: undefined })], []],
  [
    'Three, each state',
    [
      journey(110),
      journey(102, { state: 'asks', doing: undefined }),
      journey(104, { state: 'queued', doing: undefined, tokensPerMin: 0 }),
    ],
    [],
  ],
  ['Twelve', Array.from({ length: 12 }, (_, i) => journey(200 + i, i % 4 === 1 ? { state: 'asks' } : {})), []],
  [
    'Long names',
    [
      journey(123456, { label: 'PR #123456', doing: 'reading every file the proration path touches, twice' }),
      {
        ...journey(7),
        key: 'ticket:LONGTEAM-10234',
        kind: 'ticket',
        id: 'LONGTEAM-10234',
        label: 'LONGTEAM-10234',
        intent: 'implement',
        doing: WORD_LONG(),
      },
      { ...journey(8), key: 'stack:s', kind: 'stack', id: 'acme/app#103', label: 'Stack app#103', state: 'asks' },
    ],
    [],
  ],
]
function HELD(): Routed {
  return {
    id: 'h1',
    text: 'should a paused seat keep its add-ons, or drop them at the next invoice?',
    at: AGO(3),
    verdict: 'held',
    by: 'rule',
    why: 'two agents could take it',
    options: [],
  }
}
function WORD_LONG() {
  return 'implementing-the-whole-thing-without-a-single-space-to-break-at'
}
const deskOf = (ledger: Journey[], held: Routed[], on?: string): Desk => {
  const seats = seat([], ledger)
  return {
    on: true,
    read: true,
    ledger,
    seats,
    order: orderOf(seats, ledger),
    focus: on ? { at: 'agent', key: on } : { at: 'desk' },
    rate: { tokensPerMin: ledger.reduce((n, j) => n + (j.tokensPerMin ?? 0), 0), usdPerHour: ledger.length * 0.93 },
    held,
    send: () => {},
    undo: () => {},
    move: () => {},
    cancel: () => {},
    now: () => {},
    stop: () => {},
    busy: false,
  }
}
function Strips({ panel }: { panel?: boolean }) {
  const id = panel ? 'strip-panel' : 'strip'
  const body = (
    <>
      {STRIPS.map(([name, ledger, held], i) => (
        <div key={name} className="flex flex-col gap-2">
          <span className="type-meta text-fg-4">{name}</span>
          <Fits id={`${id} ${name}`}>
            {(w) => (
              // (the cells the app has: the rail's 56 stands in for the narrowest box)
              <div style={{ width: w === FIT[0] ? 56 : '100%' }} className="py-2">
                <AgentStrip
                  desk={deskOf(ledger, held, i === 2 ? ledger[1]?.key : i === 3 ? ledger[5]?.key : undefined)}
                  advanced={i !== 1}
                  open={() => {}}
                  panel={panel ? 'shown' : undefined}
                />
              </div>
            )}
          </Fits>
        </div>
      ))}
      <Fits id={`${id} widths between`}>
        {(w) => (
          <div style={{ width: [120, 200, 300, 359, 419][FIT.indexOf(w)] }} className="py-2">
            <AgentStrip
              desk={deskOf(STRIPS[3][1], [], STRIPS[3][1][1].key)}
              advanced
              open={() => {}}
              panel={panel ? 'shown' : undefined}
            />
          </div>
        )}
      </Fits>
    </>
  )
  return panel ? (
    <Part
      id="strip-panel"
      title="Agents strip, its panel"
      use="The panel over the strip: the menu surface, as wide as the cell less its insets (never wider than a menu where the cell is wide). The rate, what is held at the front desk, then a row per agent: its cursor, name, what it does, its rate (Advanced) and its clock, each figure in a place of its own. Drawn open here; in the app a press opens it."
    >
      {body}
    </Part>
  ) : (
    <Part
      id="strip"
      title="Agents strip"
      use="Who the chat box talks to, in one cell of the shell’s grid. It reads the width of its cell: three seats, two, one, none, then the button alone (the rail). A seat that does not fit is counted in “+N”, which opens the panel. Every part has its width: a number changing moves nothing."
    >
      {body}
    </Part>
  )
}

export function NextKit() {
  useFitCheck()
  return (
    <div className="stage h-dvh overflow-y-auto bg-bg-app text-fg-2">
      <div className="flex flex-col gap-10 p-8">
        <header>
          <h1 className="type-title">Concierge kit</h1>
          <p className="type-small mt-1 text-fg-3">The tokens and parts. Contract: dev/overhaul/v3/foundation.md</p>
        </header>
        <Tokens />
        <Buttons />
        <Choices />
        <Small />
        <Rows />
        <States />
        <Heads />
        <Arrangements />
        <Stacks />
        <Clusters />
        <Splits />
        <Grids />
        <Slots />
        <Patterns />
        <Keys />
        <Hints />
        <Strips />
        <Strips panel />
        <KitStress only={only} />
      </div>
    </div>
  )
}
