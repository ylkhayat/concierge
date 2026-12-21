// A box on the map, changed by hand: its words, its size, where it sits, what it waits on; and a ticket's moves, tried in the draft first.
import { Swap } from '../design/Swap.tsx'
import { ExternalLink, GitBranch, Plus, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Kind, Op, Plan, PlanNode } from '../../server/plans.ts'
import { LATER, TBD } from '../../server/planOps.ts'
import { Tabs } from '../components/Tabs.tsx'
import { Button } from '../design/Button.tsx'
import { Menu } from '../design/Menu.tsx'
import { designNow } from '../lib.ts'
import { useBasic } from '../level.ts'
import { Row } from './panel.tsx'
import { orderOf, ranksOf } from '../planStream.ts'
import { refineOf } from '../planLook.tsx'
import type { Move } from '../components/PlanStream.tsx'
import { Chips, InlineList, KIND, PRIORITY } from './shared.tsx'
import { InspectorPane } from './inspect.tsx'

// --- a box, changed by hand -------------------------------------------------------------------------------------------
/** The inspector: in the new design a pane or a sheet (inspect.tsx), in the old one the card over the board. */
export function Inspector(props: {
  p: Plan
  id: string
  onOps: (ops: Op[]) => void
  onMove: (m: Move) => void
  onClose: () => void
  /** the new design: the pane it stands in, or the sheet over the board */
  placement?: 'pane' | 'sheet'
}) {
  return designNow() === 'next' ? <InspectorPane {...props} /> : <InspectorCard {...props} />
}

function InspectorCard({
  p,
  id,
  onOps,
  onMove,
  onClose,
}: {
  p: Plan
  id: string
  onOps: (ops: Op[]) => void
  onMove: (m: Move) => void
  onClose: () => void
}) {
  const basic = useBasic()
  const n = p.nodes.find((x) => x.id === id)
  const [title, setTitle] = useState(n?.title ?? ''),
    [desc, setDesc] = useState(n?.description ?? '')
  const [openList, setOpenList] = useState<'under' | 'wait'>()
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
  const field =
    'w-full rounded-ctl bg-hover/60 px-2.5 py-1.5 text-small text-fg-1 outline-none ring-1 ring-transparent focus:ring-accent/40'
  return (
    <aside className="absolute inset-y-3 right-3 z-10 flex w-80 max-w-[calc(100%-24px)] animate-[drawer-in_200ms_var(--ease-snappy)] flex-col overflow-hidden rounded-card bg-surface-1 shadow-e3 ring-1 ring-line">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <span className={`rounded-chip px-1.5 py-0.5 text-micro font-semibold ${KIND[n.kind].cls}`}>
          {KIND[n.kind].label}
        </span>
        {n.created && (
          <a
            href={n.created.url}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1 text-meta text-ok-text hover:underline"
          >
            {n.created.identifier ?? 'In Linear'}
            <ExternalLink className="size-3" />
          </a>
        )}
        <Button
          variant="bare"
          onClick={onClose}
          aria-label="Close"
          className="ml-auto rounded-chip p-1 text-fg-3 hov hover:text-fg-1"
        >
          <X className="size-4" />
        </Button>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {fixed &&
          (n.created!.url.includes('github.com') ? (
            <p className="rounded-ctl bg-hover/60 px-2.5 py-1.5 text-meta text-fg-3">
              A GitHub issue. What you change here stays in the plan until you write it to GitHub.
            </p>
          ) : (
            <p className="rounded-ctl bg-hover/60 px-2.5 py-1.5 text-meta text-fg-3">
              In Linear{n.state ? ` · ${n.state.name}` : ''}
              {n.assignee ? ` · ${n.assignee}` : ''}. What you change here stays in the plan until you write it to
              Linear.
            </p>
          ))}
        {refineOf(n) && (
          <div className="flex items-start gap-2 rounded-ctl border border-dashed border-wait/50 bg-wait/10 px-2.5 py-1.5 text-meta">
            <span className="min-w-0 flex-1 text-fg-2">
              <b className="font-semibold text-wait-text">Needs refining</b> · {refineOf(n)}
            </span>
            {n.refine && (
              <Button
                variant="bare"
                onClick={() => set({ refine: '' })}
                className="shrink-0 font-medium text-accent-text hover:underline"
              >
                Settled
              </Button>
            )}
          </div>
        )}
        {/* must-have or nice to have: the planner's call, yours to reshape (the forecast reads the must-haves first) */}
        {n.kind === 'ticket' && designNow() === 'next' && (
          <Row label="Needed">
            <Tabs
              size="sm"
              label="Needed"
              value={n.moscow === 'must' || !n.moscow ? 'must' : 'nice'}
              onChange={(v) => set({ moscow: v === 'must' ? 'must' : 'could' })}
              options={[
                { id: 'must', label: 'Must' },
                { id: 'nice', label: 'Nice to have' },
              ]}
            />
          </Row>
        )}
        {n.kind === 'ticket' && <MoveControls p={p} n={n} onMove={onMove} />}
        <fieldset className="space-y-3">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => title.trim() && title !== n.title && set({ title })}
            className={`${field} font-semibold`}
            aria-label="Title"
          />
          {/* the new design: one line each, the name at the start and its value, a menu, at the end */}
          {designNow() === 'next' && (
            <div className="-mt-1">
              {n.kind !== 'ticket' && (
                <Row label="Priority">
                  <Menu
                    variant="ghost"
                    size="sm"
                    label="Priority"
                    align="end"
                    items={PRIORITY.map((l, i) => ({
                      id: String(i),
                      label: l || 'None',
                      onSelect: () => set({ priority: (i || undefined) as PlanNode['priority'] }),
                    }))}
                  >
                    {PRIORITY[n.priority ?? 0] || 'None'}
                  </Menu>
                </Row>
              )}
              {!basic && (
                <>
                  <Row label="Estimate">
                    <Menu
                      variant="ghost"
                      size="sm"
                      label="Estimate"
                      align="end"
                      items={[0, 1, 2, 3, 5, 8, 13].map((v) => ({
                        id: String(v),
                        label: v ? `${v} pt` : 'None',
                        onSelect: () => set({ estimate: v || undefined }),
                      }))}
                    >
                      {n.estimate ? `${n.estimate} pt` : 'None'}
                    </Menu>
                  </Row>
                  <Row label="Kind">
                    <Menu
                      variant="ghost"
                      size="sm"
                      label="Kind"
                      align="end"
                      items={(Object.keys(KIND) as Kind[]).map((k) => ({
                        id: k,
                        label: KIND[k].label,
                        onSelect: () => set({ kind: k }),
                      }))}
                    >
                      {KIND[n.kind].label}
                    </Menu>
                  </Row>
                </>
              )}
              {!basic && n.kind !== 'ticket' && (
                <Row label="Under">
                  <Menu
                    variant="ghost"
                    size="sm"
                    label="Under"
                    align="end"
                    items={[
                      { id: '', label: 'Nothing', onSelect: () => set({ parent: '' }) },
                      ...p.nodes
                        .filter((x) => x.id !== id && x.kind !== 'ticket')
                        .map((x) => ({
                          id: x.id,
                          label: x.title,
                          hint: KIND[x.kind].label,
                          onSelect: () => set({ parent: x.id }),
                        })),
                    ]}
                  >
                    <span className="max-w-36 truncate">{n.parent ? name(n.parent) : 'Nothing'}</span>
                  </Menu>
                </Row>
              )}
            </div>
          )}
          <div className={designNow() === 'next' ? 'hidden' : 'space-y-2.5'}>
            {/* a ticket's priority and parent are moves (above: tried in the draft first); the same control twice, one of them writing at once, was one too many */}
            {n.kind !== 'ticket' && (
              <div>
                <p className="mb-1 label text-fg-4">Priority</p>
                <Chips
                  label="Priority"
                  value={n.priority ?? 0}
                  options={PRIORITY.map((l, i) => [i, l || 'None'] as [number, string])}
                  onChange={(v) => set({ priority: (v || undefined) as PlanNode['priority'] })}
                />
              </div>
            )}
            <div>
              <p className="mb-1 label text-fg-4">Estimate</p>
              <Chips
                label="Estimate"
                value={n.estimate ?? 0}
                options={[
                  [0, 'None'],
                  [1, '1'],
                  [2, '2'],
                  [3, '3'],
                  [5, '5'],
                  [8, '8'],
                  [13, '13'],
                ]}
                onChange={(v) => set({ estimate: v || undefined })}
              />
            </div>
            <div>
              <p className="mb-1 label text-fg-4">Kind</p>
              <Chips
                label="Kind"
                value={n.kind}
                options={(Object.keys(KIND) as Kind[]).map((k) => [k, KIND[k].label] as [Kind, string])}
                onChange={(v) => set({ kind: v })}
              />
            </div>
            {n.kind !== 'ticket' && (
              <div>
                <Button
                  variant="bare"
                  onClick={() => setOpenList(openList === 'under' ? undefined : 'under')}
                  className="flex w-full items-center gap-1 text-left"
                >
                  <span className="label text-fg-4">Under</span>
                  <span className="ml-1 min-w-0 flex-1 truncate text-small text-fg-1">
                    {n.parent ? name(n.parent) : 'Nothing'}
                  </span>
                  <span className="text-meta text-accent-text">{openList === 'under' ? 'Done' : 'Change'}</span>
                </Button>
                {openList === 'under' && (
                  <InlineList
                    value={n.parent ?? ''}
                    options={[
                      { value: '', label: 'Nothing' },
                      ...p.nodes
                        .filter((x) => x.id !== id && x.kind !== 'ticket')
                        .map((x) => ({ value: x.id, label: x.title, hint: KIND[x.kind].label })),
                    ]}
                    onPick={(v) => {
                      set({ parent: v })
                      setOpenList(undefined)
                    }}
                  />
                )}
              </div>
            )}
          </div>
          <textarea
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            onBlur={() => desc !== (n.description ?? '') && set({ description: desc })}
            rows={6}
            placeholder="Why it matters, and the acceptance criteria"
            className={`${field} resize-y`}
          />
        </fieldset>
        <div className="space-y-1 text-small">
          {designNow() === 'next' ? (
            <div className="flex items-center justify-between gap-3 border-t border-line pt-3">
              <p className="label text-fg-4">Waits on</p>
              <Button
                variant="ghost"
                size="sm"
                icon={openList === 'wait' ? undefined : Plus}
                onClick={() => setOpenList(openList === 'wait' ? undefined : 'wait')}
                className="!text-accent-text"
              >
                {openList === 'wait' ? 'Done' : 'Add'}
              </Button>
            </div>
          ) : (
            <p className="label text-fg-4">Waits on</p>
          )}
          {waitsOn.length ? (
            waitsOn.map((l) => (
              <Dep
                key={`${l.from}>${l.to}`}
                label={name(l.from)}
                onRemove={() => onOps([{ op: 'unlink', from: l.from, to: id }])}
              />
            ))
          ) : (
            <p className="text-meta text-fg-4">Nothing</p>
          )}
          {designNow() !== 'next' && (
            <Button
              variant="bare"
              onClick={() => setOpenList(openList === 'wait' ? undefined : 'wait')}
              className="text-meta font-medium text-accent-text hover:underline"
            >
              {openList === 'wait' ? 'Done' : '+ Has to wait for…'}
            </Button>
          )}
          {openList === 'wait' && (
            <InlineList
              options={p.nodes
                .filter((x) => x.id !== id && !waitsOn.some((l) => l.from === x.id))
                .map((x) => ({ value: x.id, label: x.title, hint: x.created?.identifier ?? KIND[x.kind].label }))}
              onPick={(v) => onOps([{ op: 'link', from: v, to: id }])}
            />
          )}
          {blocks.length > 0 && (
            <p className="pt-1 text-meta text-fg-3">Holds up: {blocks.map((l) => name(l.to)).join(', ')}</p>
          )}
        </div>
      </div>
      <div className="flex items-center gap-2 border-t border-line px-3 py-2">
        {n.kind !== 'ticket' && (
          <Button
            variant="bare"
            onClick={addChild}
            className="inline-flex items-center gap-1 rounded-ctl px-2 py-1 text-small font-medium text-accent-text hover:bg-accent-soft"
          >
            <Plus className="size-3.5" />
            {KIND[childKind].label}
          </Button>
        )}
        {!fixed && (
          <Button
            variant="bare"
            onClick={() => {
              onOps([{ op: 'remove', id }])
              onClose()
            }}
            tip="Remove it from the plan (⌘Z brings it back)"
            className="ml-auto inline-flex items-center gap-1 rounded-ctl px-2 py-1 text-small text-fg-3 hover:text-fail-text"
          >
            <Trash2 className="size-3.5" />
            Remove{p.nodes.some((x) => x.parent === id) ? ' with what’s under it' : ''}
          </Button>
        )}
      </div>
    </aside>
  )
}
const Dep = ({ label, onRemove }: { label: string; onRemove: () => void }) => (
  <div className="flex items-center gap-1.5 rounded-ctl bg-hover/50 px-2 py-1">
    <GitBranch className="size-3 shrink-0 text-accent-text" />
    <span className="min-w-0 flex-1 truncate">{label}</span>
    <Button variant="bare" onClick={onRemove} aria-label="Remove" className="text-fg-4 hover:text-fail-text">
      <X className="size-3.5" />
    </Button>
  </div>
)

/** A ticket's moves, tried in the scenario: earlier or later, under which epic, how urgent, who works it, or cut. */
function MoveControls({ p, n, onMove }: { p: Plan; n: PlanNode; onMove: (m: Move) => void }) {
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
  const chip = (on: boolean) =>
    `rounded-full px-2.5 py-1 text-meta transition-colors ${on ? 'bg-accent-soft font-medium text-accent-text ring-1 ring-accent/40' : 'bg-fill text-fg-2 hover:bg-fill-strong hover:text-fg-1'}`
  const earlier = () =>
    onMove({ op: 'move', id: n.id, rank: at > 1 ? (rk(order[at - 2]) + rk(order[at - 1])) / 2 : rk(order[0]) - 1 })
  const later = () =>
    onMove({
      op: 'move',
      id: n.id,
      rank: at + 2 < order.length ? (rk(order[at + 1]) + rk(order[at + 2])) / 2 : rk(order[at + 1]) + 1,
    })
  // the new design: a part of the panel, one line per move, its value (a menu) at the line's end; tried in the draft
  if (designNow() === 'next')
    return (
      <div className="border-b border-line pb-2">
        <div className="mb-1 flex min-h-5 items-center justify-between gap-3">
          <p className="label text-fg-4">Try a move</p>
          <span className="text-meta text-fg-4">in the draft</span>
        </div>
        {!basic && !cut && at >= 0 && (
          <Row label="Order" hint={`${at + 1} of ${order.length}`}>
            <Button variant="ghost" size="sm" disabled={at === 0} onClick={earlier}>
              Earlier
            </Button>
            <Button variant="ghost" size="sm" disabled={at === order.length - 1} onClick={later}>
              Later
            </Button>
          </Row>
        )}
        <Row label="Priority">
          <Menu
            variant="ghost"
            size="sm"
            label="Priority"
            align="end"
            items={([1, 2, 3, 4] as const).map((v) => ({
              id: String(v),
              label: PRIORITY[v],
              onSelect: () => n.priority !== v && onMove({ op: 'move', id: n.id, priority: v }),
            }))}
          >
            {PRIORITY[n.priority ?? 0] || 'None'}
          </Menu>
        </Row>
        {!basic && heads.length > 1 && !cut && (
          <Row label="Under">
            <Menu
              variant="ghost"
              size="sm"
              label="Under"
              align="end"
              items={heads.map((h) => ({
                id: h.id,
                label: h.title,
                onSelect: () => n.parent !== h.id && onMove({ op: 'move', id: n.id, parent: h.id }),
              }))}
            >
              <span className="max-w-36 truncate">{heads.find((h) => h.id === n.parent)?.title ?? 'Nothing'}</span>
            </Menu>
          </Row>
        )}
        <Row label="Owner">
          <Menu
            variant="ghost"
            size="sm"
            label="Owner"
            align="end"
            items={[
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
              ...people.map((name) => ({
                id: name,
                label: name,
                onSelect: () =>
                  n.assignee !== name &&
                  onMove({
                    op: 'move',
                    id: n.id,
                    assignee: name,
                    assigneeId: p.members?.find((x) => x.name === name)?.id ?? null,
                  }),
              })),
            ]}
          >
            {n.assignee === TBD ? 'To be decided' : (n.assignee ?? 'Anyone')}
          </Menu>
        </Row>
        <Row label={cut ? 'Cut to Later' : 'In the plan'}>
          <Button variant="ghost" size="sm" onClick={() => onMove({ op: 'move', id: n.id, cut: !cut })}>
            <Swap on={cut} alt="Restore it">
              Cut it to Later
            </Swap>
          </Button>
        </Row>
      </div>
    )
  return (
    <div className="space-y-2.5 rounded-ctl bg-accent-soft/40 p-2.5 ring-1 ring-accent/15">
      <p className="label text-accent-text">Try a move</p>
      {!cut && at >= 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-meta">
          <span className="w-14 text-fg-3">Order</span>
          <Button
            variant="bare"
            disabled={at === 0}
            onClick={() => onMove({ op: 'move', id: n.id, rank: rk(order[0]) - 1 })}
            className={chip(false)}
          >
            First
          </Button>
          <Button
            variant="bare"
            disabled={at === 0}
            onClick={() =>
              onMove({
                op: 'move',
                id: n.id,
                rank: at > 1 ? (rk(order[at - 2]) + rk(order[at - 1])) / 2 : rk(order[0]) - 1,
              })
            }
            className={chip(false)}
          >
            Earlier
          </Button>
          <Button
            variant="bare"
            disabled={at === order.length - 1}
            onClick={() =>
              onMove({
                op: 'move',
                id: n.id,
                rank: at + 2 < order.length ? (rk(order[at + 1]) + rk(order[at + 2])) / 2 : rk(order[at + 1]) + 1,
              })
            }
            className={chip(false)}
          >
            Later
          </Button>
          <span className="text-fg-4">
            {at + 1} of {order.length}
          </span>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1.5 text-meta">
        <span className="w-14 text-fg-3">Priority</span>
        {([1, 2, 3, 4] as const).map((v) => (
          <Button
            variant="bare"
            key={v}
            onClick={() => n.priority !== v && onMove({ op: 'move', id: n.id, priority: v })}
            className={chip(n.priority === v)}
          >
            {PRIORITY[v]}
          </Button>
        ))}
      </div>
      {heads.length > 1 && !cut && (
        <div className="flex flex-wrap items-center gap-1.5 text-meta">
          <span className="w-14 text-fg-3">Under</span>
          {heads.map((h) => (
            <Button
              variant="bare"
              key={h.id}
              onClick={() => n.parent !== h.id && onMove({ op: 'move', id: n.id, parent: h.id })}
              className={`${chip(n.parent === h.id)} max-w-40 truncate`}
            >
              {h.title}
            </Button>
          ))}
        </div>
      )}
      {people.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-meta">
          <span className="w-14 text-fg-3">Owner</span>
          {people.map((name) => {
            const m = p.members?.find((x) => x.name === name)
            return (
              <Button
                variant="bare"
                key={name}
                onClick={() =>
                  onMove({
                    op: 'move',
                    id: n.id,
                    assignee: n.assignee === name ? null : name,
                    assigneeId: n.assignee === name ? null : (m?.id ?? null),
                  })
                }
                className={chip(n.assignee === name)}
              >
                {name}
              </Button>
            )
          })}
        </div>
      )}
      <Button
        variant="bare"
        onClick={() => onMove({ op: 'move', id: n.id, cut: !cut })}
        className={`w-full rounded-ctl px-2.5 py-1.5 text-small font-medium transition-colors ${cut ? 'bg-surface-1 text-accent-text ring-1 ring-accent/30 hover:bg-accent-soft' : 'bg-surface-1 text-fg-2 ring-1 ring-line hover:text-fail-text'}`}
      >
        <Swap on={cut} alt="Restore it to the plan">
          Cut it to Later
        </Swap>
      </Button>
    </div>
  )
}
