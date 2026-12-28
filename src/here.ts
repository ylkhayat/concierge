// Says to the server that you are in front of this page, at most once a minute: it is seen, it has the focus, and you
// move, type or scroll in it (a page left open and in front overnight is nobody's). It is how Concierge knows you were
// away, on whichever device you come back to (server/whileAway.ts).
const EVERY = 60_000
let last = 0
const say = () => {
  if (document.visibilityState !== 'visible' || !document.hasFocus() || Date.now() - last < EVERY) return
  last = Date.now()
  // (said by the page, on nobody's click, so no control shows it; no answer: the next minute says it again)
  void fetch('/api/here', { method: 'POST', keepalive: true }).catch(() => {})
}
export function startHere() {
  say()
  for (const e of ['focus', 'visibilitychange', 'pointermove', 'pointerdown', 'keydown', 'wheel', 'touchmove'])
    addEventListener(e, say, { passive: true, capture: true })
}
