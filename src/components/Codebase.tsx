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
  CircleOff,
  Cpu,
  Folder,
  History,
  Map as MapIcon,
  MessageSquareText,
  Minimize2,
  RefreshCw,
  Route,
  UserRound,
  Waypoints,
  X,
  ZoomIn,
} from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Codebase as Data } from '../../server/explain.ts'
import type { GraphShape } from '../../server/codeGraph.ts'
import type { Kept } from '../../server/assistant.ts'
import { Menu } from '../design/Menu.tsx'
import { api, flowControls, useIsDark, type Health, calm } from '../lib.ts'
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
import { refresh, useApi } from '../query.ts'
import { Spinner } from '../design/Spinner.tsx'
import { Btn } from '../design/Btn.tsx'
import { Button } from '../design/Button.tsx'
import '../next/views/views.css'
import { Segmented } from '../design/Segmented.tsx'
import { SearchField } from '../design/SearchField.tsx'
import { RepoList } from './RepoList.tsx'
import { useAct } from '../act.ts'
import { cursor } from '../next/cursor/cursor.ts'
import { cameras, type Camera } from '../next/cursor/camera.ts'
import { codebaseGuide, type TourStep } from '../next/dock/assistant.ts'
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

// the guide's camera: how close it comes to a box, and how long each part of a move takes (back out, travel, come in)
const GUIDE_ZOOM = { min: 0.5, max: 0.8 }
const GUIDE_MOVE = { back: 650, travel: 950, close: 650 }
const MAX_KIDS = 12 // folders shown per open box, busiest first; the rest fold into "+N more"
const MAX_EDGES = 12
/** The most the map may be enlarged to fill its pane: a little more on an ultra-wide one. */
const fitMax = (el: HTMLElement | null) => ((el?.clientWidth ?? 0) >= 1700 ? 1.5 : 1.4)
const cache = new Map<string, Data>()
const openCache = new Map<string, Set<string>>()

const under = (p: string, root: string) => p === root || p.startsWith(root + '/')

/** The code graph as boxes: its biggest folders, the names most used in each, and how much one uses another. */
function graphTree(g: GraphShape): { roots: TNode[]; links: Link[] } {
  return {
    roots: g.areas.map((a) => ({
      card: {
        id: `graph:${a.path}`,
        kind: 'dir' as const,
        icon: Folder,
        name: a.path === '.' ? 'Top level' : a.path,
        sub: `${a.symbols.toLocaleString('en')} symbols · ${a.files} files`,
        summary: a.hubs.length ? `Most used: ${a.hubs.join(', ')}` : 'Nothing here is used from elsewhere',
        plain: true,
      },
    })),
    links: g.links
      .slice(0, MAX_GRAPH_LINKS)
      .map((l) => ({ from: `graph:${l.from}`, to: `graph:${l.to}`, label: String(l.count), weight: l.count })),
  }
}
// the busiest crossings only: every pair drawn is a picture of nothing
const MAX_GRAPH_LINKS = 24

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

/** How a repository's code graph stands on this machine (server/codeGraph.ts). */
type GraphView = {
  repo: string
  state: 'off' | 'tool' | 'none' | 'building' | 'ready' | 'failed'
  meta?: { branch: string; head: string; at: string; ms: number; nodes: number; edges: number }
  behind?: string
  error?: string
}
const graphWords = (g: GraphView) =>
  g.state === 'building'
    ? 'code graph: building'
    : g.state === 'tool'
      ? 'code graph: not on this machine yet'
      : g.state === 'failed'
        ? 'code graph: the last build failed'
        : g.meta
          ? `code graph: ${g.meta.nodes.toLocaleString('en')} symbols${g.behind ? ', out of date' : ''}`
          : 'code graph: not built yet'
const graphTip = (g: GraphView) =>
  [
    g.meta &&
      `Built ${ago(g.meta.at)} from ${g.meta.branch} at ${g.meta.head.slice(0, 7)} in ${Math.max(1, Math.round(g.meta.ms / 1000))} s: ${g.meta.nodes.toLocaleString('en')} symbols, ${g.meta.edges.toLocaleString('en')} links.`,
    g.behind && `The branch is at ${g.behind.slice(0, 7)} now: it is rebuilt by itself within minutes.`,
    g.state === 'tool' && 'The tool that builds it comes with the next update of Concierge.',
    g.state === 'failed' && (g.error ?? 'The build failed.'),
    g.state === 'none' && 'It is built by itself within minutes of the first fetch.',
    'Built on this machine, with no model; nothing leaves it.',
  ]
    .filter(Boolean)
    .join(' ')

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
  /** the app, where the shell shows no list beside the map: the list is a pane of its own (kept above, since each repository is its own map) */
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
  // the third lens: the code graph's own picture (what uses what, read from the source with no model)
  const [graphLens, setGraphLens] = useState(() => new URLSearchParams(location.search).get('lens') === 'graph')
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
  // the code graph agents ask (server/codeGraph.ts): how it stands here, with its switch and Rebuild in the page's menu
  const graph = useApi<GraphView[]>(`/codegraph?repo=${encodeURIComponent(repo)}`).data?.[0]
  const graphAct = useAct((action: 'rebuild' | 'on' | 'off') =>
    api('/codegraph', { repo, action }).then(() => refresh('/codegraph')),
  )
  const graphDo = (action: 'rebuild' | 'on' | 'off', said: string) => void graphAct.elsewhere(toast, said)(action)
  // what was asked on this repository's map before, kept on the server: read and walked again, no model
  const kept = useApi<Kept[]>(`/assistant/kept?repo=${encodeURIComponent(repo)}`).data ?? []
  const hasGraph = !!graph?.meta && graph.state !== 'off'
  const shape = useApi<GraphShape>(
    hasGraph && graphLens ? `/codegraph/shape?repo=${encodeURIComponent(repo)}&at=${graph.meta?.head}` : undefined,
  ).data
  const stopAct = useAct(() => api('/base', { repo, action: 'cancel' }))
  const stopMap = () => void stopAct.elsewhere(toast, 'Mapping stopped; finished folders are kept')()

  const showGraph = graphLens && !!shape
  const tree = useMemo(
    () =>
      showGraph
        ? { ...graphTree(shape), parent: new Map<string, string>() }
        : d
          ? business
            ? { ...businessTree(d), parent: new Map<string, string>() }
            : buildTree(d, open)
          : undefined,
    [d, open, business, showGraph, shape],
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
        // (a guide has the camera: it comes to its box itself once these boxes are in. The map's own fit after it, when a
        // big map took longer to lay out than the guide to move, showed everything again and left the guide behind)
        if (!guidedNow.current || first.current)
          rf.setViewport(viewportFor(nodes, canvas.current, { focus: focus.current, max: fitMax(canvas.current) }), {
            duration: first.current || calm() ? 0 : 420,
          })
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
    if (!el || false) return
    let t: ReturnType<typeof setTimeout>
    const ro = new ResizeObserver(() => {
      clearTimeout(t)
      t = setTimeout(() => {
        if (moved.current || guidedNow.current || !nodesNow.current.length) return // (a guide has the camera)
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
          // the app keeps the whole map in view: an opened box makes room among its neighbours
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
    // (a folder is a box of the Technical map only: from the Graph lens the map turns to it, or the guide points at nothing)
    setGraphLens(false)
    setOpen((prev) => new Set([...prev, ...(sys && entry && path !== entry ? [sys.id] : []), ...chain]))
    focus.current = path === entry && sys ? sys.id : path
    setSelected(path === entry && sys ? sys.id : path)
    setQuery('')
    return focus.current
  }

  // the guide: a question asked on this map is answered as places to walk through, by the app's one cursor (next/cursor). The map
  // gives it two things: `reveal`, which opens the boxes on the way to a step and brings the camera to it, and `find`, its box
  const [step, setStep] = useState<TourStep>()
  const guidedNow = useRef<string>(undefined)
  useEffect(() => {
    codebaseGuide.repo = repo
    codebaseGuide.host = {
      reveal: (s) => {
        guidedNow.current = undefined
        setStep({ ...s })
      },
      // (only once the map has opened to it)
      find: () =>
        guidedNow.current
          ? (canvas.current?.querySelector(`.react-flow__node[data-id="${CSS.escape(guidedNow.current)}"]`) ??
            undefined)
          : undefined,
    }
    return () => {
      codebaseGuide.repo = undefined
      codebaseGuide.host = undefined
    }
  }, [repo])
  // (the cursor left: the map is yours again)
  useEffect(() => cursor.subscribe(() => void (cursor.get().phase !== 'tour' && setStep(undefined))), [])
  const [guided, setGuided] = useState<string>() // the box the step is on
  useEffect(() => {
    setGuided((guidedNow.current = step && d ? reveal(step.at) : undefined))
  }, [step, !!d]) // eslint-disable-line react-hooks/exhaustive-deps
  // once the box is on the map: it is opened when the step says so, it wears the selection ring, and the map comes to
  // it: whole, in the middle, at a size that reads
  const cameTo = useRef('')
  // the map is the guide's camera (next/cursor/camera.ts): its field is this pane (the panel beside it is not the map's:
  // the bubble and the line between two steps stay clear of it), and it says where a box will be once the move ends, so
  // the pointer goes there and the two arrive together. Your own hand on the map: the guide gives way, and offers the way back
  const goal = useRef<{ x: number; y: number; zoom: number; until: number }>(undefined)
  const taken = useRef(false)
  const [cameBack, comeAgain] = useState(0)
  const cam = useRef<Camera>(undefined)
  const mapShown = !!d || showGraph // (the pane the camera's field is exists only while a map is drawn)
  // an answer asked for again from another page (the Agents page's Earlier): walked once this repository's map is up
  useEffect(() => {
    const p = codebaseGuide.pending
    if (!mapShown || !p || p.repo !== repo || !codebaseGuide.again) return
    codebaseGuide.pending = undefined
    codebaseGuide.again(p.q, p.kept)
  }, [mapShown, repo])
  useEffect(() => {
    const el = canvas.current
    if (!el) return
    const c: Camera = {
      root: el,
      show: () => {
        if (!taken.current) return // (it comes to each step by itself, below; this is the way back after your hand)
        taken.current = false
        cameTo.current = ''
        comeAgain((n) => n + 1)
      },
      ahead: (r) => {
        const g = goal.current
        if (!g) return r
        const b = el.getBoundingClientRect()
        const v = rf.getViewport()
        const [fx, fy] = [(r.left - b.left - v.x) / v.zoom, (r.top - b.top - v.y) / v.zoom]
        const [vx, vy] = [el.clientWidth / 2 - g.x * g.zoom, el.clientHeight / 2 - g.y * g.zoom]
        const k = g.zoom / v.zoom
        return {
          left: b.left + fx * g.zoom + vx,
          top: b.top + fy * g.zoom + vy,
          width: r.width * k,
          height: r.height * k,
        }
      },
      pace: () => {},
      settle: () => {},
      moving: () => !!goal.current && performance.now() < goal.current.until,
    }
    cam.current = c
    return cameras.add(c)
  }, [rf, repo, mapShown])
  const comeT = useRef<ReturnType<typeof setTimeout>[]>([])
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
    if (!step || !guided || !at) return
    const node = nodes.find((n) => n.id === guided)
    if (step.open && node?.data.expandPath && !open.has(guided)) return setOpen((p) => new Set([...p, guided]))
    if (nodes.some((n) => !!n.selected !== (n.id === guided)))
      setNodes((ns) => ns.map((n) => (!!n.selected === (n.id === guided) ? n : { ...n, selected: n.id === guided })))
    // (where the box is counts too: a layout that ends later moves it, and the camera follows it there)
    const key = `${guided}:${Math.round(at.x)},${Math.round(at.y)}:${at.w}x${at.h}`
    if (cameTo.current === key || !canvas.current) return
    cameTo.current = key
    const el = canvas.current
    // how close: a little closer than the whole map, never so close that the boxes around it are lost (it was up to 1.1,
    // a wall of one box), and never closer than the box needs to be seen whole
    const overview = viewportFor(nodes, el, { max: fitMax(el) }).zoom
    const whole = Math.min((el.clientWidth - 160) / at.w, (el.clientHeight - 260) / at.h)
    const zoom = Math.min(whole, Math.max(GUIDE_ZOOM.min, Math.min(GUIDE_ZOOM.max, overview * 2)))
    const [tx, ty] = [at.x + at.w / 2, at.y + at.h / 2 + 40 / zoom] // (a little above the middle: the bubble is under it)
    comeT.current.forEach(clearTimeout) // (only a newer move replaces it: the ring's own update of the boxes must not cancel it)
    const later = (ms: number, f: () => void) => comeT.current.push(setTimeout(f, ms))
    if (calm()) return void later(80, () => void rf.setCenter(tx, ty, { zoom, duration: 0 }))
    later(80, () => {
      // from where the camera is: back out calmly, travel at that distance, then come in a little. A step next door, or
      // a camera already far out, skips the backing out
      const v = rf.getViewport()
      const [cx, cy] = [(el.clientWidth / 2 - v.x) / v.zoom, (el.clientHeight / 2 - v.y) / v.zoom]
      const out = Math.max(overview, zoom * 0.6)
      const far = Math.hypot(tx - cx, ty - cy) * v.zoom > Math.min(el.clientWidth, el.clientHeight) / 3
      const { back, travel, close } = GUIDE_MOVE
      const takes = far ? (v.zoom > out * 1.05 ? back + travel + close + 120 : travel + close + 60) : travel
      goal.current = { x: tx, y: ty, zoom, until: performance.now() + takes + 80 }
      if (far && v.zoom > out * 1.05) {
        void rf.setCenter(cx, cy, { zoom: out, duration: back })
        later(back + 60, () => void rf.setCenter(tx, ty, { zoom: out, duration: travel }))
        later(back + travel + 120, () => void rf.setCenter(tx, ty, { zoom, duration: close }))
      } else if (far) {
        void rf.setCenter(tx, ty, { zoom: v.zoom, duration: travel })
        later(travel + 60, () => void rf.setCenter(tx, ty, { zoom, duration: close }))
      } else void rf.setCenter(tx, ty, { zoom, duration: travel })
    })
  }, [step, guided, at, nodes, rf, cameBack]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!step) cameTo.current = ''
  }, [step])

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

  // the plan's one line moves into the heading (a dot and a button, the sentence in its tip); only a run in progress or a failure keeps a band
  const idlePlan = !!d && !mapping && !failed && !!plan && (plan.toMap > 0 || plan.systems)
  const bandOn = banner && (mapping || failed)
  // the shell shows the repositories in a column beside the map when there is room; where it doesn't (and there is more than one) this view lists them itself
  const root = useRef<HTMLDivElement>(null),
    shell = useRef<HTMLElement | null>(null)
  const [shellList, setShellList] = useState(true)
  const single = repos.length < 2
  useLayoutEffect(() => {
    const m = root.current?.closest('main')
    if (!m) return
    shell.current = m.parentElement
    const side = m.previousElementSibling as HTMLElement | null
    // one repository has nothing to choose from: no column for it, the map takes the width (the shell draws it at 1100px and up)
    // (`hidden` is the shell's word for a list put away: the map's own column goes with it, shell.css)
    if (single) side?.classList.add('hidden')
    const f = () => setShellList(!!side && getComputedStyle(side).display !== 'none')
    f()
    const ro = new ResizeObserver(f)
    if (m.parentElement) ro.observe(m.parentElement)
    return () => {
      ro.disconnect()
      side?.classList.remove('hidden')
    }
  }, [true, single])
  const own = !shellList && repos.length > 1
  useRowKeys(shell, own && pane === 'map' ? () => setPane('list') : undefined)
  const [now] = useState(Date.now)
  // the heading's tools: the lens switch, closing the open boxes, the folder search
  const headTools = (
    <>
      {/* what gives way, in order: the search, as far as it can still be written in, then the lens's words and the title */}
      <div className="flex min-w-54 shrink">
        <Segmented
          size="md"
          label="Lens"
          value={graphLens && hasGraph ? 'graph' : business ? 'business' : 'technical'}
          options={[
            { id: 'business', label: 'Business', icon: Briefcase },
            { id: 'technical', label: 'Technical', icon: Cpu },
            ...(hasGraph ? [{ id: 'graph', label: 'Graph', icon: Waypoints }] : []),
          ]}
          onChange={(v) => {
            setGraphLens(v === 'graph')
            if (v !== 'graph') setBusiness(v === 'business')
            setSelected(undefined)
          }}
        />
      </div>
      {!business && !graphLens && open.size > 0 && (
        <Button
          variant="ghost"
          size="md"
          icon={Minimize2}
          label="Close every box"
          onClick={() => setOpen(() => new Set())}
        />
      )}
      <Tip
        text={kept.length ? 'What was asked on this map, to read and walk again' : 'Nothing was asked on this map yet'}
      >
        <Menu
          variant="ghost"
          size="md"
          icon={History}
          label="Asked before"
          disabled={!kept.length}
          side="bottom"
          align="end"
          items={[
            { heading: 'Asked before' },
            ...kept.slice(0, 12).map((k) => ({
              id: k.id,
              label: k.q.length > 64 ? `${k.q.slice(0, 63)}…` : k.q,
              hint: ago(new Date(k.at).toISOString()),
              icon: k.tour?.length ? Route : MessageSquareText,
              onSelect: () => codebaseGuide.again?.(k.q, k.id),
            })),
          ]}
        />
      </Tip>
      <div className="relative w-56 min-w-28 shrink-9999">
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
    <div ref={root} className="flex h-full min-h-0 flex-col">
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
        tools={d || hasGraph ? headTools : undefined}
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
            {graph && graph.state !== 'off' && (
              <Tip text={graphTip(graph)}>
                <span className="hidden @wide:inline"> · {graphWords(graph)}</span>
              </Tip>
            )}
          </>
        }
        more={[
          ...(repos.length > 1
            ? [
                { heading: 'Codebase of' },
                ...repos.map((r) => ({
                  id: `repo:${r}`,
                  label: r,
                  icon: r === repo ? Check : undefined,
                  onSelect: () => onRepo(r),
                })),
                { separator: true as const },
              ]
            : []),
          { heading: 'Code graph' },
          ...(graph?.state === 'off'
            ? [
                {
                  id: 'graph:on',
                  label: 'Switch it on',
                  hint: 'Agents ask it who calls what, instead of reading file after file',
                  icon: Waypoints,
                  onSelect: () => graphDo('on', `Building the code graph of ${repo}`),
                },
              ]
            : [
                {
                  id: 'graph:rebuild',
                  label: graph?.state === 'building' ? 'Building…' : 'Rebuild',
                  hint: graph ? graphWords(graph) : undefined,
                  icon: RefreshCw,
                  disabled: !graph || graph.state === 'building' || graph.state === 'tool',
                  onSelect: () => graphDo('rebuild', `Rebuilding the code graph of ${repo}`),
                },
                {
                  id: 'graph:off',
                  label: 'Switch it off for this repository',
                  icon: CircleOff,
                  onSelect: () => graphDo('off', `No code graph for ${repo}`),
                },
              ]),
        ]}
        moreLabel="Repositories and the code graph"
      />
      {/* heading, like a PR's: what you are looking at, and at which commit */}

      {/* the map lives in a card, like a PR's tabs */}
      <section className="dock-fill flex min-h-0 flex-1 flex-col overflow-hidden border-t border-line">
        {bandOn && (
          <div className="flex shrink-0 items-center gap-x-3 gap-y-1.5 border-b border-line bg-accent/4 px-4 text-small text-fg-2 h-11 flex-nowrap overflow-hidden">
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
                  <span className="min-w-0 flex-1 truncate">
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
                    return (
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
                    )
                  })()}
                </>
              )
            )}
          </div>
        )}

        <div className="relative flex min-h-0 flex-1">
          <div ref={canvas} className="relative min-w-0 flex-1">
            {/* the graph's picture needs no map: it is drawn even where nothing was mapped */}
            {!showGraph && d === undefined ? (
              <div className="flex h-full items-center justify-center gap-2 text-body text-fg-3">
                <Spinner size="md" className="text-accent" />
                Loading the map…
              </div>
            ) : !showGraph && d === null ? (
              // the kit's states, no tile behind the icon, one action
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
            ) : !showGraph && d === null ? (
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
                  if (!e) return
                  moved.current = true
                  // (your hand on the map while a guide has it: its own move stops, and it offers the way back)
                  if (guidedNow.current && cam.current) {
                    comeT.current.forEach(clearTimeout)
                    goal.current = undefined
                    taken.current = true
                    cameras.took(cam.current)
                  }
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
          </div>

          {card && card.kind !== 'more' && (
            <aside className="flex shrink-0 flex-col overflow-hidden border-l border-line cb-side bg-overlay">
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
                    <div className="py-1">
                      <dt className="text-fg-3">Files</dt>
                      <dd className="text-reading font-semibold tabular-nums">{info.files}</dd>
                    </div>
                    <div className="py-1">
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
    <section className="space-y-2 border-t border-line pt-3">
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
  // with no list beside the map, the list comes first and the map has a way back to it (the map is keyed by repository, so the choice is kept here)
  const [pane, setPane] = useState<'list' | 'map'>('list')
  return (
    <ReactFlowProvider>
      <Map_ key={props.repo} {...props} pane={pane} setPane={setPane} />
    </ReactFlowProvider>
  )
}
