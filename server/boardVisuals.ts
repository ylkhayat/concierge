// The Board's visuals: small themed HTML explainers an agent allocates with a `visual` op (shared/board.ts). Not Design's
// screenshots (visuals.ts, STATE_DIR/visuals). Each has a ref fixed when its message is parsed (server/run/base.ts), and
// an entry in STATE_DIR/board-visuals/<ref>.json, which travels to every machine (replica.ts): the fragment
// the agent wrote itself (ready at once), or `making` while the maker (one cheap model call) draws it from the op's title,
// brief and the answer's words. GET /api/visuals/:ref (server/routes/boardVisuals.ts) answers documentOf: always a whole
// document, which the page shows in a sandboxed iframe.
// Never blocks the thread: every read and write is fs/promises.
import { DIAGRAM_HINT, diagramHtml, diagramOf } from '../shared/diagram.ts'
import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { VISUAL_MAX, VISUAL_RULES } from '../shared/board.ts'
import { STATE_DIR } from './paths.ts'
import { fleetMachines, mine } from './perMachine.ts'

export type Theme = 'light' | 'dark'
export type VisualEntry = {
  state: 'making' | 'ready' | 'failed'
  html?: string
  title: string
  brief?: string
  at: string
}
export type Brief = { title: string; brief?: string; context: string }

/** A visual's ref: the same seed (the message and the op's id) gives the same ref, on any machine, on every replay. */
export const refOf = (seed: string) => createHash('sha256').update(seed).digest('hex').slice(0, 16)

// --- the store: one file a visual, each machine writing its own copy (perMachine.ts: the file sync never sees two
// writers on one file); a reader takes the best copy any machine has
const DIR = join(STATE_DIR, 'board-visuals')
const STALE_MS = 5 * 60_000 // a `making` older than this was left by a maker that is gone (a restart): failed
const RANK = { ready: 3, making: 2, failed: 1 } as const

async function readOne(p: string): Promise<VisualEntry | undefined> {
  try {
    return JSON.parse(await readFile(p, 'utf8')) as VisualEntry
  } catch {
    return undefined
  }
}
/** A visual's entry, if any machine has one. A `making` no maker finished in five minutes reads as failed. */
export async function entryOf(ref: string): Promise<VisualEntry | undefined> {
  const plain = join(DIR, `${ref}.json`)
  const paths = [...new Set([mine(plain), plain, ...fleetMachines().map((m) => join(DIR, `${ref}.${m}.json`))])]
  const best = (await Promise.all(paths.map(readOne)))
    .filter((e): e is VisualEntry => !!e && e.state in RANK)
    .sort((a, b) => RANK[b.state] - RANK[a.state])[0]
  if (best?.state === 'making' && Date.now() - Date.parse(best.at) > STALE_MS) return { ...best, state: 'failed' }
  return best
}
async function put(ref: string, e: VisualEntry) {
  const p = mine(join(DIR, `${ref}.json`)),
    tmp = `${p}.${process.pid}.${Date.now()}.tmp`
  await mkdir(DIR, { recursive: true })
  await writeFile(tmp, JSON.stringify(e))
  await rename(tmp, p)
}

// --- the documents GET /api/visuals/:ref answers

// The design tokens a visual may use, resolved for each theme. Copied from src/design/tokens.css (:root and :root.dark,
// the default palette, the Review accent hue 293; ok/warn/bad are the --st-*-text colours, readable as text and as
// marks): a document in a sandboxed iframe can't read the page's variables, so it gets its own copy. Keep in step.
const FONT = "'Inter Variable', 'Inter', ui-sans-serif, -apple-system, BlinkMacSystemFont, system-ui, sans-serif",
  MONO = "ui-monospace, 'SF Mono', 'JetBrains Mono', Menlo, monospace"
const TOKENS: Record<Theme, Record<string, string>> = {
  light: {
    '--bg': 'oklch(0.985 0.0039 265)',
    '--fg-1': 'oklch(0.22 0.01 265)',
    '--fg-2': 'oklch(0.42 0.01 265)',
    '--fg-3': 'oklch(0.53 0.01 265)',
    '--fg-4': 'oklch(0.63 0.008 265)',
    '--line': 'oklch(0.2 0.006 265 / 0.08)',
    '--accent': 'oklch(0.56 0.2 293)',
    '--ok': 'oklch(0.45 0.12 155)',
    '--warn': 'oklch(0.5 0.12 70)',
    '--bad': 'oklch(0.5 0.19 25)',
  },
  dark: {
    '--bg': 'oklch(0.165 0.004 265)',
    '--fg-1': 'oklch(0.96 0.003 265)',
    '--fg-2': 'oklch(0.85 0.012 265)',
    '--fg-3': 'oklch(0.66 0.012 265)',
    '--fg-4': 'oklch(0.58 0.01 265)',
    '--line': 'oklch(0.9 0.02 265 / 0.09)',
    '--accent': 'oklch(0.7 0.14 293)',
    '--ok': 'oklch(0.82 0.12 155)',
    '--warn': 'oklch(0.84 0.12 80)',
    '--bad': 'oklch(0.78 0.13 25)',
  },
}
const rootOf = (theme: Theme) =>
  `:root{${Object.entries(TOKENS[theme])
    .map(([k, v]) => `${k}:${v};`)
    .join('')}--font:${FONT};--mono:${MONO}}`

/** What every visual document is served with. The sandbox makes it an opaque origin even when opened on its own (no
 *  cookies, no storage, no app API); nothing may load from anywhere. */
export const VISUAL_CSP =
  "sandbox allow-scripts; default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src data:"
export const visualHeaders = (state: VisualEntry['state']) => ({
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy': VISUAL_CSP,
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': state === 'ready' ? 'private, max-age=3600' : 'no-store',
})

// the ref as a script literal: JSON, with `<` escaped so nothing in it can close the script
const lit = (s: string) => JSON.stringify(s).replace(/</g, '\\u003c')
const page = (head: string, body = '') =>
  `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">${head}</head><body>${body}</body></html>`
// a placeholder only says so: the page that holds the frame asks again (a reload from inside the sandbox would come
// from no site at all, and the server refuses reads from another site)
const MAKING = (ref: string) => `<script>parent.postMessage({visual:${lit(ref)},state:'making'},'*')</script>`
const FAILED = (ref: string) => `<script>parent.postMessage({visual:${lit(ref)},state:'failed'},'*')</script>`
// ready: says its height once the page is laid out, and again when it changes (an animation that grows, a font)
const READY = (ref: string) =>
  `<script>(function(){var r=${lit(ref)};function say(){parent.postMessage({visual:r,state:'ready',height:document.documentElement.scrollHeight},'*')}addEventListener('DOMContentLoaded',function(){say();if(window.ResizeObserver)new ResizeObserver(say).observe(document.body)});addEventListener('load',say)})()</script>`
// a picture drawn narrower than its page (a fixed 480px, as older ones are) is enlarged to fill it, to twice its size at
// most (the frame follows the height it then says): the page a picture is shown on is wide, and a small drawing in its corner reads as broken
const FIT =
  "<script>(function(){function fit(){var b=document.body;if(!b||b.querySelector('[data-fit]'))return;b.style.zoom='';var w=0;for(var i=0;i<b.children.length;i++){var c=b.children[i];if(c.tagName!=='SCRIPT'&&c.tagName!=='STYLE')w=Math.max(w,c.getBoundingClientRect().right)}var W=innerWidth;if(!w||w>=W*0.85)return;var z=Math.min(2,W/(w+8));if(z>1.05)b.style.zoom=z}addEventListener('DOMContentLoaded',fit);addEventListener('resize',fit)})()</script>"
// the document's own ground: the type, and a few plain controls already in the board's look, so a fragment that uses a
// <button> or a slider looks designed without styling it
const BASE =
  '*,*::before,*::after{box-sizing:border-box}html,body{margin:0;background:transparent;color:var(--fg-1);font:13px/1.45 var(--font)}body{max-width:100%;overflow-x:hidden}' +
  'svg{max-width:100%}svg text{font-family:var(--font);fill:var(--fg-1)}code,pre,kbd{font-family:var(--mono);font-size:12px}' +
  'button{font:510 12.5px var(--font);color:var(--fg-1);background:transparent;border:1px solid var(--line);border-radius:6px;padding:5px 10px;cursor:pointer;transition:background .12s,border-color .12s}' +
  'button:hover{background:color-mix(in oklch,var(--fg-1) 7%,transparent)}button:focus-visible,input:focus-visible{outline:2px solid var(--accent);outline-offset:2px}' +
  'button[aria-pressed=true],button.on{border-color:var(--accent);background:color-mix(in oklch,var(--accent) 16%,transparent)}' +
  'input[type=range]{accent-color:var(--accent);width:100%}label{font-size:12px;color:var(--fg-2)}' +
  '@media (prefers-reduced-motion: reduce){*,*::before,*::after{animation-duration:0s!important;animation-iteration-count:1!important;transition-duration:0s!important}}'

/**
 * The document for a visual: a placeholder while it is made (or unknown yet: its entry may still be on its way from the
 * machine that parsed it), the fragment in the theme's tokens when ready, a one-liner when it failed. The fragment goes
 * into <body> as it is: it is the agent's or the maker's HTML, and what keeps it harmless is not this function but the
 * CSP sandbox header (visualHeaders) and the page's iframe sandbox without allow-same-origin. Our script goes in <head>,
 * before it, so a fragment that leaves a tag open can't swallow it.
 */
export function documentOf(entry: VisualEntry | undefined, ref: string, theme: Theme): string {
  if (!entry || entry.state === 'making') return page(MAKING(ref))
  if (entry.state === 'failed' || !entry.html) return page(FAILED(ref))
  return page(`<style>${rootOf(theme)}${BASE}</style>${READY(ref)}${FIT}`, replayed(entry.html))
}

// --- the maker

// a flow is kept with its data beside the player it was made with: it is served in today's player, so a fix to the
// player reaches the pictures already on a board
function replayed(html: string): string {
  const m = /^<style>[^<]*<\/style><div class="fl"[^>]*><script type="application\/json">([\s\S]*?)<\/script>/.exec(
    html,
  )
  const spec = m && diagramOf(m[1])
  return spec ? diagramHtml(spec) : html
}

/** The model's answer as a fragment: without a ```html fence around it; none when empty or over VISUAL_MAX. */
export function fragmentOf(out: string): string | undefined {
  const t = out.trim(),
    m = /^```[a-zA-Z]*[ \t]*\n([\s\S]*?)\n?```$/.exec(t)
  const html = (m ? m[1] : t).trim()
  return html && html.length <= VISUAL_MAX ? html : undefined
}

const SYSTEM = `You make one visual for a code-review board: it makes one point obvious, better than words. Answer with the data of a diagram as JSON and nothing else; Concierge draws and plays it. The JSON is ${DIAGRAM_HINT}. Words are in ASD-STE100 Simplified Technical English: active voice, present tense, the same word for the same thing. Only when neither can show the point (a chart, a layout, a small game), answer instead with one self-contained ${VISUAL_RULES}. Under 30000 characters. No <html>, <head> or <body> tags.`
export const promptOf = (b: Brief) =>
  `Title: ${b.title}\n${b.brief ? `What it must show: ${b.brief}\n` : ''}\nThe answer it explains:\n${b.context.slice(0, 6000)}`

/** One model call: the system words and the prompt in, the fragment's text out. Injected in tests. */
export type Draw = (prompt: string, system: string) => Promise<string>
const SCHEMA = {
  type: 'object',
  properties: { html: { type: 'string', description: 'the diagram as JSON text, or the HTML fragment' } },
  required: ['html'],
}
// the small-model gateway (ask.ts: the budget, the cap on processes), loaded when first needed: base.ts imports this
// module, and the gateway's own imports reach back to it
const drawReal: Draw = async (prompt, system) => {
  const [{ ask }, { addSpend }, { providerFor }] = await Promise.all([
    import('./ask.ts'),
    import('./store.ts'),
    import('./providers.ts'),
  ])
  const provider = providerFor('small')
  const r = await ask<{ html: string }>({ prompt, system, schema: SCHEMA, model: 'opus', provider, budget: 1.5 }) // (taste matters here more than speed)
  addSpend(r.costUsd, r.provider, r.tokens)
  return r.out.html
}

/** Who draws and how long it may take: the gateway and 90 seconds, or a test's stand-in (no test calls a real model). */
export const drawer: { draw: Draw; timeoutMs: number } = { draw: drawReal, timeoutMs: 240_000 }

const MAKERS = 2 // at most this many at once
let running = 0
const waiting: (() => void)[] = []
const slot = () =>
  running < MAKERS ? (running++, Promise.resolve()) : new Promise<void>((ok) => waiting.push(() => (running++, ok())))
const free = () => {
  running--
  waiting.shift()?.()
}

/** Draw a visual and store it ready, or failed (no answer, an empty or oversize one, or none in 90 seconds). */
export async function make(ref: string, b: Brief): Promise<VisualEntry> {
  await slot()
  let timer: NodeJS.Timeout | undefined
  try {
    const out = await Promise.race([
      drawer.draw(promptOf(b), SYSTEM),
      new Promise<never>((_, no) => {
        timer = setTimeout(() => no(new Error('timed out')), drawer.timeoutMs)
      }),
    ]).catch(() => '')
    // (a diagram's data, drawn by our own renderer; an HTML fragment only when the maker could not say it as one)
    const spec = diagramOf(out)
    const html = spec ? diagramHtml(spec) : fragmentOf(out)
    const e: VisualEntry = {
      state: html ? 'ready' : 'failed',
      ...(html && { html }),
      title: b.title,
      ...(b.brief && { brief: b.brief }),
      at: new Date().toISOString(),
    }
    await put(ref, e).catch((err) => console.error(`visual ${ref}:`, (err as Error).message))
    return e
  } finally {
    clearTimeout(timer)
    free()
  }
}

// the refs this process has seen: a message parsed again (a replay, its text line then its result line) starts nothing
const seen = new Set<string>()
/**
 * A visual a message allocates, made sure of: stored ready when the agent wrote it, else stored `making` and drawn.
 * Idempotent by ref: one already stored (here or by another machine) or already seen by this process is left alone.
 */
export function allocate(
  ref: string,
  v: { title: string; brief?: string; html?: string },
  context: string,
): Promise<void> {
  if (seen.has(ref)) return Promise.resolve()
  seen.add(ref)
  return (async () => {
    if (await entryOf(ref)) return
    const at = new Date().toISOString(),
      base = { title: v.title, ...(v.brief && { brief: v.brief }), at }
    if (v.html) return put(ref, { state: 'ready', html: v.html, ...base })
    await put(ref, { state: 'making', ...base })
    await make(ref, { title: v.title, brief: v.brief, context })
  })().catch((e) => {
    console.error(`visual ${ref}:`, (e as Error).message)
  })
}
