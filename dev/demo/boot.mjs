// The demo's API: the preview's mock, run in the page. fetch('/api/...') and the event stream are answered by the mock's own
// request handler through a pretend request and response; nothing is sent anywhere. Imported before the app.
import './env.mjs'
import { server } from './http.mjs'
// the mock loads on its own (it awaits a module of its own); a request made before it is up waits for it
const loaded = import('../preview/mock.mjs')

const enc = new TextEncoder()
const API = /(?:^|\/)api(\/.*)$/

async function exchange(url, init, signal) {
  const u = new URL(url, location.href)
  const m = API.exec(u.pathname)
  if (!m) return undefined
  await loaded
  const listeners = {}
  const body = init?.body == null ? '' : typeof init.body === 'string' ? init.body : ''
  const req = {
    url: '/api' + m[1] + u.search,
    method: (init?.method ?? 'GET').toUpperCase(),
    headers: Object.fromEntries(new Headers(init?.headers ?? {}).entries()),
    on(ev, cb) {
      ;(listeners[ev] ??= []).push(cb)
      if (ev === 'end') setTimeout(() => (body && listeners.data?.forEach((f) => f(body)), cb()), 0)
      return req
    },
  }
  let head = { status: 200, headers: {} },
    sent
  let controller
  const stream = new ReadableStream({
    start(c) {
      controller = c
    },
  })
  const ready = new Promise((r) => (sent = r))
  const res = {
    writeHead(status, headers = {}) {
      head = { status, headers }
      sent()
      return res
    },
    setHeader() {},
    write(chunk) {
      sent()
      try {
        controller.enqueue(enc.encode(String(chunk)))
      } catch {}
      return true
    },
    end(chunk) {
      sent()
      try {
        if (chunk != null) controller.enqueue(enc.encode(String(chunk)))
        controller.close()
      } catch {}
    },
    on() {},
  }
  const close = () => listeners.close?.forEach((f) => f())
  signal?.addEventListener('abort', () => {
    close()
    try {
      controller.close()
    } catch {}
  })
  Promise.resolve(server.handler(req, res)).catch(() => {
    res.writeHead(500)
    res.end()
  })
  // a handler that falls through without answering is a 404, as the mock's own server would say
  return ready.then(() => ({ head, stream, close }))
}

const realFetch = globalThis.fetch.bind(globalThis)
globalThis.fetch = async (input, init) => {
  const url = typeof input === 'string' || input instanceof URL ? String(input) : input.url
  const opts =
    typeof input === 'object' && 'method' in input && !(input instanceof URL)
      ? { method: input.method, headers: input.headers, body: init?.body, ...init }
      : init
  const x = await exchange(url, opts, opts?.signal)
  if (!x) return realFetch(input, init)
  const { head, stream } = x
  return new Response(head.status === 204 || head.status === 304 ? null : stream, {
    status: head.status,
    headers: head.headers,
  })
}

// a picture's address is asked by the browser itself, not by fetch: it is answered here too, and shown from memory
if (globalThis.HTMLImageElement) {
  const plain = Element.prototype.setAttribute
  HTMLImageElement.prototype.setAttribute = function (name, value) {
    if (name !== 'src' || !API.test(new URL(value, location.href).pathname)) return plain.call(this, name, value)
    const asked = (this.demoSrc = String(value))
    globalThis
      .fetch(asked)
      .then((r) => (r.ok ? r.blob() : undefined))
      .then((b) => b && this.demoSrc === asked && plain.call(this, 'src', URL.createObjectURL(b)))
  }
}

class DemoEventSource extends EventTarget {
  static CONNECTING = 0
  static OPEN = 1
  static CLOSED = 2
  readyState = 0
  constructor(url) {
    super()
    this.url = url
    this.onopen = this.onerror = this.onmessage = null
    this.#run()
  }
  async #run() {
    const x = await exchange(this.url, {}, undefined)
    if (!x || this.readyState === 2) return
    this.readyState = 1
    this.#fire(new Event('open'), this.onopen)
    const reader = x.stream.getReader(),
      dec = new TextDecoder()
    let buf = ''
    while (this.readyState !== 2) {
      const { value, done } = await reader.read()
      if (done) break
      buf += dec.decode(value, { stream: true })
      let i
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, i)
        buf = buf.slice(i + 2)
        let name = 'message',
          data = '',
          id = ''
        for (const line of block.split('\n')) {
          if (line.startsWith('event:')) name = line.slice(6).trim()
          else if (line.startsWith('data:')) data += line.slice(5).trim()
          else if (line.startsWith('id:')) id = line.slice(3).trim()
        }
        if (data || name !== 'message')
          this.#fire(new MessageEvent(name, { data, lastEventId: id }), name === 'message' ? this.onmessage : null)
      }
    }
  }
  #fire(e, h) {
    h?.(e)
    this.dispatchEvent(e)
  }
  close() {
    this.readyState = 2
  }
}
globalThis.EventSource = DemoEventSource
// one tab, one page: no SharedWorker (the live stream then runs in the page, over the EventSource above)
Object.defineProperty(globalThis, 'SharedWorker', { value: undefined, configurable: true })
