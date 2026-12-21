import { Tip } from '../design/Tip.tsx'
import { Swap } from '../design/Swap.tsx'
import {
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useViewport,
  type Edge,
  type Node,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import {
  ArrowLeft,
  ArrowUpRight,
  Boxes,
  Briefcase,
  Check,
  Cpu,
  Folder,
  Map as MapIcon,
  MessageCircleQuestion,
  Minimize2,
  RefreshCw,
  Search,
  UserRound,
  X,
  ZoomIn,
} from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Codebase as Data } from '../../server/explain.ts'
import { api, designNow, flowControls, useIsDark, type Health, calm } from '../lib.ts'
import { Empty, ErrorState } from '../design/Empty.tsx'
import { PageHead, useRowKeys } from '../next/kit/PageHead.tsx'
import {
  edgeTypes,
  layoutTree,
  nodeTypes,
  SYSTEM_ICON,
  viewportFor,
  type Card,
  type Link,
  type TNode,
} from './Explain.tsx'
import { ago } from '../time.ts'
import { Spinner } from '../design/Spinner.tsx'
import { Btn } from '../design/Btn.tsx'
import { Button } from '../design/Button.tsx'
import '../next/views/views.css'
import { Segmented } from '../design/Segmented.tsx'
import { SearchField } from '../design/SearchField.tsx'
import { RepoList } from './RepoList.tsx'
import { useAct } from '../act.ts'
import { codebaseGuide, type TourStep } from '../next/dock/assistant.ts'
import { Kbd } from '../design/Kbd.tsx'
import '../next/work/board.css' // (the guide is the Board's: its pointer, its bubble, its line)

type Plan = {
  folders: number
  known: number
  toMap: number
  systems?: boolean
  estimateUsd: number
  complete: boolean
  mapped: boolean
}

const MAX_KIDS = 12 // folders shown per open box, busiest first; the rest fold into "+N more"
const MAX_EDGES = 12
/** The most the map may be enlarged to fill its pane: a little more on an ultra-wide one. */
const fitMax = (el: HTMLElement | null) => ((el?.clientWidth ?? 0) >= 1700 ? 1.5 : 1.4)
const cache = new Map<string, Data>()
const openCache = new Map<string, Set<string>>()

const under = (p: string, root: string) => p === root || p.startsWith(root + '/')

/** The repo as boxes: systems at the top (folders no system owns sit beside them), each opening into its folders. */
function buildTree(d: Data, open: Set<string>): { roots: TNode[]; links: Link[]; parent: Map<string, string> } {
  const parent = new Map<string, string>()
  const kidsOf = (owner: string, path: string): Pick<TNode, 'kids' | 'links'> => {
    const all = [...d.folders[path].children].sort((a, b) => d.folders[b].files - d.folders[a].files)
    const shown = all.slice(0, MAX_KIDS)
    const kids: TNode[] = shown.map((p) => folderNode(p, path, owner))
    if (all.length > shown.length) {
      const id = `${path}#more`
      parent.set(id, owner)
      kids.push({
        card: {
          id,
          kind: 'more',
          icon: Boxes,
          name: `${all.length - shown.length} more`,
          summary: 'Smaller folders',
          more: all.length - shown.length,
        },
      })
    }
    const ids = new Set(shown)
    const links = (d.edges[path] ?? [])
      .filter((e) => ids.has(e.from) && ids.has(e.to))
      .slice(0, MAX_EDGES)
      .map((e) => ({ from: e.from, to: e.to, label: e.count > 1 ? String(e.count) : undefined, weight: e.count }))
    return { kids, links }
  }
  const folderNode = (p: string, within: string, owner: string): TNode => {
    const f = d.folders[p]
    parent.set(p, owner)
    const canOpen = f.children.length > 0
    const isOpen = canOpen && open.has(p)
    const card: Card = {
      id: p,
      kind: 'dir',
      icon: Folder,
      name: p.slice(within ? within.length + 1 : 0),
      sub: `${f.files} files`,
      summary: f.summary ?? 'No summary',
      plain: true,
      path: p,
      unmapped: !f.summary,
      expandPath: canOpen ? p : undefined,
      expanded: isOpen,
      ...(!isOpen &&
        canOpen && {
          inner: [...f.children]
            .sort((a, b) => d.folders[b].files - d.folders[a].files)
            .slice(0, 3)
            .map((c) => ({ name: c.slice(p.length + 1), count: d.folders[c].files, mark: 'contains' as const })),
        }),
    }
    return isOpen ? { card, ...kidsOf(p, p) } : { card }
  }

  const systems = d.skeleton?.systems ?? []
  const roots: TNode[] = systems.map((s) => {
    const entry = s.paths.find((p) => d.folders[p])
    const isOpen = !!entry && open.has(s.id)
    const files = s.paths.reduce((n, p) => n + (d.folders[p]?.files ?? 0), 0)
    const card: Card = {
      id: s.id,
      kind: 'system',
      icon: SYSTEM_ICON[s.kind] ?? Boxes,
      name: s.name,
      sub: s.paths.join(' · '),
      summary: s.summary,
      plain: true,
      path: entry,
      expandPath: entry && d.folders[entry].children.length ? entry : undefined,
      expanded: isOpen,
      files,
      ...(!isOpen &&
        entry && {
          inner: [...d.folders[entry].children]
            .sort((a, b) => d.folders[b].files - d.folders[a].files)
            .slice(0, 3)
            .map((c) => ({ name: c.slice(entry.length + 1), count: d.folders[c].files, mark: 'contains' as const })),
        }),
    }
    return isOpen ? { card, ...kidsOf(s.id, entry!) } : { card }
  })
  // top-level folders no system claims (docs, scripts…) still belong on the map
  const owned = systems.flatMap((s) => s.paths)
  for (const p of d.folders[''].children) {
    if (owned.some((o) => under(o, p) || under(p, o))) continue
    const f = d.folders[p]
    if (f.children.length || f.files >= 10) roots.push(folderNode(p, '', ''))
  }
  // system wiring: the skeleton's runtime links, plus import counts between systems
  const sysOf = (p: string) => systems.find((s) => s.paths.some((sp) => under(p, sp)))?.id
  const links = new Map<string, Link>()
  for (const e of d.skeleton?.edges ?? [])
    if (systems.some((s) => s.id === e.from) && systems.some((s) => s.id === e.to))
      links.set(`${e.from}>${e.to}`, { from: e.from, to: e.to, label: e.label, weight: 2 })
  for (const e of d.systemEdges) {
    const a = sysOf(e.from),
      b = sysOf(e.to)
    if (!a || !b || a === b) continue
    const k = `${a}>${b}`
    links.set(k, {
      from: a,
      to: b,
      label: links.get(k)?.label ?? `${e.count} imports`,
      weight: (links.get(k)?.weight ?? 0) + e.count,
    })
  }
  return { roots, links: [...links.values()], parent }
}

function businessTree(d: Data): { roots: TNode[]; links: Link[] } {
  const systems = d.skeleton?.systems ?? []
  const roots: TNode[] = [
    ...(d.skeleton?.actors ?? []).map((a) => ({
      card: { id: a.id, kind: 'actor' as const, icon: UserRound, name: a.name, summary: a.description, plain: true },
    })),
    ...systems.map((s) => ({
      card: {
        id: s.id,
        kind: 'system' as const,
        icon: SYSTEM_ICON[s.kind] ?? Boxes,
        name: s.name,
        summary: s.businessRole || s.summary,
        plain: true,
        path: s.paths[0],
      },
    })),
  ]
  const ids = new Set(roots.map((r) => r.card.id))
  return {
    roots,
    links: (d.skeleton?.edges ?? [])
      .filter((e) => ids.has(e.from) && ids.has(e.to))
      .map((e) => ({ from: e.from, to: e.to, label: e.label, weight: 1 })),
  }
}

const CODEBASE_HELP = {
  what: 'A map of what each folder of a repository does, in business terms or technical ones. Open a box to go deeper.',
  keys: [
    ['/', 'find a folder'],
    ['↵', 'reveal the first match'],
    ['Esc', 'clears the search'],
  ] as [string, string][],
}

function Map_({
  repo,
  repos,
  onRepo,
  health,
  toast,
  pane,
  setPane,
}: {
  /** the new design, where the shell shows no list beside the map: the list is a pane of its own (kept above, since each repository is its own map) */
  pane: 'list' | 'map'
  setPane: (p: 'list' | 'map') => void
  repo: string
  repos: string[]
  onRepo: (r: string) => void
  health?: Health
  toast: (m: string, tone?: 'ok' | 'error') => void
}) {
  const [d, setD] = useState<Data | null | undefined>(() => cache.get(repo))
  const [business, setBusiness] = useState(false)
  const [open, setOpenState] = useState<Set<string>>(() => openCache.get(repo) ?? new Set())
  const setOpen = (fn: (p: Set<string>) => Set<string>) =>
    setOpenState((p) => {
      const n = fn(p)
      openCache.set(repo, n)
      return n
    })
  const [selected, setSelected] = useState<string>()
  const [query, setQuery] = useState('')
  const [nodes, setNodes] = useState<Node<Card>[]>([])
  const [edges, setEdges] = useState<Edge[]>([])
  const [ready, setReady] = useState(false)
  const rf = useReactFlow()
  const dark = useIsDark()
  const canvas = useRef<HTMLDivElement>(null)
  const focus = useRef<string>(undefined)
  const first = useRef(true)
  const task = health?.base?.[repo]
  const mapping = task?.state === 'running' || task?.state === 'queued'
  const failed = task?.state === 'failed'

  // refetch as each batch of 40 lands, so the map fills in while you watch
  const batch = Math.floor((task?.done ?? 0) / 40)
  const [lost, setLost] = useState(false) // the read failed (not the same as "not mapped yet", which the server answers with a 404)
  const [again, setAgain] = useState(0)
  useEffect(() => {
    api(`/codebase?repo=${encodeURIComponent(repo)}`).then(
      (x: Data) => {
        cache.set(repo, x)
        setD(x)
        setLost(false)
      },
      (e: Error) => {
        if (/not mapped yet/.test(e.message)) {
          setD(null)
          setLost(false)
        } else {
          setLost(true)
          setD((p) => p ?? null)
        }
      },
    )
  }, [repo, batch, task?.endedAt, again])
  const [plan, setPlan] = useState<Plan>()
  useEffect(() => {
    if (!mapping)
      api(`/base/plan?repo=${encodeURIComponent(repo)}`)
        .then(setPlan)
        .catch(() => {})
  }, [repo, mapping, task?.endedAt])
  // one start at a time: a second click on Map was a second start while the first was still being answered
  const mapAct = useAct((under?: string) => api('/base', { repo, action: 'start', ...(under && { under }) }))
  const startMap = (under?: string) =>
    void mapAct.elsewhere(toast, under ? `Mapping deeper into ${under}` : `Mapping ${repo}`)(under)
  const stopAct = useAct(() => api('/base', { repo, action: 'cancel' }))
  const stopMap = () => void stopAct.elsewhere(toast, 'Mapping stopped; finished folders are kept')()

  const tree = useMemo(
    () => (d ? (business ? { ...businessTree(d), parent: new Map<string, string>() } : buildTree(d, open)) : undefined),
    [d, open, business],
  )

  useEffect(() => {
    if (!tree) return
    let live = true
    layoutTree(tree.roots, tree.links).then(({ nodes, edges: links, routes }) => {
      if (!live) return
      setNodes(nodes)
      const ids = new Set(nodes.map((n) => n.id))
      setEdges(
        links
          .filter((l) => ids.has(l.from) && ids.has(l.to))
          .map((l) => {
            const route = routes.get(`${l.from}>${l.to}`)
            return {
              id: `${l.from}>${l.to}`,
              source: l.from,
              target: l.to,
              label: l.label,
              zIndex: 5,
              ...(route ? { type: 'elk', data: { points: route.points, label: route.label } } : { type: 'smoothstep' }),
              style: {
                stroke: 'color-mix(in oklch, var(--accent) 55%, transparent)',
                strokeWidth: Math.min(1 + Math.log2(l.weight + 1) / 2, 2.5),
              },
              markerEnd: {
                type: MarkerType.ArrowClosed,
                width: 14,
                height: 14,
                color: 'color-mix(in oklch, var(--accent) 70%, transparent)',
              },
            }
          }),
      )
      requestAnimationFrame(() => {
        if (!canvas.current || !nodes.length) return
        rf.setViewport(
          viewportFor(nodes, canvas.current, { focus: focus.current, max: nx ? fitMax(canvas.current) : 1 }),
          {
            duration: first.current || calm() ? 0 : 420,
          },
        )
        focus.current = undefined
        moved.current = false
        if (first.current) {
          first.current = false
          requestAnimationFrame(() => setReady(true))
        }
      })
    })
    return () => {
      live = false
    }
  }, [tree, rf])

  // the map keeps fitting its pane while the window is resized, until the viewer has moved it themselves
  const nodesNow = useRef(nodes)
  nodesNow.current = nodes
  const moved = useRef(false)
  useEffect(() => {
    const el = canvas.current
    if (!el || designNow() !== 'next') return
    let t: ReturnType<typeof setTimeout>
    const ro = new ResizeObserver(() => {
      clearTimeout(t)
      t = setTimeout(() => {
        if (moved.current || !nodesNow.current.length) return
        void rf.setViewport(viewportFor(nodesNow.current, el, { max: fitMax(el) }), { duration: 0 })
      }, 120)
    })
    ro.observe(el)
    return () => {
      clearTimeout(t)
      ro.disconnect()
    }
  }, [rf, d])

  const toggle = useCallback(
    (id: string) => {
      setOpen((prev) => {
        const next = new Set(prev)
        if (next.has(id)) {
          next.delete(id)
          for (const k of [...next])
            for (let p = tree?.parent.get(k); p; p = tree?.parent.get(p))
              if (p === id) {
                next.delete(k)
                break
              }
        } else {
          next.add(id)
          // the new design keeps the whole map in view: an opened box makes room among its neighbours
          if (designNow() !== 'next') focus.current = id
        }
        return next
      })
    },
    [tree],
  ) // eslint-disable-line react-hooks/exhaustive-deps

  // jump to a folder: open every box on the way down, then select it
  const reveal = (path: string) => {
    if (!d) return
    const sys = d.skeleton?.systems.find((s) => s.paths.some((p) => under(path, p)))
    const entry = sys?.paths.find((p) => d.folders[p])
    const chain: string[] = []
    for (
      let p = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
      p && (!entry || p.length > entry.length);
      p = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : ''
    )
      if (d.folders[p]) chain.push(p)
    setBusiness(false)
    setOpen((prev) => new Set([...prev, ...(sys && entry && path !== entry ? [sys.id] : []), ...chain]))
    focus.current = path === entry && sys ? sys.id : path
    setSelected(path === entry && sys ? sys.id : path)
    setQuery('')
    return focus.current
  }

  // the guide: a question asked on this map is answered as places to walk through (the dock hands them over). Nothing is
  // drawn: each step opens the map to its folder, selects it, and says one sentence
  const [tour, setTour] = useState<{ steps: TourStep[]; i: number; ask: string }>()
  useEffect(() => {
    codebaseGuide.repo = repo
    codebaseGuide.onTour = (steps, ask) => setTour({ steps, i: 0, ask })
    setTour(undefined)
    return () => {
      codebaseGuide.repo = undefined
      codebaseGuide.onTour = undefined
    }
  }, [repo])
  const step = tour?.steps[tour.i]
  const [guided, setGuided] = useState<string>() // the box the step is on
  useEffect(() => {
    setGuided(step && d ? reveal(step.at) : undefined)
  }, [tour, !!d]) // eslint-disable-line react-hooks/exhaustive-deps
  // once the box is on the map: it is opened when the step says so, it wears the selection ring, and the map comes to
  // it: whole, in the middle, at a size that reads
  const cameTo = useRef('')
  const treeAt = useRef<unknown>(undefined)
  const comeT = useRef<ReturnType<typeof setTimeout>>(undefined)
  const vp = useViewport()
  const at = useMemo(() => {
    const byId = new Map(nodes.map((n) => [n.id, n]))
    let n = guided ? byId.get(guided) : undefined
    if (!n) return undefined
    const r = { x: 0, y: 0, w: Number(n.style?.width ?? 260), h: Number(n.style?.height ?? 120) }
    for (; n; n = n.parentId ? byId.get(n.parentId) : undefined) {
      r.x += n.position.x
      r.y += n.position.y
    }
    return r
  }, [nodes, guided])
  useEffect(() => {
    if (!tour || !guided || !at) return
    const node = nodes.find((n) => n.id === guided)
    if (step?.open && node?.data.expandPath && !open.has(guided)) return setOpen((p) => new Set([...p, guided]))
    if (nodes.some((n) => !!n.selected !== (n.id === guided)))
      setNodes((ns) => ns.map((n) => (!!n.selected === (n.id === guided) ? n : { ...n, selected: n.id === guided })))
    const key = `${tour.i}:${guided}:${at.w}x${at.h}`
    if (cameTo.current === key || !canvas.current) return
    cameTo.current = key
    const el = canvas.current
    // (boxes were opened for this step: the map first moves by itself to show them, then this takes over)
    const moved = treeAt.current !== tree
    treeAt.current = tree
    const zoom = Math.max(0.6, Math.min(1.1, (el.clientWidth - 160) / at.w, (el.clientHeight - 260) / at.h))
    // (after the map's own move to what was opened, which this replaces; a little above the middle: the bubble is under it)
    clearTimeout(comeT.current) // (only a newer move replaces it: the ring's own update of the boxes must not cancel it)
    comeT.current = setTimeout(
      () => void rf.setCenter(at.x + at.w / 2, at.y + at.h / 2 + 40 / zoom, { zoom, duration: calm() ? 0 : 420 }),
      moved ? 520 : 80,
    )
  }, [tour, guided, at, nodes, rf]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!tour) {
      cameTo.current = ''
      return
    }
    // left and right walk the steps, Escape ends it (not while words are being typed)
    const on = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLInputElement | null
      const typing =
        !!el &&
        (el.isContentEditable || /^(INPUT|TEXTAREA)$/.test(el.tagName)) &&
        (el.value ?? el.textContent ?? '') !== ''
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === 'ArrowRight') setTour((t) => t && { ...t, i: Math.min(t.steps.length - 1, t.i + 1) })
      else if (e.key === 'ArrowLeft') setTour((t) => t && { ...t, i: Math.max(0, t.i - 1) })
      else if (e.key === 'Escape') setTour(undefined)
      else return
      e.preventDefault()
    }
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  }, [!!tour]) // eslint-disable-line react-hooks/exhaustive-deps

  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!d || q.length < 2) return []
    return Object.entries(d.folders)
      .filter(([p, f]) => p && (p.toLowerCase().includes(q) || f.summary?.toLowerCase().includes(q)))
      .sort(
        (a, b) =>
          Number(b[0].toLowerCase().includes(q)) - Number(a[0].toLowerCase().includes(q)) || a[0].length - b[0].length,
      )
      .slice(0, 8)
  }, [d, query])

  const clickTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const card = nodes.find((n) => n.id === selected)?.data
  const info = card?.path ? d?.folders[card.path] : undefined
  const sha = d?.meta.sha
  const banner = !!d && (mapping || failed || !!(plan && (plan.toMap > 0 || plan.systems))) // the one line of state under the toolbar

  const nx = designNow() === 'next'
  // new design: the plan's one line moves into the heading (a dot and a button, the sentence in its tip); only a run in progress or a failure keeps a band
  const idlePlan = nx && !!d && !mapping && !failed && !!plan && (plan.toMap > 0 || plan.systems)
  const bandOn = banner && (!nx || mapping || failed)
  // the shell shows the repositories in a column beside the map when there is room; where it doesn't (and there is more than one) this view lists them itself
  const root = useRef<HTMLDivElement>(null),
    shell = useRef<HTMLElement | null>(null)
  const [shellList, setShellList] = useState(true)
  const single = repos.length < 2
  useLayoutEffect(() => {
    const m = root.current?.closest('main')
    if (!nx || !m) return
    shell.current = m.parentElement
    const side = m.previousElementSibling as HTMLElement | null
    // one repository has nothing to choose from: no column for it, the map takes the width (the shell draws it at 1100px and up)
    if (single && side) side.style.display = 'none'
    const f = () => setShellList(!!side && side.style.display !== 'none' && getComputedStyle(side).display !== 'none')
    f()
    const ro = new ResizeObserver(f)
    if (m.parentElement) ro.observe(m.parentElement)
    return () => {
      ro.disconnect()
      if (side) side.style.display = ''
    }
  }, [nx, single])
  const own = nx && !shellList && repos.length > 1
  useRowKeys(shell, own && pane === 'map' ? () => setPane('list') : undefined, nx)
  const [now] = useState(Date.now)
  // the heading's tools (new design): the lens switch, closing the open boxes, the folder search
  const headTools = (
    <>
      <Segmented
        size="md"
        label="Lens"
        value={business ? 'business' : 'technical'}
        options={[
          { id: 'business', label: 'Business', icon: Briefcase },
          { id: 'technical', label: 'Technical', icon: Cpu },
        ]}
        onChange={(v) => {
          setBusiness(v === 'business')
          setSelected(undefined)
        }}
      />
      {!business && open.size > 0 && (
        <Button
          variant="ghost"
          size="md"
          icon={Minimize2}
          label="Close every box"
          onClick={() => setOpen(() => new Set())}
        />
      )}
      <div className="relative w-56 min-w-0 shrink">
        <SearchField
          data-filter
          value={query}
          onChange={setQuery}
          label="Find a folder or what it does"
          placeholder="Find a folder"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && results[0]) reveal(results[0][0])
          }}
        />
        {results.length > 0 && (
          <div className="absolute right-0 top-full z-30 mt-1.5 w-96 overflow-hidden rounded-card bg-overlay shadow-e3 ring-1 ring-line">
            {results.map(([p, f]) => (
              <Button
                key={p}
                variant="ghost"
                onClick={() => reveal(p)}
                className="h-auto! w-full flex-col items-start! gap-0 rounded-none px-3 py-2 text-left"
              >
                <span className="block w-full truncate font-mono text-small">{p}</span>
                {f.summary && <span className="block w-full truncate text-meta text-fg-3">{f.summary}</span>}
              </Button>
            ))}
          </div>
        )}
      </div>
    </>
  )
  const planWords = plan
    ? !plan.toMap
      ? "The system map needs redrawing: it groups this repo's apps and libraries too coarsely."
      : plan.complete
        ? `${plan.toMap} folder${plan.toMap === 1 ? '' : 's'} changed on ${d?.meta.branch} since this map.`
        : `Partly mapped: ${plan.known} of ${plan.folders} folders, ${plan.toMap} to go.`
    : ''
  const planButton = plan ? (
    <Btn
      variant="outline"
      size="md"
      icon={RefreshCw}
      act={mapAct}
      why="none"
      onClick={() => startMap()}
      tip={planWords}
      className="shrink-0 whitespace-nowrap"
    >
      <span aria-hidden className="mr-1.5 inline-block size-1.5 rounded-full bg-wait" />
      {!plan.toMap ? 'Redraw' : plan.complete ? 'Update' : 'Finish mapping'} · ~${plan.estimateUsd.toFixed(2)}
    </Btn>
  ) : null
  if (own && pane === 'list')
    return (
      <div ref={root} className="flex h-full min-h-0 flex-col">
        <PageHead name="Codebase" sub={`${repos.length} repositories`} help={CODEBASE_HELP} />
        <div className="min-h-0 flex-1 border-t border-line">
          <RepoList
            selected={repo}
            onSelect={(r) => {
              setPane('map')
              onRepo(r)
            }}
            now={now}
          />
        </div>
      </div>
    )
  return (
    <div
      ref={root}
      className={
        nx
          ? 'flex h-full min-h-0 flex-col'
          : 'flex h-full min-h-0 flex-col gap-4 px-5 pb-5 pt-5 lg:px-7 lg:pb-6 lg:pt-6 2xl:px-10 2xl:pb-8 2xl:pt-8'
      }
    >
      {nx && (
        <PageHead
          name="Codebase"
          lead={
            own ? (
              <Button variant="ghost" size="sm" icon={ArrowLeft} onClick={() => setPane('list')}>
                All repositories
              </Button>
            ) : undefined
          }
          help={CODEBASE_HELP}
          tools={d ? headTools : undefined}
          primary={idlePlan && plan ? planButton : undefined}
          sub={
            <>
              <span className="font-mono text-fg-2">{repo}</span>
              {d ? (
                <span className="hidden @wide:inline">
                  {' '}
                  · {d.meta.branch} @ {d.meta.sha.slice(0, 7)} · {d.meta.folders} folders
                  {banner ? '' : ` · mapped ${ago(d.meta.mappedAt)}`}
                </span>
              ) : null}
            </>
          }
          more={
            repos.length > 1
              ? [
                  { heading: 'Codebase of' },
                  ...repos.map((r) => ({
                    id: `repo:${r}`,
                    label: r,
                    icon: r === repo ? Check : undefined,
                    onSelect: () => onRepo(r),
                  })),
                ]
              : undefined
          }
          moreLabel="Other repositories"
        />
      )}
      {/* heading, like a PR's: what you are looking at, and at which commit */}
      {!nx && (
        <header className="shrink-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-body text-fg-3">
            <span className="inline-flex items-center gap-1 rounded-full bg-accent/10 px-2 py-0.5 text-meta font-medium text-accent-text ring-1 ring-inset ring-accent/20">
              <MapIcon className="size-3" />
              Codebase map
            </span>
            {d && (
              <span className="font-mono text-small">
                {d.meta.branch} @ {d.meta.sha.slice(0, 7)}
              </span>
            )}
            {d && (
              <span className="text-small">
                · {d.meta.folders} folders{banner ? '' : ` · mapped ${ago(d.meta.mappedAt)}`}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-mono text-title font-semibold tracking-tight text-fg-1 2xl:text-display ">{repo}</h1>
          </div>
        </header>
      )}

      {/* the map lives in a card, like a PR's tabs */}
      <section
        className={
          nx
            ? 'flex min-h-0 flex-1 flex-col overflow-hidden border-t border-line'
            : 'flex min-h-0 flex-1 flex-col overflow-hidden rounded-card bg-surface-1 shadow-[0_1px_2px_rgb(0_0_0/0.04)] ring-1 ring-line '
        }
      >
        {!nx && (
          <div className="flex shrink-0 flex-wrap items-center gap-2.5 border-b border-line px-3 py-2 ">
            {d && (
              <div className="relative grid grid-cols-2 rounded-ctl bg-fill p-1">
                <span
                  className="absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-ctl bg-surface-1 shadow-sm transition-transform duration-300 ease-[var(--ease-snappy)]"
                  style={{ transform: business ? undefined : 'translateX(100%)' }}
                />
                {(
                  [
                    [true, Briefcase, 'Business'],
                    [false, Cpu, 'Technical'],
                  ] as const
                ).map(([b, Icon, label]) => (
                  <button
                    key={label}
                    onClick={() => {
                      setBusiness(b)
                      setSelected(undefined)
                    }}
                    className={`relative z-10 flex items-center justify-center gap-1.5 rounded-ctl px-3 py-1 text-small font-semibold transition-colors ${business === b ? 'text-fg-1 ' : 'text-fg-3 hover:text-fg-1'}`}
                  >
                    <Icon className={`size-3.5 ${business === b ? 'text-accent' : ''}`} />
                    {label}
                  </button>
                ))}
              </div>
            )}
            {d && !business && open.size > 0 && (
              <Btn
                variant="bare"
                icon={Minimize2}
                iconClass="size-4"
                label="Close every box"
                onClick={() => setOpen(() => new Set())}
                className="rounded-ctl p-1.5 text-fg-3 transition-colors hov hover:text-fg-1"
              />
            )}
            <span className="flex-1" />
            {d && (
              <div className="relative">
                <label
                  className={`flex w-72 max-w-full items-center gap-2 rounded-ctl px-3 py-1.5 text-body transition-all focus-within:ring-2 focus-within:ring-accent/60 ${nx ? 'bg-fill' : 'bg-fill/60 ring-1 ring-line hover:ring-line-strong'}`}
                >
                  <Search className="size-3.5 text-fg-3" />
                  <input
                    data-filter
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Find a folder or what it does"
                    className="w-full bg-transparent outline-none placeholder:text-fg-3"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && results[0]) reveal(results[0][0])
                      if (e.key === 'Escape') setQuery('')
                    }}
                  />
                </label>
                {results.length > 0 && (
                  <div className="absolute right-0 top-full z-30 mt-1.5 w-96 overflow-hidden rounded-ctl bg-surface-1 shadow-xl ring-1 ring-line ">
                    {results.map(([p, f]) => (
                      <button
                        key={p}
                        onClick={() => reveal(p)}
                        className="block w-full px-3 py-2 text-left transition-colors hover:bg-hover"
                      >
                        <div className="truncate font-mono text-small">{p}</div>
                        {f.summary && <div className="truncate text-meta text-fg-3">{f.summary}</div>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
        {bandOn && (
          <div
            className={`flex shrink-0 items-center gap-x-3 gap-y-1.5 border-b border-line bg-accent/4 px-4 text-small text-fg-2 ${nx ? 'h-11 flex-nowrap overflow-hidden' : 'flex-wrap py-2'}`}
          >
            <MapIcon className="size-3.5 shrink-0 text-accent" />
            {mapping ? (
              <>
                <span className="shrink-0 font-medium">
                  {task?.under ? `Mapping deeper into ${task.under}` : 'Mapping the codebase'}
                </span>
                <span className="min-w-0 truncate text-fg-3">{task?.step}</span>
                <span className="flex min-w-28 max-w-64 flex-1 items-center gap-2">
                  <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-fill-strong">
                    <span
                      className="block h-full rounded-full bg-accent transition-all duration-700 ease-[var(--ease-snappy)]"
                      style={{
                        width: `${task?.total ? Math.max(3, Math.round(((task.done ?? 0) / task.total) * 100)) : 3}%`,
                      }}
                    />
                  </span>
                  <span className="shrink-0 font-mono text-micro tabular-nums text-fg-3">
                    {task?.total ? `${task.done}/${task.total}` : task?.done ? `${task.done} folders` : ''}
                  </span>
                </span>
                {!!task?.costUsd && <span className="font-mono text-micro text-fg-3">${task.costUsd.toFixed(2)}</span>}
                <Btn
                  variant="outline"
                  size="sm"
                  tone="danger"
                  act={stopAct}
                  why="none"
                  onClick={stopMap}
                  className="ml-auto"
                >
                  Stop
                </Btn>
              </>
            ) : failed ? (
              <>
                <span className="text-wait-text">
                  <span className="font-medium">The last mapping didn’t finish:</span> {task?.error ?? 'it failed'}
                </span>
                <Btn
                  variant="primary"
                  size="sm"
                  act={mapAct}
                  why="none"
                  onClick={() => startMap(task?.under)}
                  className="ml-auto"
                >
                  Try again
                </Btn>
              </>
            ) : (
              plan && (
                <>
                  <span className={nx ? 'min-w-0 flex-1 truncate' : undefined}>
                    {!plan.toMap ? (
                      <>
                        <span className="font-medium">The system map needs redrawing:</span> it groups this repo's apps
                        and libraries too coarsely.
                      </>
                    ) : plan.complete ? (
                      <>
                        <span className="font-medium">
                          {plan.toMap} folder{plan.toMap === 1 ? '' : 's'} changed
                        </span>{' '}
                        on {d.meta.branch} since this map.
                      </>
                    ) : (
                      <>
                        <span className="font-medium">Partly mapped:</span> {plan.known} of {plan.folders} folders,{' '}
                        {plan.toMap} to go.
                      </>
                    )}
                  </span>
                  {(() => {
                    const say = `${!plan.toMap ? 'Redraw systems' : plan.complete ? 'Update' : 'Finish mapping'} · ~$${plan.estimateUsd.toFixed(2)}`
                    return nx ? (
                      <Btn
                        variant={plan.toMap ? 'primary' : 'outline'}
                        size="sm"
                        icon={RefreshCw}
                        act={mapAct}
                        why="none"
                        onClick={() => startMap()}
                        className="ml-auto"
                      >
                        {!plan.toMap ? 'Redraw' : plan.complete ? 'Update' : 'Finish mapping'} · ~$
                        {plan.estimateUsd.toFixed(2)}
                      </Btn>
                    ) : (
                      <Btn
                        variant={plan.toMap ? 'primary' : 'outline'}
                        size="sm"
                        act={mapAct}
                        why="none"
                        onClick={() => startMap()}
                        className="ml-auto"
                      >
                        {say}
                      </Btn>
                    )
                  })()}
                </>
              )
            )}
          </div>
        )}

        <div className="relative flex min-h-0 flex-1">
          <div ref={canvas} className="relative min-w-0 flex-1">
            {d === undefined ? (
              <div className="flex h-full items-center justify-center gap-2 text-body text-fg-3">
                <Spinner size="md" className="text-accent" />
                Loading the map…
              </div>
            ) : d === null && nx ? (
              // the new design: the kit's states, no tile behind the icon, one action
              <div className="flex h-full items-center justify-center">
                {lost && !mapping ? (
                  <ErrorState
                    title={`Couldn’t read the map of ${repo}`}
                    error="Nothing was lost."
                    retry={() => {
                      setLost(false)
                      setAgain((n) => n + 1)
                    }}
                  />
                ) : (
                  <Empty
                    icon={MapIcon}
                    title={mapping ? 'Mapping this codebase' : `${repo} isn’t mapped yet`}
                    hint={
                      <>
                        {failed && (
                          <span className="block text-wait-text">
                            The last try didn’t finish: {task?.error ?? 'it failed'}
                          </span>
                        )}
                        {mapping
                          ? (task?.step ?? 'Getting started') +
                            (task?.total ? ` · ${task.done}/${task.total} folders` : '')
                          : 'Map its default branch once to browse every system and folder.'}
                      </>
                    }
                    action={
                      !mapping && (
                        <Btn
                          variant="primary"
                          size="md"
                          act={mapAct}
                          why="none"
                          icon={MapIcon}
                          onClick={() => startMap()}
                        >
                          <Swap on={failed} alt="Try again">
                            Map the codebase
                          </Swap>
                        </Btn>
                      )
                    }
                  />
                )}
              </div>
            ) : d === null ? (
              <div className="flex h-full flex-col items-center justify-center gap-4 px-6 text-center">
                <span className="flex size-14 items-center justify-center rounded-card bg-fill text-accent-text ring-1 ring-line">
                  <MapIcon className="size-7" />
                </span>
                <div>
                  <p className="font-semibold">
                    {mapping
                      ? 'Mapping this codebase'
                      : lost
                        ? `Couldn’t read the map of ${repo}`
                        : `${repo} isn’t mapped yet`}
                  </p>
                  {failed && (
                    <p className="mt-1 max-w-sm text-body text-wait-text">
                      The last try didn’t finish: {task?.error ?? 'it failed'}
                    </p>
                  )}
                  {lost && !mapping ? (
                    <p className="mt-1 max-w-sm text-body text-fg-3">Nothing was lost. Try reading it again.</p>
                  ) : (
                    <p className="mt-1 max-w-sm text-body text-fg-3">
                      {mapping
                        ? (task?.step ?? 'Getting started') +
                          (task?.total ? ` · ${task.done}/${task.total} folders` : '')
                        : 'Map its default branch once to browse every system and folder, and to explain PRs against the whole picture.'}
                    </p>
                  )}
                </div>
                {lost && !mapping && (
                  <Btn
                    variant="primary"
                    size="lg"
                    onClick={() => {
                      setLost(false)
                      setAgain((n) => n + 1)
                    }}
                  >
                    Try again
                  </Btn>
                )}
                {!mapping && !lost && (
                  <Btn
                    variant="primary"
                    size="lg"
                    act={mapAct}
                    why="none"
                    icon={MapIcon}
                    iconClass="size-4"
                    onClick={() => startMap()}
                  >
                    <Swap on={failed} alt="Try again">
                      Map the codebase
                    </Swap>
                  </Btn>
                )}
              </div>
            ) : (
              <ReactFlow
                style={{ opacity: ready ? 1 : 0, transition: 'opacity 220ms ease-out' }}
                nodes={nodes}
                edges={edges}
                nodeTypes={nodeTypes}
                edgeTypes={edgeTypes}
                onMoveStart={(e) => {
                  if (e) moved.current = true
                }}
                onNodeClick={(_, n) => {
                  clearTimeout(clickTimer.current)
                  clickTimer.current = setTimeout(() => setSelected(n.id), 220)
                }}
                onNodeDoubleClick={(e, n) => {
                  e.stopPropagation()
                  clearTimeout(clickTimer.current)
                  if (!business && n.data.expandPath) toggle(n.id)
                }}
                onPaneClick={() => {
                  clearTimeout(clickTimer.current)
                  setSelected(undefined)
                }}
                zoomOnDoubleClick={false}
                nodesDraggable={false}
                nodesConnectable={false}
                edgesFocusable={false}
                colorMode={dark ? 'dark' : 'light'}
                minZoom={0.6}
                maxZoom={1.5}
                proOptions={{ hideAttribution: true }}
                className="cb-flow !bg-transparent"
              >
                <Background variant={BackgroundVariant.Dots} gap={18} size={1} className="!bg-transparent opacity-60" />
                <Controls showInteractive={false} className={flowControls} />
              </ReactFlow>
            )}
            {tour && step && at && (
              <>
                {/* the Board's own guide: the pointer on the box, what it says in a bubble under it, the steps as dots */}
                <div
                  className="xb-pointer"
                  data-mode="tour"
                  style={{
                    transform: `translate(${at.x * vp.zoom + vp.x + 30 * vp.zoom}px, ${at.y * vp.zoom + vp.y + 20 * vp.zoom}px)`,
                    transition: 'transform 120ms linear',
                  }}
                  aria-hidden
                >
                  <svg viewBox="0 0 20 22" className="xb-cursor">
                    <path d="M2 1.5 L2 17.5 L6.4 13.6 L9.4 20.2 L12.4 18.9 L9.5 12.4 L15.6 12.2 Z" />
                  </svg>
                </div>
                <div
                  className="xb-tourfollow"
                  style={{
                    transform: `translate(${at.x * vp.zoom + vp.x}px, ${(at.y + at.h) * vp.zoom + vp.y + 10}px)`,
                    transition: 'transform 120ms linear',
                  }}
                >
                  <section
                    className="xb-say"
                    data-side="br"
                    aria-label={`The guide, step ${tour.i + 1} of ${tour.steps.length}`}
                    aria-live="polite"
                    style={{ maxWidth: 340 }}
                  >
                    <p className="xb-say-text">
                      {step.say}{' '}
                      <span className="xb-say-n">
                        {tour.i + 1}/{tour.steps.length}
                      </span>
                    </p>
                    {tour.steps.length > 1 && (
                      <span className="xb-say-steps">
                        {tour.steps.map((_, i) => (
                          <Button
                            key={i}
                            variant="ghost"
                            size="sm"
                            className="xb-say-step"
                            aria-label={`Step ${i + 1}`}
                            aria-current={i === tour.i ? 'step' : undefined}
                            onClick={() => setTour((t) => t && { ...t, i })}
                          >
                            <i />
                          </Button>
                        ))}
                      </span>
                    )}
                  </section>
                </div>
                <p className="xb-tourline absolute left-3 top-3 z-10 max-w-[calc(100%-1.5rem)] rounded-card bg-surface-2 px-3 py-1.5 shadow-e2">
                  <MessageCircleQuestion aria-hidden className="size-3.5 shrink-0" />
                  <span className="xb-tourline-ask">{tour.ask || step.at}</span>
                  <span className="xb-tourline-n">
                    Step {tour.i + 1} of {tour.steps.length}
                  </span>
                  <span className="xb-tourline-keys" aria-hidden>
                    <Kbd keys="←" />
                    <Kbd keys="→" />
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    label="Leave the tour"
                    keys="Esc"
                    icon={X}
                    onClick={() => setTour(undefined)}
                  />
                </p>
              </>
            )}
            {d && !nx && (
              <div className="pointer-events-none absolute bottom-3 left-1/2 max-w-[calc(100%-8rem)] -translate-x-1/2 truncate whitespace-nowrap rounded-full bg-white/90 px-3 py-1 text-micro text-fg-3 shadow-sm ring-1 ring-line backdrop-blur dark:bg-zinc-900/90 ">
                {business
                  ? 'who uses what · click a box for its role'
                  : 'double-click a box to open it in place · search to jump to any folder'}
              </div>
            )}
          </div>

          {card && card.kind !== 'more' && (
            <aside
              className={`flex shrink-0 flex-col overflow-hidden border-l border-line ${nx ? 'cb-side bg-overlay' : 'w-[min(320px,85vw)] animate-[toast-in_200ms_var(--ease-snappy)] bg-white/90 backdrop-blur dark:bg-zinc-900/80'}`}
            >
              <header className="flex items-start gap-2 border-b border-line p-4 ">
                <card.icon className="mt-0.5 size-4 shrink-0 text-accent" />
                <div className="min-w-0 flex-1">
                  <h3 className="truncate text-reading font-semibold">{card.name}</h3>
                  <p className="truncate font-mono text-micro text-fg-3">
                    {card.kind === 'system' ? card.sub : card.path}
                  </p>
                </div>
                <button
                  onClick={() => setSelected(undefined)}
                  className="rounded-chip p-1 text-fg-3 transition-colors hov hover:text-fg-2 "
                  aria-label="Close"
                >
                  <X className="size-3.5" />
                </button>
              </header>
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-body leading-relaxed">
                <p className="text-fg-2 ">{card.summary ?? <span className="italic text-fg-3">No summary yet</span>}</p>
                {(info?.businessRole ||
                  (card.kind === 'system' && d?.skeleton?.systems.find((s) => s.id === card.id)?.businessRole)) && (
                  <p className="flex gap-1.5 text-fg-3">
                    <Briefcase className="mt-0.5 size-3.5 shrink-0" />
                    {info?.businessRole ?? d?.skeleton?.systems.find((s) => s.id === card.id)?.businessRole}
                  </p>
                )}
                {!!info?.responsibilities?.length && (
                  <section className="space-y-1.5">
                    <h4 className="label text-fg-3">Responsibilities</h4>
                    <ul className="list-disc space-y-0.5 pl-4 text-fg-2">
                      {info.responsibilities.map((r) => (
                        <li key={r}>{r}</li>
                      ))}
                    </ul>
                  </section>
                )}
                {info && info.deeper > 0 && !business && (
                  <DeeperCard
                    repo={repo}
                    path={card.path!}
                    count={info.deeper}
                    busy={mapping}
                    active={mapping && task?.under === card.path}
                    onMap={() => startMap(card.path)}
                  />
                )}
                {info && (
                  <dl className="grid grid-cols-2 gap-2 text-small">
                    <div className={nx ? 'py-1' : 'rounded-ctl bg-fill/60 p-2.5'}>
                      <dt className="text-fg-3">Files</dt>
                      <dd className="text-reading font-semibold tabular-nums">{info.files}</dd>
                    </div>
                    <div className={nx ? 'py-1' : 'rounded-ctl bg-fill/60 p-2.5'}>
                      <dt className="text-fg-3">Folders</dt>
                      <dd className="text-reading font-semibold tabular-nums">{info.children.length}</dd>
                    </div>
                  </dl>
                )}
              </div>
              <footer className="flex gap-2 border-t border-line p-3 ">
                {!business && card.expandPath && (
                  <button
                    onClick={() => toggle(card.id)}
                    className="flex flex-1 items-center justify-center gap-1.5 btn-primary"
                  >
                    {card.expanded ? (
                      <>
                        <Minimize2 className="size-3.5" />
                        Close box
                      </>
                    ) : (
                      <>
                        <ZoomIn className="size-3.5" />
                        Open box
                      </>
                    )}
                  </button>
                )}
                {card.path && sha && (
                  <a
                    href={`https://github.com/${repo}/tree/${sha}/${card.path}`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-1 rounded-ctl px-3 py-1.5 text-small font-medium text-fg-2 ring-1 ring-line-strong transition-all hover:text-fg-1"
                  >
                    GitHub
                    <ArrowUpRight className="size-3.5" />
                  </a>
                )}
              </footer>
            </aside>
          )}
        </div>
      </section>
    </div>
  )
}

/** Folders below this one that the map doesn't cover yet, and what mapping them would cost. */
function DeeperCard({
  repo,
  path,
  count,
  busy,
  active,
  onMap,
}: {
  repo: string
  path: string
  count: number
  busy: boolean
  active: boolean
  onMap: () => void
}) {
  const [est, setEst] = useState<number>()
  useEffect(() => {
    api(`/base/plan?repo=${encodeURIComponent(repo)}&under=${encodeURIComponent(path)}`)
      .then((p: Plan) => setEst(p.estimateUsd))
      .catch(() => {})
  }, [repo, path])
  return (
    <section
      className={`space-y-2 ${designNow() === 'next' ? 'border-t border-line pt-3' : 'rounded-ctl border border-dashed border-accent/40 bg-accent/4 p-3'}`}
    >
      <p className="text-small text-fg-2 ">
        <span className="font-semibold text-fg-1 ">
          {count} subfolder{count === 1 ? '' : 's'}
        </span>{' '}
        below this one aren’t mapped yet.
      </p>
      {active ? (
        <p className="flex items-center gap-1.5 text-small text-accent-text">
          <Spinner size="sm" />
          Mapping them now…
        </p>
      ) : (
        <Tip text={busy ? 'Another map is running; this one can start after it' : undefined}>
          <button
            onClick={onMap}
            disabled={busy}
            className="inline-flex items-center gap-1.5 btn-primary btn-sm disabled:pointer-events-none disabled:opacity-40"
          >
            <MapIcon className="size-3.5" />
            Map deeper{est != null && ` · ~$${est.toFixed(2)}`}
          </button>
        </Tip>
      )}
    </section>
  )
}

export default function CodebaseView(props: {
  repo: string
  repos: string[]
  onRepo: (r: string) => void
  health?: Health
  toast: (m: string, tone?: 'ok' | 'error') => void
}) {
  // the new design: with no list beside the map, the list comes first and the map has a way back to it (the map is keyed by repository, so the choice is kept here)
  const [pane, setPane] = useState<'list' | 'map'>('list')
  return (
    <ReactFlowProvider>
      <Map_ key={props.repo} {...props} pane={pane} setPane={setPane} />
    </ReactFlowProvider>
  )
}
