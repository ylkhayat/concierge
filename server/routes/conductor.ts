// The conductor routes (stage A): a goal's plan run by the server. Mounted on the API (app/selfCheck.ts).
//
// The contract the dock builds on. Every answer is JSON; an error is { error, code } with the status below.
//
//   ConductorView = {
//     id, goal, targets: { tickets?, prs?, repo? },
//     status: 'draft' | 'approved' | 'running' | 'waiting' | 'blocked' | 'paused' | 'stopping' | 'stopped' | 'done' | 'failed',
//     line,                      one line for the card: what it does now, or why it waits ("blocked: cap (...)", "needs you: land #12")
//     steps: [{ id, kind, label, state, after[], args, attempt, run?, waitingOn?, needs?, result? }],
//        state: 'pending' | 'running' | 'waiting' | 'blocked-needs-you' | 'done' | 'failed' | 'skipped'
//        needs: { kind: 'press' | 'machine' | 'cap' | 'ask', text, options? }   present while the state is blocked-needs-you: it is
//               the step's one button (press: Land / Run on <machine> / Run on someone's PR / a new kind of step or a new target
//               added by an edit; cap: raise; ask: answer). `options` (a failed step the model could not or may not judge: a
//               wrong or low-confidence answer, two decisions used, no account, cap): one button per option, sent as `choose`.
//               A step the model is judging shows state 'waiting' with waitingOn 'deciding what to do next'.
//        run: `exec:<id>` or `pr:<id>` (the run it started; GET /exec/<id> or the PR shows it)
//     caps: { usd, runs, spentUsd, runsStarted }, runs: string[],
//     planner?: 'model' | 'fallback',  who wrote the plan; plannerNote? one line on why the model's plan was not used
//     modelUsd,                  what the model's calls cost (plan, decisions, report); part of caps.spentUsd and of the cap
//     report?,                   the closing report (<= 600 chars) once written; it is also posted to the dock's feed (an alert
//                                'Conductor'), never to GitHub or Linear
//     stopped?: { at, cancelled: string[], notUndone: string[] },   what stop-everything did, and what it could not undo
//     canEdit,                   Advanced only: show the plan editor and the caps
//     holder,                    false on a follower: show it read-only (every write below answers 409 'follower')
//     created, updated }
//
//   GET    /conductors                              { conductors: ConductorView[] }  newest change first
//   GET    /conductors/:id                          ConductorView                    404 'unknown'
//   POST   /conductors/plan   { goal, targets?, model? }   { steps, planner, why?, costUsd }  the plan the planner would write;
//                                                    nothing is made (dev). planner: 'model' (the model wrote it: strict schema, every id
//                                                    checked against the targets) or 'fallback' (the deterministic planner: no account
//                                                    signed in, a budget spent, or the model's plan was not usable; `why` says which, in
//                                                    words; never an error page). costUsd: what the model call cost (0 when cached)
//   POST   /conductors       { goal, targets?, caps?: { usd?, runs? }, model?, approve? }   ConductorView (a draft unless approve)
//                                                    caps and model are Advanced: caps 403 'advanced' in Basic, model ignored in Basic
//                                                    (always Auto). 400 'invalid-plan'. The view says who planned: see `planner`
//   POST   /conductors/:id/approve                   ConductorView                    409 'state' when it is not a draft
//   POST   /conductors/:id/steps/:step/press  { raiseUsd?, raiseRuns?, answer?, choose? }   ConductorView
//                                                    approves a blocked-needs-you step: a press (the grant for a land), a raised
//                                                    cap (400 'raise' without an amount; 409 'daily' when the daily budget is the
//                                                    limit), an answer (400 'answer'), or a choice from needs.options (400 'choose').
//                                                    409 'nothing-to-press' otherwise
//   POST   /conductors/:id/stop                      ConductorView  stop everything: jobs cancelled, runs cancelled and killed
//   PUT    /conductors/:id/plan  { steps: [{ id, kind, args?, after? }] }   ConductorView   Advanced only (403 'advanced');
//                                                    a step that started cannot change or go (409 'frozen'). On a conductor that is not a
//                                                    draft, an edit that adds a step KIND the plan lacks or a ticket/PR it never named
//                                                    marks that step blocked-needs-you (press); editing a step's args inside the same
//                                                    target and kind does not
//   PUT    /conductors/:id/caps  { usd?, runs? }     ConductorView   Advanced only
//
// Basic hides nothing at the API; the knobs that are Advanced (plan editing, per-conductor caps, the default caps in
// Settings → Limits: level.ts 'conductorCaps') answer 403 'advanced' in Basic, and `canEdit` says so to the page.
import type { Context, Hono as App } from 'hono'
import { ConductorCaps, ConductorPlanAsk, ConductorPlanEdit, ConductorPress, NewConductor } from '../../shared/api.ts'
import { conductors } from '../store.ts'
import { fleet } from '../fleet.ts'
import { levelOf } from '../level.ts'
import { engine } from '../conductorWire.ts'
import { ConductorError, viewOf } from '../conductor.ts'
import { invalid, stepOf } from '../conductorPlan.ts'
import { bodyOf } from './validate.ts'
import type { Conductor } from '../conductors.ts'

const view = (c: Conductor) =>
  viewOf(c, { advanced: levelOf() === 'advanced', holder: fleet.mayWrite() && !fleet.elsewhere() })
const fail = (c: Context, e: unknown) => {
  if (e instanceof ConductorError) return c.json({ error: e.message, code: e.code }, e.status)
  return c.json({ error: (e as Error).message, code: 'error' }, 500)
}
const advanced = (c: Context) =>
  levelOf() === 'advanced' ? undefined : c.json({ error: 'This is an Advanced setting', code: 'advanced' }, 403)

export function conductorRoutes(app: App) {
  app.get('/conductors', (c) => c.json({ conductors: conductors.list().map(view) }))
  app.get('/conductors/:id', (c) => {
    const x = conductors.get(c.req.param('id'))
    return x ? c.json(view(x)) : c.json({ error: 'No such conductor', code: 'unknown' }, 404)
  })
  // the dev endpoint: what the planner writes for a goal (the model's when it can, else the deterministic one), nothing made
  app.post('/conductors/plan', async (c) => {
    const a = await bodyOf(c, ConductorPlanAsk)
    if (!a.ok) return a.res
    const p = await engine.plan(a.body.goal, a.body.targets ?? {}, { pick: a.body.model })
    const steps = p.steps.map(stepOf)
    const bad = invalid({ steps })
    return bad
      ? c.json({ error: bad, code: 'invalid-plan' }, 400)
      : c.json({ steps, planner: p.ai.planner, ...(p.ai.why && { why: p.ai.why }), costUsd: p.ai.usd })
  })
  app.post('/conductors', async (c) => {
    const a = await bodyOf(c, NewConductor)
    if (!a.ok) return a.res
    if (a.body.caps && advanced(c)) return advanced(c)!
    try {
      const made = await engine.create({
        goal: a.body.goal,
        targets: a.body.targets ?? {},
        caps: a.body.caps,
        model: a.body.model,
        approve: a.body.approve,
      })
      return c.json(view(made))
    } catch (e) {
      return fail(c, e)
    }
  })
  app.post('/conductors/:id/approve', (c) => {
    try {
      return c.json(view(engine.approve(c.req.param('id'))))
    } catch (e) {
      return fail(c, e)
    }
  })
  app.post('/conductors/:id/steps/:step/press', async (c) => {
    const a = await bodyOf(c, ConductorPress)
    if (!a.ok) return a.res
    try {
      return c.json(view(engine.press(c.req.param('id'), c.req.param('step'), a.body)))
    } catch (e) {
      return fail(c, e)
    }
  })
  app.post('/conductors/:id/stop', async (c) => {
    try {
      return c.json(view(await engine.stop(c.req.param('id'))))
    } catch (e) {
      return fail(c, e)
    }
  })
  app.put('/conductors/:id/plan', async (c) => {
    const no = advanced(c)
    if (no) return no
    const a = await bodyOf(c, ConductorPlanEdit)
    if (!a.ok) return a.res
    try {
      return c.json(view(engine.editPlan(c.req.param('id'), a.body.steps)))
    } catch (e) {
      return fail(c, e)
    }
  })
  app.put('/conductors/:id/caps', async (c) => {
    const no = advanced(c)
    if (no) return no
    const a = await bodyOf(c, ConductorCaps)
    if (!a.ok) return a.res
    try {
      return c.json(view(engine.setCaps(c.req.param('id'), a.body)))
    } catch (e) {
      return fail(c, e)
    }
  })
}
