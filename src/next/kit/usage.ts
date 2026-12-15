// What gets used, kept on this machine only (the server appends it to usage.jsonl in its state folder; nothing leaves it):
// which page and slide you were on and for how long, and which parts of a page you clicked. It answers "is this part
// used?" before more is built on it. A page from an older server (no /usage) loses its lines quietly.

type Used = { at: string; what: string; id?: string; s?: number }
const queue: Used[] = []
/** One thing that was used: `what` names it ("tour:start"), `id` the PR or ticket it was on. */
export function used(what: string, id = here().id, s?: number) {
  queue.push({ at: new Date().toISOString(), what, ...(id && { id }), ...(s !== undefined && { s }) })
}

const here = () => {
  const q = new URLSearchParams(location.search),
    id = decodeURIComponent(location.hash.slice(1))
  return {
    view: `${location.pathname}:${id ? (q.get('pane') ?? q.get('tpane') ?? 'activity') : 'list'}`,
    id: id || undefined,
  }
}
/** The part of the page a click landed in, by the nearest class this design names its parts with. */
export const partOf = (el: Element | null): string | undefined => {
  const top = typeof document === 'undefined' ? null : document.body
  for (let e = el; e && e !== top; e = e.parentElement) {
    const c = [...e.classList].find((x) => /^(xb|pf|xs|nx|work)-[\w-]+$/.test(x))
    if (c) return c
  }
}
let on = false
/** Starts once, with the new design. */
export function startUsage() {
  if (on || typeof document === 'undefined') return
  on = true
  let at = here(),
    since = Date.now()
  const leave = () => {
    const s = Math.round((Date.now() - since) / 1000)
    if (s >= 3 && !document.hidden) used(`view:${at.view}`, at.id, s)
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      const s = Math.round((Date.now() - since) / 1000)
      if (s >= 3) used(`view:${at.view}`, at.id, s)
    } else since = Date.now()
  })
  document.addEventListener(
    'click',
    (e) => {
      const p = partOf(e.target as Element | null)
      if (p) used(`click:${p}`)
    },
    true,
  )
  // one clock for both: where you are (each second), and what is kept (every ten)
  let n = 0
  const tick = () => {
    const now = here()
    if (now.view !== at.view || now.id !== at.id) {
      leave()
      at = now
      since = Date.now()
    }
    if (++n % 10 === 0 && queue.length)
      void fetch('/api/usage', {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ events: queue.splice(0, 200) }),
      }).catch(() => {})
    setTimeout(tick, 1000)
  }
  setTimeout(tick, 1000)
}
