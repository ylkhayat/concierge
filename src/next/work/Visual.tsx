// A visual on the Board (Board.tsx): a small themed HTML explainer the agent, or Concierge's maker, made for a spot it drew
// (the `visual` op, whiteboard.ts). The server serves it as a whole document at /api/visuals/:ref and the frame runs it
// sandboxed: scripts only, never the app's origin. The document says how it is by postMessage, and only this frame's own
// messages are heard: making (a calm skeleton at the tile's height), ready (the picture fades in at its own height, never
// taller than the tile), failed (its brief as plain words, no error chrome). A visual without a ref (a server too old to make
// it) is its words too. The frame takes no pointer until the node is yours (picked or focused): until then the board's
// own clicks, keys and moves pass over it.
import { useEffect, useRef, useState } from 'react'
import { SkeletonBox } from '../../design/Skeleton.tsx'
import { useIsDark } from '../../lib.ts'

export type VisualState = 'making' | 'ready' | 'failed'
const STATES: readonly unknown[] = ['making', 'ready', 'failed']

// the document's own version: raised when the server's wrapper round a picture changes, so a browser that kept the old
// document for its hour asks again
const DOC = 3
export function Visual({
  name,
  brief,
  at,
  live,
  onState,
}: {
  name: string // its title
  brief?: string
  at?: string // the visual's ref: /api/visuals/<at>
  live: boolean // the node is yours: the frame takes the pointer
  onState?: (s: VisualState) => void
}) {
  const dark = useIsDark()
  const frame = useRef<HTMLIFrameElement>(null)
  const [st, setSt] = useState<{ state?: VisualState; height?: number }>({})
  useEffect(() => {
    if (!at) return
    const on = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return
      const d = e.data as { visual?: unknown; state?: unknown; height?: unknown } | null
      if (!d || d.visual !== at || !STATES.includes(d.state)) return
      const height = typeof d.height === 'number' && Number.isFinite(d.height) && d.height > 0 ? d.height : undefined
      setSt((s) => (s.state === d.state && s.height === height ? s : { state: d.state as VisualState, height }))
    }
    addEventListener('message', on)
    return () => removeEventListener('message', on)
  }, [at])
  // while it is being made the frame only says so: the board asks again every 2 seconds, for 5 minutes at most (then it
  // reads as failed: the words stand in)
  const [tries, setTries] = useState(0)
  useEffect(() => {
    if (st.state !== 'making') return
    const t = setTimeout(() => (tries >= 150 ? setSt({ state: 'failed' }) : setTries((n) => n + 1)), 2000)
    return () => clearTimeout(t)
  }, [st.state, tries])
  const said = useRef(onState)
  said.current = onState
  useEffect(() => {
    if (st.state) said.current?.(st.state)
  }, [st.state])
  if (!at || st.state === 'failed')
    return (
      <div className="xb-visual" data-state="words">
        <p className="xb-visual-words">{brief || name}</p>
      </div>
    )
  const ready = st.state === 'ready'
  return (
    <div className="xb-visual" data-state={ready ? 'ready' : 'making'}>
      {!ready && <SkeletonBox className="xb-visual-skel" />}
      <iframe
        ref={frame}
        className="xb-visual-frame"
        sandbox="allow-scripts"
        loading="lazy"
        referrerPolicy="no-referrer"
        aria-label={name}
        tabIndex={live ? 0 : -1}
        src={`/api/visuals/${encodeURIComponent(at)}?theme=${dark ? 'dark' : 'light'}&d=${DOC}${tries ? `&n=${tries}` : ''}`}
        style={ready && st.height ? { height: st.height } : undefined}
      />
    </div>
  )
}

/** The maker's cursor: while a visual is being made it rests on the visual's spot, moving gently in place, in its own tint.
 *  It never navigates (nothing opens, zooms or scrolls for it) and it leaves when the picture is ready. */
export function Maker({ x, y }: { x: number; y: number }) {
  return (
    <div className="xb-maker" style={{ transform: `translate(${x}px, ${y}px)` }} aria-hidden>
      <svg viewBox="0 0 20 22" className="xb-cursor">
        <path d="M2 1.5 L2 17.5 L6.4 13.6 L9.4 20.2 L12.4 18.9 L9.5 12.4 L15.6 12.2 Z" />
      </svg>
    </div>
  )
}
