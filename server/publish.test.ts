// "Agents may publish" (publish.ts): off, nothing an agent or an automation does leaves the machine; your click is the
// grant for the one operation it starts; on, what you started by talking is published when it ends. No network here:
// every sender refuses before it would send, and the wrappers run against a fake gh and git.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hono } from 'hono'
import { state } from './store.ts'
import {
  assertCommand,
  assertMayPublish,
  clickGrants,
  currentGrant,
  forgetOwed,
  ghWrites,
  gitSends,
  isPublishOff,
  mayAuto,
  mayPublish,
  offEnv,
  publishOn,
  publishWhenDone,
  waitingForPublish,
  withGrant,
} from './publish.ts'
import { gateEnv, GH_RO, GIT_RO, writeGate } from './gate.ts'
import { HOOKS_DIR } from './paths.ts'
import { ghCall, ghSend, graphql } from './github.ts'
import { gql } from './linear.ts'
import { linearWrites, offDeny } from './launch.ts'
import { withoutPublishing } from './providers.ts'
import { jobEnv, runCheck } from './watch.ts'
import { place } from './machines.ts'
import { machines } from './machines.ts'
import { settingsRoutes } from './routes/settings.ts'

const settings = state.settings as typeof state.settings & { publish?: unknown; publishGate?: unknown }
const off = () => {
  delete settings.publishGate
  delete settings.publish
}
const on = () => {
  delete settings.publishGate
  settings.publish = true
}

test('missing, unknown or unreadable is off; only true is on', () => {
  off()
  assert.equal(publishOn(), false)
  for (const v of ['yes', 1, 'true', null, {}] as unknown[]) {
    ;(settings as { publish?: unknown }).publish = v
    assert.equal(publishOn(), false, String(v))
  }
  settings.publish = true
  assert.equal(publishOn(), true)
  off()
})

test('enforced by default; publishGate false (the way back) lets everything publish, as before', () => {
  off()
  assert.equal(mayPublish(undefined), false)
  settings.publishGate = false
  assert.equal(mayPublish(undefined), true)
  assert.doesNotThrow(() => assertMayPublish('a push'))
  off()
})

test('off: every sender refuses before it sends', async () => {
  off()
  const refused = async (f: () => Promise<unknown>) => {
    await assert.rejects(
      f,
      (e) => isPublishOff(e) && /^Publishing is off: .+ was not sent\.$/.test((e as Error).message),
    )
  }
  await refused(() => ghSend('POST', '/repos/o/r/issues', { title: 'x' }))
  await refused(() => ghCall('POST', '/repos/o/r/hooks/1/pings'))
  await refused(() => ghCall('DELETE', '/repos/o/r/hooks/1'))
  await refused(() => graphql('mutation($i: X!) { addComment(input: $i) { clientMutationId } }', {}))
  await refused(() => gql('mutation($i: IssueCreateInput!) { issueCreate(input: $i) { success } }', {}))
  assert.throws(() => assertCommand('git', ['push', 'origin', 'x']), isPublishOff)
  assert.throws(
    () => assertCommand('git', ['-c', 'core.hooksPath=/dev/null', 'push', '--force-with-lease=a:b', 'origin', 'x']),
    isPublishOff,
  )
  assert.throws(() => assertCommand('gh', ['pr', 'ready', '1', '-R', 'o/r']), isPublishOff)
  assert.throws(
    () => assertCommand('gh', ['api', '-X', 'POST', 'repos/o/r/pulls/1/requested_reviewers', '-f', 'reviewers[]=a']),
    isPublishOff,
  )
  assert.throws(() => assertCommand('gh', ['stack', 'link', '1', '2']), isPublishOff)
  // reads go on
  assert.doesNotThrow(() => assertCommand('git', ['fetch', '-q', 'origin']))
  assert.doesNotThrow(() => assertCommand('gh', ['run', 'list', '-R', 'o/r']))
  assert.doesNotThrow(() => assertCommand('gh', ['api', 'repos/o/r/pulls/1', '--jq', '.stack.number']))
})

test('a grant passes exactly the operation its click started, and only for its repository', async () => {
  off()
  let inside = false,
    beside = true,
    after = true
  const op = withGrant(
    'Publish',
    async () => {
      await new Promise((r) => setTimeout(r, 5))
      inside = mayPublish()
      return currentGrant()?.what
    },
    { repo: 'o/r' },
  )
  // the same moment, outside the click's call chain: not granted
  beside = mayPublish()
  assert.equal(await op, 'Publish')
  after = mayPublish()
  assert.deepEqual([inside, beside, after], [true, false, false])
  withGrant(
    'Publish',
    () => {
      assert.equal(mayPublish(currentGrant(), 'o/r'), true)
      assert.equal(mayPublish(currentGrant(), 'o/other'), false) // another repository's write isn't this click's
      assert.doesNotThrow(() => assertCommand('git', ['push', 'origin', 'x'])) // the click's own push
    },
    { repo: 'o/r' },
  )
})

test('an automatic path is held, remembered as waiting, and logged once', () => {
  off()
  forgetOwed()
  assert.equal(mayAuto('align:o/r:1', 'aligning the stack'), false)
  assert.equal(mayAuto('align:o/r:1', 'aligning the stack'), false)
  assert.deepEqual(
    waitingForPublish().map((x) => x.what),
    ['aligning the stack'],
  )
  on()
  assert.equal(mayAuto('align:o/r:1', 'aligning the stack'), true)
  assert.deepEqual(waitingForPublish(), [])
  off()
})

test('which commands send: git push in every spelling, gh writes; their reads pass', () => {
  for (const a of [
    ['push'],
    ['-C', 'x', 'push'],
    ['-c', 'a=b', 'push'],
    ['push', '--no-verify'],
    ['--git-dir', 'g', 'push'],
    ['send-pack', 'x'],
  ])
    assert.equal(gitSends(a), true, a.join(' '))
  for (const a of [
    ['fetch'],
    ['commit', '-m', 'push'],
    ['rebase', 'origin/main'],
    ['-C', 'push', 'status'],
    ['log', 'push'],
  ])
    assert.equal(gitSends(a), false, a.join(' '))
  for (const a of [
    ['pr', 'create'],
    ['pr', 'comment', '1'],
    ['issue', 'edit', '1'],
    ['api', '-X', 'PATCH', 'x'],
    ['api', 'x', '-f', 'a=b'],
    ['api', 'graphql', '-f', 'query=mutation { x }'],
    ['auth', 'token'],
    ['run', 'rerun', '1'],
    ['release', 'create'],
  ])
    assert.equal(ghWrites(a), true, a.join(' '))
  for (const a of [
    ['pr', 'view', '1'],
    ['api', 'repos/o/r'],
    ['api', '-X', 'GET', 'x', '-f', 'q=1'],
    ['api', 'graphql', '-f', 'query=query { viewer { login } }'],
    ['run', 'list'],
    ['auth', 'status'],
  ])
    assert.equal(ghWrites(a), false, a.join(' '))
})

// --- the wrappers an agent's PATH starts with while publishing is off
function wrapped(script: string, tool: 'gh' | 'git', alias?: string) {
  const ro = mkdtempSync(join(tmpdir(), 'ro-')),
    real = mkdtempSync(join(tmpdir(), 'real-'))
  writeFileSync(join(ro, tool), script)
  chmodSync(join(ro, tool), 0o755)
  // the "real" one says what it was asked; asked for an alias, it answers as git config would
  writeFileSync(
    join(real, tool),
    `#!/bin/sh\nfor a in "$@"; do case "$a" in alias.*) [ "$a" = "alias.${alias ?? '_'}" ] && echo push; exit 0 ;; esac; done\necho "REAL $*"\n`,
  )
  chmodSync(join(real, tool), 0o755)
  return (args: string[]) => {
    const r = spawnSync(join(ro, tool), args, { env: { PATH: `${ro}:${real}:/usr/bin:/bin` }, encoding: 'utf8' })
    return { ok: r.status === 0 && r.stdout.startsWith('REAL'), err: r.stderr }
  }
}

test('gh while publishing is off: each write refused, each read through', () => {
  const gh = wrapped(GH_RO, 'gh')
  const writes = [
    ['pr', 'create', '--fill'],
    ['pr', 'edit', '1', '--base', 'x'],
    ['pr', 'ready', '1'],
    ['pr', 'merge', '1'],
    ['pr', 'close', '1'],
    ['pr', 'reopen', '1'],
    ['pr', 'review', '1', '--approve'],
    ['pr', 'comment', '1', '-b', 'x'],
    ['issue', 'create'],
    ['issue', 'comment', '1'],
    ['issue', 'edit', '1'],
    ['release', 'create', 'v1'],
    ['repo', 'create', 'x'],
    ['repo', 'edit'],
    ['repo', 'delete', 'x'],
    ['workflow', 'run', 'ci'],
    ['run', 'rerun', '1'],
    ['run', 'cancel', '1'],
    ['label', 'create', 'x'],
    ['secret', 'set', 'X'],
    ['gist', 'create', 'f'],
    ['stack', 'link', '1', '2'],
    ['stack', 'submit'],
    ['api', '-X', 'POST', 'repos/o/r/issues'],
    ['api', '--method=PATCH', 'x'],
    ['api', 'repos/o/r/issues', '-f', 'title=x'],
    ['api', 'x', '--input', 'f.json'],
    ['api', 'x', '-Fa=1'],
    ['api', 'graphql', '-f', 'query=mutation { addComment(input: {}) { clientMutationId } }'],
    ['auth', 'token'],
    ['auth', 'status', '--show-token'],
    ['copilot', 'x'],
  ]
  for (const a of writes) {
    const r = gh(a)
    assert.equal(r.ok, false, `gh ${a.join(' ')} should be refused`)
    assert.match(r.err, /Publishing is off/)
  }
  const reads = [
    ['pr', 'view', '1'],
    ['pr', 'list'],
    ['pr', 'diff', '1'],
    ['pr', 'checks', '1'],
    ['pr', 'checkout', '1'],
    ['issue', 'view', '1', '--comments'],
    ['run', 'view', '1', '--log-failed'],
    ['run', 'list'],
    ['repo', 'view'],
    ['api', 'repos/o/r/pulls/1'],
    ['api', '-X', 'GET', 'search/issues', '-f', 'q=x'],
    ['api', 'graphql', '-f', 'query=query { viewer { login } }'],
    ['auth', 'status'],
    ['search', 'prs', 'x'],
    ['stack', 'view'],
  ]
  for (const a of reads) assert.equal(gh(a).ok, true, `gh ${a.join(' ')} should go through`)
})

test('git while publishing is off: push refused in every spelling, an alias for it too; the rest through', () => {
  const git = wrapped(GIT_RO, 'git', 'ship')
  for (const a of [
    ['push'],
    ['push', '--no-verify'],
    ['-C', 'x', 'push'],
    ['-c', 'a=b', 'push', 'origin', 'HEAD'],
    ['-c', 'core.hooksPath=', 'push'],
    ['--git-dir=g', 'push'],
    ['send-pack', 'x'],
    ['http-push', 'x'],
    ['-c', 'alias.p=push', 'p'],
    ['ship'],
    ['lfs', 'push', 'origin'],
  ]) {
    const r = git(a)
    assert.equal(r.ok, false, `git ${a.join(' ')} should be refused`)
    assert.match(r.err, /Publishing is off/)
  }
  for (const a of [
    ['fetch', 'origin'],
    ['commit', '-m', 'push it later'],
    ['rebase', 'origin/main'],
    ['-C', 'x', 'status'],
    ['update-ref', 'refs/concierge/fix/b', 'HEAD'],
    ['log', '--oneline'],
    ['st'],
  ])
    assert.equal(git(a).ok, true, `git ${a.join(' ')} should go through`)
})

test('a run without the right: bin-ro first, CONCIERGE_PUBLISH=0, and its pre-push refuses as a second line', async () => {
  await writeGate()
  const no = gateEnv({ PATH: '/usr/bin:/bin' }, false),
    yes = gateEnv({ PATH: '/usr/bin:/bin' }, true)
  assert.equal(no.PATH!.split(':')[0], join(HOOKS_DIR, 'bin-ro'))
  assert.equal(no.CONCIERGE_PUBLISH, '0')
  assert.ok(!yes.PATH!.includes('bin-ro'))
  assert.equal(yes.CONCIERGE_PUBLISH, '1')
  // a PATH that had bin-ro (a job a run started) gets the right of this launch, not the one before
  assert.ok(!gateEnv(no, true).PATH!.includes('bin-ro'))
  const r = spawnSync(join(HOOKS_DIR, 'pre-push'), ['origin', 'x'], {
    env: { ...process.env, CONCIERGE_PUBLISH: '0' },
    input: '',
    encoding: 'utf8',
  })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /Publishing is off/)
})

test('off: the run gets no service key it would only write with; GitHub and the sign-in stay', () => {
  const e = offEnv({
    LINEAR_API_KEY: 'l',
    SENTRY_AUTH_TOKEN: 's',
    SLACK_BOT_TOKEN: 'k',
    CONCIERGE_BANK_X: 'b',
    GITHUB_TOKEN: 'g',
    GH_TOKEN: 'g',
    CLAUDE_CODE_OAUTH_TOKEN: 'c',
    NPM_TOKEN: 'n',
    PATH: '/bin',
  })
  assert.deepEqual(Object.keys(e).sort(), ['CLAUDE_CODE_OAUTH_TOKEN', 'GH_TOKEN', 'GITHUB_TOKEN', 'NPM_TOKEN', 'PATH'])
})

test('flags: every Linear server name in use has every write refused, Sentry its writes, any other connector whole', () => {
  const deny = new Set(offDeny())
  for (const server of ['mcp__linear-key', 'mcp__claude_ai_Linear', 'mcp__plugin_productivity_linear'])
    for (const t of [
      'save_issue',
      'save_comment',
      'create_issue',
      'update_issue',
      'delete_comment',
      'save_document',
      'merge_diff',
    ])
      assert.ok(deny.has(`${server}__${t}`), `${server}__${t}`)
  assert.ok(!deny.has('mcp__claude_ai_Linear__get_issue') && !deny.has('mcp__claude_ai_Linear')) // reads stay
  assert.ok(deny.has('mcp__claude_ai_Sentry__update_issue') && !deny.has('mcp__claude_ai_Sentry'))
  for (const b of ['Bash(git push:*)', 'Bash(gh pr create:*)', 'Bash(gh pr review:*)', 'Bash(*localhost:4747*)'])
    assert.ok(deny.has(b), b)
  // a discussion or the planner: the same Linear names
  assert.ok(linearWrites().includes('mcp__plugin_productivity_linear__save_issue'))
  // Claude Code: the list is added; a tool that takes no list loses the bank instead
  assert.deepEqual(withoutPublishing('claude', ['-p', 'x']).slice(0, 3), ['-p', 'x', '--disallowedTools'])
  assert.deepEqual(withoutPublishing('openai', ['-p', 'x', '--mcp-config', '/bank.json', '--model', 'm']), [
    '-p',
    'x',
    '--model',
    'm',
  ])
})

test('Linear: a run that may not publish is allowed its reads by name and nothing else of it', () => {
  const allowed = (args: string[]) => {
    const a = args.slice(args.indexOf('--allowedTools') + 1)
    return a.slice(
      0,
      a.findIndex((x) => x.startsWith('--')),
    )
  }
  const got = allowed(
    withoutPublishing('claude', [
      '-p',
      '--allowedTools',
      'Read',
      'mcp__claude_ai_Linear',
      'mcp__linear-key__*',
      'mcp__linear__save_issue',
      'mcp__linear__CreateIssue',
      'mcp__linear__get_issue',
      '--model',
      'm',
    ]),
  )
  assert.ok(got.includes('Read') && got.includes('mcp__linear__get_issue'))
  for (const s of ['mcp__claude_ai_Linear', 'mcp__linear-key'])
    for (const t of ['get_issue', 'ListIssues', 'RetrieveEntities']) assert.ok(got.includes(`${s}__${t}`), `${s}__${t}`)
  // no whole server, no write, in either spelling; a tool nobody has listed is not allowed either
  const linear = got.filter((t) => /linear/i.test(t))
  assert.ok(
    linear.every((t) =>
      /__(get_|list_|search_|extract_|Get|List|Search|Retrieve|Describe|Query|Read|View|Extract|Aggregate|Check)/.test(
        t,
      ),
    ),
  )
  // where the account's own settings allow the server, the refusal by verb still holds, and never covers a read
  const verbs = offDeny()
    .filter((d) => d.startsWith('mcp__claude_ai_Linear__') && d.endsWith('*'))
    .map((d) => d.slice(0, -1))
  for (const t of [
    'CreateIssue',
    'UpdateIssue',
    'PostComment',
    'DeleteIssue',
    'MergePullRequest',
    'SubmitPullRequestReview',
    'EnablePullRequestAutoMerge',
  ])
    assert.ok(
      verbs.some((v) => `mcp__claude_ai_Linear__${t}`.startsWith(v)),
      t,
    )
  assert.ok(!linear.some((t) => verbs.some((v) => t.startsWith(v))))
})

test('jobs and watch checks run behind the same gate, with the right the switch gives', async () => {
  off()
  assert.equal(jobEnv({ PATH: '/usr/bin:/bin' }).CONCIERGE_PUBLISH, '0')
  assert.equal((await runCheck('test "$CONCIERGE_PUBLISH" = 0', undefined)).ok, true)
  on()
  assert.equal((await runCheck('test "$CONCIERGE_PUBLISH" = 1', undefined)).ok, true)
  off()
})

test('on: a run you started that ends with fixes is published once; one that started by itself, or while off, is not', async () => {
  on()
  let published = 0
  const seen = new Set<string>()
  const deps = {
    ready: () => true,
    publish: async () => {
      published++
      assert.equal(currentGrant()?.by, 'switch')
    },
    once: (k: string) => !seen.has(k) && !!seen.add(k),
    tries: [1],
  }
  assert.equal(publishWhenDone({ mine: true, done: true, byYou: true }, 'pr:o/r#1:a', deps), true)
  assert.equal(publishWhenDone({ mine: true, done: true, byYou: true }, 'pr:o/r#1:a', deps), true) // the same run's end read twice
  assert.equal(publishWhenDone({ mine: true, done: true, byYou: false }, 'pr:o/r#1:b', deps), false) // auto-started
  assert.equal(publishWhenDone({ mine: false, done: true, byYou: true }, 'pr:o/r#2:a', deps), false) // someone else's PR
  assert.equal(publishWhenDone({ mine: true, done: true, byYou: true, clicked: true }, 'pr:o/r#1:c', deps), false) // a publish click's own run
  await new Promise((r) => setTimeout(r, 30))
  assert.equal(published, 1)
  // fixes collected late: it looks again
  let ready = false
  publishWhenDone({ mine: true, done: true, byYou: true }, 'pr:o/r#3:a', {
    ...deps,
    ready: () => ready,
    tries: [1, 20],
  })
  setTimeout(() => {
    ready = true
  }, 5)
  await new Promise((r) => setTimeout(r, 60))
  assert.equal(published, 2)
  off()
  assert.equal(publishWhenDone({ mine: true, done: true, byYou: true }, 'pr:o/r#4:a', deps), false)
})

test('your click on a publishing route is its grant; a script without a browser’s request, or another route, is not', async () => {
  off()
  const app = new Hono().basePath('/api')
  clickGrants(app)
  app.post('/prs/:id/publish', (c) =>
    c.json({ may: mayPublish(currentGrant(), 'o/r'), other: mayPublish(currentGrant(), 'x/y') }),
  )
  app.post('/prs/:id/reply', (c) => c.json({ may: mayPublish() }))
  const post = async (path: string, browser: boolean) =>
    (await app.request(path, { method: 'POST', headers: browser ? { 'sec-fetch-mode': 'cors' } : {} })).json()
  assert.deepEqual(await post('/api/prs/o%2Fr%2312/publish', true), { may: true, other: false })
  assert.deepEqual(await post('/api/prs/o%2Fr%2312/publish', false), { may: false, other: false }) // an agent's curl
  assert.deepEqual(await post('/api/prs/o%2Fr%2312/reply', true), { may: false }) // words, not a publishing click
})

test('the switch: an old page leaves it as it is, off is immediate, on only from a page', async () => {
  off()
  const app = new Hono()
  const deps = {
    doPoll: () => {},
    pollTickets: () => {},
    allowClone: () => {},
    alignLater: () => {},
    setupView: async () => ({}),
    healthView: () => ({ publish: publishOn() }),
  } as unknown as Parameters<typeof settingsRoutes>[1]
  settingsRoutes(app, deps)
  const post = (body: object, browser = true) =>
    app.request('/settings', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(browser && { 'sec-fetch-mode': 'cors' }) },
      body: JSON.stringify(body),
    })
  // an older page's body (no publish): accepted, and the switch stays off
  assert.equal((await post({ maxJobs: 2 })).status, 200)
  assert.equal(publishOn(), false)
  assert.equal((await post({ publish: true }, false)).status, 403) // a script asking for it
  assert.equal(publishOn(), false)
  assert.equal((await post({ publish: true })).status, 200)
  assert.equal(publishOn(), true)
  assert.equal((await post({ publish: false }, false)).status, 200) // off from anywhere
  assert.equal(publishOn(), false)
  assert.equal((await post({ publish: 'yes' })).status, 400)
  assert.equal(publishOn(), false)
})

test('fleet: while off, no run goes to a machine whose build does not hold it to the switch', () => {
  machines.clear()
  machines.set('old', {
    name: 'old',
    base: 'http://old:4748',
    seen: 0,
    status: { name: 'old', slots: 4, running: 0, freeMb: 9000, takes: ['review'] },
  })
  machines.set('new', {
    name: 'new',
    base: 'http://new:4748',
    seen: 0,
    status: { name: 'new', slots: 1, running: 0, freeMb: 9000, takes: ['review', 'publish-gate'] },
  })
  const full = { running: 9, slots: 1, freeMb: 9000 }
  assert.equal(place(undefined, full, new Map(), undefined, undefined, false, false), 'old') // on, or dormant: the roomiest
  assert.equal(place(undefined, full, new Map(), undefined, undefined, false, true), 'new')
  assert.equal(place('old', full, new Map(), undefined, undefined, false, true), 'new') // not even where it ran before
  machines.delete('new')
  assert.equal(place(undefined, full, new Map(), undefined, undefined, false, true), undefined) // held here until room
  machines.clear()
})

// keep the sender list honest: a new execFile of gh or git that writes must go through assertCommand (a cheap scan)
test('every server spawn of a git push or a gh write asks the switch first', () => {
  const out = execFileSync(
    'grep',
    [
      '-rn',
      '-E',
      "'push', ['`]|'(pr|issue)', '(create|edit|ready|merge|comment|close)'|'stack', 'link'|requested_reviewers",
      'server',
      '--include=*.ts',
    ],
    { cwd: join(import.meta.dirname, '..'), encoding: 'utf8' },
  )
  const lines = out.split('\n').filter((l) => l && !l.includes('.test.ts'))
  // each file here runs them through a sender that asks first (assertCommand in actions.ts sh, land.ts run, app/alertsFeed.ts
  // forcePush and app/logins.ts rerequestReviews, setup.ts takeOff, issues.ts run); explain.ts and facts.ts only name the word
  const guarded = [
    'server/actions.ts',
    'server/worktree/land.ts',
    'server/worktree/restack.ts',
    'server/app/logins.ts',
    'server/app/alertsFeed.ts',
    'server/setup.ts',
    'server/issues.ts',
    'server/publish.ts',
    'server/facts.ts',
    'server/explain.ts',
    'server/skillCommit.ts',
  ]
  for (const l of lines)
    assert.ok(
      guarded.some((f) => l.startsWith(f)),
      `an outward command outside the guarded senders: ${l.slice(0, 160)}`,
    )
})
