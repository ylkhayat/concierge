// One live connection for every Concierge tab (a SharedWorker): it holds the event stream, keeps the latest PR list,
// board, health and signals (applying their patches as they come), relays every event to each tab, and hands a tab that
// opens what is current at once, instead of each tab downloading it all and streaming on its own. What it does is in
// liveCore.ts (so it can be tested); this is only the browser's side of it.
import { createLive, type Msg } from './liveCore.ts'

const ports = new Set<MessagePort>()
// its name says the scope the tabs asked for (live.ts liveEvents): concierge-live-self / -fleet, or none for the default
const scope = /-(self|fleet)$/.exec((self as unknown as { name: string }).name)?.[1]
const live = createLive({
  scope,
  open: (url) => new EventSource(url) as never,
  send: (m: Msg) => {
    for (const p of ports) p.postMessage(m)
  },
})
live.start()

;(self as unknown as { onconnect: (e: MessageEvent) => void }).onconnect = (e) => {
  const port = e.ports[0]
  ports.add(port)
  port.onmessage = (m) => {
    if (m.data === 'bye') ports.delete(port)
  }
  port.start()
  for (const m of live.current()) port.postMessage(m)
}
