// The blueprint board: every screen in small, the live pages kept as HTML, a screen opened large.
import { ChevronRight, Pin, Search, X, ZoomIn, ZoomOut } from 'lucide-react'
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import type { Mark, Part, Shot, VisualSet } from '../../server/visuals.ts'
import { api, designNow, useIsDark } from '../lib.ts'
import { useApi } from '../query.ts'
import { bare, byApp, focusOn, layout, type Screen } from '../board.ts'
import { Btn, Button } from '../design/Button.tsx'
import { SearchField } from '../design/SearchField.tsx'
import { SkeletonBox } from '../design/Skeleton.tsx'
import { shotUrl, KindChip } from './common.tsx'

/** Where a mark sits on its image, as the style of a box over it. */
export const boxOf = (m: Mark): CSSProperties => ({
  left: `${m.x}%`,
  top: `${m.y}%`,
  width: `${m.w}%`,
  height: `${m.h}%`,
})

/** A lit place on a screen: in percent of the screen's width and height, and its corners' radius in the page's own px. */
type Lit = { x: number; y: number; w: number; h: number; r: number }
/**
 * Where a mark really is on the page drawn: the element whose box matches the mark best (the agent measured it on a
 * screenshot, a few pixels off), with its own rounded corners; the mark itself when the page has none that fits.
 * `W` and `H` are the page's own size the marks are in percent of.
 */
export function snap(d: Document | null | undefined, marks: Mark[], W: number, H: number): Lit[] {
  marks = marks.filter((m) => m.y < 99 && m.x < 99 && m.y + m.h > 1) // what is drawn: not a part below the screen's fold
  const plain = marks.map((m) => ({ x: m.x, y: m.y, w: m.w, h: m.h, r: 4 }))
  if (!d?.body) return plain
  try {
    const root = d.documentElement.getBoundingClientRect()
    if (!root.width) return plain
    const k = W / root.width // the page's px per drawn px
    const els = [...d.body.querySelectorAll<HTMLElement>('*')].filter((e) => !e.classList.contains('bp-t'))
    const boxes = els.map((e) => {
      const r = e.getBoundingClientRect()
      return {
        e,
        x: (((r.left - root.left) * k) / W) * 100,
        y: (((r.top - root.top) * k) / H) * 100,
        w: ((r.width * k) / W) * 100,
        h: ((r.height * k) / H) * 100,
      }
    })
    const iou = (m: Mark, b: (typeof boxes)[number]) => {
      const ix = Math.max(0, Math.min(m.x + m.w, b.x + b.w) - Math.max(m.x, b.x)),
        iy = Math.max(0, Math.min(m.y + m.h, b.y + b.h) - Math.max(m.y, b.y))
      const inter = ix * iy
      return inter / (m.w * m.h + b.w * b.h - inter)
    }
    const found = marks.map((m) => {
      let best: (typeof boxes)[number] | undefined,
        score = 0.55
      for (const b of boxes)
        if (b.w >= 0.3 && b.h >= 0.3) {
          const s = iou(m, b)
          if (s > score) {
            score = s
            best = b
          }
        }
      return best
    })
    // a mark measured loosely (a small part, a few pixels off) is still the same component as the ones that matched:
    // the element of the same make (its classes) nearest it, when one is there
    const makes = new Set(
      found.flatMap((b) => (b && b.e.className && typeof b.e.className === 'string' ? [b.e.className] : [])),
    )
    return marks
      .map((m, i) => {
        let best = found[i]
        if (!best && makes.size) {
          const cx = m.x + m.w / 2,
            cy = m.y + m.h / 2
          let far = Math.max(m.w, m.h, 2)
          for (const b of boxes) {
            if (typeof b.e.className !== 'string' || !makes.has(b.e.className)) continue
            const dist = Math.hypot(b.x + b.w / 2 - cx, b.y + b.h / 2 - cy)
            if (dist < far) {
              far = dist
              best = b
            }
          }
        }
        if (!best) return plain[i]
        if (best.y >= 99) return undefined
        // what it draws past its own box (a label taller than its pill) is lit too, and a hair around it, so nothing is cut
        let [x0, y0, x1, y1] = [best.x, best.y, best.x + best.w, best.y + best.h]
        const css = d.defaultView!.getComputedStyle.bind(d.defaultView)
        let r = parseFloat(css(best.e).borderTopLeftRadius) || 0
        const area = best.w * best.h
        for (const c of best.e.querySelectorAll('*')) {
          const rc = c.getBoundingClientRect()
          if (!rc.width || !rc.height) continue
          // a wrapper's shape is the shape it holds: a pill inside a plain box lights as a pill
          if (!r && ((rc.width * k) / W) * 100 * (((rc.height * k) / H) * 100) > area * 0.6)
            r = parseFloat(css(c).borderTopLeftRadius) || 0
          const rr = rc
          const cx = (((rr.left - root.left) * k) / W) * 100,
            cy = (((rr.top - root.top) * k) / H) * 100
          x0 = Math.min(x0, cx)
          y0 = Math.min(y0, cy)
          x1 = Math.max(x1, cx + ((rr.width * k) / W) * 100)
          y1 = Math.max(y1, cy + ((rr.height * k) / H) * 100)
        }
        const px = (2 / W) * 100,
          py = (2 / H) * 100
        return { x: x0 - px, y: y0 - py, w: x1 - x0 + 2 * px, h: y1 - y0 + 2 * py, r: r && r + 2 }
      })
      .filter((b): b is Lit => !!b)
  } catch {
    return plain
  }
}

/**
 * A count that goes up whenever a page's layout may have moved (its fonts came, it rendered more, it was resized or
 * zoomed): what the lit boxes are measured again on, so they stay on what is drawn.
 */
export function useLayoutTick(frame: { current: HTMLIFrameElement | null }, ready: boolean): number {
  const [n, setN] = useState(0)
  useEffect(() => {
    const d = ready ? frame.current?.contentDocument : undefined
    if (!d?.body) return
    let t: number | undefined
    const bump = () => {
      clearTimeout(t)
      t = window.setTimeout(() => setN((x) => x + 1), 120)
    }
    const v = (d.defaultView ?? window) as typeof window // the page's own observers: its elements are its window's
    const ro = new v.ResizeObserver(bump),
      mo = new v.MutationObserver(bump)
    try {
      ro.observe(d.documentElement)
      ro.observe(d.body)
      mo.observe(d.body, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['class', 'style'],
      })
      void d.fonts?.ready.then(bump)
    } catch {
      /* not readable */
    }
    return () => {
      clearTimeout(t)
      ro.disconnect()
      mo.disconnect()
    }
  }, [ready])
  return n
}

/**
 * The component lit on a screen: everything else falls back under a veil of the board's own surface, and the component
 * stays as drawn, at full strength, lifted by a shadow under its own shape (no line around it). `scale`: drawn px per page px.
 */
export function Spotlight({ lit, W, H, scale, on }: { lit: Lit[]; W: number; H: number; scale: number; on: boolean }) {
  const mask = `s${useId().replace(/\W/g, '')}`
  const g = Math.min(1, Math.max(0.3, scale * 2.2)) // the glow's size: small on a miniature, full on a large screen
  return (
    <div
      aria-hidden
      className={`pointer-events-none absolute inset-0 transition-opacity duration-500 ease-out ${on ? 'opacity-100' : 'opacity-0'}`}
    >
      {lit.length > 0 && (
        <>
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 size-full">
            {/* the veil's edge at the component is feathered (about a drawn pixel and a half): it reads as light falling off, not as a cut-out */}
            <filter id={`${mask}f`} x="-10%" y="-10%" width="120%" height="120%">
              <feGaussianBlur stdDeviation={1.5 / Math.max(scale, 0.05)} />
            </filter>
            <mask id={mask}>
              <rect width={W} height={H} fill="white" />
              <g filter={`url(#${mask}f)`}>
                {lit.map((b, i) => (
                  <rect
                    key={i}
                    x={(b.x / 100) * W}
                    y={(b.y / 100) * H}
                    width={(b.w / 100) * W}
                    height={(b.h / 100) * H}
                    rx={b.r}
                    fill="black"
                  />
                ))}
              </g>
            </mask>
            <rect
              width={W}
              height={H}
              mask={`url(#${mask})`}
              style={{ fill: 'color-mix(in oklch, var(--surface-1) 72%, transparent)' }}
            />
          </svg>
          {lit.map((b, i) => (
            <span
              key={i}
              className="absolute"
              style={{
                left: `${b.x}%`,
                top: `${b.y}%`,
                width: `${b.w}%`,
                height: `${b.h}%`,
                borderRadius: b.r * scale,
                // lifted off the page: a close shadow and a wide one under it, no line around it
                boxShadow: `0 ${2 * g}px ${6 * g}px rgb(0 0 0 / 0.22), 0 ${12 * g}px ${32 * g}px ${-2 * g}px rgb(0 0 0 / 0.38)`,
              }}
            />
          ))}
        </>
      )}
    </div>
  )
}

/**
 * A screen on the board, small: the page itself when the baseline has its Storybook (`live`: the story's own page,
 * rendered at its real size and scaled down), else its screenshot. A click opens it large.
 *
 * Built to be many: no element per component (the pointer's place is worked out against the marks), drawn again only
 * when its own state changes (`mode`: idle, dimmed, or the component lit on it), skipped by the browser while off
 * screen. A live page is only there while its screen is near the board's view. The light comes and goes softly: the
 * last lit component stays drawn while it fades out.
 */
/** Below this scale a page's text is a grey haze: the miniature draws it as a blueprint instead. */
export const BLUEPRINT_BELOW = 0.42
export const BLUEPRINT_CSS = `
html.bp, html.bp body { background: transparent !important; scrollbar-width: none !important; }
html.bp ::-webkit-scrollbar { display: none !important; }
html.bp *, html.bp *::before, html.bp *::after { border-color: transparent !important; outline-color: transparent; box-shadow: none !important; text-shadow: none !important; transition: none !important; animation: none !important; }
html.bp [data-bp-s] { background: color-mix(in srgb, var(--bp-ink) 5%, transparent) !important; }
html.bp [data-bp-f] { background: color-mix(in srgb, var(--bp-fill) 28%, transparent) !important; }
html.bp .bp-t { color: transparent !important; -webkit-text-fill-color: transparent !important;
  --bp-bar: color-mix(in srgb, var(--bp-c, var(--bp-ink)) 42%, transparent);
  background: linear-gradient(var(--bp-bar), var(--bp-bar)) 0 55% / 100% 58% no-repeat !important; box-decoration-break: clone; -webkit-box-decoration-break: clone; }
html.bp .bp-t.bp-h { --bp-bar: color-mix(in srgb, var(--bp-c, var(--bp-ink)) 85%, transparent); }
html.bp [data-bp-b] { outline: var(--bp-px) solid var(--bp-bc, color-mix(in srgb, var(--bp-ink) 24%, transparent)) !important; outline-offset: calc(-1 * var(--bp-px)); }
html.bp input, html.bp textarea, html.bp select { color: transparent !important; }
html.bp ::placeholder { color: transparent !important; }
html.bp svg { color: color-mix(in srgb, var(--bp-ink) 55%, transparent) !important; }
html.bp img, html.bp video, html.bp canvas { filter: grayscale(1); opacity: .45; }`

/** A colour as sRGB through a 1px canvas (so oklch, named and rgb colours read alike): its alpha, and whether it is a hue rather than a grey. */
export const tone = (() => {
  const seen = new Map<string, { a: number; hue: boolean }>()
  let ctx: CanvasRenderingContext2D | null = null
  return (c: string) => {
    let t = seen.get(c)
    if (t) return t
    ctx ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', {
      willReadFrequently: true,
    })
    t = { a: 0, hue: false }
    if (ctx) {
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = '#000'
      ctx.fillStyle = c
      ctx.fillRect(0, 0, 1, 1)
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data
      t = { a: a / 255, hue: Math.max(r, g, b) - Math.min(r, g, b) > 48 }
    }
    seen.set(c, t)
    return t
  }
})()

/**
 * A kept page drawn for the board, seen from afar, in no theme of its own: its grounds clear (a neutral surface a
 * faint wash in the board's ink, a coloured one a light tint of its hue), each run of text a bar in the board's ink (a
 * title or a bold word darker; coloured text keeps its hue), every edge a line one screen pixel wide, fields empty.
 * The layout and its places stay as drawn. Marking the page is done once; `on`, the scale `k` and `ink` switch it.
 */
export function blueprint(d: Document, k: number, on: boolean, ink: string, dark = false) {
  const root = d.documentElement
  if (!root.dataset.bp) {
    root.dataset.bp = '1'
    const st = d.createElement('style')
    st.textContent = BLUEPRINT_CSS
    d.head?.append(st)
    const view = d.defaultView!
    const walk = d.createTreeWalker(d.body ?? root, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) =>
        !n.textContent?.trim() || n.parentElement?.closest('script, style, noscript, textarea, option, svg, title')
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT,
    })
    const texts: Text[] = []
    for (let n = walk.nextNode(); n; n = walk.nextNode()) texts.push(n as Text)
    for (const t of texts) {
      const cs = view.getComputedStyle(t.parentElement!)
      const span = d.createElement('span')
      span.className =
        Number(cs.fontWeight) >= 600 || parseFloat(cs.fontSize) >= 20 || /^H[1-3]$/.test(t.parentElement!.tagName)
          ? 'bp-t bp-h'
          : 'bp-t'
      if (tone(cs.color).hue) span.style.setProperty('--bp-c', cs.color)
      t.replaceWith(span)
      span.append(t)
    }
    for (const el of (d.body ?? root).querySelectorAll<HTMLElement>('*')) {
      if (el.classList.contains('bp-t')) continue
      const cs = view.getComputedStyle(el)
      const bg = tone(cs.backgroundColor)
      if (bg.a > 0.05) {
        if (bg.hue) {
          el.dataset.bpF = ''
          el.style.setProperty('--bp-fill', cs.backgroundColor)
        } else el.dataset.bpS = ''
      }
      const side = (['Top', 'Right', 'Bottom', 'Left'] as const).find(
        (s) => parseFloat(cs[`border${s}Width`]) > 0 && cs[`border${s}Style`] !== 'none',
      )
      if (!side) continue
      const c = cs[`border${side}Color`],
        line = tone(c)
      if (line.a < 0.05) continue
      el.dataset.bpB = ''
      if (line.hue) el.style.setProperty('--bp-bc', c)
    }
  }
  root.classList.toggle('bp', on)
  // the frame's canvas in the board's own scheme: one that differs is painted opaque (white behind a light page on a dark board)
  if (on) root.style.setProperty('color-scheme', dark ? 'dark' : 'light', 'important')
  else root.style.removeProperty('color-scheme')
  root.style.setProperty('--bp-px', `${(1 / k).toFixed(2)}px`)
  root.style.setProperty('--bp-ink', ink)
}

/**
 * A rendered page as plain HTML: its markup and every style it has (the files it links, and the rules a CSS-in-JS
 * library put in by script), what is typed in its fields, without a script, and its addresses read from its own
 * folder (`base`). What the board shows: the page itself, drawn by the browser, with nothing running in it.
 */
export function pageHtml(doc: Document, base: string): string {
  const copy = doc.documentElement.cloneNode(true) as HTMLElement
  const live = [...doc.querySelectorAll('style')],
    copies = [...copy.querySelectorAll('style')]
  live.forEach((st, i) => {
    try {
      if (!st.textContent?.trim() && st.sheet && copies[i])
        copies[i].textContent = [...st.sheet.cssRules].map((r) => r.cssText).join('\n')
    } catch {
      /* another origin's sheet */
    }
  })
  const head = copy.querySelector('head') ?? copy
  for (const sheet of doc.adoptedStyleSheets ?? []) {
    try {
      const st = doc.createElement('style')
      st.textContent = [...sheet.cssRules].map((r) => r.cssText).join('\n')
      head.append(st)
    } catch {
      /* unreadable */
    }
  }
  const fields = [...doc.querySelectorAll('input, textarea, select')],
    kept = [...copy.querySelectorAll('input, textarea, select')]
  fields.forEach((f, i) => {
    const k = kept[i]
    if (!k) return
    if (f instanceof HTMLInputElement) {
      if (f.type === 'checkbox' || f.type === 'radio') {
        if (f.checked) k.setAttribute('checked', '')
      } else k.setAttribute('value', f.value)
    } else if (f instanceof HTMLTextAreaElement) k.textContent = f.value
    else if (f instanceof HTMLSelectElement)
      k.querySelectorAll('option').forEach((o, j) => {
        if (j === f.selectedIndex) o.setAttribute('selected', '')
      })
  })
  copy
    .querySelectorAll('script, noscript, iframe, link[rel="modulepreload"], link[as="script"]')
    .forEach((x) => x.remove())
  copy.style.removeProperty('zoom')
  head.insertAdjacentHTML('afterbegin', `<base href="${base}">`)
  return `<!doctype html>${copy.outerHTML}`
}

/**
 * The live pages the board runs to keep its screens: one per Storybook, off screen, side by side. Each loads its
 * Storybook once and goes from story to story over Storybook's own channel (no reload: a screen in about half a
 * second), waits until the story has rendered and holds still, and keeps its HTML, for every visit and every machine
 * after. A story that reloads the page or takes it elsewhere (a redirect to sign in) gets a page of its own once, then is
 * let go.
 */
export function Renderer({
  base,
  slug,
  sha,
  jobs,
  onDone,
}: {
  base: string
  slug: string
  sha: string
  jobs: Shot[]
  onDone: (key: string, ok: boolean) => void
}) {
  const books = [...new Set(jobs.map((j) => j.book!))]
  return (
    <>
      {books.map((b) => (
        <BookRenderer
          key={b}
          base={base}
          slug={slug}
          sha={sha}
          book={b}
          jobs={jobs.filter((j) => j.book === b)}
          onDone={onDone}
        />
      ))}
    </>
  )
}

type Channel = {
  on: (e: string, f: () => void) => void
  off: (e: string, f: () => void) => void
  emit: (e: string, a: unknown) => void
}
export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

export function BookRenderer({
  base,
  slug,
  sha,
  book,
  jobs,
  onDone,
}: {
  base: string
  slug: string
  sha: string
  book: string
  jobs: Shot[]
  onDone: (key: string, ok: boolean) => void
}) {
  const frame = useRef<HTMLIFrameElement>(null),
    pending = useRef(jobs),
    done = useRef(onDone)
  pending.current = jobs
  done.current = onDone
  const tried = useRef(new Set<string>()),
    loads = useRef(0),
    now = useRef<string | undefined>(undefined),
    again = useRef(new Set<string>()),
    storm = useRef(0) // storm: reloads in a row with nothing kept
  const [start, setStart] = useState(() => ({ story: jobs[0]?.story, n: 0 })) // the story the page is loaded at, and which load
  const next = () => pending.current.find((j) => !tried.current.has(j.story!))
  useEffect(() => {
    if (!start.story) return
    let stop = false
    loads.current = 0
    const doc = () => frame.current?.contentDocument
    const ready = async () => {
      // the page's Storybook is up and showing its first story (or its error)
      for (let t = 0; t < 150 && !stop; t++) {
        const d = doc(),
          w = frame.current?.contentWindow as (Window & { __STORYBOOK_ADDONS_CHANNEL__?: Channel }) | null
        if (d?.body?.classList.contains('sb-show-errordisplay'))
          return { ch: w?.__STORYBOOK_ADDONS_CHANNEL__, ok: false }
        if (
          w?.__STORYBOOK_ADDONS_CHANNEL__ &&
          d?.body?.classList.contains('sb-show-main') &&
          d.querySelector('#storybook-root')?.firstElementChild
        )
          return { ch: w.__STORYBOOK_ADDONS_CHANNEL__, ok: true }
        await wait(100)
      }
      return undefined
    }
    const still = async () => {
      // the story's markup holds still for a moment (data arriving, effects settling)
      let last = '',
        same = 0
      for (let t = 0; t < 40 && !stop; t++) {
        const r = doc()?.querySelector('#storybook-root'),
          sig = r ? `${r.innerHTML.length}:${r.querySelectorAll('*').length}` : ''
        same = sig && sig === last ? same + 1 : 0
        last = sig
        if (same >= 2) break
        await wait(120)
      }
      await doc()?.fonts?.ready
    }
    const keep = async (job: Shot) => {
      const d = doc()
      if (!d || stop) return false
      storm.current = 0
      return api(`/visuals/snaps/${slug}/${sha}`, {
        book,
        story: job.story,
        html: pageHtml(d, `${base}/${book}/`),
      }).then(
        () => true,
        () => false,
      )
    }
    const show = (ch: Channel, story: string) =>
      new Promise<boolean>((res) => {
        // Storybook's own switch, and its word that it drew it
        const evs: Record<string, () => void> = {}
        const end = (ok: boolean) => () => {
          for (const k in evs) ch.off(k, evs[k])
          clearTimeout(t)
          res(ok)
        }
        // a play function that fails still leaves the story drawn
        for (const [k, ok] of [
          ['storyRendered', true],
          ['playFunctionThrewException', true],
          ['storyErrored', false],
          ['storyThrewException', false],
          ['storyMissing', false],
        ] as const) {
          evs[k] = end(ok)
          ch.on(k, evs[k])
        }
        const t = setTimeout(end(false), 12_000)
        ch.emit('setCurrentStory', { storyId: story, viewMode: 'story' })
      })
    void (async () => {
      const up = await ready()
      if (stop) return
      const first = pending.current.find((j) => j.story === start.story) // the one it was loaded at (a retry, too)
      if (first) {
        tried.current.add(first.story!)
        now.current = first.story
        if (up?.ok) await still()
        if (stop) return
        done.current(`${book}/${first.story}`, !!up?.ok && (await keep(first)))
      }
      if (!up?.ch) {
        const n = next()
        if (n && !stop) setStart({ story: n.story, n: start.n + 1 })
        return
      }
      for (let job = next(); job && !stop; job = next()) {
        tried.current.add(job.story!)
        now.current = job.story
        const ok = await show(up.ch, job.story!)
        if (stop) return
        if (ok) await still()
        if (stop) return
        done.current(`${book}/${job.story}`, ok && (await keep(job)))
      }
    })()
    return () => {
      stop = true
    }
  }, [start])
  // more to do after the page went quiet (the list arrived later): start again where it stands
  useEffect(() => {
    const n = next()
    if (n && !start.story) setStart({ story: n.story, n: start.n + 1 })
  }, [jobs])
  if (!start.story) return null
  return (
    <iframe
      key={start.n}
      ref={frame}
      aria-hidden
      tabIndex={-1}
      title=""
      src={`${base}/${book}/iframe.html?id=${encodeURIComponent(start.story)}&viewMode=story`}
      onLoad={() => {
        // loaded a second time: the story took the page elsewhere; it is let go, the page starts again at the next
        if (++loads.current < 2) return
        // loaded again: the story reloaded the page or took it elsewhere. It gets one page of its own; a
        // second time it is let go, and the page starts again at the next
        const cur = now.current
        now.current = undefined
        // a page that keeps reloading (a Storybook that can't settle) is let go for this visit, not run forever
        if (++storm.current > 4) {
          for (const j of pending.current)
            if (!tried.current.has(j.story!)) {
              tried.current.add(j.story!)
              done.current(`${book}/${j.story}`, false)
            }
          if (cur) done.current(`${book}/${cur}`, false)
          return setStart({ story: undefined, n: start.n + 1 })
        }
        if (cur && !again.current.has(cur)) {
          again.current.add(cur)
          return setStart({ story: cur, n: start.n + 1 })
        }
        if (cur) done.current(`${book}/${cur}`, false)
        const n = next()
        setStart({ story: n?.story, n: start.n + 1 })
      }}
      style={{
        position: 'fixed',
        left: -20000,
        top: 0,
        width: 1280,
        height: 800,
        border: 0,
        opacity: 0,
        pointerEvents: 'none',
      }}
    />
  )
}

/** A page while it loads: the shape of a screen (its rail, its title, a few blocks), softly pulsing, never a picture of it. */
const at = (left: number, top: number, width: number, height: number) => ({
  left: `${left}%`,
  top: `${top}%`,
  width: `${width}%`,
  height: `${height}%`,
})
const Bar = ({ box, delay }: { box: number[]; delay?: number }) => (
  <span className="absolute" style={at(box[0], box[1], box[2], box[3])}>
    <SkeletonBox className="size-full" delay={delay} />
  </span>
)
export const PageSkeleton = () => (
  <span aria-hidden className="absolute inset-0 bg-surface-1">
    <Bar box={[0, 0, 16, 100]} />
    <Bar box={[22, 9, 28, 5]} />
    <Bar box={[22, 22, 34, 26]} delay={90} />
    <Bar box={[60, 22, 34, 26]} delay={180} />
    <Bar box={[22, 56, 52, 4]} delay={270} />
    <Bar box={[22, 64, 40, 4]} delay={360} />
  </span>
)

export const Mini = memo(function Mini({
  src,
  live,
  waiting,
  shot,
  mode,
  cell,
  onOpen,
}: {
  src: string
  live?: string
  waiting?: boolean
  shot: Shot
  mode: string
  cell: number
  onOpen: (sh: Shot, from: DOMRect) => void
}) {
  const marks = shot.marks ?? []
  const litPart = mode !== 'idle' && mode !== 'dim' ? mode : undefined
  const last = useRef<string | undefined>(undefined)
  if (litPart) last.current = litPart
  const shown = last.current ? marks.filter((m) => m.part === last.current) : []
  const frame = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false),
    [ready, setReady] = useState(false)
  useEffect(() => {
    if (!live || !frame.current) return
    const io = new IntersectionObserver(
      ([e]) => {
        setNear(e.isIntersecting)
        if (!e.isIntersecting) setReady(false)
      },
      { rootMargin: '240px' },
    )
    io.observe(frame.current)
    return () => io.disconnect()
  }, [live])
  const W = shot.width ?? 1280,
    H = shot.height ?? Math.round(W * 0.625)
  // the page itself, drawn at this size: its layout as at full width, the browser zooming it down (never a picture shrunk)
  const page = useRef<HTMLIFrameElement>(null),
    k = cell / W
  const dark = useIsDark()
  useEffect(() => {
    try {
      const d = page.current?.contentDocument
      if (!d) return
      d.documentElement.style.zoom = String(k)
      // from afar: the layout in the board's own ink, not a haze of text in the page's theme
      if (ready && frame.current) blueprint(d, k, k < BLUEPRINT_BELOW, getComputedStyle(frame.current).color, dark)
    } catch {
      /* another origin: as drawn */
    }
  }, [k, ready, dark])
  // the lit component, on the page's own element when the page is there
  const moved = useLayoutTick(page, ready && shown.length > 0)
  const lit = useMemo(
    () => (shown.length ? snap(ready ? page.current?.contentDocument : undefined, shown, W, H) : []),
    [shown.map((m) => `${m.x},${m.y}`).join(), ready, W, H, moved],
  ) // eslint-disable-line react-hooks/exhaustive-deps
  // no content-visibility here: a state that has just come to the front was, for one frame, as tall as its intrinsic
  // size said and not as its screen is, and everything under it jumped and came back (the page inside is lazy as it is)
  return (
    <div
      className={`animate-[fade-in_220ms_var(--ease-out)_both] transition-opacity duration-500 ease-out ${mode === 'dim' ? 'opacity-30' : ''}`}
    >
      <div
        ref={frame}
        style={live !== undefined || waiting ? { aspectRatio: `${W} / ${H}` } : undefined}
        className={`relative overflow-hidden rounded-ctl bg-surface-1 text-fg-2 shadow-e1 ring-1 ring-line transition-shadow duration-200 group-hover/cell:ring-line-strong`}
      >
        {/* a screen on the board is a button (the pointer's place and a key press both open it); the page under it takes no pointer */}
        <Btn
          variant="bare"
          label={`Open ${shot.name}${shot.note ? `: ${shot.note}` : ''}`}
          onClick={(e) =>
            onOpen(shot, frame.current?.getBoundingClientRect() ?? e.currentTarget.getBoundingClientRect())
          }
          className="absolute inset-0 z-10 cursor-zoom-in rounded-ctl outline-none focus-visible:ring-2 focus-visible:ring-accent"
        />
        {live !== undefined || waiting ? (
          !ready && <PageSkeleton />
        ) : (
          <img
            src={src}
            alt={shot.name}
            loading="lazy"
            decoding="async"
            draggable={false}
            className="block w-full select-none"
          />
        )}
        {live && near && (
          <iframe
            ref={page}
            src={live}
            title={shot.name}
            tabIndex={-1}
            aria-hidden
            loading="lazy"
            sandbox="allow-same-origin"
            onLoad={() => setReady(true)}
            style={{ width: '100%', height: '100%' }}
            className={`pointer-events-none absolute inset-0 border-0 bg-surface-1 transition-opacity duration-500 ${ready ? 'opacity-100' : 'opacity-0'}`}
          />
        )}
        <Spotlight lit={lit} W={W} H={H} scale={k} on={!!litPart} />
      </div>
    </div>
  )
})

/**
 * A screen of a domain on the board: the state it shows now, its name, and its other states behind it. With the pointer
 * on it, Tab goes to the next state and Shift+Tab back (the board listens: see Blueprint); the dots pick one too.
 */
function ScreenCell({
  col,
  at,
  onAt,
  onOver,
  children,
}: {
  col: Screen
  at: number
  onAt: (i: number) => void
  onOver: (on: boolean) => void
  children: ReactNode
}) {
  const many = col.variants.length > 1,
    sh = col.variants[at]
  // its states differ in height, and a lit component brings another state to the front: the cell keeps the room of its
  // tallest one (and of its two lines), so the rows under it never move
  const tall = Math.max(
    ...col.variants.map((v) => (v.height ?? Math.round((v.width ?? 1280) * 0.625)) / (v.width ?? 1280)),
  )
  return (
    <div className="group/cell grid min-w-0" onMouseEnter={() => onOver(true)} onMouseLeave={() => onOver(false)}>
      <div aria-hidden className="invisible col-start-1 row-start-1">
        <div style={{ aspectRatio: `1 / ${tall}` }} />
        <div className="h-13" />
      </div>
      <div className="col-start-1 row-start-1 flex min-w-0 flex-col">
        <div className="relative">
          {/* its other states, as the edges of cards under this one */}
          {many && (
            <>
              <span
                aria-hidden
                className="absolute inset-x-3 -bottom-2 h-3 rounded-b-ctl bg-surface-1 opacity-60 ring-1 ring-line"
              />
              <span
                aria-hidden
                className="absolute inset-x-1.5 -bottom-1 h-3 rounded-b-ctl bg-surface-1 ring-1 ring-line"
              />
            </>
          )}
          <div className="relative">{children}</div>
        </div>
        {/* its name and dots sit at the foot of the room the cell keeps: a shorter state leaves them where they are */}
        <div className="mt-auto flex items-baseline gap-2 pt-3.5">
          <p className="min-w-0 flex-1 truncate text-small font-medium text-fg-1">{col.name}</p>
          {many && (
            <kbd className="shrink-0 rounded-chip px-1 font-sans text-micro text-fg-4 opacity-0 ring-1 ring-line transition-opacity duration-200 group-hover/cell:opacity-100">
              tab
            </kbd>
          )}
        </div>
        <div className="mt-0.5 flex h-4 items-center gap-2">
          <p className="min-w-0 flex-1 truncate text-micro text-fg-3">
            {many || sh.variant !== col.name ? sh.variant : sh.note}
          </p>
          {many && (
            <span className="flex shrink-0 items-center gap-0.5" role="group" aria-label={`States of ${col.name}`}>
              {col.variants.map((v, i) => (
                <Btn
                  variant="bare"
                  key={i}
                  label={v.variant ?? v.name}
                  aria-pressed={i === at}
                  onClick={() => onAt(i)}
                  className="grid size-3 place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <span
                    className={`block rounded-full transition-all duration-200 ${i === at ? 'h-1.5 w-3 bg-accent' : 'size-1.5 bg-fg-4/50 hover:bg-fg-3'}`}
                  />
                </Btn>
              ))}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

/**
 * One screen, large: it grows out of the place it sat on the board, and every component on it is a way in. Resting on
 * one names it; a click (or picking one in the list) glides the view to it. A component that isn't on this screen
 * takes the view to the first screen that has it.
 */
export function Focus({
  pr,
  sha,
  shot,
  origin,
  live,
  target,
  lit: litPart,
  onPart,
  onClose,
  onStep,
}: {
  pr: string
  sha: string
  shot: Shot
  origin?: DOMRect
  live?: string
  target?: string
  lit?: string
  onPart: (part: string) => void
  onClose: () => void
  onStep?: (d: number) => void
}) {
  const box = useRef<HTMLDivElement>(null),
    stage = useRef<HTMLDivElement>(null)
  const [hoverMark, setHoverMark] = useState<Mark>()
  const marks = shot.marks ?? []
  const W = shot.width ?? 1280,
    H = shot.height ?? Math.round(W * 0.625)
  const aim = target ? marks.filter((m) => m.part === target).sort((a, b) => b.w * b.h - a.w * a.h)[0] : undefined
  const t = aim ? focusOn(aim) : { s: 1, tx: 0, ty: 0 }
  // where it grew from: the screen's place on the board, as the start of the opening motion
  const [from, setFrom] = useState<string>()
  useLayoutEffect(() => {
    const b = stage.current?.getBoundingClientRect()
    if (!origin || !b) return
    setFrom(`translate(${origin.left - b.left}px, ${origin.top - b.top}px) scale(${origin.width / b.width})`)
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setFrom(undefined)))
    return () => cancelAnimationFrame(id)
  }, [])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowRight') onStep?.(1)
      if (e.key === 'ArrowLeft') onStep?.(-1)
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [onClose, onStep])
  const [ready, setReady] = useState(false)
  // sharp at any zoom: the live page draws itself at the size it is shown (`R` times its own, its layout unchanged),
  // instead of a small picture of it being magnified. While the view glides it moves as drawn; once it lands, it is
  // drawn again for where it landed
  const [fw, setFw] = useState(0),
    [settled, setSettled] = useState(1)
  // the screen as large as the space it has, whichever way it is short (a tablet's view is short and narrow both)
  const area = useRef<HTMLDivElement>(null),
    [fit, setFit] = useState<number>()
  useLayoutEffect(() => {
    const el = area.current
    if (!el) return
    const measure = () => {
      const cs = getComputedStyle(el),
        w = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight),
        h = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)
      setFit(Math.max(120, Math.floor(Math.min(w, (h * W) / H))))
    }
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    measure()
    return () => ro.disconnect()
  }, [W, H])
  useLayoutEffect(() => {
    const el = stage.current
    if (!el) return
    const ro = new ResizeObserver(() => setFw(el.clientWidth))
    ro.observe(el)
    setFw(el.clientWidth)
    return () => ro.disconnect()
  }, [])
  const R = fw ? Math.round((fw / W) * settled * 1000) / 1000 : 1 // the page's zoom: its layout at full width, drawn at the size it is shown
  const page = useRef<HTMLIFrameElement>(null)
  useEffect(() => {
    try {
      const d = page.current?.contentDocument
      if (d) d.documentElement.style.zoom = String(R)
    } catch {
      /* not the same origin: as drawn */
    }
  }, [R, ready])
  // the component lit: the one rested on here, else the one pointed at in the list (or pinned, or glided to)
  const showPart = litPart ?? target // resting on a component names it (the label), and lights nothing: only the list and a click do
  const lastPart = useRef<string | undefined>(undefined)
  if (showPart) lastPart.current = showPart
  const litMarks = useMemo(() => marks.filter((m) => m.part && m.part === lastPart.current), [marks, lastPart.current]) // eslint-disable-line react-hooks/exhaustive-deps
  const moved = useLayoutTick(page, ready)
  const lit = useMemo(
    () => snap(ready ? page.current?.contentDocument : undefined, litMarks, W, H),
    [litMarks, ready, W, H, R, moved],
  )
  const hoverTimer = useRef<number | undefined>(undefined)
  const over = (m?: Mark) => {
    clearTimeout(hoverTimer.current)
    hoverTimer.current = window.setTimeout(() => setHoverMark(m), m ? 350 : 150)
  }
  useEffect(() => () => clearTimeout(hoverTimer.current), [])
  // opened: the keys go here (Esc, the arrows), and back to where they were when it closes
  useEffect(() => {
    const was = document.activeElement as HTMLElement | null
    box.current?.focus({ preventScroll: true })
    return () => was?.focus?.({ preventScroll: true })
  }, [])
  return (
    <div
      ref={box}
      role="dialog"
      aria-modal="true"
      aria-label="A screen, opened"
      tabIndex={-1}
      className="absolute inset-0 z-30 flex animate-[fade-in_240ms_var(--ease-out)_both] flex-col bg-surface-1/90 outline-none backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <header className="flex items-center gap-3 px-5 pb-2 pt-3.5">
        <span className="min-w-0 flex-1 truncate text-small">
          <b className="font-semibold text-fg-1">{shot.domain}</b>
          <span className="text-fg-3"> · {shot.variant}</span>
          {shot.note && <span className="text-fg-4"> · {shot.note}</span>}
        </span>
        {aim && (
          <Btn variant="ghost" size="sm" icon={ZoomOut} onClick={() => onPart('')}>
            Whole screen
          </Btn>
        )}
        {onStep && (
          <span className="flex gap-1">
            <Btn
              variant="ghost"
              size="sm"
              icon={ChevronRight}
              iconClass="rotate-180"
              label="The step before"
              onClick={() => onStep(-1)}
            />
            <Btn variant="ghost" size="sm" icon={ChevronRight} label="The next step" onClick={() => onStep(1)} />
          </span>
        )}
        <Btn variant="ghost" size="sm" icon={X} onClick={onClose}>
          Back to the map
        </Btn>
      </header>
      <div
        ref={area}
        className="flex min-h-0 flex-1 items-center justify-center px-3 pb-3 sm:px-5 sm:pb-5"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose()
        }}
      >
        <div
          ref={stage}
          style={{
            aspectRatio: `${W} / ${H}`,
            width: fit,
            transform: from,
            transformOrigin: '0 0',
            transition: from ? 'none' : 'transform 420ms var(--ease-out)',
          }}
          className="relative max-h-full max-w-full shrink-0 overflow-hidden rounded-chip bg-surface-1 shadow-e3 ring-1 ring-line-strong"
        >
          <div
            className="absolute inset-0 origin-top-left transition-transform duration-700 ease-out"
            style={{ transform: `translate(${t.tx}%, ${t.ty}%) scale(${t.s})` }}
            onTransitionEnd={(e) => {
              if (e.target === e.currentTarget) setSettled(t.s)
            }}
          >
            {live ? (
              !ready && <PageSkeleton />
            ) : (
              <img
                src={shotUrl(pr, sha, (shot.after ?? shot.before)!)}
                alt={shot.name}
                className="absolute inset-0 size-full object-cover object-top"
              />
            )}
            {live && (
              <span className="absolute inset-0 overflow-hidden">
                <iframe
                  ref={page}
                  src={live}
                  title={shot.name}
                  sandbox="allow-scripts allow-same-origin"
                  onLoad={() => setReady(true)}
                  style={{
                    width: fw * settled,
                    height: (fw * settled * H) / W,
                    transform: `scale(${1 / settled})`,
                    transformOrigin: '0 0',
                  }}
                  className={`pointer-events-none absolute left-0 top-0 border-0 transition-opacity duration-500 ${ready ? 'opacity-100' : 'opacity-0'}`}
                />
              </span>
            )}
            <Spotlight lit={lit} W={W} H={H} scale={fw ? (fw / W) * t.s : 1} on={!!showPart && lit.length > 0} />
            {marks.map(
              (m, i) =>
                m.part && (
                  <Btn
                    variant="bare"
                    key={i}
                    type="button"
                    style={boxOf(m)}
                    onMouseEnter={() => over(m)}
                    onMouseLeave={() => over(undefined)}
                    onClick={() => onPart(m.part!)}
                    aria-label={m.part}
                    className="absolute"
                  />
                ),
            )}
          </div>
          {hoverMark && (
            <span className="pointer-events-none absolute left-3 top-3 animate-[fade-in_200ms_var(--ease-out)_both] rounded-chip bg-surface-2/95 px-2 py-1 text-micro font-medium text-fg-1 shadow-e2 ring-1 ring-line">
              {bare(hoverMark.part ?? '')}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

/**
 * The blueprint of the app: every screen in small, grouped by application, a lane per domain and a column per step of
 * its storyline; every component on the left, by application. Point at a component in the list and the board falls back softly, leaving it lit wherever it shows, with a card on where it is
 * used. Passing over things does nothing. A click on a screen opens it large; a click on a component then glides to it.
 */
export function Blueprint({
  pr,
  set,
  screens,
  parts,
  numbers,
  onStates,
  fill,
}: {
  pr: string
  set: VisualSet
  screens: Shot[]
  parts: Part[]
  numbers: Map<string, number>
  onStates: () => void
  fill?: boolean
}) {
  const [hover, setHover] = useState<string>(),
    [pinned, setPinned] = useState<string>(),
    [find, setFind] = useState('')
  const [open, setOpen] = useState<{ shot: Shot; from?: DOMRect }>(),
    [aim, setAim] = useState<string>()
  const [folded, setFolded] = useState<Set<string>>(new Set())
  const [zoom, setZoom] = useState(() => {
    try {
      return Number(localStorage.getItem('design:board-zoom')) || 180
    } catch {
      return 180
    }
  })
  const canLive = pr.startsWith('repo:') && screens.some((x) => x.book && x.story)
  const liveOn = true // the pages themselves; a skeleton holds the place until one is there
  // the screens as kept HTML (rendered once, one live page at a time): '' while one isn't kept yet
  const slug = pr.replace(/[^\w.-]+/g, '-'),
    sbBase = `/api/visuals/sb/${slug}/${set.sha}`
  const failed = useRef(new Set<string>()) // screens the renderer couldn't keep: left as skeletons, not tried again here
  const kept = useApi<string[]>(canLive ? `/visuals/snaps/${slug}/${set.sha}` : undefined)
  const [done, setDone] = useState<Set<string>>(new Set())
  const [, setFailures] = useState(0) // a screen let go: the list to render is worked out again without it
  const keyOf = (sh: Shot) => `${sh.book}/${sh.story}`
  const isKept = (sh: Shot) => kept.data?.includes(keyOf(sh)) || done.has(keyOf(sh))
  const pageOf = (sh: Shot) =>
    !canLive || !sh.book || !sh.story
      ? undefined
      : isKept(sh)
        ? `${sbBase}/${sh.book}/__snap__/${sh.story}.html?v=${done.has(keyOf(sh)) ? 1 : 0}`
        : ''
  const toRender = kept.data
    ? screens.filter((sh) => sh.book && sh.story && !isKept(sh) && !failed.current.has(keyOf(sh)))
    : []
  const liveOf = (sh: Shot) =>
    canLive && liveOn && sh.book && sh.story
      ? `/api/visuals/sb/${pr.replace(/[^\w.-]+/g, '-')}/${set.sha}/${sh.book}/iframe.html?id=${encodeURIComponent(sh.story)}&viewMode=story`
      : undefined
  const zoomTo = (z: number) => {
    const v = Math.min(440, Math.max(120, z))
    setZoom(v)
    try {
      localStorage.setItem('design:board-zoom', String(v))
    } catch {
      /* private window */
    }
  }
  const hot = hover ?? pinned

  // intent: a component lights only once the pointer rests on it (`ms`), and lets go a moment after it leaves; passing
  // over many in a row lights none
  const want = useRef<string | undefined>(undefined),
    timer = useRef<number | undefined>(undefined)
  const onHover = useCallback((part: string | undefined, ms: number) => {
    if (part === want.current) return
    want.current = part
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setHover(part), part ? ms : 220)
  }, [])
  useEffect(() => () => clearTimeout(timer.current), [])

  const groups = useMemo(() => layout(screens, parts), [screens, parts])
  const usage = useMemo(() => {
    const by = new Map<string, Shot[]>()
    for (const sh of screens)
      for (const name of new Set((sh.marks ?? []).map((m) => m.part).filter((x): x is string => !!x)))
        by.set(name, [...(by.get(name) ?? []), sh])
    return by
  }, [screens])
  const names = useMemo(() => [...new Set([...parts.map((x) => x.name), ...usage.keys()])], [parts, usage])
  const lists = useMemo(
    () =>
      byApp(
        names.filter((n) => n.toLowerCase().includes(find.trim().toLowerCase())),
        parts,
        (n) => usage.get(n)?.length ?? 0,
      ),
    [names, find, parts, usage],
  )
  const has = useMemo(() => new Map(screens.map((sh) => [sh, new Set((sh.marks ?? []).map((m) => m.part))])), [screens])
  const modeOf = (sh: Shot) => (!hot ? 'idle' : has.get(sh)?.has(hot) ? hot : 'dim')
  const url = (sh: Shot) => shotUrl(pr, set.sha, (zoom <= 300 && sh.thumb) || (sh.after ?? sh.before)!)
  const cols = Math.max(1, ...groups.flatMap((g) => g.domains.map((d) => d.cols.length)))
  // which state each screen shows (the first until you move it), and the screen under the pointer: Tab and Shift+Tab
  // step through its states there (the left hand, while the right one points), a digit goes to that one
  const [at, setAt] = useState<Record<string, number>>({})
  const over = useRef<{ key: string; n: number } | undefined>(undefined)
  const openNow = useRef(false)
  openNow.current = !!open
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const o = over.current,
        el = e.target as HTMLElement | null
      if (
        !o ||
        o.n < 2 ||
        openNow.current ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))
      )
        return
      const d = e.key === 'Tab' ? (e.shiftKey ? -1 : 1) : undefined,
        digit = /^[1-9]$/.test(e.key) ? Number(e.key) - 1 : undefined
      if (d === undefined && (digit === undefined || digit >= o.n)) return
      e.preventDefault()
      setAt((a) => ({ ...a, [o.key]: digit ?? ((a[o.key] ?? 0) + d! + o.n) % o.n }))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const onOpen = useCallback((shot: Shot, from: DOMRect) => {
    setAim(undefined)
    setOpen({ shot, from })
  }, [])

  // the card on where the lit component is used: it eases in and out, holding the last one while it leaves
  const card = useRef<string | undefined>(undefined)
  if (hot) card.current = hot
  const shownCard = card.current
  const part = shownCard ? parts.find((x) => x.name === shownCard) : undefined,
    used = shownCard ? (usage.get(shownCard) ?? []) : []
  const story = shownCard ? set.shots.find((x) => x.lens === 'changed' && x.part === shownCard && x.after) : undefined
  const domainsOf = (xs: Shot[]) => [...new Set(xs.map((x) => x.domain))]
  const mostDomains = Math.min(6, Math.max(0, ...[...usage.values()].map((xs) => domainsOf(xs).length)))

  // a component picked: on the open screen, glide to it; not on it, open the first screen that has it
  const pick = (n: string) => {
    if (!open) return setPinned((x) => (x === n ? undefined : n))
    if (!n) return setAim(undefined)
    if (!(open.shot.marks ?? []).some((m) => m.part === n)) {
      const other = usage.get(n)?.[0]
      if (other) setOpen({ shot: other })
    }
    setAim(n)
    setPinned(n)
  }
  const flat = useMemo(() => groups.flatMap((g) => g.domains.flatMap((d) => d.screens)), [groups])
  const step = (d: number) =>
    setOpen((o) => {
      if (!o) return o
      const i = flat.indexOf(o.shot)
      const n = flat[(i + d + flat.length) % flat.length]
      return { shot: n }
    })

  return (
    <div
      className="relative flex overflow-hidden rounded-card bg-surface-1 ring-1 ring-line dm-canvas"
      style={{
        height: fill
          ? 'max(24rem, calc(100dvh / var(--z, 1) - 11rem))'
          : 'clamp(24rem, calc(100dvh / var(--z, 1) - 17.5rem), 64rem)',
      }}
    >
      {/* a phone or a tablet has no room for the list beside the board: the board alone (Components lists them, a tab away) */}
      <aside
        aria-label="Components"
        inert={!!open}
        className="flex w-56 shrink-0 flex-col border-r border-line max-lg:hidden"
      >
        {designNow() === 'next' ? (
          <SearchField
            look="ghost"
            value={find}
            onChange={setFind}
            label="Find a component"
            placeholder={`${names.length} components`}
            className="m-2"
          />
        ) : (
          <label className="m-2.5 flex items-center gap-1.5 rounded-ctl bg-fill px-2.5 py-1.5">
            <Search className="size-3.5 shrink-0 text-fg-4" />
            <input
              value={find}
              onChange={(e) => setFind(e.target.value)}
              placeholder={`${names.length} components`}
              aria-label="Find a component"
              className="w-full bg-transparent text-small outline-none placeholder:text-fg-4"
            />
          </label>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2" onMouseLeave={() => onHover(undefined, 0)}>
          {lists.map((g) => {
            const key = g.app ?? '',
              shut = folded.has(key)
            return (
              <section key={key} className="mb-1">
                {(lists.length > 1 || g.app) && (
                  <Button
                    variant="bare"
                    onClick={() =>
                      setFolded((f) => {
                        const n = new Set(f)
                        if (n.has(key)) n.delete(key)
                        else n.add(key)
                        return n
                      })
                    }
                    aria-expanded={!shut}
                    className="sticky top-0 z-10 flex w-full items-center gap-1.5 bg-surface-1 px-2 pb-1 pt-2.5 text-left label text-fg-4 hover:text-fg-2"
                  >
                    <ChevronRight className={`size-3 transition-transform duration-200 ${shut ? '' : 'rotate-90'}`} />
                    {g.app ?? 'Shared'}
                    <span className="ml-auto tabular-nums font-normal normal-case">{g.names.length}</span>
                  </Button>
                )}
                {!shut &&
                  g.names.map((n) => {
                    const on = hot === n,
                      count = usage.get(n)?.length ?? 0
                    return (
                      <Button
                        variant="bare"
                        key={n}
                        onMouseEnter={() => onHover(n, 0)}
                        onFocus={() => onHover(n, 0)}
                        onBlur={() => onHover(undefined, 0)}
                        onClick={() => pick(n)}
                        aria-pressed={pinned === n}
                        className={`flex w-full items-center gap-2 rounded-ctl px-2 py-1 text-left text-small transition-colors duration-200 ${on ? 'bg-accent/10 text-accent-text' : hot ? 'text-fg-4 hover:text-fg-2' : 'text-fg-2 hover:bg-hover'}`}
                      >
                        {designNow() !== 'next' && (
                          <span
                            className={`w-5 shrink-0 text-right tabular-nums text-micro ${on ? 'text-accent-text' : 'text-fg-4'}`}
                          >
                            {numbers.get(n) ?? ''}
                          </span>
                        )}
                        <span className="min-w-0 flex-1 truncate">{bare(n)}</span>
                        {pinned === n ? (
                          <Pin className="size-3 shrink-0" />
                        ) : (
                          <span className={`shrink-0 tabular-nums text-micro ${count ? 'text-fg-4' : 'text-fg-4/50'}`}>
                            {count || '–'}
                          </span>
                        )}
                      </Button>
                    )
                  })}
              </section>
            )
          })}
          {!lists.length && <p className="px-2 py-1.5 text-meta text-fg-4">None matches.</p>}
        </div>
      </aside>

      <div className="relative min-w-0 flex-1">
        <div
          inert={!!open}
          className="dm-zoom absolute right-3 top-3 z-20 flex items-center gap-1 rounded-ctl bg-surface-2/90 px-1.5 py-1 shadow-e2 ring-1 ring-line backdrop-blur"
        >
          <Btn variant="ghost" size="sm" icon={ZoomOut} label="Smaller" onClick={() => zoomTo(zoom - 40)} />
          <input
            type="range"
            min={120}
            max={440}
            step={20}
            value={zoom}
            onChange={(e) => zoomTo(Number(e.target.value))}
            aria-label="Size of the screens"
            className="w-20 accent-current text-accent"
          />
          <Btn variant="ghost" size="sm" icon={ZoomIn} label="Larger" onClick={() => zoomTo(zoom + 40)} />
        </div>
        {/* the board: a row per domain, a column per screen, a screen's states behind it */}
        <div inert={!!open} className="dm-board size-full overflow-auto bg-fill/25 px-6 pb-10 pt-5">
          <div className="w-max space-y-10">
            {groups.map((g) => (
              <section key={g.app ?? ''}>
                {(groups.length > 1 || g.app) && (
                  <header className="sticky left-0 mb-1 flex w-fit items-baseline gap-2.5 pr-4">
                    <h3 className="text-title font-semibold tracking-tight text-fg-1">{g.app ?? 'The app'}</h3>
                    <span className="text-meta text-fg-4">
                      {g.domains.length} domain{g.domains.length === 1 ? '' : 's'} ·{' '}
                      {g.domains.reduce((n, d) => n + d.cols.length, 0)} screens
                    </span>
                  </header>
                )}
                <div className="divide-y divide-line/70">
                  {g.domains.map((d) => {
                    const lit = !hot || d.screens.some((x) => has.get(x)?.has(hot))
                    return (
                      <div
                        key={d.name}
                        className={`grid items-start gap-x-6 py-5 transition-opacity duration-500 ${lit ? '' : 'opacity-50'}`}
                        style={{ gridTemplateColumns: `8.5rem repeat(${cols}, ${zoom}px)` }}
                      >
                        <div className="sticky left-0 z-10 pr-2 pt-1">
                          <p className="text-body font-semibold text-fg-1">{d.name}</p>
                          <p className="mt-0.5 text-micro text-fg-4">
                            {d.cols.length} screen{d.cols.length === 1 ? '' : 's'}
                            {d.screens.length > d.cols.length && ` · ${d.screens.length} states`}
                          </p>
                        </div>
                        {d.cols.map((c) => {
                          const key = `${g.app ?? ''}|${d.name}|${c.name}`,
                            mine = Math.min(at[key] ?? 0, c.variants.length - 1)
                          // a lit component shows on the state that has it, when the one in front doesn't
                          const withHot =
                            hot && !has.get(c.variants[mine])?.has(hot)
                              ? c.variants.findIndex((v) => has.get(v)?.has(hot))
                              : -1
                          const i = withHot >= 0 ? withHot : mine,
                            sh = c.variants[i]
                          return (
                            <ScreenCell
                              key={key}
                              col={c}
                              at={i}
                              onAt={(n) => setAt((a) => ({ ...a, [key]: n }))}
                              onOver={(on) => {
                                over.current = on
                                  ? { key, n: c.variants.length }
                                  : over.current?.key === key
                                    ? undefined
                                    : over.current
                              }}
                            >
                              <Mini
                                key={`${sh.name}:${sh.after ?? ''}`}
                                src={url(sh)}
                                live={pageOf(sh) || undefined}
                                waiting={pageOf(sh) === ''}
                                shot={sh}
                                mode={modeOf(sh)}
                                cell={zoom}
                                onOpen={onOpen}
                              />
                            </ScreenCell>
                          )
                        })}
                      </div>
                    )
                  })}
                </div>
              </section>
            ))}
          </div>
        </div>

        {/* where the lit component is used: eases in, and out with the last one */}
        <div
          role="status"
          className={`pointer-events-none absolute bottom-3 right-3 z-20 w-72 rounded-card bg-surface-2/95 p-3.5 shadow-e3 ring-1 ring-line backdrop-blur transition-[opacity,transform] duration-300 ease-out ${hot && !open ? 'translate-y-0 opacity-100' : 'translate-y-1.5 opacity-0'}`}
        >
          {shownCard && (
            <>
              <div className="flex items-center gap-2">
                <span className="text-micro tabular-nums text-accent-text">{numbers.get(shownCard) ?? ''}</span>
                <span className="min-w-0 flex-1 truncate text-small font-semibold text-fg-1">{bare(shownCard)}</span>
                {part && <KindChip kind={part.kind} />}
              </div>
              {/* every part of the card keeps its room (a file, a picture, the most domains any component is in): the card is one size whatever it names */}
              <p className="mt-1 h-4 truncate font-mono text-micro text-fg-4" title={part?.file}>
                {part?.file}
              </p>
              {story ? (
                <img
                  src={shotUrl(pr, set.sha, story.after!)}
                  alt=""
                  className="mt-2 h-20 w-full rounded-chip bg-fill object-contain ring-1 ring-line"
                />
              ) : (
                <div aria-hidden className="mt-2 h-20 rounded-chip bg-fill/50" />
              )}
              <p className="mt-2 text-meta text-fg-2">
                {used.length
                  ? `On ${used.length} of ${screens.length} screens, in ${domainsOf(used).length} domain${domainsOf(used).length === 1 ? '' : 's'}`
                  : 'On no screen of the map: only in its own stories'}
              </p>
              <ul className="mt-1 space-y-0.5" style={{ minHeight: `${mostDomains * 1.125 - 0.125}rem` }}>
                {domainsOf(used)
                  .slice(0, 6)
                  .map((d) => (
                    <li key={d} className="flex h-4 items-center gap-1.5 text-micro">
                      <span className="shrink-0 font-medium text-fg-2">{d}</span>
                      <span className="truncate text-fg-3">
                        {[...new Set(used.filter((x) => x.domain === d).map((x) => x.screen ?? x.variant))].join(', ')}
                      </span>
                    </li>
                  ))}
              </ul>
              <p className="pointer-events-auto mt-2 flex items-center gap-2 text-micro text-fg-4">
                {pinned === shownCard ? (
                  <>
                    <Pin className="size-3" />
                    Pinned: click it in the list to let go
                  </>
                ) : (
                  'Click it in the list to keep it lit'
                )}
                {story && (
                  <Button
                    variant="bare"
                    onClick={onStates}
                    className="ml-auto font-medium text-accent-text hover:underline"
                  >
                    Its states
                  </Button>
                )}
              </p>
            </>
          )}
        </div>

        {canLive && (
          <Renderer
            base={sbBase}
            slug={slug}
            sha={set.sha}
            jobs={toRender}
            onDone={(key, ok) => {
              if (ok) setDone((d) => new Set(d).add(key))
              else {
                failed.current.add(key)
                setFailures((n) => n + 1)
              }
            }}
          />
        )}
        {open && (
          <Focus
            key={open.shot.name}
            pr={pr}
            sha={set.sha}
            shot={open.shot}
            origin={open.from}
            live={liveOf(open.shot)}
            target={aim}
            lit={hot}
            onPart={pick}
            onClose={() => {
              setOpen(undefined)
              setAim(undefined)
            }}
            onStep={step}
          />
        )}
      </div>
    </div>
  )
}
