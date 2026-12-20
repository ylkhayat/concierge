// The client's numbers, taken the same way each time: node dev/overhaul/client-bench.mjs [scenario…]
// It starts its own preview (the made-up API on 4882, the app on 5282: BENCH_MOCK_PORT, BENCH_PORT), opens it in
// headless Chrome with a counter in place of React's devtools, and prints for each scenario how many components were
// drawn again, in how many commits, how long React spent, the main thread's share of the time, and the API reads made.
// A development build (StrictMode, no minifying): compare a run with a run, not with production.
//   idle   the Review list and a PR open, nothing arriving, 32 s (two of the 15 s clock ticks)
//   patch  one other PR changes every 500 ms (the server's prs-patch), 10 s
//   talk   the open PR's run says a line every 50 ms (activity, applied every 200 ms), 10 s
//   open   the time from a click on a row to its page (the title), and to its feed, over five rows
//   mount  a list of BENCH_BIG (400) PRs: rows in the DOM and what the first draw cost
import { launch } from '../preview/chrome.mjs'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = new URL('../..', import.meta.url).pathname
const MOCK = process.env.BENCH_MOCK_PORT ?? '4882',
  PORT = process.env.BENCH_PORT ?? '5282',
  CDP = process.env.BENCH_CDP_PORT ?? '9382'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const up = async (url) => {
  for (let i = 0; i < 80; i++) {
    if (
      await fetch(url).then(
        () => true,
        () => false,
      )
    )
      return
    await sleep(250)
  }
  throw new Error(`nothing answers at ${url}`)
}
const kids = []
const start = (cmd, args, env) => {
  const k = launch(cmd, args, { cwd: root, env: { ...process.env, ...env }, stdio: 'ignore' })
  kids.push(k)
  return k
}
const stop = (k) =>
  new Promise((r) => {
    if (k.exitCode !== null) return r()
    k.once('exit', r)
    k.kill()
  })
process.on('exit', () => {
  for (const k of kids) k.kill()
})

// in place of React's devtools: every commit, the components that drew (not the ones that were passed over)
const counter = `
(() => {
  const S = window.__bench = { commits: 0, renders: 0, ms: 0, by: {} }
  const nameOf = (f) => { const t = f.type; return (t && (t.displayName || t.name || (t.render && t.render.name))) || '?' }
  const walk = (f) => {
    for (; f; f = f.sibling) {
      const prev = f.alternate
      if ((f.tag === 0 || f.tag === 1 || f.tag === 11 || f.tag === 15) && (f.flags & 1)) { S.renders++; const n = nameOf(f); S.by[n] = (S.by[n] || 0) + 1 }
      if (!prev || f.child !== prev.child) walk(f.child)
    }
  }
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = { supportsFiber: true, isDisabled: false, renderers: new Map(), checkDCE() {}, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {}, onScheduleFiberRoot() {}, setStrictMode() {},
    inject(r) { this.renderers.set(1, r); return 1 },
    onCommitFiberRoot(id, root) { S.commits++; S.ms += root.current.actualDuration || 0; walk(root.current.child) } }
  window.__benchReset = () => { S.commits = 0; S.renders = 0; S.ms = 0; S.by = {} }
})()`

async function page(url) {
  const chrome = start(process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--window-size=1500,900',
    `--remote-debugging-port=${CDP}`,
    `--user-data-dir=${mkdtempSync(join(tmpdir(), 'bench-'))}`,
    'about:blank',
  ])
  let tabs
  for (let i = 0; i < 40 && !tabs; i++) {
    await sleep(250)
    tabs = await fetch(`http://127.0.0.1:${CDP}/json`)
      .then((r) => r.json())
      .catch(() => undefined)
  }
  const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl)
  await new Promise((r) => ws.addEventListener('open', r))
  let id = 0
  const wait4 = new Map()
  const net = { reads: [] }
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data)
    if (m.id && wait4.has(m.id)) {
      wait4.get(m.id)(m.result)
      wait4.delete(m.id)
    } else if (
      m.method === 'Network.requestWillBeSent' &&
      m.params.request.url.includes('/api/') &&
      !m.params.request.url.includes('/api/events')
    )
      net.reads.push(new URL(m.params.request.url).pathname.replace(/^\/api/, ''))
  })
  const send = (method, params = {}) =>
    new Promise((r) => {
      const i = ++id
      wait4.set(i, r)
      ws.send(JSON.stringify({ id: i, method, params }))
    })
  await send('Runtime.enable')
  await send('Page.enable')
  await send('Network.enable')
  await send('Performance.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `try { localStorage.setItem('role', 'developer'); localStorage.setItem('configured', '1') } catch {}\n${counter}`,
  })
  await send('Page.navigate', { url })
  const run = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
    return r.result.value
  }
  const cpu = async () =>
    Object.fromEntries((await send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]))
  /** What the page did over `ms`: commits, components drawn, React's time, the main thread's busy share, the reads. */
  const watch = async (ms) => {
    await run('__benchReset()')
    net.reads = []
    const a = await cpu(),
      t0 = Date.now()
    await sleep(ms)
    const b = await cpu(),
      wall = (Date.now() - t0) / 1000
    const s = JSON.parse(await run('JSON.stringify(__bench)'))
    return {
      commits: s.commits,
      renders: s.renders,
      reactMs: +s.ms.toFixed(1),
      busyPct: +(((b.TaskDuration - a.TaskDuration) / wall) * 100).toFixed(2),
      scriptMs: +((b.ScriptDuration - a.ScriptDuration) * 1000).toFixed(0),
      reads: net.reads.length,
      top: Object.entries(s.by)
        .sort((x, y) => y[1] - x[1])
        .slice(0, 8)
        .map(([n, c]) => `${n}×${c}`)
        .join(' '),
    }
  }
  return {
    run,
    watch,
    close: async () => {
      ws.close()
      await stop(chrome)
    },
  }
}

const base = `http://localhost:${PORT}`,
  first = encodeURIComponent('acme/app#100')
const scenarios = {
  async idle() {
    const p = await page(`${base}/review#${first}`)
    await sleep(7000)
    const r = await p.watch(32000)
    await p.close()
    return r
  },
  async patch() {
    const p = await page(`${base}/review#${first}`)
    await sleep(7000)
    const r = await p.watch(10000)
    await p.close()
    return { ...r, perPatch: `${(r.renders / 20).toFixed(1)} components, ${(r.reactMs / 20).toFixed(2)} ms` }
  },
  async talk() {
    const p = await page(`${base}/review#${first}`)
    await sleep(7000)
    const r = await p.watch(10000)
    await p.close()
    return { ...r, perFlush: `${(r.renders / 50).toFixed(1)} components, ${(r.reactMs / 50).toFixed(2)} ms` }
  },
  async open() {
    const p = await page(`${base}/review`)
    await sleep(7000)
    const times = await p.run(`(async () => {
      const out = []
      for (const i of [2, 4, 6, 3, 5]) {
        const a = [...document.querySelectorAll('nav[aria-label="Pull requests"] a[data-flip]')][i]; if (!a) continue
        const title = a.title.split('\\n')[0], t0 = performance.now(); let shell, feed
        a.click()
        while (performance.now() - t0 < 6000 && !feed) {
          await new Promise((r) => requestAnimationFrame(r))
          const text = document.querySelector('main[data-detail]')?.innerText ?? ''
          if (!shell && text.includes(title)) shell = performance.now() - t0
          if (shell && /Done \\(/.test(text)) feed = performance.now() - t0
        }
        out.push([Math.round(shell ?? -1), Math.round(feed ?? -1)])
        await new Promise((r) => setTimeout(r, 1500))
      }
      return out
    })()`)
    await p.close()
    const mid = (xs) => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)]
    return {
      pageMs: mid(times.map((t) => t[0])),
      feedMs: mid(times.map((t) => t[1])),
      each: times.map((t) => t.join('/')).join(' '),
    }
  },
  async mount() {
    const p = await page(`${base}/review`)
    await sleep(9000)
    const r = JSON.parse(
      await p.run(
        'JSON.stringify({ rows: document.querySelectorAll(\'nav[aria-label="Pull requests"] a[data-flip]\').length, nodes: document.querySelectorAll(\'nav[aria-label="Pull requests"] *\').length, commits: __bench.commits, renders: __bench.renders, reactMs: +__bench.ms.toFixed(1) })',
      ),
    )
    await p.close()
    return r
  },
}
const envOf = {
  idle: {},
  patch: { MOCK_PATCH_MS: '500' },
  talk: { MOCK_TALK_MS: '50' },
  open: {},
  mount: { MOCK_LIST: process.env.BENCH_BIG ?? '400' },
}

// another preview already on these ports would be measured in place of this one
for (const url of [base, `http://127.0.0.1:${MOCK}/api/me`])
  if (
    await fetch(url).then(
      () => true,
      () => false,
    )
  ) {
    console.error(`${url} is taken: set BENCH_PORT and BENCH_MOCK_PORT to free ports`)
    process.exit(1)
  }
const vite = start('npx', ['vite', '--config', 'dev/preview/vite.config.mjs'], { MOCK_PORT: MOCK, PREVIEW_PORT: PORT })
await up(base)
const out = {}
for (const name of process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(scenarios)) {
  const mock = start('node', ['dev/preview/mock.mjs'], {
    MOCK_PORT: MOCK,
    MOCK_LIST: process.env.BENCH_LIST ?? '60',
    MOCK_LIVE: 'talking',
    ...envOf[name],
  })
  await up(`http://127.0.0.1:${MOCK}/api/me`)
  // the first page of a run warms the dev server (it transforms each module once)
  if (!Object.keys(out).length) {
    const p = await page(`${base}/review#${first}`)
    await sleep(12000)
    await p.close()
  }
  out[name] = await scenarios[name]()
  console.log(name, JSON.stringify(out[name]))
  await stop(mock)
}
await stop(vite)
process.exit(0)
