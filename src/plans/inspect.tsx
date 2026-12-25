// A box on the plan, changed by hand: a pane (the context pane at ultra, the conversation's track at wide) or
// a sheet over the board (mid, narrow); never a card floating over the box it edits. Title first, then 32px name/value rows, the
// words, what it waits on. One scroll. A ticket's moves are tried in the draft first (the second group of rows says so).
import { K } from '../design/shortcuts.ts'
import { Swap } from '../design/Swap.tsx'
import { ExternalLink, Plus, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Kind, Op, Plan, PlanNode } from '../../server/plans.ts'
import { LATER, TBD } from '../../server/planOps.ts'
import type { Move } from '../components/PlanStream.tsx'
import { Button, IconButton } from '../design/Button.tsx'
import { Menu } from '../design/Menu.tsx'
import { Segmented } from '../design/Segmented.tsx'
import { useBasic } from '../level.ts'
import { refineOf } from '../planLook.tsx'
import { orderOf, ranksOf } from '../planStream.ts'
import { PaneHead, PaneScroll } from '../next/kit/Panes.tsx'
import { ListRow, Properties, Property, SectionLabel } from '../next/kit/Row.tsx'
import { KIND, PRIORITY } from './shared.tsx'

type Props = {
  p: Plan
  id: string
  /** the pane's own head (a sheet's too): the kind, its tracker id, and the way out */
  onOps: (ops: Op[]) => void
  onMove: (m: Move) => void
  onClose: () => void
}

const menu = (
  label: string,
  value: string,
  items: { id: string; label: string; hint?: string; onSelect: () => void }[],
) => (
  <Menu variant="ghost" size="sm" label={label} align="end" items={items}>
    <span className="max-w-48 truncate">{value}</span>
  </Menu>
)

export function InspectorPane({ p, id, onOps, onMove, onClose }: Props) {
  const basic = useBasic()
  const n = p.nodes.find((x) => x.id === id)
  const [title, setTitle] = useState(n?.title ?? ''),
    [desc, setDesc] = useState(n?.description ?? '')
  useEffect(() => {
    setTitle(n?.title ?? '')
    setDesc(n?.description ?? '')
  }, [id, n?.title, n?.description])
  if (!n) return null
  const set = (v: Partial<PlanNode>) => onOps([{ op: 'update', id, ...v } as Op])
  // in its tracker already: it is still changed here, and what changes is written there at the next Write
  // (server/planSync.ts); only removing it is not offered (nothing is deleted there from here)
  const fixed = !!n.created
  const waitsOn = p.links.filter((l) => l.to === id),
    blocks = p.links.filter((l) => l.from === id)
  const name = (x: string) => p.nodes.find((y) => y.id === x)?.title ?? x
  const childKind: Kind = n.kind === 'goal' ? (p.method === 'waterfall' ? 'milestone' : 'epic') : 'ticket'
  const addChild = () => {
    const nid = `${childKind[0]}${Date.now().toString(36).slice(-4)}`
    onOps([{ op: 'add', id: nid, kind: childKind, title: `New ${KIND[childKind].label.toLowerCase()}`, parent: id }])
  }
  const ticket = n.kind === 'ticket'
  return (
    <>
      <PaneHead
        className="h-page-bar border-b border-line"
        end={
          <>
            {n.created && (
              <a
                href={n.created.url}
                target="_blank"
                rel="noreferrer"
                className="flex h-ctl-sm items-center gap-1 rounded-ctl px-2 text-meta text-fg-2 hover:bg-surface-hover"
              >
                {n.created.identifier ?? (n.created.url.includes('github.com') ? 'On GitHub' : 'In Linear')}
                <ExternalLink aria-hidden className="size-3" />
              </a>
            )}
            <IconButton size="sm" icon={X} label="Close" keys={K.itemOut} onClick={onClose} />
          </>
        }
      >
        {KIND[n.kind].label}
      </PaneHead>
      <PaneScroll className="plan-inspect">
        <div className="px-pane-pad pb-2 pt-1">
          <textarea
            rows={1}
            value={title}
            onChange={(e) => setTitle(e.target.value.replace(/\n/g, ' '))}
            onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), e.currentTarget.blur())}
            onBlur={() => title.trim() && title !== n.title && set({ title })}
            aria-label="Title"
            className="plan-inspect-title"
          />
          {fixed && (
            <p className="mt-1 text-meta text-fg-3">
              {n.created!.url.includes('github.com')
                ? 'A GitHub issue. What you change here stays in the plan until you write it to GitHub.'
                : `In Linear${n.state ? ` · ${n.state.name}` : ''}${n.assignee ? ` · ${n.assignee}` : ''}. What you change here stays in the plan until you write it to Linear.`}
            </p>
          )}
          {!!n.touches?.length && (
            <p className="mt-1 text-meta text-fg-3">
              Touches <span className="font-mono break-all text-fg-4">{n.touches.join(' · ')}</span>
              {n.from && p.ground?.findings.find((f) => f.id === n.from) && (
                <span className="block">Because: {p.ground.findings.find((f) => f.id === n.from)!.text}</span>
              )}
            </p>
          )}
          {refineOf(n) && (
            <p className="mt-1 flex items-start gap-2 text-meta text-fg-2">
              <span className="min-w-0 flex-1">
                <b className="font-medium text-wait-text">Needs refining</b> · {refineOf(n)}
              </span>
              {n.refine && (
                <Button variant="ghost" size="sm" onClick={() => set({ refine: '' })}>
                  Settled
                </Button>
              )}
            </p>
          )}
        </div>
        <Properties>
          {ticket && (
            <Property name="Needed">
              <Segmented
                size="sm"
                label="Needed"
                value={n.moscow === 'must' || !n.moscow ? 'must' : 'nice'}
                onChange={(v) => set({ moscow: v === 'must' ? 'must' : 'could' })}
                options={[
                  { id: 'must', label: 'Must' },
                  { id: 'nice', label: 'Nice to have' },
                ]}
              />
            </Property>
          )}
          {!ticket && (
            <Property name="Priority">
              {menu(
                'Priority',
                PRIORITY[n.priority ?? 0] || 'None',
                PRIORITY.map((l, i) => ({
                  id: String(i),
                  label: l || 'None',
                  onSelect: () => set({ priority: (i || undefined) as PlanNode['priority'] }),
                })),
              )}
            </Property>
          )}
          {!basic && (
            <>
              <Property name="Estimate">
                {menu(
                  'Estimate',
                  n.estimate ? `${n.estimate} pt` : 'None',
                  [0, 1, 2, 3, 5, 8, 13].map((v) => ({
                    id: String(v),
                    label: v ? `${v} pt` : 'None',
                    onSelect: () => set({ estimate: v || undefined }),
                  })),
                )}
              </Property>
              <Property name="Kind">
                {menu(
                  'Kind',
                  KIND[n.kind].label,
                  (Object.keys(KIND) as Kind[]).map((k) => ({
                    id: k,
                    label: KIND[k].label,
                    onSelect: () => set({ kind: k }),
                  })),
                )}
              </Property>
            </>
          )}
          {!basic && !ticket && (
            <Property name="Under">
              {menu('Under', n.parent ? name(n.parent) : 'Nothing', [
                { id: '', label: 'Nothing', onSelect: () => set({ parent: '' }) },
                ...p.nodes
                  .filter((x) => x.id !== id && x.kind !== 'ticket')
                  .map((x) => ({
                    id: x.id,
                    label: x.title,
                    hint: KIND[x.kind].label,
                    onSelect: () => set({ parent: x.id }),
                  })),
              ])}
            </Property>
          )}
        </Properties>
        {ticket && <Moves p={p} n={n} onMove={onMove} />}
        <div className="px-pane-pad py-2">
          <textarea
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            onBlur={() => desc !== (n.description ?? '') && set({ description: desc })}
            rows={5}
            aria-label="Description"
            placeholder="Why it matters, and the acceptance criteria"
            className="plan-inspect-text"
          />
        </div>
        <SectionLabel
          count={waitsOn.length || undefined}
          end={
            <Menu
              variant="ghost"
              size="sm"
              icon={Plus}
              label="Add what it waits on"
              align="end"
              items={p.nodes
                .filter((x) => x.id !== id && !waitsOn.some((l) => l.from === x.id))
                .map((x) => ({
                  id: x.id,
                  label: x.title,
                  hint: x.created?.identifier ?? KIND[x.kind].label,
                  onSelect: () => onOps([{ op: 'link', from: x.id, to: id }]),
                }))}
            />
          }
        >
          Waits on
        </SectionLabel>
        {waitsOn.length ? (
          waitsOn.map((l, i) => (
            <ListRow
              key={`${l.from}>${l.to}#${i}`}
              className="plan-row-flush"
              size="sm"
              title={name(l.from)}
              actions={
                <IconButton
                  size="sm"
                  icon={X}
                  label="Stop waiting for it"
                  onClick={() => onOps([{ op: 'unlink', from: l.from, to: id }])}
                />
              }
            />
          ))
        ) : (
          <p className="px-pane-pad text-meta text-fg-4">Nothing</p>
        )}
        {blocks.length > 0 && (
          <>
            <SectionLabel count={blocks.length}>Holds up</SectionLabel>
            {blocks.map((l, i) => (
              <div key={`${l.from}>${l.to}#${i}`} data-size="sm" className="row">
                <span className="row-title">{name(l.to)}</span>
              </div>
            ))}
          </>
        )}
        <div className="flex items-center gap-1 px-pane-pad py-3">
          {n.kind !== 'ticket' && (
            <Button variant="ghost" size="sm" icon={Plus} onClick={addChild}>
              {KIND[childKind].label}
            </Button>
          )}
          {!fixed && (
            <Button
              variant="ghost"
              size="sm"
              icon={Trash2}
              tip="Remove it from the plan (⌘Z brings it back)"
              onClick={() => {
                onOps([{ op: 'remove', id }])
                onClose()
              }}
              className="ml-auto"
            >
              Remove{p.nodes.some((x) => x.parent === id) ? ' with what’s under it' : ''}
            </Button>
          )}
        </div>
      </PaneScroll>
    </>
  )
}

/** A ticket's moves, tried in the draft: earlier or later, under which epic, who works it, or cut. */
function Moves({ p, n, onMove }: { p: Plan; n: PlanNode; onMove: (m: Move) => void }) {
  const basic = useBasic()
  const ranks = ranksOf(p.nodes),
    order = orderOf(p.nodes).filter((x) => x.state?.type !== 'completed' && x.parent !== LATER)
  const at = order.findIndex((x) => x.id === n.id)
  const rk = (x?: PlanNode) => (x ? (ranks.get(x.id) ?? 0) : 0)
  const heads = p.nodes.filter((x) => (x.kind === 'epic' || x.kind === 'milestone') && x.id !== LATER)
  const people = [
    ...new Set([
      ...(p.members ?? []).map((m) => m.name),
      ...p.nodes.map((x) => x.assignee).filter((x): x is string => !!x && x !== TBD),
    ]),
  ]
  const cut = n.parent === LATER
  const earlier = () =>
    onMove({ op: 'move', id: n.id, rank: at > 1 ? (rk(order[at - 2]) + rk(order[at - 1])) / 2 : rk(order[0]) - 1 })
  const later = () =>
    onMove({
      op: 'move',
      id: n.id,
      rank: at + 2 < order.length ? (rk(order[at + 1]) + rk(order[at + 2])) / 2 : rk(order[at + 1]) + 1,
    })
  return (
    <>
      <SectionLabel>Try in the draft</SectionLabel>
      <Properties>
        {!basic && !cut && at >= 0 && (
          <Property name="Order">
            <span className="nums mr-auto pl-2 text-fg-3">
              {at + 1} of {order.length}
            </span>
            <Button variant="ghost" size="sm" disabled={at === 0} onClick={earlier}>
              Earlier
            </Button>
            <Button variant="ghost" size="sm" disabled={at === order.length - 1} onClick={later}>
              Later
            </Button>
          </Property>
        )}
        <Property name="Priority">
          {menu(
            'Priority',
            PRIORITY[n.priority ?? 0] || 'None',
            ([1, 2, 3, 4] as const).map((v) => ({
              id: String(v),
              label: PRIORITY[v],
              onSelect: () => n.priority !== v && onMove({ op: 'move', id: n.id, priority: v }),
            })),
          )}
        </Property>
        {!basic && heads.length > 1 && !cut && (
          <Property name="Under">
            {menu(
              'Under',
              heads.find((h) => h.id === n.parent)?.title ?? 'Nothing',
              heads.map((h) => ({
                id: h.id,
                label: h.title,
                onSelect: () => n.parent !== h.id && onMove({ op: 'move', id: n.id, parent: h.id }),
              })),
            )}
          </Property>
        )}
        <Property name="Owner">
          {menu('Owner', n.assignee === TBD ? 'To be decided' : (n.assignee ?? 'Anyone'), [
            {
              id: '',
              label: 'Anyone',
              onSelect: () => n.assignee && onMove({ op: 'move', id: n.id, assignee: null, assigneeId: null }),
            },
            // nobody named yet, and said so: no one in Linear until it is decided
            {
              id: TBD,
              label: 'To be decided',
              onSelect: () => n.assignee !== TBD && onMove({ op: 'move', id: n.id, assignee: TBD, assigneeId: null }),
            },
            ...people.map((who) => ({
              id: who,
              label: who,
              onSelect: () =>
                n.assignee !== who &&
                onMove({
                  op: 'move',
                  id: n.id,
                  assignee: who,
                  assigneeId: p.members?.find((x) => x.name === who)?.id ?? null,
                }),
            })),
          ])}
        </Property>
        <Property name={cut ? 'Cut to Later' : 'In the plan'}>
          <Button variant="ghost" size="sm" onClick={() => onMove({ op: 'move', id: n.id, cut: !cut })}>
            <Swap on={cut} alt="Restore it">
              Cut it to Later
            </Swap>
          </Button>
        </Property>
      </Properties>
    </>
  )
}
