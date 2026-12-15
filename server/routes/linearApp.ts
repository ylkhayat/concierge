import type { Hono as App } from 'hono'
import type { ExecRun } from '../store.ts'
import type { TicketView } from '../index.ts'
import { listening as hooksListening } from '../hooks.ts'
import { pendingOf } from '../reply.ts'
import { fleet } from '../fleet.ts'
import { bus, cancelExec, enqueueExec, ticketBusy } from '../runner.ts'
import { save, state } from '../store.ts'
import {
  appOrigin,
  appStatus,
  callbackOf,
  endWords,
  finishInstall,
  installUrl,
  linkBack,
  readEvent,
  say as sayInLinear,
} from '../linearAgent.ts'
import { gateOn, publishOn } from '../publish.ts'

/** What these routes use from the rest of the server (server/index.ts hands them in). */
type Deps = {
  rememberSaid: (key: string, text: string) => void
  replyRun: (run: ExecRun, msg: string, said?: string) => { status: 200 | 400; body: Record<string, unknown> }
  ticketViews: () => TicketView[]
}

export function linearAppRoutes(app: App, { rememberSaid, replyRun, ticketViews }: Deps) {
  // --- Concierge as an agent in Linear (linearAgent.ts): a ticket delegated to it there starts its run here ---------------
  const originOf = (c: { req: { header: (n: string) => string | undefined; url: string } }) => {
    const host = c.req.header('x-forwarded-host') ?? c.req.header('host') ?? new URL(c.req.url).host
    return `${c.req.header('x-forwarded-proto') ?? (/^(127\.|localhost)/.test(host) ? 'http' : 'https')}://${host}`
  }
  app.get('/linear/app', (c) => {
    return c.json({
      ...appStatus(),
      callback: callbackOf(originOf(c)),
      webhook: state.hooks?.url,
      door: hooksListening(),
    })
  })
  app.get('/linear/app/install', (c) => {
    try {
      return c.redirect(installUrl(originOf(c)))
    } catch (e) {
      return c.text((e as Error).message, 400)
    }
  })
  app.get('/linear/app/callback', async (c) => {
    const code = c.req.query('code'),
      st = c.req.query('state')
    if (!code || !st)
      return c.text(
        `Linear didn't approve the install${c.req.query('error') ? ` (${c.req.query('error')})` : ''}.`,
        400,
      )
    try {
      await finishInstall(code, st)
      return c.redirect('/')
    } catch (e) {
      return c.text((e as Error).message, 400)
    }
  })
  const runOfTicket = (id: string) =>
    Object.values(state.execs)
      .filter((r) => r.ids.includes(id))
      .sort((a, b) => b.queuedAt.localeCompare(a.queuedAt))[0]
  const ticketUrl = (id: string) => `${appOrigin() ?? ''}/work#${encodeURIComponent(id)}`
  async function onLinearSession(payload: Record<string, unknown>) {
    const ev = readEvent(payload)
    if (!ev) return
    const sessions = (state.linearSessions ??= {})
    const ticket = ev.ticket ?? sessions[ev.session]?.ticket
    const t = ticket ? ticketViews().find((x) => x.id === ticket) : undefined
    if (ev.kind === 'created') {
      // within ten seconds, or Linear shows the session as unresponsive
      await sayInLinear(ev.session, { type: 'thought', body: 'Starting an agent on it.' })
      if (!t || !ticket)
        return sayInLinear(ev.session, {
          type: 'error',
          body: `${ticket ?? 'This ticket'} isn't on the list of the person this Concierge belongs to: it only works on tickets assigned to them.`,
        })
      if (!t.repo)
        return sayInLinear(ev.session, {
          type: 'error',
          body: `No repository is set for ${t.team} tickets in Concierge.`,
        })
      sessions[ev.session] = { ticket, at: new Date().toISOString() }
      save()
      void linkBack(ev.session, ticketUrl(ticket))
      if (ticketBusy(ticket))
        return sayInLinear(ev.session, {
          type: 'thought',
          body: 'An agent is already working on it: what it ends with will show here.',
        })
      if (
        !enqueueExec([ticket], t.repo, false, {
          byYou: true,
          ...(ev.text?.trim() && { said: ev.text.trim().slice(0, 6000) }),
        })
      )
        return sayInLinear(ev.session, {
          type: 'error',
          body: 'The run could not be started. Open Concierge to see why.',
        })
      return
    }
    if (!t || !ticket) return
    const run = runOfTicket(ticket)
    if (ev.kind === 'stop') {
      if (run && (run.state === 'running' || run.state === 'queued')) cancelExec(run.id)
      return sayInLinear(ev.session, { type: 'response', body: 'Stopped.' })
    }
    const words = ev.text?.trim().slice(0, 6000)
    if (!words) return
    if (sessions[ev.session]) {
      sessions[ev.session].told = undefined
      save()
    }
    rememberSaid(`ticket:${ticket}`, words)
    if (run) replyRun(run, words)
    else if (t.repo) enqueueExec([ticket], t.repo, false, { byYou: true, said: words })
  }
  // what a session's run ended with is said in Linear, once (with publishing off: only that it ended)
  let linearTellAt: NodeJS.Timeout | undefined
  bus.on('exec', () => {
    if (!state.linearSessions || !appStatus().installed || fleet.elsewhere()) return
    clearTimeout(linearTellAt)
    linearTellAt = setTimeout(() => {
      const week = Date.now() - 7 * 86_400_000
      for (const [session, s] of Object.entries(state.linearSessions ?? {})) {
        if (Date.parse(s.at) < week) {
          delete state.linearSessions![session]
          continue
        }
        const run = runOfTicket(s.ticket),
          mark = run && `${run.id}:${run.state}`
        if (!run || s.told === mark) continue
        const words = endWords(
          {
            id: run.id,
            state: run.state,
            summary: run.summary,
            asks: pendingOf(run.next) > 0 ? run.summary : undefined,
            prs: run.prs.map((p) => p.url),
          },
          publishOn() || !gateOn(),
          ticketUrl(s.ticket),
        )
        if (!words) continue
        s.told = mark
        save()
        void sayInLinear(session, words)
      }
    }, 2000)
    linearTellAt.unref?.()
  })

  return { onLinearSession }
}
