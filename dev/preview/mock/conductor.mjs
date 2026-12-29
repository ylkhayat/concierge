// The conductor's routes (server/routes/conductor.ts), faked: no model, no jobs. A scripted lifecycle the preview can show:
// a goal makes a DRAFT plan (the fake planner), Approve starts it, and each beat (POST /api/conductors/_tick, or every
// CONDUCTOR_AUTO ms) moves the current step on: running -> waiting on its run -> done, a land waits for a press, a goal with
// "cap" blocks on its cap, "ask" asks a question, "machine" wants another machine's press, "follower" is read-only (every
// write answers 409 'follower'), "fallback" says the planner was the fallback. Stop ends it and lists what it cannot undo.
// Basic: caps and plan edits answer 403 'advanced' (the mock's level is setupMock.config.level), as the real routes do.
const KINDS = ['start_run', 'reply_to_run', 'drive_stack', 'restack', 'land', 'wait_for', 'ask_user', 'report']
const label = (s) => {
  const a = s.args,
    who = String(a.ticket ?? a.pr ?? a.step ?? a.run ?? '')
  switch (s.kind) {
    case 'start_run':
      return `${a.kind === 'review' ? 'Review' : a.kind === 'revise' ? 'Revise' : 'Work on'} ${who}${a.machine ? ` on ${a.machine}` : ''}`
    case 'reply_to_run':
      return `Tell ${who}`
    case 'drive_stack':
      return `Drive the stack of ${who}`
    case 'restack':
      return `Restack ${who}`
    case 'land':
      return `Land ${who}`
    case 'wait_for':
      return `Wait for ${a.what ?? 'run'}${who ? ` of ${who}` : ''}`
    case 'ask_user':
      return String(a.text ?? 'Ask you')
    default:
      return 'Report'
  }
}
const step = (id, kind, args = {}, after = []) => ({ id, kind, args, after, state: 'pending', attempt: 0 })
const planOf = (goal, t) => {
  const ticket = t.tickets?.[0] ?? 'AC-200',
    pr = t.prs?.[0] ?? 'acme/app#104'
  if (/fail/i.test(goal))
    return [
      step('s1', 'start_run', { ticket, kind: 'work' }),
      step('s2', 'wait_for', { what: 'run', step: 's1' }, ['s1']),
      step('s3', 'report', {}, ['s2']),
    ]
  if (/ask/i.test(goal))
    return [
      step('s1', 'start_run', { ticket, kind: 'work' }),
      step('s2', 'ask_user', { text: 'Which base branch should it open the PR on?' }, ['s1']),
      step('s3', 'report', {}, ['s2']),
    ]
  if (/cap/i.test(goal))
    return [
      step('s1', 'start_run', { ticket, kind: 'work' }),
      step('s2', 'wait_for', { what: 'run', step: 's1' }, ['s1']),
      step('s3', 'start_run', { pr, kind: 'revise' }, ['s2']),
      step('s4', 'report', {}, ['s3']),
    ]
  if (/machine/i.test(goal))
    return [
      step('s1', 'start_run', { ticket, kind: 'work', machine: 'studio' }),
      step('s2', 'wait_for', { what: 'run', step: 's1' }, ['s1']),
      step('s3', 'report', {}, ['s2']),
    ]
  if (/queue|review/i.test(goal) && !t.tickets?.length)
    return [
      step('s1', 'start_run', { pr: 'acme/app#104', kind: 'review' }),
      step('s2', 'start_run', { pr: 'acme/app#110', kind: 'review' }),
      step('s3', 'start_run', { pr: 'acme/app#106', kind: 'review' }),
      step('s4', 'report', {}, ['s1', 's2', 's3']),
    ]
  return [
    step('s1', 'start_run', { ticket, kind: 'work' }),
    step('s2', 'wait_for', { what: 'run', step: 's1' }, ['s1']),
    step('s3', 'drive_stack', { pr }, ['s2']),
    step('s4', 'wait_for', { what: 'run', step: 's3' }, ['s3']),
    step('s5', 'land', { pr }, ['s4']),
    step('s6', 'report', {}, ['s5']),
  ]
}
const usd = (x) => `$${x.toFixed(2)}`

export function conductorMock({ json, bodyOf, level }) {
  const store = new Map()
  let n = 0
  const holder = (c) => !/follower/i.test(c.goal)
  const view = (c) => ({
    id: c.id,
    goal: c.goal,
    targets: c.targets,
    status: c.status,
    line:
      c.note ??
      (() => {
        const n = c.steps.find((s) => s.needs && s.needs.kind !== 'cap')
        return n ? `needs you: ${n.needs.text}` : undefined
      })() ??
      (c.status === 'draft'
        ? 'a plan, waiting for you to approve it'
        : (() => {
            const now = c.steps.find((s) => s.state === 'running' || s.state === 'waiting')
            return now ? (now.waitingOn ?? label(now)) : c.status
          })()),
    steps: c.steps.map((s) => ({
      id: s.id,
      kind: s.kind,
      label: label(s),
      state: s.state,
      after: s.after,
      args: s.args,
      attempt: s.attempt,
      ...(s.run && { run: s.run }),
      ...(s.waitingOn && { waitingOn: s.waitingOn }),
      ...(s.needs && { needs: s.needs }),
      ...(s.result && { result: s.result }),
    })),
    caps: { usd: c.usd, runs: c.runs, spentUsd: c.spent, runsStarted: c.started.length },
    runs: c.started,
    ...(c.stopped && { stopped: c.stopped }),
    ...(c.report && { report: c.report }),
    planner: /fallback/i.test(c.goal) ? 'fallback' : 'model',
    ...(/fallback/i.test(c.goal) && { plannerNote: 'A basic plan: the model was not reachable' }),
    modelUsd: 0.02,
    canEdit: level() === 'advanced' && !['stopped', 'done', 'failed'].includes(c.status),
    holder: holder(c),
    created: c.created,
    updated: c.updated,
  })
  const touch = (c) => {
    c.updated = Date.now()
    const st = c.steps.map((s) => s.state)
    if (['stopped', 'stopping', 'paused', 'draft'].includes(c.status)) return
    if (st.some((s) => s === 'blocked-needs-you')) c.status = 'blocked'
    else if (st.every((s) => ['done', 'skipped', 'failed'].includes(s))) {
      c.status = st.includes('failed') ? 'failed' : 'done'
      c.note = undefined
      if (c.status === 'done')
        c.report = `Shipped: ${c.started.length} run${c.started.length === 1 ? '' : 's'} finished, ${usd(c.spent)} spent. Nothing is left open.`
    } else if (st.some((s) => s === 'running')) c.status = 'running'
    else if (st.some((s) => s === 'waiting')) c.status = 'waiting'
    else c.status = 'running'
  }
  const block = (c, s, needs) => {
    s.state = 'blocked-needs-you'
    s.needs = needs
    if (needs.kind === 'cap') c.note = needs.text
  }
  const tick = (c) => {
    if (!['approved', 'running', 'waiting', 'blocked'].includes(c.status)) return
    if (c.status === 'blocked' && !c.steps.some((s) => s.state === 'pending' && s.pressed)) return
    const cur = c.steps.find((s) => !['done', 'failed', 'skipped'].includes(s.state))
    if (!cur) return touch(c)
    const by = new Map(c.steps.map((s) => [s.id, s]))
    if (cur.state === 'blocked-needs-you') return
    if (cur.state === 'running' || cur.state === 'waiting') {
      cur.state = 'done'
      cur.waitingOn = undefined
      cur.result =
        cur.kind === 'wait_for'
          ? 'it finished'
          : cur.kind === 'report'
            ? 'written'
            : cur.run
              ? `ran: ${cur.run}`
              : 'done'
    } else if (cur.after.every((d) => by.get(d)?.state === 'done' || by.get(d)?.state === 'skipped')) {
      const starts = cur.kind === 'start_run' || cur.kind === 'drive_stack'
      if (cur.kind === 'wait_for' && /fail/i.test(c.goal) && !c.retried)
        block(c, cur, {
          kind: 'press',
          text: 'the run failed: tests red',
          options: ['retry', 'retry_large', 'skip', 'stop'],
        })
      else if (starts && /cap/i.test(c.goal) && !c.raised && c.started.length >= 1 && cur.id === 's3')
        block(c, cur, { kind: 'cap', text: `blocked: cap (${usd(c.spent)} of ${usd(c.usd)} spent)` })
      else if (starts && cur.args.machine && !cur.pressed)
        block(c, cur, { kind: 'machine', text: `run on ${cur.args.machine}` })
      else if (cur.kind === 'land' && !cur.pressed) block(c, cur, { kind: 'press', text: `land ${cur.args.pr}` })
      else if (cur.kind === 'ask_user') block(c, cur, { kind: 'ask', text: String(cur.args.text) })
      else if (starts) {
        cur.state = 'running'
        cur.attempt = 1
        cur.run = cur.args.pr ? `pr:${cur.args.pr}` : `exec:run-${cur.args.ticket ?? 'x'}`
        c.started.push(cur.run)
        c.spent += 0.35
        c.note = undefined
      } else if (cur.kind === 'wait_for') {
        cur.state = 'waiting'
        cur.waitingOn = `waiting on ${by.get(cur.args.step)?.run ?? 'its run'}`
      } else if (cur.kind === 'land') {
        cur.state = 'running'
        cur.attempt = 1
      } else cur.state = 'running'
    }
    touch(c)
  }
  const auto = Number(process.env.CONDUCTOR_AUTO ?? 0)
  if (auto) setInterval(() => store.forEach(tick), auto).unref?.()

  return async (p, req, res) => {
    if (!p.startsWith('/conductors')) return false
    const m = /^\/conductors(?:\/([^/]+))?(?:\/(approve|stop|plan|caps)|\/steps\/([^/]+)\/press)?$/.exec(p)
    if (!m) return false
    const [, id, action, stepId] = m
    const post = req.method === 'POST',
      put = req.method === 'PUT'
    const refuse = (code, error, status) => (json(res, { error, code }, status), true)
    const advanced = () => level() === 'advanced'
    if (!id) {
      if (req.method === 'GET') {
        json(res, { conductors: [...store.values()].sort((a, b) => b.updated - a.updated).map(view) })
        return true
      }
      if (post) {
        const b = await bodyOf(req)
        if (!b.goal) return refuse('invalid', 'A goal is needed', 400)
        if (b.caps && !advanced()) return refuse('advanced', 'This is an Advanced setting', 403)
        const c = {
          id: `c${++n}`,
          goal: String(b.goal),
          targets: b.targets ?? {},
          status: 'draft',
          steps: planOf(String(b.goal), b.targets ?? {}),
          usd: b.caps?.usd ?? 2,
          runs: b.caps?.runs ?? 6,
          spent: 0,
          started: [],
          created: Date.now(),
          updated: Date.now(),
        }
        store.set(c.id, c)
        if (b.approve) ((c.status = 'approved'), tick(c))
        json(res, view(c))
        return true
      }
      return false
    }
    if (id === '_reset' && post) {
      store.clear()
      n = 0
      json(res, { ok: true })
      return true
    }
    if (id === '_tick' && post) {
      const b = await bodyOf(req)
      for (const c of store.values()) if (!b.id || b.id === c.id) tick(c)
      json(res, { ok: true })
      return true
    }
    const c = store.get(id)
    if (!c) return refuse('unknown', 'No such conductor', 404)
    if (!action && !stepId && req.method === 'GET') return (json(res, view(c)), true)
    if (!holder(c) && (post || put)) return refuse('follower', 'Another machine holds this', 409)
    const b = post || put ? await bodyOf(req) : {}
    if (action === 'approve' && post) {
      if (c.status !== 'draft') return refuse('state', `It is ${c.status}`, 409)
      c.status = 'approved'
      tick(c)
      return (json(res, view(c)), true)
    }
    if (stepId && post) {
      const s = c.steps.find((x) => x.id === stepId)
      if (!s) return refuse('unknown-step', 'No such step', 404)
      if (s.state !== 'blocked-needs-you' || !s.needs)
        return refuse('nothing-to-press', 'That step is not waiting for you', 409)
      if (s.needs.options) {
        if (!s.needs.options.includes(b.choose)) return refuse('choose', 'Choose one of the ways offered', 400)
        if (b.choose === 'stop') {
          Object.assign(s, { state: 'failed', needs: undefined, result: 'stopped by you' })
        } else if (b.choose === 'skip')
          Object.assign(s, { state: 'skipped', needs: undefined, result: 'skipped by you' })
        else Object.assign(s, { state: 'pending', needs: undefined, attempt: s.attempt + 1 })
        c.retried = true
        c.status = 'running'
        c.note = undefined
        tick(c)
        return (json(res, view(c)), true)
      }
      if (s.needs.kind === 'cap') {
        if (!(b.raiseUsd > 0) && !(b.raiseRuns > 0)) return refuse('raise', 'Say how much to raise', 400)
        c.usd += b.raiseUsd ?? 0
        c.runs += b.raiseRuns ?? 0
        c.raised = true
        s.state = 'pending'
      } else if (s.needs.kind === 'ask') {
        if (!String(b.answer ?? '').trim()) return refuse('answer', 'An answer is needed', 400)
        Object.assign(s, { state: 'done', result: String(b.answer).trim() })
      } else Object.assign(s, { state: 'pending', pressed: true })
      s.needs = undefined
      c.status = 'running'
      c.note = undefined
      tick(c)
      return (json(res, view(c)), true)
    }
    if (action === 'stop' && post) {
      const ended = c.steps.filter((s) => s.state === 'running' && s.run).map((s) => s.run)
      for (const s of c.steps)
        if (!['done', 'failed', 'skipped'].includes(s.state))
          Object.assign(s, { state: 'skipped', needs: undefined, waitingOn: undefined, result: 'stopped' })
      c.stopped = {
        at: Date.now(),
        cancelled: ended,
        notUndone: c.started.length ? [`Reply already posted on ${c.targets.prs?.[0] ?? 'acme/app#104'}`] : [],
      }
      c.status = 'stopped'
      c.note = undefined
      c.updated = Date.now()
      return (json(res, view(c)), true)
    }
    if (action === 'plan' && put) {
      if (!advanced()) return refuse('advanced', 'This is an Advanced setting', 403)
      const by = new Map(c.steps.map((s) => [s.id, s]))
      const next = []
      for (const sp of b.steps ?? []) {
        if (!KINDS.includes(sp.kind)) return refuse('invalid-plan', `${sp.id}: unknown step kind`, 400)
        const old = by.get(sp.id)
        if (old && old.state !== 'pending') next.push(old)
        else next.push({ ...step(sp.id, sp.kind, sp.args ?? {}, sp.after ?? []) })
      }
      for (const o of c.steps)
        if (o.state !== 'pending' && !next.includes(o)) return refuse('frozen', `${o.id} started: it cannot go`, 409)
      c.steps = next
      c.updated = Date.now()
      return (json(res, view(c)), true)
    }
    if (action === 'caps' && put) {
      if (!advanced()) return refuse('advanced', 'This is an Advanced setting', 403)
      if (b.usd !== undefined) c.usd = b.usd
      if (b.runs !== undefined) c.runs = b.runs
      c.updated = Date.now()
      return (json(res, view(c)), true)
    }
    return false
  }
}
