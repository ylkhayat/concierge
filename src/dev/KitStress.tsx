// The kit under awkward content (dev server only: /?gallery=kit&only=stress-<part>, or &only=stress for all of them):
// each shared part that takes words or a list, filled with what real data will one day hand it (nothing, one
// character, a word with nowhere to break, a long sentence, right-to-left and CJK text, digits that grow, none / one /
// 200 items, every slot long at once, and a few random mixes), in boxes of the five widths. The content is made from
// one seed (stressContent.ts; `&seed=<n>` tries another), so a failure comes back when the page is opened again.
// The page checks itself (stressCheck.ts) and says on the console, by part, case and width:
//   wider than its box · words cut with no ellipsis · two things overlapping
//   a part that keeps one height got taller · a neighbour moved when a number grew or an answer arrived
// `pnpm verify:ui` reads that as an error of the screen (kit-stress-<part>, dev/preview/screens.mjs).
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Ellipsis, Filter, Inbox, Play, Plus, Ticket } from 'lucide-react'
import { Badge } from '../design/Badge.tsx'
import { Button, IconButton } from '../design/Button.tsx'
import { Chip } from '../design/Chip.tsx'
import { Dot } from '../design/Dot.tsx'
import { Empty, ErrorState } from '../design/Empty.tsx'
import { Cluster } from '../design/layout/Cluster.tsx'
import { Grid } from '../design/layout/Grid.tsx'
import { Split } from '../design/layout/Split.tsx'
import { Stack } from '../design/layout/Stack.tsx'
import { Menu, Select, type MenuItem } from '../design/Menu.tsx'
import { Meter, StepMeter } from '../design/Meter.tsx'
import { OneLine } from '../design/OneLine.tsx'
import { SearchField } from '../design/SearchField.tsx'
import { Segmented } from '../design/Segmented.tsx'
import { Slot, type SlotState } from '../design/Slot.tsx'
import { StateBadge } from '../design/StateBadge.tsx'
import { TabBar } from '../design/TabBar.tsx'
import { Tip } from '../design/Tip.tsx'
import { Bar } from '../next/kit/Page.tsx'
import { PageHead } from '../next/kit/PageHead.tsx'
import { ListRow, SectionLabel } from '../next/kit/Row.tsx'
import { faultsOf, FIT } from './stressCheck.ts'
import { contentOf, DIGITS, mixesOf, SEED, textsOf, type Content } from './stressContent.ts'

type Case = {
  name: string
  /** the part, filled; a function when it starts on its way and then gets its answer (`arrived`) */
  node: ReactNode | ((arrived: boolean) => ReactNode)
  /** the part keeps one height whatever it holds: every such case of a section is as tall as the others (`true`:
   *  the case's whole box; a selector: the part itself, where its neighbour may go to a next line) */
  line?: boolean | string
  /** [group, selector]: what the selector finds stands at one place in every case of the group (a number grew) */
  steady?: [string, string]
  /** its box is as tall once its answer has arrived as it was on its way */
  holds?: boolean
  /** [edge, selector]: what the selector finds stands at that edge of the case's box (a row that says `align`) */
  edge?: ['top' | 'bottom', string]
}
type Section = { id: string; title: string; promise: string; cases: (c: Content) => Case[] }

const no = () => {}
/** A short neighbour at the end of a line: what a long part must not push out or lie on. */
const After = () => <Button variant="primary">Go</Button>
/** One line that does not wrap: the part and a neighbour. What may be cut gives way. */
const Line = ({ children }: { children: ReactNode }) => (
  <Cluster gap={2} wrap={false}>
    {children}
    <After />
  </Cluster>
)
/** A row that wraps: a part as wide as the box takes a line of its own and its neighbour goes under it. */
const Wrap = ({ children }: { children: ReactNode }) => (
  <Cluster gap={2}>
    {children}
    <After />
  </Cluster>
)
/** A box that scrolls what is taller than it (the scroller is the page's, around the part: never the part itself). */
const Scroll = ({ children }: { children: ReactNode }) => <div className="max-h-64 overflow-y-auto">{children}</div>
const Tile = ({ children }: { children?: ReactNode }) => (
  <div className="type-small truncate rounded-ctl bg-fill px-3 py-2 text-fg-2">{children}</div>
)
const rowsOf = (names: string[]) =>
  names.map((n, i) => (
    <ListRow key={i} lead={<Dot tone={i % 5 ? 'idle' : 'wait'} />} title={n} slots={[{ w: 40, node: `${i + 1}h` }]} />
  ))

const SECTIONS: Section[] = [
  {
    id: 'stress-button',
    title: 'Button',
    promise:
      'Three heights, whatever its words: they stay on one line, cut with an ellipsis, and the button is never wider than its box. A reason it failed for is one line beside it, cut the same way.',
    cases: (c) => [
      ...textsOf(c).map(([name, t]) => ({
        name,
        line: true,
        node: (
          <Stack gap={1} align="start">
            <Button variant="quiet" icon={Play}>
              {t}
            </Button>
          </Stack>
        ),
      })),
      ...textsOf(c).map(([name, t]) => ({
        name: `pending, ${name}`,
        line: true,
        node: (
          <Stack gap={1} align="start">
            <Button variant="quiet" busy>
              {t || 'Run'}
            </Button>
          </Stack>
        ),
      })),
      ...textsOf(c).map(([name, t]) => ({
        name: `in a line that does not wrap, ${name}`,
        line: true,
        node: (
          <Line>
            <span className="type-small min-w-0 flex-1 truncate text-fg-1">{c.sentence}</span>
            <Button variant="quiet" icon={Play}>
              {t}
            </Button>
          </Line>
        ),
      })),
      {
        name: 'words and a count, long',
        line: 'button',
        node: (
          <Wrap>
            <Button variant="outline">
              {c.word} <span className="shrink-0 text-fg-3">12</span>
            </Button>
          </Wrap>
        ),
      },
      {
        name: 'more lines when it says wrap',
        node: (
          <Stack gap={1} align="start">
            <Button variant="quiet" wrap className="wrap-anywhere">
              {c.sentence}
            </Button>
          </Stack>
        ),
      },
      ...DIGITS.map((d) => ({
        name: `beside a title, digits ${d}`,
        line: true,
        node: (
          <Line>
            <span className="type-small min-w-0 flex-1 truncate text-fg-1">{c.sentence}</span>
            <Button variant="quiet">Approve {d}</Button>
          </Line>
        ),
      })),
      {
        name: 'failed, long reason',
        line: true,
        node: (
          <Line>
            <Button variant="quiet" busy={false} error={c.sentence}>
              Run
            </Button>
          </Line>
        ),
      },
      {
        name: 'failed, a reason with nowhere to break',
        line: true,
        node: (
          <Line>
            <Button variant="quiet" busy={false} error={c.word}>
              Run
            </Button>
          </Line>
        ),
      },
      ...mixesOf(c.seed, 'button', ['error', 'tip']).map((m, i) => ({
        name: `mix ${i + 1}`,
        line: true,
        node: (
          <Line>
            <Button variant="outline" busy={false} error={m.error || undefined} tip={m.tip || undefined}>
              Run
            </Button>
          </Line>
        ),
      })),
    ],
  },
  {
    id: 'stress-chip',
    title: 'Chip',
    promise: 'One line, 24px (28 in a toolbar), never wider than its box; its words are cut with an ellipsis.',
    cases: (c) => [
      ...textsOf(c).map(([name, t]) => ({
        name,
        line: '.chip',
        node: (
          <Wrap>
            <Chip dot="run">{t}</Chip>
          </Wrap>
        ),
      })),
      ...textsOf(c).map(([name, t]) => ({
        name: `as a button, ${name}`,
        line: '.chip',
        node: (
          <Wrap>
            <Chip icon={Ticket} opens onClick={no}>
              {t}
            </Chip>
          </Wrap>
        ),
      })),
      {
        name: 'three long chips',
        line: '.chip',
        node: (
          <Wrap>
            <Chip>{c.word}</Chip>
            <Chip dot="wait">{c.sentence}</Chip>
            <Chip icon={Ticket}>{c.cjk}</Chip>
          </Wrap>
        ),
      },
    ],
  },
  {
    id: 'stress-badge',
    title: 'Badge',
    promise: 'A fixed height: a badge that changes its word never changes its row, and is never wider than its box.',
    cases: (c) => [
      ...textsOf(c).map(([name, t]) => ({
        name,
        line: '[data-part]',
        node: (
          <Wrap>
            <Badge tone="wait" data-part="">
              {t}
            </Badge>
          </Wrap>
        ),
      })),
      ...textsOf(c).map(([name, t]) => ({
        name: `plain, ${name}`,
        line: '[data-part]',
        node: (
          <Wrap>
            <Badge tone="ok" form="plain" dot data-part="">
              {t}
            </Badge>
          </Wrap>
        ),
      })),
      {
        name: "in a row's slot, long word",
        line: true,
        node: (
          <ListRow
            title="Proration skips a paused seat"
            slots={[{ w: 64, node: <Badge tone="fail">{c.word}</Badge> }]}
          />
        ),
      },
    ],
  },
  {
    id: 'stress-statebadge',
    title: 'StateBadge',
    promise: 'One word on a pill; what happened is an overlay over the page, laid out, never wider than the window.',
    cases: (c) => [
      ...textsOf(c).map(([name, t]) => ({
        name,
        line: '.rounded-full',
        node: (
          <Wrap>
            <StateBadge tone="fail" label={t} />
          </Wrap>
        ),
      })),
      ...textsOf(c).map(([name, t]) => ({
        name: `with a detail, ${name}`,
        line: '.rounded-full',
        node: (
          <Wrap>
            <StateBadge tone="fail" label={t || 'failed'} title={t} at="05:46 PM" detail={t} hint={t} />
          </Wrap>
        ),
      })),
      {
        name: 'everything long',
        line: '.rounded-full',
        node: (
          <Wrap>
            <StateBadge
              tone="wait"
              label={c.word}
              title={c.sentence}
              at={c.sentence}
              detail={`${c.sentence}\n${c.word}\npackages/${c.word}/index.ts\n${c.rtl}\n${c.cjk}`}
              hint={c.word}
            />
          </Wrap>
        ),
      },
      ...textsOf(c).map(([name, t]) => ({
        name: `a short title, when ${name}`,
        line: '.rounded-full',
        node: (
          <Wrap>
            <StateBadge tone="fail" label="failed" title="Check failed" at={t} detail={c.sentence} />
          </Wrap>
        ),
      })),
    ],
  },
  {
    id: 'stress-row',
    title: 'ListRow, SectionLabel',
    promise:
      'One line at one height; the title is cut with an ellipsis, the hint gives way first, slots keep their width whatever they hold.',
    cases: (c) => [
      ...textsOf(c).map(([name, t]) => ({
        name,
        line: true,
        node: (
          <ListRow
            lead={<Dot tone="wait" />}
            title={t}
            hint="Asked you a question"
            slots={[
              { w: 64, node: 'AC-200' },
              { w: 32, node: '2h' },
            ]}
            actions={<IconButton size="sm" icon={Ellipsis} label="More" />}
            onClick={no}
          />
        ),
      })),
      ...textsOf(c).map(([name, t]) => ({
        name: `hint, ${name}`,
        line: true,
        node: <ListRow lead={<Dot tone="run" />} title="Proration skips a paused seat" hint={t} />,
      })),
      ...DIGITS.map((d) => ({
        name: `slot, digits ${d}`,
        line: true,
        steady: ['slot digits', '.row-title'] as [string, string],
        node: (
          <ListRow
            lead={<Dot tone="idle" />}
            title={c.sentence}
            slots={[
              { w: 48, node: d },
              { w: 32, node: `${d}h` },
            ]}
          />
        ),
      })),
      {
        name: 'everything long',
        line: true,
        node: (
          <ListRow
            lead={<Dot tone="fail" />}
            title={c.word}
            hint={c.sentence}
            slots={[
              { w: 64, node: c.word },
              { w: 32, node: c.cjk },
            ]}
            actions={<IconButton size="sm" icon={Ellipsis} label="More" />}
            onClick={no}
          />
        ),
      },
      {
        name: 'two lines, everything long',
        node: (
          <ListRow
            size="2"
            lead={<Dot tone="fail" />}
            title={c.word}
            sub={c.sentence}
            slots={[{ w: 32, node: c.word }]}
          />
        ),
      },
      { name: 'two lines, right-to-left', node: <ListRow size="2" title={c.rtl} sub={c.rtl} /> },
      ...[0, 1, 200].map((n) => ({
        name: `${n} rows under a label`,
        node: (
          <div className="flex max-h-64 flex-col overflow-y-auto">
            <SectionLabel count={n} end={<IconButton size="sm" icon={Plus} label="New" />}>
              {/* a heading of its own: "Needs you" is a signal's, and its number is the server's to give */}
              {n === 200 ? c.sentence : 'Bookmarked'}
            </SectionLabel>
            {rowsOf(c.names.slice(0, n))}
          </div>
        ),
      })),
      ...mixesOf(c.seed, 'row', ['title', 'hint', 'slot']).map((m, i) => ({
        name: `mix ${i + 1}`,
        line: true,
        node: <ListRow lead={<Dot tone="ok" />} title={m.title} hint={m.hint} slots={[{ w: 56, node: m.slot }]} />,
      })),
    ],
  },
  {
    id: 'stress-pagehead',
    title: 'PageHead',
    promise:
      'One height on every page, one line, nothing wraps: the name and the status give way, the actions keep their place.',
    cases: (c) => [
      ...textsOf(c).map(([name, t]) => ({
        name,
        line: true,
        node: <PageHead name={t} sub="12 need you" primary={<After />} />,
      })),
      ...textsOf(c).map(([name, t]) => ({
        name: `sub, ${name}`,
        line: true,
        node: <PageHead name="Inbox" sub={t} />,
      })),
      ...textsOf(c).map(([name, t]) => ({
        name: `status, ${name}`,
        line: true,
        node: (
          <PageHead
            crumb="acme/app"
            name="Proration skips a paused seat"
            status={{ tone: 'run', label: t, sentence: t }}
            primary={<After />}
          />
        ),
      })),
      {
        name: 'a name that is a node, long word',
        line: true,
        node: <PageHead name={<h1 className="type-title truncate">{c.word}</h1>} sub={c.sentence} />,
      },
      {
        name: 'stacked, everything long',
        line: true,
        node: <PageHead stack name={<h1 className="type-heading truncate">{c.word}</h1>} sub={c.sentence} />,
      },
      {
        name: 'everything long',
        line: true,
        node: (
          <PageHead
            crumb={c.word}
            name={c.sentence}
            status={{ tone: 'wait', label: c.word, sentence: c.sentence }}
            tools={<IconButton icon={Filter} label="Filter" />}
            help={{ what: c.sentence, keys: [['c', c.word]] }}
            primary={<After />}
            more={[{ id: 'a', label: c.word, hint: c.sentence, onSelect: no }]}
          />
        ),
      },
      ...mixesOf(c.seed, 'pagehead', ['crumb', 'name', 'sub']).map((m, i) => ({
        name: `mix ${i + 1}`,
        line: true,
        node: <PageHead crumb={m.crumb} name={m.name} sub={m.sub} primary={<After />} />,
      })),
    ],
  },
  {
    id: 'stress-tabbar',
    title: 'TabBar',
    promise: "Words on a page's bar, one line; a count that arrives late moves no tab (`reserve`).",
    cases: (c) => {
      const bar = (tabs: { id: string; label: string; count?: number; reserve?: boolean }[]) => (
        <Bar end={<IconButton icon={Filter} label="Filter" />}>
          <TabBar label="Panes" value={tabs[0]?.id ?? ''} onChange={no} tabs={tabs} />
        </Bar>
      )
      return [
        ...textsOf(c).map(([name, t]) => ({
          name,
          line: true,
          node: bar([
            { id: 'a', label: t },
            { id: 'b', label: 'Board', count: 2 },
          ]),
        })),
        ...[0, 1, 200].map((n) => ({
          name: `${n} tabs`,
          line: true,
          node: bar(c.names.slice(0, n).map((label, i) => ({ id: String(i), label }))),
        })),
        ...[0, 9].map((count) => ({
          name: `a count arrives: ${count}`,
          line: true,
          steady: ['count arrives', '[role="tab"]'] as [string, string],
          node: bar([
            { id: 'a', label: 'Activity' },
            { id: 'b', label: 'Board', count, reserve: true },
            { id: 'c', label: 'Check' },
          ]),
        })),
        ...[10, 1000].map((count) => ({
          name: `count ${count}`,
          line: true,
          node: bar([
            { id: 'a', label: 'Activity', count },
            { id: 'b', label: 'Board', count, reserve: true },
          ]),
        })),
      ]
    },
  },
  {
    id: 'stress-segmented',
    title: 'Segmented',
    promise: 'Two or three values, all in view, at one height; only its thumb moves.',
    cases: (c) => {
      const seg = (labels: string[], full?: boolean) => (
        <Segmented
          label="View"
          full={full}
          value="0"
          onChange={no}
          options={labels.map((label, i) => ({ id: String(i), label }))}
        />
      )
      return [
        ...textsOf(c).map(([name, t]) => ({ name, line: '.seg', node: <Wrap>{seg([t, 'Board'])}</Wrap> })),
        ...textsOf(c).map(([name, t]) => ({
          name: `full width, ${name}`,
          line: '.seg',
          node: seg([t, 'Board'], true),
        })),
        ...[0, 1, 3, 12, 200].map((n) => ({
          name: `${n} options`,
          line: '.seg',
          node: <Wrap>{seg(c.names.slice(0, n))}</Wrap>,
        })),
        {
          name: '200 options, the last chosen',
          line: '.seg',
          node: (
            <Segmented
              label="View"
              value="199"
              onChange={no}
              options={c.names.map((label, i) => ({ id: String(i), label }))}
            />
          ),
        },
        { name: '200 options, full width', line: '.seg', node: seg(c.names, true) },
        { name: 'three long options', line: '.seg', node: <Wrap>{seg([c.word, c.sentence, c.cjk])}</Wrap> },
      ]
    },
  },
  {
    id: 'stress-menu',
    title: 'Menu, Select',
    promise:
      'Every row of the list is 32px and one line: a hint follows its label, quieter and cut short. The list is never wider than the window; a long one scrolls inside.',
    cases: (c) => {
      const item = (label: string, i = 0): MenuItem => ({ id: String(i), label, onSelect: no })
      return [
        ...textsOf(c).map(([name, t]) => ({
          name,
          line: true,
          node: (
            <Line>
              {/* (its button is a Button: what a long label does to one is stress-button's to say) */}
              <Menu
                variant="quiet"
                items={[item(t), { id: 'h', label: 'Copy link', hint: t, keys: 'c', onSelect: no }]}
              >
                Run
              </Menu>
            </Line>
          ),
        })),
        ...[0, 1, 200].map((n) => ({
          name: `${n} items`,
          line: true,
          node: (
            <Line>
              <Menu variant="ghost" icon={Ellipsis} label="More" items={c.names.slice(0, n).map(item)} />
            </Line>
          ),
        })),
        {
          name: 'everything long',
          line: true,
          node: (
            <Line>
              <Menu
                variant="quiet"
                items={[
                  { heading: c.sentence },
                  { id: 'a', label: c.word, hint: c.sentence, keys: 'mod+shift+c', icon: Play, onSelect: no },
                  { id: 'b', label: c.sentence, hint: c.word, danger: true, onSelect: no },
                  { separator: true },
                  {
                    segmented: c.sentence,
                    value: 'a',
                    onChange: no,
                    options: [
                      { id: 'a', label: c.cjk },
                      { id: 'b', label: c.rtl },
                    ],
                  },
                ]}
              >
                Run
              </Menu>
            </Line>
          ),
        },
        ...textsOf(c).map(([name, t]) => ({
          name: `Select, ${name}`,
          line: true,
          node: (
            <Line>
              <Select
                label="Model"
                value="a"
                onChange={no}
                options={[
                  { value: 'a', label: t, aside: t, hint: t, group: t || undefined },
                  { value: 'b', label: 'Sonnet', aside: 'now' },
                ]}
              />
            </Line>
          ),
        })),
        {
          name: 'Select, 200 options, none chosen',
          line: true,
          node: (
            <Line>
              <Select
                label="Model"
                value={undefined}
                placeholder={c.sentence}
                onChange={no}
                options={c.names.map((label, i) => ({ value: String(i), label }))}
              />
            </Line>
          ),
        },
      ]
    },
  },
  {
    id: 'stress-empty',
    title: 'Empty, ErrorState',
    promise:
      'What is not here, in a sentence, in the place of what would be: it wraps inside its pane and pushes nothing out.',
    cases: (c) => [
      ...textsOf(c).map(([name, t]) => ({
        name,
        node: (
          <Empty
            icon={Inbox}
            title={t}
            hint={t}
            action={
              <Button variant="quiet" icon={Plus}>
                Start a ticket
              </Button>
            }
          />
        ),
      })),
      ...textsOf(c).map(([name, t]) => ({
        name: `quiet, ${name}`,
        node: <Empty quiet icon={Inbox} title={t} action={<Button variant="ghost">Add</Button>} />,
      })),
      ...textsOf(c).map(([name, t]) => ({
        name: `failed, ${name}`,
        node: <ErrorState title={t} error={new Error(t)} retry={no} />,
      })),
      ...textsOf(c).map(([name, t]) => ({
        name: `failed quiet, ${name}`,
        node: <ErrorState quiet title={t} retry={no} />,
      })),
      { name: 'at the start, long word', node: <Empty align="start" title={c.word} hint={c.word} /> },
    ],
  },
  {
    id: 'stress-slot',
    title: 'Slot',
    promise:
      'One box for a part on its way, empty, failed or there: as tall as the tallest of them, so nothing moves when the answer arrives.',
    cases: (c) => {
      const slot = (state: SlotState, n: number, words: string) => (
        <Slot
          state={state}
          rows={n || 1}
          empty={<Empty quiet title={words} />}
          failed={<ErrorState quiet title={words} retry={no} />}
        >
          {rowsOf(c.names.slice(0, n))}
        </Slot>
      )
      const then = (to: SlotState, n: number, words: string) => (arrived: boolean) =>
        slot(arrived ? to : 'loading', n, words)
      return [
        ...textsOf(c).flatMap(([name, t]) => [
          { name: `arrives empty, ${name}`, holds: true, node: then('empty', 3, t) },
          { name: `fails, ${name}`, holds: true, node: then('failed', 3, t) },
        ]),
        ...[1, 200].map((n) => ({ name: `${n} rows arrive`, holds: true, node: then('ready', n, 'Nothing here') })),
        { name: 'no rows arrive', holds: true, node: then('empty', 0, 'Nothing here') },
        { name: 'on its way, 200 rows', node: slot('loading', 200, c.sentence) },
      ]
    },
  },
  {
    id: 'stress-oneline',
    title: 'OneLine',
    promise: 'A row of chips that stays one line: the ones that do not fit wait behind "+N".',
    cases: (c) => {
      const chips = (names: string[]) => (
        <div className="flex min-w-0 items-center gap-2">
          <OneLine>
            {names.map((n, i) => (
              <Chip key={i}>{n}</Chip>
            ))}
          </OneLine>
          <After />
        </div>
      )
      return [
        ...textsOf(c).map(([name, t]) => ({ name, line: true, node: chips(['Open', t, 'acme/app']) })),
        ...[0, 1, 200].map((n) => ({ name: `${n} chips`, line: true, node: chips(c.names.slice(0, n)) })),
        { name: 'every chip long', line: true, node: chips([c.word, c.sentence, c.cjk, c.rtl]) },
      ]
    },
  },
  {
    id: 'stress-tip',
    title: "Tip: its anchor, and the tip's own words",
    promise:
      'Around a control the wrapper has no box at all: the control stands as it would alone. The tip is a short line, never wider than the window.',
    cases: (c) => [
      ...textsOf(c).map(([name, t]) => ({
        name,
        line: '.chip',
        node: (
          <Wrap>
            <Tip text={t} keys="mod+k">
              <Chip onClick={no}>{t}</Chip>
            </Tip>
          </Wrap>
        ),
      })),
      ...textsOf(c).map(([name, t]) => ({
        name: `a word that takes the focus, ${name}`,
        line: true,
        node: (
          <Line>
            <Tip focusable text={t}>
              <span className="type-small truncate text-fg-2">{t}</span>
            </Tip>
          </Line>
        ),
      })),
      {
        name: 'an icon, a long tip',
        line: true,
        node: (
          <Line>
            <IconButton icon={Filter} label={c.sentence} keys="g 1" />
            <IconButton icon={Ellipsis} label={c.word} />
          </Line>
        ),
      },
    ],
  },
  {
    id: 'stress-search',
    title: 'SearchField',
    promise:
      'One field, 28px: the icon at the left and the way to clear at the right keep their place, the words run between them.',
    cases: (c) => [
      ...textsOf(c).map(([name, t]) => ({
        name,
        line: true,
        node: <SearchField label="Filter pull requests" value={t} onChange={no} />,
      })),
      ...textsOf(c).map(([name, t]) => ({
        name: `its label, ${name}`,
        line: true,
        node: (
          <Line>
            <SearchField label={t} look="ghost" value="" onChange={no} className="flex-1" />
          </Line>
        ),
      })),
      {
        name: 'in a bar, long word',
        node: (
          <Bar end={<IconButton icon={Filter} label="Filter" />}>
            <SearchField label={c.word} value={c.word} onChange={no} className="w-56" />
          </Bar>
        ),
      },
    ],
  },
  {
    id: 'stress-meter',
    title: 'Meter, StepMeter',
    promise:
      'It only ever changes the width of its fill, so nothing around it moves; a value past the whole is the whole.',
    cases: (c) => {
      const beside = (value: number, max: number, words: string, part?: number) => (
        <Cluster gap={2} wrap={false}>
          <Meter label={c.sentence} value={value} max={max} part={part} valueText={c.word} className="flex-1" />
          <span className="type-meta nums w-16 shrink-0 truncate text-right text-fg-3">{words}</span>
        </Cluster>
      )
      return [
        ...[0, 1, 200].map((v) => ({
          name: `${v} of 100`,
          line: true,
          steady: ['meter value', '[role="meter"]'] as [string, string],
          node: beside(v, 100, String(v)),
        })),
        ...DIGITS.map((d) => ({
          name: `digits ${d}`,
          line: true,
          steady: ['meter digits', '[role="meter"]'] as [string, string],
          node: beside(Number(d.replace(',', '')), 1000, d),
        })),
        { name: 'under nothing', line: true, node: beside(-5, 100, '-5') },
        { name: 'of nothing', line: true, node: beside(5, 0, '5 of 0') },
        { name: 'a part larger than the value', line: true, node: beside(40, 100, '40', 90) },
        { name: 'not a number', line: true, node: beside(NaN, 100, c.word) },
        ...[0, 1, 200].map((steps) => ({
          name: `${steps} steps`,
          node: <StepMeter label={c.word} value={Math.ceil(steps / 2)} steps={steps} busy />,
        })),
      ]
    },
  },
  {
    id: 'stress-stack',
    title: 'Stack, with awkward children',
    promise: 'Parts one under the other: it grows down, never sideways.',
    cases: (c) => [
      ...textsOf(c).map(([name, t]) => ({
        name,
        node: (
          <Stack gap={2} className="p-4">
            <Tile>{t}</Tile>
            <Chip>{t}</Chip>
            <ListRow title={t} hint={t} slots={[{ w: 40, node: t }]} />
            <Stack gap={1} align="start">
              <Badge tone="wait">{t}</Badge>
              <Button variant="quiet">An action</Button>
            </Stack>
          </Stack>
        ),
      })),
      ...[0, 1, 200].map((n) => ({
        name: `${n} children`,
        node: (
          <Scroll>
            <Stack gap={1} className="p-4">
              {c.names.slice(0, n).map((t, i) => (
                <Tile key={i}>{t}</Tile>
              ))}
            </Stack>
          </Scroll>
        ),
      })),
      ...[0, 1, 200].map((n) => ({
        name: `${n} children, the Stack itself the scroller`,
        node: (
          <Stack gap={1} scroll className="max-h-64 p-4">
            {c.names.slice(0, n).map((t, i) => (
              <Tile key={i}>{t}</Tile>
            ))}
          </Stack>
        ),
      })),
    ],
  },
  {
    id: 'stress-cluster',
    title: 'Cluster, with awkward children',
    promise:
      'Parts in a row that goes to a next line when the box is too narrow; `wrap={false}`: one line, and what may be cut gives way.',
    cases: (c) => [
      ...textsOf(c).map(([name, t]) => ({
        name,
        node: (
          <Cluster gap={2} className="p-4">
            <Chip>{t}</Chip>
            <Button variant="quiet">An action</Button>
            <Badge tone="wait">{t}</Badge>
            <Chip dot="run">Running</Chip>
          </Cluster>
        ),
      })),
      ...textsOf(c).flatMap(([name, t]) => [
        {
          name: `one line with a chip and a badge, ${name}`,
          line: true,
          node: (
            <Cluster gap={2} wrap={false}>
              <Dot tone="run" />
              <span className="type-small min-w-0 flex-1 truncate text-fg-1">{c.sentence}</span>
              <Chip icon={Ticket}>{t}</Chip>
              <Badge tone="wait">{t}</Badge>
              <IconButton size="sm" icon={Ellipsis} label="More" />
            </Cluster>
          ),
        },
        {
          name: `one line, a short title, ${name}`,
          line: true,
          node: (
            <Cluster gap={2} wrap={false}>
              <span className="type-small min-w-0 flex-1 truncate text-fg-1">Billing</span>
              <Chip dot="run" opens onClick={no}>
                {t}
              </Chip>
              <Badge tone="fail" icon={Ticket}>
                {t}
              </Badge>
              <Badge tone="ok" form="plain" dot>
                {t}
              </Badge>
              <Chip>Ready</Chip>
            </Cluster>
          ),
        },
      ]),
      ...(['start', 'end'] as const).flatMap((align) =>
        [true, false].map((wrap) => ({
          name: `lined up at the ${align}${wrap ? '' : ', one line'}`,
          edge: [align === 'start' ? 'top' : 'bottom', '.chip, [data-short]'] as ['top' | 'bottom', string],
          node: (
            <Cluster gap={2} align={align} wrap={wrap}>
              <div className="h-ctl-lg w-8 shrink-0 rounded-ctl bg-fill" />
              <Chip>Ready</Chip>
              <Badge tone="ok" data-short="">
                ok
              </Badge>
            </Cluster>
          ),
        })),
      ),
      {
        name: 'one line, every chip long',
        line: true,
        node: (
          <Cluster gap={2} wrap={false}>
            <span className="type-small min-w-0 flex-1 truncate text-fg-1">{c.sentence}</span>
            <Chip>{c.word}</Chip>
            <Chip dot="wait">{c.sentence}</Chip>
            <Badge tone="wait">{c.cjk}</Badge>
            <Badge tone="idle">{c.rtl}</Badge>
            <Button variant="quiet" size="sm">
              Approve
            </Button>
          </Cluster>
        ),
      },
      ...textsOf(c).map(([name, t]) => ({
        name: `one line, ${name}`,
        line: true,
        node: (
          <Cluster gap={2} wrap={false}>
            <Dot tone="run" />
            <span className="type-small min-w-0 flex-1 truncate text-fg-1">{t}</span>
            <span className="type-meta shrink-0 text-fg-3">2h</span>
            <IconButton size="sm" icon={Ellipsis} label="More" />
          </Cluster>
        ),
      })),
      ...textsOf(c).map(([name, t]) => ({
        name: `between, ${name}`,
        node: (
          <Cluster gap={2} justify="between" className="p-4">
            <span className="type-small truncate text-fg-1">{t}</span>
            <Cluster gap={1}>
              <Button variant="quiet">Dismiss</Button>
              <Button variant="primary">Approve</Button>
            </Cluster>
          </Cluster>
        ),
      })),
      ...[0, 1, 200].map((n) => ({
        name: `${n} children`,
        node: (
          <Scroll>
            <Cluster gap={1} className="p-4">
              {c.names.slice(0, n).map((t, i) => (
                <Chip key={i}>{t}</Chip>
              ))}
            </Cluster>
          </Scroll>
        ),
      })),
    ],
  },
  {
    id: 'stress-split',
    title: 'Split, with awkward children',
    promise:
      'Two parts: one under the other in a narrow box, side by side from `at`; neither ever wider than its share.',
    cases: (c) => [
      ...textsOf(c).flatMap(([name, t]) => [
        {
          name: `two halves, ${name}`,
          node: (
            <Split gap={4} className="p-4">
              <Tile>{t}</Tile>
              <ListRow title={t} slots={[{ w: 40, node: t }]} />
            </Split>
          ),
        },
        {
          name: `a side from mid, ${name}`,
          node: (
            <Split gap={4} side="start" at="mid" className="p-4">
              <Stack gap={1} align="start">
                <Badge tone="wait">{t}</Badge>
                <Chip>{t}</Chip>
              </Stack>
              <Empty quiet title={t} />
            </Split>
          ),
        },
        {
          name: `the list's width at the end from wide, ${name}`,
          node: (
            <Split gap={6} side="end" width="list" at="wide" align="start" className="p-4">
              <ListRow title={t} hint={t} />
              <Tile>{t}</Tile>
            </Split>
          ),
        },
      ]),
      { name: 'no children', node: <Split gap={4} className="p-4" /> },
      {
        name: 'one child',
        node: (
          <Split gap={4} side="end" className="p-4">
            <Tile>{c.word}</Tile>
          </Split>
        ),
      },
      {
        name: '200 children',
        node: (
          <Scroll>
            <Split gap={2} className="p-4">
              {c.names.map((t, i) => (
                <Tile key={i}>{t}</Tile>
              ))}
            </Split>
          </Scroll>
        ),
      },
    ],
  },
  {
    id: 'stress-grid',
    title: 'Grid, with awkward children',
    promise: 'Equal tracks, as many as fit or a count per width of its box: a child never widens its track.',
    cases: (c) => {
      const card = (t: string, i = 0) => (
        <div key={i} className="rounded-card bg-surface-1 p-3 shadow-e1">
          <h3 className="type-heading truncate pb-1">{t}</h3>
          <p className="type-small truncate pb-2 text-fg-3">{t}</p>
          <Chip>{t}</Chip>
        </div>
      )
      return [
        ...textsOf(c).flatMap(([name, t]) => [
          {
            name: `as many as fit, ${name}`,
            node: (
              <Grid gap={4} rows={3} className="p-4">
                {[t, 'Cost', t].map(card)}
              </Grid>
            ),
          },
          {
            name: `a count per width, ${name}`,
            node: (
              <Grid gap={2} cols={1} mid={2} wide={4} className="p-4">
                {[t, 'Cost', t, 'Versions'].map((x, i) => (
                  <Tile key={i}>{x}</Tile>
                ))}
              </Grid>
            ),
          },
        ]),
        ...[0, 1, 200].map((n) => ({
          name: `${n} children`,
          node: (
            <Scroll>
              <Grid gap={2} min="list" className="p-4">
                {c.names.slice(0, n).map(card)}
              </Grid>
            </Scroll>
          ),
        })),
        ...[0, 1, 200].map((n) => ({
          name: `${n} children, four across`,
          node: (
            <Scroll>
              <Grid gap={2} cols={4} className="p-4">
                {c.names.slice(0, n).map((t, i) => (
                  <Tile key={i}>{t}</Tile>
                ))}
              </Grid>
            </Scroll>
          ),
        })),
      ]
    },
  },
]

/** The ids of the stress sections: each is a screen of dev/preview/screens.mjs (kit-<id>). */
export const STRESS = SECTIONS.map((s) => s.id)

const boxesOf = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('[data-stress]')]
const most = (ns: number[]) => {
  const count = new Map<number, number>()
  for (const n of ns) count.set(n, (count.get(n) ?? 0) + 1)
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0]
}

/** Everything a section's boxes fail at, as lines that name the part, the case and the width. */
function faultsIn(root: HTMLElement, part: string): string[] {
  const out: string[] = []
  const at = (b: HTMLElement) => `${part}, ${b.dataset.stress} at ${b.dataset.w}`
  const boxes = boxesOf(root)
  for (const b of boxes) {
    for (const f of faultsOf(b)) out.push(`${at(b)}: ${f}`)
    // one edge: what a row lines up at the top or the bottom of its line stands there
    if (b.dataset.edge) {
      const o = b.getBoundingClientRect()
      for (const e of b.querySelectorAll(b.dataset.edgeProbe!)) {
        const r = e.getBoundingClientRect()
        const off = b.dataset.edge === 'top' ? r.top - o.top : o.bottom - r.bottom
        if (Math.abs(off) > 1) out.push(`${at(b)}: ${Math.round(off)}px from the ${b.dataset.edge} of its line`)
      }
    }
    // its lists, tips and cards live in the top layer: each is opened, measured and closed in this one turn
    for (const p of b.querySelectorAll<HTMLElement>('[popover]')) {
      try {
        p.showPopover()
      } catch {
        continue
      }
      const r = p.getBoundingClientRect()
      const win = document.documentElement.clientWidth
      const what = p.getAttribute('role') ?? 'popover'
      // (its width only: where it opens is its anchor's. Not asked of a box wider than the window itself, where a
      // list as wide as its button already is)
      if (r.width > win + 0.5 && Number(b.dataset.w) <= win) out.push(`${at(b)}: its ${what} is wider than the window`)
      for (const f of faultsOf(p)) out.push(`${at(b)}: in its ${what}, ${f}`)
      p.hidePopover()
    }
  }
  for (const w of FIT) {
    const here = boxes.filter((b) => Number(b.dataset.w) === w)
    // one height: the cases that keep a line are as tall as each other
    const tall = (b: HTMLElement) =>
      (b.dataset.line ? (b.querySelector<HTMLElement>(b.dataset.line) ?? b) : b).offsetHeight
    for (const key of new Set(here.map((b) => b.dataset.line))) {
      if (key === undefined) continue
      const lines = here.filter((b) => b.dataset.line === key)
      const h = most(lines.map(tall))
      for (const b of lines) if (tall(b) !== h) out.push(`${at(b)}: ${tall(b)}px tall, where the others are ${h}px`)
    }
    // one place: what a group's selector finds stands where it does in the group's first case
    const groups = new Map<string, HTMLElement[]>()
    for (const b of here)
      if (b.dataset.steady) groups.set(b.dataset.steady, [...(groups.get(b.dataset.steady) ?? []), b])
    for (const [, group] of groups) {
      const places = group.map((b) => {
        const o = b.getBoundingClientRect()
        return [...b.querySelectorAll(b.dataset.probe!)]
          .map((e) => e.getBoundingClientRect())
          .map((r) => [r.left - o.left, r.width].map(Math.round).join(' w'))
          .join(', ')
      })
      const moved = places.findIndex((p) => p !== places[0])
      if (moved > 0) out.push(`${at(group[moved])}: moved (x and width ${places[0]} → ${places[moved]})`)
    }
  }
  return out
}

function StressSection({ s, content }: { s: Section; content: Content }) {
  const root = useRef<HTMLDivElement>(null)
  const [arrived, setArrived] = useState(false)
  const [faults, setFaults] = useState<string[]>()
  const before = useRef<number[]>([])
  const part = s.id.replace(/^stress-/, '')
  const cases = s.cases(content)
  const held = () => boxesOf(root.current!).filter((b) => b.dataset.holds !== undefined)
  useEffect(() => {
    const t = setTimeout(() => setArrived(true), 300)
    return () => clearTimeout(t)
  }, [])
  // what holds its place while it loads: as tall after its answer as before it
  const movedOnArrival = useRef<string[]>([])
  useLayoutEffect(() => {
    if (!arrived) return void (before.current = held().map((b) => b.offsetHeight))
    movedOnArrival.current = held().flatMap((b, i) =>
      b.offsetHeight === before.current[i]
        ? []
        : [
            `${part}, ${b.dataset.stress} at ${b.dataset.w}: its box was ${before.current[i]}px on its way and is ${b.offsetHeight}px with its answer`,
          ],
    )
  }, [arrived]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!arrived) return
    let t = 0
    const said = new Set<string>()
    const check = () => {
      if (!root.current) return
      const found = [...movedOnArrival.current, ...faultsIn(root.current, part)]
      for (const f of found) {
        if (said.has(f)) continue
        said.add(f)
        console.error(`kit: stress ${f}`)
      }
      setFaults(found)
    }
    const soon = () => {
      clearTimeout(t)
      t = window.setTimeout(check, 200)
    }
    void document.fonts.ready.then(soon)
    window.addEventListener('resize', soon)
    return () => {
      clearTimeout(t)
      window.removeEventListener('resize', soon)
    }
  }, [arrived, part])
  return (
    <section id={s.id} className="flex flex-col gap-3">
      <div>
        <h2 className="type-heading">Under awkward content: {s.title}</h2>
        <p className="type-small mt-1 max-w-col-w text-fg-3">{s.promise}</p>
        {/* (one line, there from the start: the verdict moves nothing when it arrives) */}
        <p data-stress-verdict={faults ? faults.length : undefined} className="type-meta mt-1 h-4 truncate text-fg-3">
          {faults === undefined
            ? 'Checking'
            : faults.length
              ? `${faults.length} failed, the first: ${faults[0]}`
              : `${cases.length} cases at ${FIT.length} widths hold · seed ${content.seed}`}
        </p>
      </div>
      <div ref={root} className="flex flex-col gap-6">
        {FIT.map((w) => (
          <div key={w} className="flex flex-col gap-1">
            <span className="type-meta text-fg-3">{w}px</span>
            <div className="overflow-x-auto">
              <div style={{ width: w }} className="flex shrink-0 flex-col gap-1 rounded-card bg-bg-app py-2">
                {cases.map((k) => (
                  <div key={k.name} className="flex flex-col">
                    <span className="type-micro truncate px-2 font-normal text-fg-4">{k.name}</span>
                    <div
                      data-stress={k.name}
                      data-w={w}
                      data-line={k.line === true ? '' : k.line || undefined}
                      data-holds={k.holds ? '' : undefined}
                      data-steady={k.steady?.[0]}
                      data-probe={k.steady?.[1]}
                      data-edge={k.edge?.[0]}
                      data-edge-probe={k.edge?.[1]}
                      className="@container min-w-0"
                    >
                      {typeof k.node === 'function' ? k.node(arrived) : k.node}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>
      {faults && faults.length > 0 && (
        <ul className="type-meta flex flex-col gap-1 text-fail-text">
          {faults.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** The stress sections the address asks for: `only=stress-<part>` one, `only=stress` all (they are too heavy to stand
 *  with the rest of the kit on one page). */
export function KitStress({ only }: { only: string | null }) {
  const seed = Number(new URLSearchParams(location.search).get('seed')) || SEED
  const [content] = useState(() => contentOf(seed))
  const show = SECTIONS.filter((s) => only === 'stress' || only === s.id)
  return (
    <>
      {show.map((s) => (
        <StressSection key={s.id} s={s} content={content} />
      ))}
    </>
  )
}
