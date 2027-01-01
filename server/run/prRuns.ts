import { levelNote } from '../level.ts'
// --- visuals: a PR's screens, before and after (visuals.ts) ------------------------------------------------------------
import { graphFact, want as wantGraph } from '../codeGraph.ts'
import { slot } from '../roles.ts'
import { knownNow, reach } from '../launch.ts'
import { allowedFor, askWatch, kindOfJob, type RunKind } from '../connectorSets.ts'
import { skillsOut, skillWatch } from '../skillSets.ts'
import { UNTRUSTED_NOTE, untrustedEnv } from '../untrusted.ts'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { handGoalSettings, handoversIn } from '../exec.ts'
import { fill } from '../config.ts'
import {
  baselineId,
  boardPrompt,
  capturePrompt,
  chatPrompt,
  hasSet,
  setsOf,
  setupPrompt,
  shotsDir,
  slugOf,
  VISUALS_DIR,
  type ChatView,
} from '../visuals.ts'
import { tokensFor } from '../tokens.ts'
import {
  config,
  isFollowUp,
  type Job,
  type JobState,
  MAX_CONTINUES,
  save,
  slow,
  state,
  type JobKind,
  type Pr,
  addSpend,
  runCap,
} from '../store.ts'
import { authFailed, cantPay, checkClaudeAuth } from '../claudeLogin.ts'
import { missingOn } from '../connections.ts'
import { markUsed, skillsIn, skillsNote } from '../orgSkills.ts'
import { normsNote } from '../norms.ts'
import { reviewIn } from '../setup.ts'
import { noCrit, NO_CRIT_INSTRUCTIONS, NO_CRIT_REVISE, ownReviewKey } from '../crit.ts'
import { directionNote } from '../stackDirection.ts'
import { brief, capOf, keepSession, likelyRoute, modelOf, routeReply } from '../replyRoute.ts'
import {
  accountOf,
  available,
  PICK_FLAG,
  kindOf,
  limitUntil,
  markLimited,
  providerFor,
  spawnAgent,
  tokensOf,
  type ProviderId,
  type Work,
} from '../providers.ts'
import { agentNameOfKind } from '../agentName.ts'
import type { Pick } from '../modelChoice.ts'
import { eventsSync, eventsWritten, transition } from '../lifecycle.ts'
import { fleet } from '../fleet.ts'
import { scrub } from '../scrub.ts'
import { busyUnder, newRun, watch as watchBackground } from '../background.ts'
import { lookAt, machines, markFull, onRoom, signInFor, token, whyNowhere } from '../machines.ts'
import { brokenCli, mayHeal, type Repaired } from '../cliRepair.ts'
import { remoteAgent } from '../worker.ts'
import { byYou, launched } from '../launches.ts'
import { recordReplies, repliesIn } from '../replies.ts'
import { conclude, threadsIn } from '../threads.ts'
import { applyNotes, notesIn } from '../notes.ts'
import { CORRECTIONS_NOTE } from '../corrections.ts'
import { WATCH_NOTE, watchesIn } from '../watch.ts'
import { retryDelay, whyEnded } from '../outcome.ts'
import { limitHit, refusedForLimit } from '../usage.ts'
import { keptMethod, missing, skillBody, skillFor } from '../method.ts'
import { askBlock, cardsIn, DECIDE_NOTE } from '../next.ts'
import { unreadAnswer } from '../errors.ts'
import { contractNote } from '../skillContracts.ts'
import { stackNote } from '../side.ts'
import { sideOnlyEnv } from '../gate.ts'
import { WT_NOTE } from '../worktree/pool.ts'
import { gateOn, mayPublish, noGrant, OFF_NOTE, ON_NOTE, publishOn } from '../publish.ts'
import * as times from '../startTimes.ts'
import { nowStopping } from './base.ts'
import { taskLine } from '../skillEval.ts'
import {
  ENDS,
  answerOf,
  REVIEW_NOTE,
  append,
  bus,
  children,
  orphaned,
  continuePrompt,
  finalWords,
  logFile,
  note,
  parseLine,
  queues,
  refusalsOf,
  resultIn,
  reviewOnly,
  short,
  stamper,
  stopping,
  useFrom,
  usedBy,
} from './base.ts'
import { devlogArgs, devlogs, runKey } from './execRuns.ts'
import { type Ended, HANG_MS, HARD_HANG_MS, HUNG, STALL_MS, WAIT_MS } from './oneRun.ts'
import {
  CRIT_URL,
  LABEL,
  RUN_TESTS,
  SHUT_OUT_MS,
  cliBroken,
  cliWhere,
  collectFixes,
  isClaudeCode,
  later,
  linkNote,
  moving,
  netNote,
  pausedBy,
  pausedNote,
  pump,
  redirected,
  repairCli,
  runningOn,
  startOver,
  whyNot,
  workCapped,
} from './orchestrator.ts'
import { cancelled, paused, remember } from './sessions.ts'
import { UNTRUSTED_ARGS } from '../untrusted.ts'
import { onText } from '../chunks.ts'

export const visualsKey = (pr: Pr) => `visuals:${pr.id}`
/**
 * Capture a PR's screens: now (Capture now), on its own (a new commit on a PR that changes what people see), or because
 * you said something about them, which goes on in the agent's own session. While one runs, your words reach it at once.
 */
export function enqueueVisuals(pr: Pr, o: { said?: string; auto?: boolean } = {}): 'queued' | 'told' | 'busy' | 'no' {
  if (!config.repos[pr.repo] || pr.closed) return 'no'
  const t = pr.visuals,
    key = visualsKey(pr)
  if (t?.state === 'running') {
    if (!o.said) return 'busy'
    const how = tell(key, o.said, () => {
      enqueueVisuals(pr, { said: o.said })
    })
    if (how === 'idle') {
      enqueueAgain(pr, o)
      return 'queued'
    }
    return 'told'
  }
  if (t?.state === 'queued') {
    if (o.said) {
      t.said = [t.said, o.said].filter(Boolean).join('\n\n')
      note(key, { at: new Date().toISOString(), kind: 'you', text: o.said })
      save()
      bus.emit('change')
    }
    return o.said ? 'told' : 'busy'
  }
  enqueueAgain(pr, o)
  return 'queued'
}
export function enqueueAgain(pr: Pr, o: { said?: string; auto?: boolean }) {
  const prev = pr.visuals
  pr.visuals = {
    state: 'queued',
    headSha: pr.headSha,
    queuedAt: new Date().toISOString(),
    ...(o.said && { said: o.said }),
    ...(o.auto && { auto: true }),
    ...(prev?.sessionId && { sessionId: prev.sessionId }),
    ...(prev?.machine && { machine: prev.machine }),
    ...(prev?.provider && { provider: prev.provider }),
  }
  save()
  bus.emit('change')
  pump()
}
/** Stop a capture that is queued or running. */
export function cancelVisuals(pr: Pr) {
  const t = pr.visuals
  if (!t) return
  if (t.state === 'queued') {
    t.state = 'cancelled'
    t.endedAt = new Date().toISOString()
    save()
    bus.emit('change')
    return
  }
  byYou(() => children.get(visualsKey(pr))?.kill('SIGTERM'))
}

/** A Design method as your skill says it (Settings → Skills), when it is installed here. */
/** A run that can't start: failed at once, with why, and nothing spawned. */
function failNow(t: { state: string; error?: string; endedAt?: string }, why: string) {
  Object.assign(t, { state: 'failed', error: why, endedAt: new Date().toISOString() })
  save()
  bus.emit('change')
}
export const how = (f: 'visuals' | 'blueprint' | 'storybook') => skillBody(skillFor(f)).catch(() => undefined)

export async function startVisuals(pr: Pr, on?: string) {
  const t = pr.visuals!,
    key = visualsKey(pr),
    now = new Date().toISOString()
  const method = await how('visuals')
  // no skill here: the run doesn't start, and says which skill to install (as every feature does: method.ts)
  if (!method) return failNow(t, missing('visuals'))
  const where = on ?? fleet.machine
  // your words go on in the agent's own session, where it ran before; anywhere else it starts over with them
  const again = !!t.sessionId && !!t.said && (!t.machine || t.machine === where)
  const sid = again ? t.sessionId! : randomUUID()
  Object.assign(t, {
    state: 'running',
    startedAt: now,
    endedAt: undefined,
    error: undefined,
    costUsd: undefined,
    summary: undefined,
    headSha: pr.headSha,
    sessionId: sid,
    machine: where,
    provider: t.provider ?? providerFor('review', pr.repo),
  })
  note(key, {
    at: now,
    kind: 'section',
    text: t.auto ? `Visuals · new commit ${pr.headSha.slice(0, 7)}` : `Visuals · ${pr.headSha.slice(0, 7)}`,
  })
  if (t.said) note(key, { at: now, kind: 'you', text: t.said })
  if (on) note(key, { at: now, kind: 'event', text: `Runs on ${on}.` })
  save()
  bus.emit('change')
  const out = shotsDir(pr.id, pr.headSha)
  runAgent({
    key,
    label: `Visuals #${pr.number}`,
    kind: 'visuals',
    cwd: config.repos[pr.repo],
    repo: pr.repo,
    on,
    provider: t.provider,
    untrusted: !pr.mine,
    onSession: (id) => {
      if (t.sessionId !== id) {
        t.sessionId = id
        save()
      }
    },
    args: [
      '-p',
      capturePrompt({ pr, out, files: pr.ui?.files ?? [], said: t.said, again, how: method }),
      ...(again ? ['--resume', sid] : ['--session-id', sid]),
      '--output-format',
      'stream-json',
      '--verbose',
      '--allowedTools',
      'Bash',
      'Read',
      'Write',
      'Edit',
      'Glob',
      'Grep',
      '--add-dir',
      VISUALS_DIR,
      '--max-budget-usd',
      '4',
    ],
    onResult: (m) => {
      t.costUsd = m.total_cost_usd ?? 0
      const text = String(m.result ?? '').trim()
      if (m.is_error) t.error = short(text || m.subtype, 400)
      else if (text) t.summary = text.slice(0, 2000)
      save(`prs/${pr.id}`)
    },
    onEnd: (e) => {
      t.endedAt = new Date().toISOString()
      addSpend(t.costUsd ?? 0, t.provider)
      delete t.said // heard: the next words start a turn of their own
      // ran here without saving its images: it didn't capture (another machine's come over by themselves, replica.ts)
      if (!e.cancelled && !t.error && where === fleet.machine && !hasSet(pr.id, t.headSha))
        t.error = 'It ended without saving its screenshots'
      t.state = e.cancelled ? 'cancelled' : t.error ? 'failed' : 'done'
      note(key, {
        at: t.endedAt,
        kind: t.state === 'failed' ? 'error' : 'event',
        text:
          t.state === 'done'
            ? `Captured${t.costUsd ? ` ($${t.costUsd.toFixed(2)})` : ''}.`
            : t.state === 'cancelled'
              ? 'You stopped it.'
              : `It didn't capture: ${t.error}`,
      })
      save()
      bus.emit('change')
      bus.emit('visuals', pr.id)
      pump()
    },
    onError: (err) => {
      Object.assign(t, { state: 'failed', error: err.message, endedAt: new Date().toISOString() })
      note(key, { at: t.endedAt!, kind: 'error', text: `It didn't start: ${err.message}` })
      save()
      bus.emit('change')
      pump()
    },
  })
}

/** Set a repository's Storybook up and take its first shot (setupPrompt); your words reach a running one at once. */
export function enqueueSetup(repo: string, said?: string, board = false): 'queued' | 'told' | 'busy' | 'no' {
  if (!config.repos[repo]) return 'no'
  const all = (state.visualsSetup ??= {}),
    t = all[repo],
    key = `setup:${repo}`
  if (t?.state === 'running') {
    if (!said) return 'busy'
    return tell(key, said, () => {
      enqueueSetup(repo, said)
    }) === 'idle'
      ? 'busy'
      : 'told'
  }
  if (t?.state === 'queued') return 'busy'
  all[repo] = {
    state: 'queued',
    headSha: '',
    queuedAt: new Date().toISOString(),
    ...(said && { said }),
    ...(board && { board }),
    ...(t?.sessionId && { sessionId: t.sessionId }),
    ...(t?.machine && { machine: t.machine }),
    ...(t?.prUrl && { prUrl: t.prUrl }),
  }
  save()
  bus.emit('change')
  pump()
  return 'queued'
}
export function cancelSetup(repo: string) {
  const t = state.visualsSetup?.[repo]
  if (t?.state === 'queued') {
    t.state = 'cancelled'
    save()
    bus.emit('change')
    return
  }
  byYou(() => children.get(`setup:${repo}`)?.kill('SIGTERM'))
}
export async function startSetup(repo: string, on?: string) {
  const t = state.visualsSetup![repo],
    key = `setup:${repo}`,
    now = new Date().toISOString(),
    where = on ?? fleet.machine
  // your words, or the board alone, go on in the session that set it up (it knows the repository), where that ran
  const again = !!t.sessionId && (!!t.said || !!t.board) && t.machine === where
  const last = t.board ? (await setsOf(baselineId(repo)).catch(() => []))[0]?.sha : undefined
  const [setup, map] = await Promise.all([how('storybook'), how('blueprint')])
  if (!map) return failNow(t, missing('blueprint'))
  if (!setup && !t.board) return failNow(t, missing('storybook'))
  const sid = again ? t.sessionId! : randomUUID()
  Object.assign(t, {
    state: 'running',
    startedAt: now,
    endedAt: undefined,
    error: undefined,
    costUsd: undefined,
    summary: undefined,
    sessionId: sid,
    machine: where,
    provider: t.provider ?? providerFor('exec', repo),
  })
  note(key, { at: now, kind: 'section', text: t.board ? `Blueprint for ${repo}` : `Storybook for ${repo}` })
  if (t.said) note(key, { at: now, kind: 'you', text: t.said })
  if (on) note(key, { at: now, kind: 'event', text: `Runs on ${on}.` })
  save()
  bus.emit('change')
  const dir = join(VISUALS_DIR, slugOf(baselineId(repo)))
  runAgent({
    key,
    label: `Storybook ${repo}`,
    kind: 'visuals',
    cwd: config.repos[repo],
    repo,
    on,
    provider: t.provider,
    publish: true, // you started it, and it exists to open the PR that sets Storybook up: your click is its right (publish.ts)
    onSession: (id) => {
      if (t.sessionId !== id) {
        t.sessionId = id
        save()
      }
    },
    args: [
      '-p',
      t.board
        ? boardPrompt({ repo, dir, last, said: t.said, how: map })
        : again
          ? `${t.said}\n\nGo on with the Storybook and its map with that in mind.`
          : setupPrompt({ repo, dir, said: t.said, how: setup!, map }),
      ...(again ? ['--resume', sid] : ['--session-id', sid]),
      '--output-format',
      'stream-json',
      '--verbose',
      '--allowedTools',
      ...config.exec.allowedTools,
      'Bash',
      'Read',
      'Write',
      'Edit',
      'Glob',
      'Grep',
      'Skill',
      '--add-dir',
      VISUALS_DIR,
      '--max-budget-usd',
      '25',
    ],
    onResult: (m) => {
      t.costUsd = m.total_cost_usd ?? 0
      const text = String(m.result ?? '').trim()
      if (m.is_error) t.error = short(text || m.subtype, 400)
      else if (text) t.summary = text.slice(0, 2000)
      const pr = text.match(/^PR (https:\/\/\S+)/m)?.[1]
      if (pr) t.prUrl = pr
      save(`visualsSetup/${repo}`)
    },
    onEnd: (e) => {
      t.endedAt = new Date().toISOString()
      addSpend(t.costUsd ?? 0, t.provider)
      delete t.said
      const wasBoard = !!t.board
      delete t.board
      t.state = e.cancelled ? 'cancelled' : t.error ? 'failed' : 'done'
      note(key, {
        at: t.endedAt,
        kind: t.state === 'failed' ? 'error' : 'event',
        text:
          t.state === 'done'
            ? wasBoard
              ? 'The blueprint is made.'
              : `Storybook set up${t.prUrl ? `: ${t.prUrl}` : ''}, and its first shot taken.`
            : t.state === 'cancelled'
              ? 'You stopped it.'
              : `It didn't finish: ${t.error}`,
      })
      save()
      bus.emit('change')
      bus.emit('visuals', repo)
      pump()
    },
    onError: (err) => {
      Object.assign(t, { state: 'failed', error: err.message, endedAt: new Date().toISOString() })
      save()
      bus.emit('change')
      pump()
    },
  })
}

/** What you say in Design's Components or Tokens view: its own conversation about the repository; your words reach a running one at once. */
export function enqueueChat(view: ChatView, repo: string, said: string): 'queued' | 'told' | 'busy' | 'no' {
  if (!config.repos[repo]) return 'no'
  const all = (state.designChats ??= {}),
    id = `${view}:${repo}`,
    t = all[id],
    key = `design-${id}`
  if (t?.state === 'running')
    return tell(key, said, () => {
      enqueueChat(view, repo, said)
    }) === 'idle'
      ? 'busy'
      : 'told'
  if (t?.state === 'queued') {
    t.said = t.said ? `${t.said}\n\n${said}` : said
    note(key, { at: new Date().toISOString(), kind: 'you', text: said })
    save()
    return 'told'
  }
  all[id] = {
    state: 'queued',
    headSha: '',
    queuedAt: new Date().toISOString(),
    said,
    ...(t?.sessionId && { sessionId: t.sessionId }),
    ...(t?.machine && { machine: t.machine }),
    ...(t?.prUrl && { prUrl: t.prUrl }),
  }
  note(key, { at: all[id].queuedAt, kind: 'you', text: said })
  save()
  bus.emit('change')
  pump()
  return 'queued'
}
export function cancelChat(view: ChatView, repo: string) {
  const t = state.designChats?.[`${view}:${repo}`]
  if (t?.state === 'queued') {
    t.state = 'cancelled'
    save()
    bus.emit('change')
    return
  }
  byYou(() => children.get(`design-${view}:${repo}`)?.kill('SIGTERM'))
}
/** What Design read of a repository, for its Components or Tokens conversation: the components the map found, or each app's tokens. */
export async function chatContext(view: ChatView, repo: string): Promise<string> {
  if (view === 'tokens') {
    const { books } = await tokensFor(repo)
    if (!books.length) return 'No tokens read yet (no built Storybook with a stylesheet): read them from the code.'
    return books
      .map(
        (b) =>
          `${b.book} (themes: ${b.themes.join(', ')}):\n${b.tokens
            .map(
              (t) =>
                `  ${t.name} [${t.kind}] ${Object.entries(t.values)
                  .map(([th, v]) => `${th}=${v}`)
                  .join(' ')} · read ${t.uses}×`,
            )
            .join('\n')}`,
      )
      .join('\n\n')
      .slice(0, 12_000)
  }
  const set = (await setsOf(baselineId(repo)).catch(() => []))[0]
  const parts = set?.impact?.changed ?? []
  if (!parts.length) return 'No components read yet: find them in the code and its stories.'
  const on = (name: string) => set!.shots.filter((x) => x.domain && x.marks?.some((m) => m.part === name)).length
  return parts
    .map((c) => `  ${c.name} (${c.kind}) ${c.file} · on ${on(c.name)} of the map's screens`)
    .join('\n')
    .slice(0, 12_000)
}
export async function startChat(view: ChatView, repo: string, on?: string) {
  const id = `${view}:${repo}`,
    t = state.designChats![id],
    key = `design-${id}`,
    now = new Date().toISOString(),
    where = on ?? fleet.machine
  const again = !!t.sessionId && t.machine === where
  const said = t.said ?? ''
  const sid = again ? t.sessionId! : randomUUID()
  Object.assign(t, {
    state: 'running',
    startedAt: now,
    endedAt: undefined,
    error: undefined,
    costUsd: undefined,
    summary: undefined,
    sessionId: sid,
    machine: where,
    provider: t.provider ?? providerFor('exec', repo),
  })
  if (on) note(key, { at: now, kind: 'event', text: `Runs on ${on}.` })
  save()
  bus.emit('change')
  const prompt = again ? said : chatPrompt({ view, repo, said, context: await chatContext(view, repo) })
  runAgent({
    key,
    label: `${view === 'tokens' ? 'Tokens' : 'Components'} ${repo}`,
    kind: 'visuals',
    cwd: config.repos[repo],
    repo,
    on,
    provider: t.provider,
    publish: true, // your words in Design's conversation, which opens its change as a PR: your click is its right (publish.ts)
    onSession: (x) => {
      if (t.sessionId !== x) {
        t.sessionId = x
        save()
      }
    },
    args: [
      '-p',
      prompt,
      ...(again ? ['--resume', sid] : ['--session-id', sid]),
      '--output-format',
      'stream-json',
      '--verbose',
      '--allowedTools',
      ...config.exec.allowedTools,
      'Bash',
      'Read',
      'Write',
      'Edit',
      'Glob',
      'Grep',
      'Skill',
      '--add-dir',
      VISUALS_DIR,
      '--max-budget-usd',
      '10',
    ],
    onResult: (m) => {
      t.costUsd = m.total_cost_usd ?? 0
      const text = String(m.result ?? '').trim()
      if (m.is_error) t.error = short(text || m.subtype, 400)
      else if (text) t.summary = text.slice(0, 2000)
      const pr = text.match(/^PR (https:\/\/\S+)/m)?.[1]
      if (pr) t.prUrl = pr
      save(`designChats/${id}`)
    },
    onEnd: (e) => {
      t.endedAt = new Date().toISOString()
      addSpend(t.costUsd ?? 0, t.provider)
      delete t.said
      t.state = e.cancelled ? 'cancelled' : t.error ? 'failed' : 'done'
      if (t.state !== 'done')
        note(key, {
          at: t.endedAt,
          kind: t.state === 'failed' ? 'error' : 'event',
          text: t.state === 'cancelled' ? 'You stopped it.' : `It didn't finish: ${t.error}`,
        })
      save()
      bus.emit('change')
      pump()
    },
    onError: (err) => {
      Object.assign(t, { state: 'failed', error: err.message, endedAt: new Date().toISOString() })
      note(key, { at: t.endedAt!, kind: 'error', text: `It didn't start: ${err.message}` })
      save()
      bus.emit('change')
      pump()
    },
  })
}

// each run's right to publish as it started (publish.ts), for the page: a run keeps the right it started with
export const rights = new Map<string, boolean>()
export const runRight = (key: string): boolean | undefined => rights.get(key)
export function runAgent(o: {
  key: string
  label: string
  args: string[]
  cwd: string
  on?: string // another machine runs it (machines.ts): its worker gets the same arguments
  provider?: ProviderId // who runs it (none: Claude)
  onSession?: (id: string) => void // the provider named its session (Codex picks its own id)
  onMessage?: (m: any, line: string) => void // each stream line, parsed, before the feed gets it
  onResult: (r: any) => void // the run's result event (cost, denials, its final words)
  onEnd: (e: Ended) => void // the process is gone, and the server isn't going down
  onError: (e: Error) => void
  repo?: string // the repository it works in: its workspace decides which connections it may use (launch.ts reach)
  sideOnly?: boolean // a stacked PR of yours: its pushes may go to side branches only, the land alone moves the PR (gate.ts)
  untrusted?: boolean // it reads work by someone else (their PR): its secrets kept to what it needs, and its tools fenced (untrusted.ts)
  publish?: boolean // a publishing click started it (Post, Approve, Publish, a Go's push, a Storybook PR): it may publish whatever the switch says (publish.ts)
  onNote?: boolean // you started it by talking: with publishing on, it is told Concierge publishes what it marks (publish.ts ON_NOTE)
  kind?: RunKind // what kind of run it is: its set of connectors in its repository (connectorSets.ts); none: every one
}) {
  noGrant(() => runAgentNow(o))
}
export function runAgentNow(o: Parameters<typeof runAgent>[0]) {
  newRun(o.key) // what ended in the background before is history; what still runs stays in view
  // Claude: the prompt goes in on stdin, which stays open until the run's last result: a nudge can join it mid-run
  // (tell()). Codex takes its prompt once: words for it wait until it ends
  const provider = o.provider ?? 'claude'
  // may it publish (publish.ts)? Decided here, once, for wherever it runs: the switch, or the click that started it
  const publish = mayPublish(undefined) || o.publish === true
  rights.set(o.key, publish)
  // (the queue holds such a run before its start, canRun; this is for a start that came by another way, or late)
  if (offHolds(provider, o.publish))
    return o.onError(
      new Error(
        `Publishing is off, and ${accountOf(provider).label} can't be held to reading only (it takes no list of refused tools): this run waits for publishing to be on, or for a Claude account to take it.`,
      ),
    )
  // what it is told about publishing: off, one fixed line on every run
  if (!publish) o = { ...o, args: withNote(o.args, OFF_NOTE) }
  else if (o.onNote && gateOn() && publishOn()) o = { ...o, args: withNote(o.args, `\n\n${ON_NOTE}`) }
  const m = o.on ? machines.get(o.on) : undefined
  // a repository whose runs must start in a folder of it (its own hooks refuse the root): that folder, in whichever checkout
  const sub = o.repo ? config.startIn?.[o.repo] : undefined
  if (sub) o = { ...o, cwd: join(o.cwd, sub) }
  // when it ends, the fixes it marked go into the ledger, collected where it ran (fixes.ts): Publish lands from there
  const began = new Date().toISOString()
  const collected = <P extends { on(e: 'close', f: () => void): unknown }>(child: P) => {
    if (o.repo && config.repos[o.repo]) {
      const repo = o.repo
      child.on('close', () => {
        const own = state.prs[o.key]
        void collectFixes(
          repo,
          began,
          o.key,
          m ? { name: m.name, base: m.base } : undefined,
          own?.mine && !own.closed ? [own.head] : [],
        )
      })
    }
    return child
  }
  // its words for the register of what is at work (launches.ts): a capture or a setup is named by them. Said of its own
  // process only: a quick call made as it speaks or ends (a summary, a verdict) is no agent at work
  const work = { label: o.label }
  // one on another machine is in this machine's register too (launches.ts): it is this one that has the run
  const registered = (child: ReturnType<typeof remoteAgent>) => {
    const ended = launched({ purpose: 'agent', provider, key: o.key, work, out: child.stdout, busy: child.busy, child })
    child.once('close', () => ended())
    child.once('error', ended)
    return child
  }
  const start = (args: string[], stdin: boolean) =>
    m
      ? collected(
          registered(
            remoteAgent(m.name, m.base, token(), {
              provider,
              args,
              cwd: o.cwd,
              stdin,
              label: o.label,
              untrusted: o.untrusted,
              sideOnly: o.sideOnly,
              runFor: o.key,
              publish,
            }),
          ),
        )
      : collected(
          spawnAgent(provider, o.untrusted ? [...args, ...UNTRUSTED_ARGS] : args, {
            cwd: o.cwd,
            stdin,
            purpose: 'agent',
            publish,
            runFor: o.key,
            work,
            env: {
              ...(o.untrusted ? untrustedEnv() : o.sideOnly ? sideOnlyEnv() : process.env),
              CONCIERGE_RUN_FOR: o.key,
            },
          }),
        )
  // its part of the connection bank (bank.ts): every run, on whichever account. Not a review of someone else's PR,
  // which is kept away from your keys
  // what it may reach (launch.ts): every connection in for agents and its workspace; someone else's PR, none of the bank
  const banked = (args: string[]) => [
    ...args,
    ...reach({ purpose: 'agent', provider, repo: o.repo, kind: o.kind, ...(o.untrusted && { bank: false as const }) }),
  ]
  // the valve: a connector outside its set that it calls, looks for or says it lacks is noted (Settings → Connections);
  // the run goes on (a missing tool is answered "no such tool")
  const known = knownNow(),
    allowed = o.kind ? allowedFor(o.kind, o.repo, known) : undefined
  const asked = allowed && o.kind ? askWatch({ kind: o.kind, repo: o.repo, allowed, known }) : undefined
  // and a skill dropped from its listing (skillSets.ts) that it tries or says it lacks: the CLI answers "unknown skill"
  const out = o.kind ? skillsOut(o.kind, o.repo) : undefined
  const askedSkill = out?.length && o.kind ? skillWatch({ kind: o.kind, repo: o.repo, out }) : undefined
  // a start that nobody timed from its queue (a capture, a setup) is timed from here
  if (!times.timing(o.key)) times.placed(o.key, o.label.split(' ')[0].toLowerCase(), Date.now(), o.on)
  times.asked(o.key)
  // the task it starts with, kept in its log: a skill's change is later tried on it (skillEval.ts). Not a run that
  // continues a session (its words alone are not its task)
  const task = taskLine({
    at: new Date().toISOString(),
    cwd: o.cwd,
    prompt: o.args[o.args.indexOf('-p') + 1] ?? '',
    args: o.args,
    provider,
    ...(o.kind && { kind: o.kind }),
    ...(o.repo && { repo: o.repo }),
    ...(o.untrusted && { untrusted: true as const }),
  })
  if (task) append(logFile(o.key), task)
  let child
  if (isClaudeCode(provider)) {
    // Claude Code, on a Claude account or on Ollama
    const at = o.args.indexOf('-p'),
      prompt = o.args[at + 1]
    const args = [...o.args.slice(0, at + 1), ...o.args.slice(at + 2), '--input-format', 'stream-json']
    child = start(banked(args), true)
    child.stdin!.on('error', () => {}) // it went away first: its close says the rest
    child.stdin!.write(userLine(prompt))
  } else child = start(banked(o.args), false)
  runningOn.set(o.key, provider)
  children.set(o.key, child)
  // the process is there (on another machine: it took the run, and says what its own spawn took)
  // each stage of the start is pushed to the page as it comes (its line says "Starting the agent", then "Reading the task")
  const staged = (ms?: number) => {
    times.spawned(o.key, ms)
    bus.emit(o.key.startsWith('exec:') ? 'exec' : 'change')
  }
  child.once('spawn', () => staged())
  child.once('worker-spawn', (ms: number) => staged(ms))
  bus.emit(o.key.startsWith('exec:') ? 'exec' : 'change') // its process is asked for: "Preparing the workspace" gives way to "Starting the agent"
  let timed = true // until its first word
  let buf = '',
    stderr = '',
    resulted = false,
    turns = 0,
    lastOut = Date.now(),
    stalled = false,
    hung = false
  let stopTimer: ReturnType<typeof setTimeout> | undefined
  // what the agent left running in the background, from Claude's own stream (task id → what it is): a turn that ends
  // while one runs (a nested /revise, a test suite) is waiting for it, and Claude picks up again when it finishes
  const pending = new Map<string, { label: string; detail?: string }>(),
    cmds = new Map<string, string>()
  let waiting = false
  const usedHere = new Set<string>() // company skills this run loaded, counted once each
  const stamp = stamper()
  const watch = setInterval(() => {
    if (!hung && !waiting && !resulted && Date.now() - lastOut >= HARD_HANG_MS) {
      hung = true
      note(o.key, {
        at: new Date().toISOString(),
        kind: 'event',
        text: `No output for ${HARD_HANG_MS / 60_000} minutes, though something is still running under it (a command that never answers). Stopping it and continuing in the same conversation.`,
      })
      child.kill('SIGTERM')
    } else if (!hung && !waiting && !resulted && Date.now() - lastOut >= HANG_MS)
      void ('busy' in child ? (child as { busy: () => Promise<boolean> }).busy() : busyUnder(child.pid)).then(
        (busy) => {
          if (busy || hung || Date.now() - lastOut < HANG_MS) return
          hung = true
          note(o.key, {
            at: new Date().toISOString(),
            kind: 'event',
            text: 'No output for 20 minutes and nothing running under it: its connection to the AI likely dropped. Restarting it in the same conversation.',
          })
          child.kill('SIGTERM')
        },
      )
    if (stalled || waiting || Date.now() - lastOut < STALL_MS) return
    stalled = true
    note(o.key, {
      at: new Date().toISOString(),
      kind: 'event',
      text: `No output for ${STALL_MS / 60_000} minutes: the agent may be stuck (a hung command, or waiting on a background task). Stop it under Running if it doesn't move.`,
    })
  }, 60_000)
  watch.unref()
  // how long handling a piece of agent output holds the thread (scrub, parse, log): measured to the end of the event
  child.stdout!.prependListener('data', () => {
    const t = performance.now()
    queueMicrotask(() => slow(`agent output ${o.key}`, t))
  })
  onText(child.stdout!, (chunk) => {
    lastOut = Date.now()
    stalled = false
    buf += chunk
    const lines = buf.split('\n')
    buf = lines.pop()!
    if (lines.length) append(logFile(o.key), scrub(stamp(lines.join('\n') + '\n')))
    for (const line of lines) {
      let m: any
      try {
        m = JSON.parse(line)
      } catch {
        continue
      }
      if (timed && (m.type === 'assistant' || m.type === 'result')) {
        timed = false
        times.output(o.key, true)
      } else if (timed) times.output(o.key, false)
      if (resulted && (m.type === 'assistant' || (m.type === 'system' && m.subtype === 'init'))) {
        clearTimeout(stopTimer)
        resulted = false
        waiting = false
        resultIn.delete(o.key) // a new turn started after that result
      }
      if (m.type === 'assistant')
        for (const c of m.message?.content ?? [])
          if (c.type === 'tool_use') cmds.set(c.id, String(c.input?.command ?? c.input?.description ?? ''))
      if (m.type === 'system' && m.subtype === 'task_started' && m.is_backgrounded)
        pending.set(m.task_id, {
          label: String(m.description ?? '').trim() || 'A background task',
          detail: cmds.get(m.tool_use_id) || undefined,
        })
      if (m.type === 'system' && m.subtype === 'task_notification') pending.delete(m.task_id)
      if (m.type === 'system' && m.subtype === 'background_tasks_changed' && Array.isArray(m.tasks)) {
        const now = new Map<string, { label: string; detail?: string }>(
          m.tasks.map((t: any) => [
            t.task_id,
            pending.get(t.task_id) ?? { label: String(t.description ?? 'A background task') },
          ]),
        )
        pending.clear()
        now.forEach((v, k) => pending.set(k, v))
      }
      if (m.type === 'system' && m.subtype === 'init' && kindOf(provider) === 'openai' && m.session_id)
        o.onSession?.(m.session_id) // Codex names its own
      // a provider that says it hit its limit can't take work until it said it can again
      if (m.type === 'result' && m.provider && limitHit(String(m.result ?? '')))
        markLimited(m.provider, limitUntil(String(m.result)))
      // can't sign in, or can't be paid (a subscription that ended): out of the rotation for a while, so fresh work goes
      // to the fallback; tried again after
      if ((m.type === 'result' || m.type === 'assistant') && (authFailed(line) || cantPay(line))) {
        if (provider === 'claude') void checkClaudeAuth() // the first account's login has a token to fall back to
        markLimited(provider, Date.now() + SHUT_OUT_MS)
      }
      watchBackground(o.key, m) // what it starts to keep running: shown with the run, stoppable
      for (const n of skillsIn(m))
        if (!usedHere.has(n)) {
          usedHere.add(n)
          markUsed(n, o.label)
          note(o.key, { at: new Date().toISOString(), kind: 'event', text: `Loaded the company skill ${n}`, skill: n })
        }
      asked?.(m)
      askedSkill?.(m)
      o.onMessage?.(m, line)
      if (m.type === 'result') {
        o.onResult(m)
        if (m.num_turns || String(m.result ?? '').trim()) {
          turns += m.num_turns ?? 1
          resulted = true
          clearTimeout(stopTimer)
          // a crit session stays up for you to read: never waited on. Anything else gets its time, up to WAIT_MS
          const on = [...pending.values()].filter((d) => !/\bcrit\b/i.test(`${d.label} ${d.detail ?? ''}`))
          waiting = on.length > 0
          if (waiting) {
            note(o.key, {
              at: new Date().toISOString(),
              kind: 'event',
              text: `Its turn ended with ${on.length === 1 ? 'a task' : `${on.length} tasks`} still running in the background; it goes on once ${on.length === 1 ? 'it finishes' : 'they finish'}.`,
              items: on.map((d) => ({
                label: d.label.slice(0, 160),
                ...(d.detail && { detail: d.detail.replace(/\s+/g, ' ').slice(0, 400) }),
              })),
            })
            stopTimer = setTimeout(() => {
              note(o.key, {
                at: new Date().toISOString(),
                kind: 'event',
                text: `Still running after ${WAIT_MS / 60_000} minutes: stopped.`,
              })
              child.kill('SIGTERM')
            }, WAIT_MS)
          } else {
            child.stdin?.end()
            resultIn.add(o.key)
            stopTimer = setTimeout(() => child.kill('SIGTERM'), 5000)
          }
        }
      }
      for (const a of parseLine(line)) note(o.key, a, false)
    }
  })
  onText(child.stderr!, (c) => {
    stderr = (stderr + c).slice(-2000)
  })
  child.on('close', (code, signal) => {
    clearInterval(watch)
    if (buf) {
      append(logFile(o.key), scrub(stamp(buf + '\n')))
      buf = ''
    } // the last line, if it had no newline
    children.delete(o.key)
    runningOn.delete(o.key)
    resultIn.delete(o.key)
    if (timed)
      times.ended(o.key, failed ?? (signal ? `signal ${signal}` : code === null ? 'never started' : `exit ${code}`))
    // a run of ours ended on another machine: how much room it has now is asked at once, and what waits is placed there
    if (m) void lookAt(m.name)
    if (stopping) return // the server is going down: shutdown() saved it as it stands
    // the state was replaced by a newer one, which says how this run stands: its end is no news about that one
    if (orphaned.delete(o.key)) return void afterward.delete(o.key)
    o.onEnd({
      code,
      signal,
      resulted,
      turns,
      stderr,
      cancelled: cancelled.delete(o.key),
      hung,
      ...(failed && { why: failed }),
    })
    const later = afterward.get(o.key)
    afterward.delete(o.key)
    if (state.afterWords?.[o.key]) {
      delete state.afterWords[o.key]
      save()
    }
    later?.then(later.texts.join('\n\n'))
  })
  // a failure that says what it is (worker.ts): a machine that answered "full" has no room as of now, so the run is
  // placed elsewhere at once
  let failed: string | undefined
  child.on('error', (e: Error & { code?: unknown; status?: import('../worker.ts').WorkerStatus }) => {
    if (typeof e.code === 'string') failed = e.code
    if (e.code === 'busy' && m) markFull(m.name, e.status)
    o.onError(e)
  })
}
export const userLine = (text: string) =>
  JSON.stringify({ type: 'user', message: { role: 'user', content: text } }) + '\n'
export const NUDGE_NOTE = '\n\n(Sent from Concierge while you work. Nothing was stopped: keep going with this in mind.)'

// words for a run that was already wrapping up: they go to its session as soon as it ends. The words themselves are
// kept with the state too (afterWords), so a restart in that moment gives them at the next start (heldAfter, below)
export const afterward = new Map<string, { texts: string[]; then: (text: string) => void }>()

/** The words kept for runs that were finishing when the server stopped: taken (and forgotten here), for the start to give them. */
/** A run's flags with a line added to what it is told beside the prompt (--append-system-prompt; one is added when none). */
export function withNote(args: string[], note: string): string[] {
  const at = args.indexOf('--append-system-prompt')
  return at >= 0 && at + 1 < args.length
    ? [...args.slice(0, at + 1), args[at + 1] + note, ...args.slice(at + 2)]
    : [...args, '--append-system-prompt', note.trim()]
}

export function heldAfter(): [string, string][] {
  const out = Object.entries(state.afterWords ?? {}).map(([k, texts]) => [k, texts.join('\n\n')] as [string, string])
  if (out.length) {
    state.afterWords = {}
    save()
  }
  return out
}

/**
 * Tell a running agent something without ever stopping it: it reads your words between its steps ('now'). One already
 * wrapping up gets them the moment it ends, through `then` ('after'). 'idle' when nothing runs under that key.
 */
export function tell(key: string, text: string, then: (text: string) => void, shown = false): 'now' | 'after' | 'idle' {
  const child = children.get(key)
  if (!child) return 'idle'
  const at = new Date().toISOString()
  if (child.stdin?.writable && !resultIn.has(key)) {
    child.stdin.write(userLine(text + NUDGE_NOTE))
    if (!shown) note(key, { at, kind: 'you', text }) // shown: already in the feed (sent while it was queued)
  } else {
    const w = afterward.get(key)
    if (w) w.texts.push(text)
    else afterward.set(key, { texts: [text], then })
    ;((state.afterWords ??= {})[key] ??= []).push(text)
    save()
    note(key, { at, kind: 'event', text: "It's finishing up: your words go to it the moment it ends." })
  }
  bus.emit('change')
  bus.emit('exec')
  return afterward.has(key) ? 'after' : 'now'
}

/**
 * A fact from Concierge for an agent at work, read between its steps. Only then: one that is wrapping up, queued or
 * gone is not told (true: it was), and nothing is started or kept for later. The feed says it as Concierge's, not yours.
 */
export function tellNow(key: string, text: string, said: string): boolean {
  const child = children.get(key)
  if (!child?.stdin?.writable || resultIn.has(key)) return false
  child.stdin.write(userLine(text))
  note(key, { at: new Date().toISOString(), kind: 'event', text: said })
  bus.emit('change')
  bus.emit('exec')
  return true
}

/** Fresh work: no session of its own to continue yet (a reply or a resume has one, and stays on its provider). */
export const fresh = (t: {
  provider?: ProviderId
  continuing?: boolean
  resumed?: boolean
  resume?: string
  replyTo?: string
  kind?: string
}) => !t.continuing && !t.resumed && !t.resume && !t.replyTo && !(t.kind && isFollowUp(t.kind as JobKind))
/**
 * A tool that can't be held to a list of tools (Codex, Copilot, Gemini) gets no agent run while publishing is off: its
 * own connectors could write where no flag reaches. `own`: the run's own right to publish, from the click that started it.
 */
export const offHolds = (p: ProviderId, own?: boolean) => gateOn() && !publishOn() && !own && !isClaudeCode(p)
/** A run a publishing click started (Post, Approve, Publish; a Go's push order) carries its right to publish (publish.ts). */
export const ownRight = (t: { kind?: string; publish?: boolean }) =>
  t.publish === true || t.kind === 'post' || t.kind === 'approve' || t.kind === 'publish'
type Queued = Parameters<typeof fresh>[0] & { pick?: Pick; publish?: boolean; unread?: string; blockAsked?: boolean }
/**
 * A run asked again for its closing block (its work is done, only its answer could not be read) answers in the
 * conversation it has, so it stays on the account that holds it, whatever the order says by then. Moved, it got a new
 * session and its whole command again: a ticket shipped twice, a Post sent twice.
 */
const stays = (t: Queued) => !!(t.unread && t.blockAsked)
/** Whether the account picked by hand can take this run: it can work now, and it is signed in where the repository may run. */
const canTake = (pick: Pick, repo?: string) => available(pick.account) && !(repo && whyNowhere(repo, pick.account))
/**
 * The account a run goes to at its start (settle): its own for one that stays, else the one picked by hand for it while
 * that can run, else the order's.
 */
const takes = (t: Queued, work: Work, repo?: string) =>
  stays(t) ? (t.provider ?? 'claude') : t.pick && canTake(t.pick, repo) ? t.pick.account : providerFor(work, repo)
/** The account a queued run is placed for: the machine it goes to must have that one signed in. */
export const placedFor = (t: Queued, work: Work, repo?: string): ProviderId =>
  t.pick ? takes(t, work, repo) : (t.provider ?? providerFor(work, repo))
/**
 * Every run goes to the account the order picks now (providerFor), or the one you picked for it, a reply as much as
 * fresh work: the order you set is the one that is used. May it start now: that account can take work, and may take this run as publishing stands. One
 * that may not stays queued and says why (waitingOn): started, it was refused with its state already `running`, and
 * showed as working for ever with nothing behind it.
 */
export const canRun = (t: Queued, work: Work, repo?: string) =>
  available(takes(t, work, repo)) && !offHolds(takes(t, work, repo), ownRight(t))
/** What queued work waits for, when it can't start: the account the order picks, why, and until when. */
export function waitingOn(t: Queued, work: Work, repo?: string) {
  // several machines: none that may have the repository can take it (machines.ts whyNowhere)
  const acct = placedFor(t, work, repo)
  const nowhere = repo ? whyNowhere(repo, acct) : undefined
  if (nowhere) return { label: 'Machines', why: nowhere, until: undefined, signIn: signInFor(repo!, acct) }
  if (canRun(t, work, repo)) {
    const c = workCapped()
    return c ? { label: 'Machines', why: c, until: undefined } : undefined
  }
  const p = providerFor(work, repo),
    w = whyNot(p)
  // the account can take work, only not this run while publishing is off (offHolds)
  if (!w)
    return {
      label: accountOf(takes(t, work, repo)).label,
      why: "publishing is off, and its tool can't be held to reading only: this waits for publishing to be on, or for a Claude account to take it",
      until: undefined,
    }
  return { label: accountOf(p).label, why: w.why, until: w.until }
}
/**
 * Put work on the account the order picks now, when it is on another one. Fresh work just moves. Work that continues
 * a conversation is handed to a new session there with what the last one said (`handoff`): a session belongs to the
 * account it ran on. (Between two Claude Code accounts the orchestrator copies the conversation across instead, when it
 * gets there first: rebalance.)
 */
export function settle(t: Queued, work: Work, key: string, handoff?: (prev: ProviderId) => void, repo?: string) {
  if (stays(t)) return
  const prev = t.provider ?? 'claude'
  // picked by hand for this run (modelChoice.ts): that account, whatever the order says; one that can't run by now
  // (it was fine when you sent it) drops the pick and the order decides, as for any run
  if (t.pick && !canTake(t.pick, repo)) {
    note(key, {
      at: new Date().toISOString(),
      kind: 'event',
      text: `${accountOf(t.pick.account).label} can't run now: the order picks the account instead.`,
    })
    delete t.pick
  }
  const p = takes(t, work, repo)
  if (p === prev || !available(p)) return
  const why = t.pick
    ? `you picked ${accountOf(p).label}`
    : available(prev)
      ? `${accountOf(p).label} is ahead of it in the order`
      : `${accountOf(prev).label} can't run now (${whyNot(prev)?.why ?? 'its limit or budget'})`
  note(key, {
    at: new Date().toISOString(),
    kind: 'event',
    text: `${why}: ${accountOf(p).label} takes it${fresh(t) ? '' : ', in a new session handed what the last one said'}.`,
  })
  if (!fresh(t)) handoff?.(prev)
  if (p === 'claude') delete t.provider
  else t.provider = p
  // it moved, so it no longer waits for the window it was paused on: its start said "the plan's window has room again"
  // in the same second as "OpenAI takes it"
  delete (t as { pausedAt?: string }).pausedAt
}
/**
 * For a run on another account than the first: which one, and the connectors it lacks that the first has, so the agent
 * says "this account has no Sentry" instead of guessing at authorization, and works around it.
 */
export function accountNote(p: ProviderId | undefined, key: string): string {
  if (!p || p === 'claude') return ''
  const missing = missingOn(p),
    label = accountOf(p).label
  // the connectors it lacks go apart from the sentence: the feed lists them under it, folded, instead of one long line
  note(key, {
    at: new Date().toISOString(),
    kind: 'event',
    text: `Runs on ${label}${missing.length ? `, without ${missing.length} connector${missing.length === 1 ? '' : 's'} the usual account has` : ''}.`,
    ...(missing.length && { names: missing }),
  })
  return (
    `\n\nThis run is on the ${label} account, not the usual one.` +
    (missing.length
      ? ` It has none of these connectors the usual account has: ${missing.join(', ')}. When the task needs one, say plainly that this account doesn't have it (not that it isn't authorized), do what you can without it, and list what to check once the usual account can run it.`
      : '')
  )
}

/** The note a new session gets when it takes over another's work: what that one last said, and to read the rest. */
export const handoffNote = (prev: ProviderId, last?: string) =>
  `(Picking up from an earlier session on ${accountOf(prev).label}, which can't continue right now.` +
  (last?.trim() ? ` Its last message was:\n\n${last.trim().slice(0, 4000)}\n\n` : ' ') +
  'Read the current state (the PR, its threads, the ticket) before you act.)'

/** How long a reply waits for the small model to sort it before its agent starts without (the variable is for tests). */
const SORT_MS = Number(process.env.DECK_SORT_MS) || 30_000
export function start(pr: Pr, on?: string) {
  const cwd = config.repos[pr.repo]
  const job = pr.job!
  times.placed(pr.id, job.kind, times.since(job), on) // how long this start takes is kept (startTimes.ts)
  job.machine = on ?? fleet.machine // where its session lives now: a follow-up goes back there
  settle(
    job,
    pr.mine ? 'revise' : 'review',
    pr.id,
    (prev) => {
      // a new session: a follow-up carries the last words and its own; a review or revise starts its command again
      if (isFollowUp(job.kind)) job.prompt = `${handoffNote(prev, job.lastWords)}\n\n${job.prompt ?? ''}`
      Object.assign(job, { sessionId: randomUUID(), resumed: false, continuing: false, sessionCostBefore: 0 })
    },
    pr.repo,
  )
  // the messages that came while it gathered: one run reads them all (they are in the feed already)
  if (job.kind === 'reply' && !job.continuing && job.heldWords?.length) {
    job.prompt = `${job.prompt ?? ''}\n\nAnd then I added:\n${job.heldWords.join('\n\n')}`
    delete job.heldWords
  }
  delete job.gathering
  delete job.notBefore
  const ev = (to: JobState, cause: string, extra: Partial<Job> = {}) => {
    if (to === 'running' && cause !== 'continued') useFrom(pr.id)
    const cmd = job.kind === 'review' || job.kind === 'revise' ? slot(job.kind, job.as ?? 'developer') : undefined
    return transition('job', pr.id, job.queuedAt, job, to, cause, extra, {
      kind: job.kind,
      costUsd: job.costUsd,
      turns,
      refused: job.refused?.length,
      ...(ENDS.has(to) && usedBy(pr.id, cmd)),
    })
  }
  let turns: number | undefined
  let spoke = false // the agent said or did something this run: its conversation is on disk
  const startedAt = new Date().toISOString(),
    wasPaused = !!job.pausedAt
  ev('running', job.continuing ? 'continued' : 'started', {
    startedAt,
    endedAt: undefined,
    error: undefined,
    costUsd: undefined,
    refused: undefined,
    denials: [],
    pausedAt: undefined,
  })
  let asked = isFollowUp(job.kind)
    ? job.prompt!
    : fill(slot(job.kind as 'review' | 'revise', job.as ?? 'developer'), { number: pr.number, repo: pr.repo })
  // reviews read in Concierge (no crit, or you chose so): the findings go where crit keeps a review, so the page shows them
  if (!pr.mine) asked += REVIEW_NOTE
  if (reviewIn() === 'concierge' && !pr.mine) {
    job.critKey ??= ownReviewKey(pr)
    asked += noCrit(pr, job.critKey, agentNameOfKind(kindOf(job.provider ?? 'claude')))
  }
  // every turn on your own PR, not only the first: a reply or a go resumed the session with no word of it, and the
  // agent planned "prepare Crit" and waited on a worktree for it with crit turned off
  else if (reviewIn() === 'concierge') asked += NO_CRIT_REVISE
  // how a change of its reaches the PR, said on every turn: it committed seven commits on a branch of its own, was told
  // pushing is Concierge's, and nothing had told it how Concierge finds them
  if (pr.mine)
    asked += `\n\n(${publishOn() && job.said && gateOn() ? ON_NOTE : "You never push this PR's branch and never post on GitHub: both are Concierge's Publish."} Whenever you commit a change for this PR, in the same turn hand it to Publish: \`concierge-wt submit\`, in the worktree that has the commit (one on ${pr.head}). It brings your commits onto the branch as GitHub has it and marks them; Concierge takes them when your turn ends and Publish lands them. Then offer a publish step in your next moves.)`
  // this PR's own context goes last, at the end of its prompt: the system prompt stays the same for every review (or
  // revise) on this machine, so the next one's first call reads it from the prompt cache (execRuns.ts execNotes)
  asked +=
    linkNote({ pr }) + directionNote(pr) + (pr.mine ? stackNote(pr) : '') + accountNote(job.provider, pr.id) + devlogs
  if (wasPaused)
    note(pr.id, {
      at: startedAt,
      kind: 'event',
      text: "The plan's window has room again: it continues where it left off.",
    })
  else if (job.continuing)
    note(pr.id, {
      at: startedAt,
      kind: 'event',
      text: `It continues where it left off${job.continued ? ` (restart ${job.continued} of ${MAX_CONTINUES})` : ''}.`,
    })
  else if (job.shown) note(pr.id, { at: startedAt, kind: 'event', text: 'Started.' })
  else {
    note(pr.id, { at: startedAt, kind: 'section', text: LABEL[job.kind] }, false) // the line below writes it
    append(
      logFile(pr.id),
      JSON.stringify({ type: 'review-deck', section: LABEL[job.kind], timestamp: startedAt }) + '\n',
    )
    if (job.said) note(pr.id, { at: startedAt, kind: 'you', text: job.said }) // your words, as you wrote them
  }
  save()
  bus.emit('change')
  bus.emit('started', pr.id, job)
  // the graph of the branch this PR sits on (codeGraph.ts): built beside the run, never waited on
  wantGraph(pr.repo, pr.base)

  const go = () =>
    runAgent({
      key: pr.id,
      label: `${LABEL[job.kind]} #${pr.number}`,
      kind: kindOfJob(job.kind),
      cwd,
      repo: pr.repo,
      provider: job.provider,
      on,
      // Post, Approve, Publish: your click started it, and is its right to publish (publish.ts)
      publish: ownRight(job),
      sideOnly: !!pr.mine && (pr.stack?.length ?? 0) > 1, // a stack is pushed together by Publish (side.ts stackNote)
      onSession: (id) => {
        if (job.sessionId !== id) {
          job.sessionId = id
          save()
        }
      },
      args: [
        ...(job.pick?.model ? [PICK_FLAG, job.pick.model] : []), // picked by hand for this run: providers.ts takes it out
        ...(job.continuing
          ? ['-p', job.unread ? askBlock(job.unread) : continuePrompt(asked, pr.id), '--resume', job.sessionId]
          : isFollowUp(job.kind)
            ? ['-p', asked, ...(job.resumed === false ? ['--session-id', job.sessionId] : ['--resume', job.sessionId])]
            : ['-p', asked, ...(job.resumed ? ['--resume', job.sessionId] : ['--session-id', job.sessionId])]),
        '--output-format',
        'stream-json',
        '--verbose',
        // a reply: capped for its route, and the mid-size model for a small edit (replyRoute.ts)
        ...(job.kind === 'reply' && job.route
          ? [
              '--max-budget-usd',
              String((job.resumed === false && !job.continuing ? 0 : (job.sessionCostBefore ?? 0)) + capOf(job.route)),
              ...(modelOf(job.route) && accountOf(job.provider ?? 'claude').kind === 'claude'
                ? ['--model', modelOf(job.route)!]
                : []),
            ]
          : // a run on a conversation of its own: what is left of today's budget (store.ts runCap), which was checked only
            // before a start. One that continues a conversation isn't capped here: the tools count the whole
            // conversation's cost, and a figure for "before" that is a little off would stop it as it starts
            !job.continuing && !job.resumed && !isFollowUp(job.kind)
            ? runCap()
            : []),
        '--allowedTools',
        ...config.agent.allowedTools,
        ...(pr.mine ? RUN_TESTS : []),
        // its goal: reach you (crit up with its findings or replies, and next steps for you), not stop on the way
        ...((job.kind === 'review' || job.kind === 'revise') && accountOf(job.provider ?? 'claude').kind === 'claude'
          ? ['--settings', handGoalSettings(job.kind, reviewIn() !== 'concierge')]
          : []),
        '--append-system-prompt',
        (reviewIn() === 'concierge'
          ? NO_CRIT_INSTRUCTIONS
          : { review: config.agent.review.instructions, revise: config.agent.revise.instructions })[
          pr.mine ? 'revise' : 'review'
        ] +
          normsNote(pr.repo) +
          (pr.mine ? WATCH_NOTE : '') +
          WT_NOTE +
          graphFact(pr.repo, pr.base) +
          contractNote(pr.mine ? 'revise' : 'review', { crit: reviewIn() !== 'concierge' }) +
          DECIDE_NOTE +
          (config.playbook ? CORRECTIONS_NOTE : '') +
          keptMethod('everyRun') +
          levelNote() +
          skillsNote() +
          (pr.mine ? '' : UNTRUSTED_NOTE),
        ...devlogArgs(),
      ],
      untrusted: !pr.mine,
      onMessage: (m, line) => {
        if (m.type === 'assistant') spoke = true
        const port = line.match(CRIT_URL)?.[1]
        if (port && job.critPort !== Number(port)) {
          job.critPort = Number(port)
          save()
          bus.emit('change')
        }
      },
      onResult: (r) => {
        if (/budget/i.test(String(r.subtype ?? ''))) job.capped = true
        if (r.num_turns) job.continued = 0 // it got somewhere: the restarts before that no longer count as "in a row"
        // Claude reports a resumed session's running total, so this run cost the difference; Codex reports this run's own
        const total = r.provider ? (job.sessionCostBefore ?? 0) + (r.total_cost_usd ?? 0) : (r.total_cost_usd ?? 0)
        job.sessionCostUsd = total
        remember([pr.id], job.sessionId, total, job.provider)
        job.costUsd = Math.max(0, total - (job.sessionCostBefore ?? 0))
        job.tokens = tokensOf(r)
        job.denials = (r.permission_denials ?? []).map((d: any) => d.tool_name)
        job.refused = refusalsOf(r)
        if (r.is_error || refusedForLimit(String(r.result ?? ''))) job.error = short(r.result ?? r.subtype, 400)
        if (typeof r.result === 'string') r.result = answerOf(pr.id, job, r) // the block is the answer (next.ts)
        if (String(r.result ?? '').trim() && !refusedForLimit(String(r.result))) {
          // a refusal is not the agent's answer: nothing to read next steps from
          ;({ summary: job.summary, next: job.next } = finalWords(
            String(r.result),
            job.blockAsked ? job.summary : undefined,
          ))
          if (!pr.mine) job.next = reviewOnly(job.next)
          // the replies it drafted for your PR: held in the ledger, posted by Concierge (replies.ts), never by the run
          if (pr.mine) {
            const d = repliesIn(String(r.result)).filter((x) => x.pr === pr.number)
            if (d.length)
              recordReplies(
                (state.replies ??= {}),
                pr.repo,
                d,
                undefined,
                (id) => state.prs[id]?.feedbackAt,
                agentNameOfKind(kindOf(job.provider ?? 'claude')),
              )
          }
          // how it left each review thread (its block's `threads`): the thread's record, for its own PR only
          if (pr.mine) {
            const keys = conclude((state.threads ??= {}), pr.repo, threadsIn(String(r.result)), { only: pr.number })
            for (const k of keys) save(`threads/${k}`)
            // …and its notes: an answer on each of yours, or its own on a box (notes.ts)
            for (const k of applyNotes((state.notes ??= {}), pr.repo, notesIn(String(r.result)), { only: pr.number }))
              save(`notes/${k}`)
          }
          // kept on the PR too: the job's slot is taken by the next run (a reply, a re-run), whatever that one ends as
          if (job.summary) pr.lastSaid = { summary: job.summary, at: new Date().toISOString(), kind: job.kind }
          // the Intent and Understanding cards it wrote, from the code it read (routes/discussions.ts keeps them)
          const cards = cardsIn(String(r.result))
          if (cards) bus.emit('cards', `pr:${pr.id}`, cards)
          // its own word that nothing is left (an empty deck-next block), kept apart: next is trimmed later for other reasons
          job.leftNothing = job.next?.source === 'agent' && !job.next.steps.length
          // it saw what waited and found nothing to do: those comments, by id, aren't offered for another Fix on their own
          if (job.leftNothing && pr.mine) pr.settledIds = [...(pr.waitingIds ?? [])]
          // a task it was asked to hand to a ticket's own agent (HANDOVER <id>: brief): that ticket's run starts (index.ts)
          const hs = handoversIn(String(r.result), [])
          if (hs.length) bus.emit('pr-handovers', pr, hs)
          if (/DECISION:/i.test(String(r.result))) bus.emit('pr-decisions', pr, String(r.result))
          // what it left to watch (watch.ts): only a run on your own PR may set one, its check is a command Concierge runs
          const ws = pr.mine ? watchesIn(String(r.result)) : []
          if (ws.length) bus.emit('watches', pr.id, pr.repo, ws)
        }
        // now, not when the process ends: it stays for as long as what it left in the background does
        save(`prs/${pr.id}`, `sessions/${pr.id}`, ...(pr.mine ? ['replies'] : []))
      },
      onEnd: (e) => {
        turns = e.turns
        job.endedAt = new Date().toISOString()
        addSpend(job.costUsd ?? 0, job.provider, job.tokens)
        const told = (kind: 'error' | 'event', text: string) => note(pr.id, { at: job.endedAt!, kind, text })
        // why it was stopped, taken (and forgotten) once: left behind, a flag would explain away the next real failure
        const wasPaused = paused.delete(pr.id),
          moveTo = moving.get(pr.id)
        moving.delete(pr.id)
        if (e.cancelled) {
          // you stopped it: that is the whole story, whatever its exit says
          ev('cancelled', 'cancelled by you', { continuing: false })
          save()
          bus.emit('change')
          bus.emit('finished', pr.id, job)
          pump()
          return
        }
        if (redirected.delete(pr.id) && !e.resulted) {
          // started at once as a small edit, and sorted as real work a moment later: the large model takes it. It goes on
          // in its conversation when that is on disk (it was there before, or the agent already spoke); one stopped before
          // its first word in a conversation of its own starts that conversation again, with the same words
          const kept = spoke || job.resumed !== false
          ev('queued', 'redirected', {
            continuing: kept,
            route: 'change',
            escalated: true,
            capped: false,
            error: undefined,
            ...(!kept && { sessionId: randomUUID() }),
          })
          told(
            'event',
            'More than a quick edit: the large model takes it' + (kept ? ', in the same conversation.' : '.'),
          )
          save()
          bus.emit('change')
          pump()
          return
        }
        if (moveTo && !e.resulted) {
          // stopped to move to the account that leads now (one that finished first has nothing to move): it continues there, same conversation
          const to = moveTo
          if (to === 'claude') delete job.provider
          else job.provider = to
          ev('queued', 'moved', {
            continuing: true,
            error: undefined,
            sessionCostBefore: e.resulted ? job.sessionCostUsd : job.sessionCostBefore,
          })
          told('event', `Moved to ${accountOf(to).label}: it continues the same conversation there.`)
          save()
          bus.emit('change')
          pump()
          return
        }
        if (e.hung && !e.resulted) job.error = HUNG
        const why = whyEnded(job.error, e.stderr, e.why) // how it ended, as a code (outcome.ts): what follows goes by it
        if (why === 'no-room') {
          // it never started: placed again at once, on a machine that has room (that one is known to be full now), nothing counted against it
          ev('queued', 'no room', { error: undefined })
          save()
          bus.emit('change')
          pump()
          return
        }
        if (why === 'network' && (job.continued ?? 0) < MAX_CONTINUES) {
          const wait = retryDelay(job.continued ?? 0)
          ev('queued', 'network', {
            continuing: true,
            continued: (job.continued ?? 0) + 1,
            error: undefined,
            notBefore: later(wait),
            sessionCostBefore: e.resulted ? job.sessionCostUsd : job.sessionCostBefore,
          })
          told('event', netNote(wait))
          save()
          bus.emit('change')
          return
        }
        if (why === 'shut-out') {
          // refused because its account can't be paid or signed in: back in the queue, where it goes to the next account in
          // the order (a follow-up in a new session handed what the last one said, at its start)
          if (fresh({ kind: job.kind })) startOver(job, pr.id)
          else
            note(pr.id, {
              at: job.endedAt!,
              kind: 'event',
              text: `${accountOf(job.provider ?? 'claude').label} refused it (${short(job.error!, 120)}): it goes to the next account in the order.`,
            })
          ev('queued', 'provider unavailable', { continuing: false, error: undefined })
          save()
          bus.emit('change')
          pump()
          return
        }
        if (pausedBy(wasPaused, e, job.error, job.provider)) {
          // what this part cost is counted now, so the next part counts from here
          ev('queued', 'plan limit', {
            continuing: true,
            pausedAt: job.endedAt,
            error: undefined,
            sessionCostBefore: e.resulted ? job.sessionCostUsd : job.sessionCostBefore,
          })
          told('event', pausedNote(job.provider))
          save()
          bus.emit('change')
          pump()
          return
        }
        if (
          !e.resulted &&
          whyEnded(undefined, e.stderr) === 'session-gone' &&
          (job.resumed || job.continuing || isFollowUp(job.kind))
        ) {
          delete state.sessions[pr.id]
          // a review/revise just starts over in a new session (a restart may have stopped it before its session was
          // saved); a follow-up needs the old one, so say so
          if (job.unread && job.blockAsked) {
            // (it had finished and was only asked for its closing block: its conversation gone, it is a failure with
            // that reason, never the same work again in a new one)
            job.error = unreadAnswer(job.unread)
            ev('failed', 'session gone', { continuing: false })
            told('error', job.error)
          } else if (!isFollowUp(job.kind)) {
            ev('queued', 'session gone', {
              sessionId: randomUUID(),
              resumed: false,
              continuing: false,
              sessionCostBefore: 0,
              error: undefined,
            })
            told('event', 'Its agent session is gone (Claude cleaned it up): starting over in a new one.')
          } else if (job.resumed !== false) {
            // a follow-up whose conversation isn't on this machine (cleaned up, or kept on the machine that ran it before):
            // a new one, handed what the agent last said, instead of a failure you have to re-run
            const last = job.lastWords ?? pr.lastSaid?.summary
            job.prompt = `(Your earlier conversation on this PR isn't available any more, so this is a new one.${last ? ` What you said last:\n\n${last.trim().slice(0, 4000)}\n\n` : ' '}Read the current state (the PR, its threads, the ticket) before you act.)\n\n${job.prompt ?? ''}`
            ev('queued', 'session gone', {
              sessionId: randomUUID(),
              resumed: false,
              continuing: false,
              sessionCostBefore: 0,
              error: undefined,
            })
            told('event', 'Its earlier conversation is gone: it starts a new one, handed what the agent said last.')
          } else {
            job.error = 'The agent session is gone (Claude cleaned it up). Re-run to start a new one.'
            ev('failed', 'session gone', { continuing: false })
            told('error', job.error)
          }
          save()
          bus.emit('change')
          pump()
          return
        }
        // a small edit that turned out bigger: once, on the large model, continuing the same conversation
        if (job.kind === 'reply' && job.route === 'edit' && !job.escalated && (job.capped || job.error) && !e.signal) {
          ev('queued', 'escalated', {
            continuing: true,
            route: 'change',
            escalated: true,
            capped: false,
            error: undefined,
            sessionCostBefore: e.resulted ? job.sessionCostUsd : job.sessionCostBefore,
          })
          told('event', 'More than a quick edit: it continues on the large model, in the same conversation.')
          save()
          bus.emit('change')
          pump()
          return
        }
        // its answer has no closing block that can be read: once, it is asked for it in the same conversation
        if (job.unread && e.resulted && e.turns && !job.error && !job.capped) {
          if (!job.blockAsked) {
            ev('queued', 'closing block unread', {
              continuing: true,
              blockAsked: true,
              sessionCostBefore: job.sessionCostUsd,
            })
            told('event', `Its closing block could not be read (${job.unread}): it is asked for it again, once.`)
            save()
            bus.emit('change')
            pump()
            return
          }
          job.error = unreadAnswer(job.unread)
        }
        if (job.capped)
          job.error = `Stopped at its $${capOf(job.route ?? 'change')} limit for one reply, to keep costs down. Reply "continue" to let it go on.`
        job.continuing = false
        if (e.signal && !e.resulted) {
          // killed without a word (you stopping it was handled above): out of memory, or stopped from outside. A failure
          // you are told about, not a cancel that reads as if nothing went wrong
          job.error ??= `The agent was killed (${e.signal}) before it finished: the machine ran out of memory, or something outside stopped it. Run it again.`
          ev('failed', `killed (${e.signal})`)
          told('error', job.error)
        } else if ((e.code === 0 || e.resulted) && !job.error && e.turns === 0) {
          // the agent ended without doing anything (a review as much as a reply): say so instead of "done"
          job.error = isFollowUp(job.kind)
            ? 'The agent session ended without acting, so nothing was posted. Try again.'
            : 'The agent ended without doing anything, so nothing was reviewed. Run it again.'
          ev('failed', 'ended without acting')
          told('error', job.error)
        } else if ((e.code === 0 || e.resulted) && !job.error) {
          ev('done', 'result', isFollowUp(job.kind) ? {} : { reviewDone: true })
        } else if ((brokenCli(e.stderr) || brokenCli(job.error)) && e.turns === 0 && mayHeal(pr.id)) {
          // the CLI itself couldn't start: repaired where it ran, and this goes again (Stop meanwhile ends it: cancel())
          const where = cliWhere(job.machine)
          told(
            'event',
            `The claude CLI on ${where} can't start (its native binary is missing). Concierge is repairing it, then runs this again.`,
          )
          save()
          bus.emit('change')
          void repairCli(job.machine, pr.id)
            .catch((err: Error): Repaired => ({ ok: false, error: err.message }))
            .then((r) => {
              if (pr.job !== job || job.state !== 'running') return
              if (r.ok) {
                ev('queued', 'cli repaired', { error: undefined })
                told('event', `Repaired (${r.how}). Running it again.`)
              } else {
                job.error = cliBroken(where, r.error)
                ev('failed', 'cli broken')
                told('error', job.error)
              }
              save()
              bus.emit('change')
              if (!r.ok) bus.emit('finished', pr.id, job)
              pump()
            })
          return
        } else {
          job.error ??= brokenCli(e.stderr)
            ? cliBroken(cliWhere(job.machine))
            : short(e.stderr, 400) || `claude exited with code ${e.code}`
          ev('failed', e.resulted ? 'error result' : `exit ${e.code}`)
          told('error', job.error)
        }
        save()
        bus.emit('change')
        bus.emit('finished', pr.id, job)
        pump()
      },
      onError: (e) => {
        // its process is there: what it says as it closes is read with this (onEnd)
        if (children.has(pr.id)) return void (job.error = e.message)
        // refused before there was one (publishing went off while its reply was sorted): nothing would ever end it, so
        // it waits in the queue again, where its reason shows
        ev('queued', 'refused', { error: undefined })
        note(pr.id, { at: new Date().toISOString(), kind: 'event', text: e.message })
        save()
        bus.emit('change')
      },
    })
  if (job.kind !== 'reply' || job.continuing || job.route) return void go()
  // a long conversation gone cold costs its whole length again on every turn: a short one from its last report instead
  const shorten = () => {
    if (job.resumed === false || keepSession(job)) return
    asked = job.prompt = `${brief(pr, job)}\n\n${job.prompt ?? ''}`
    Object.assign(job, { sessionId: randomUUID(), resumed: false, sessionCostBefore: 0 })
    note(pr.id, {
      at: new Date().toISOString(),
      kind: 'event',
      text: 'A fresh, short conversation from its last report (the earlier one was long).',
    })
  }
  const said = job.prompt ?? job.said ?? ''
  const sort = () =>
    routeReply(pr, said, job).then((r) => {
      if (r.costUsd) addSpend(r.costUsd, providerFor('small', pr.repo))
      return r
    })
  // a new reply whose words say where it goes starts at once (replyRoute.ts likelyRoute): real work on the large model
  // with nothing sorted at all, a small edit with the small model sorting it beside the agent, which is stopped and
  // sent on to the large model only when that reads it as real work
  const likely = likelyRoute(said)
  if (likely === 'edit' || likely === 'change') {
    job.route = likely
    shorten()
    save()
    go()
    if (likely === 'edit')
      void sort().then((r) => {
        // still this run, still before its result: a run that already answered is left to finish
        if (
          r.route !== 'change' ||
          pr.job !== job ||
          job.state !== 'running' ||
          job.startedAt !== startedAt ||
          job.route !== 'edit' ||
          !children.has(pr.id) ||
          resultIn.has(pr.id)
        )
          return
        redirected.add(pr.id)
        children.get(pr.id)?.kill('SIGTERM')
      })
    return
  }
  // one that only asks, or whose words don't say: sorted (and answered, when the last report already answers it) before any agent starts
  // (within SORT_MS, or it goes to the full agent as when its sorting fails: it is `running` meanwhile with no process,
  // and a small call that never answered left it so for ever)
  void Promise.race([
    sort(),
    new Promise<Awaited<ReturnType<typeof sort>>>((r) =>
      setTimeout(() => r({ route: 'change', costUsd: 0 }), SORT_MS).unref(),
    ),
  ]).then((r) => {
    if (pr.job !== job || job.state !== 'running' || job.startedAt !== startedAt) return // stopped while it was being sorted
    job.route = r.route
    if (r.answer) {
      const at = new Date().toISOString()
      Object.assign(job, { summary: r.answer, costUsd: r.costUsd, endedAt: at })
      pr.lastSaid = { summary: r.answer, at, kind: job.kind }
      note(pr.id, { at, kind: 'text', text: r.answer })
      note(pr.id, { at, kind: 'event', text: 'Answered from its last report: no agent needed.' })
      ev('done', 'answered')
      times.ended(pr.id, 'answered', true)
      save()
      bus.emit('change')
      bus.emit('finished', pr.id, job)
      pump()
      return
    }
    shorten()
    save()
    go()
  })
}

export const running = () => children.size
export function stopAll() {
  for (const c of children.values()) c.kill('SIGTERM')
}

/**
 * The server is going down (a deploy): stop every agent without waiting, and leave each run the way the next start
 * should find it. One still working stays running, so the next start continues its session (store.ts picks it up);
 * one whose result is already in was only waiting on a background task, so it is done.
 */
/**
 * Runs the last server marked done while it was stopping: what follows a finish (its Activity, a prep handing over to its
 * tickets, a stack's submit, a handover) never happened, because nothing was left to do it. Said again now, once.
 */
export function followUnfollowed() {
  for (const pr of Object.values(state.prs))
    if (pr.job?.unfollowed) {
      delete pr.job.unfollowed
      bus.emit('finished', pr.id, pr.job)
    }
  for (const r of Object.values(state.execs))
    if (r.unfollowed) {
      delete r.unfollowed
      bus.emit('exec-finished', r)
    }
  save()
}
export function shutdown() {
  nowStopping()
  const now = new Date().toISOString()
  eventsSync() // what's recorded from here on is written at once: the process won't be around to finish a queue
  for (const pr of Object.values(state.prs))
    // (one whose closing block couldn't be read is not done: it stays running, so the start that follows resumes it and asks)
    if (pr.job?.state === 'running' && resultIn.has(pr.id) && !pr.job.unread) {
      transition(
        'job',
        pr.id,
        pr.job.queuedAt,
        pr.job,
        'done',
        'result (server stopping)',
        { endedAt: now, continuing: false, unfollowed: true, ...(isFollowUp(pr.job.kind) ? {} : { reviewDone: true }) },
        { kind: pr.job.kind, costUsd: pr.job.costUsd, refused: pr.job.refused?.length },
      )
      if (pr.job.costUsd) addSpend(pr.job.costUsd, pr.job.provider, pr.job.tokens)
    }
  for (const r of Object.values(state.execs))
    if (r.state === 'running' && resultIn.has(runKey(r)) && !r.unread) {
      transition(
        'exec',
        r.ids.join(' → '),
        r.id,
        r,
        'done',
        'result (server stopping)',
        { phase: 'done', endedAt: now, continuing: false, unfollowed: true },
        { kind: r.label ?? 'exec', costUsd: r.costUsd, refused: r.refused?.length },
      )
      if (r.costUsd) addSpend(r.costUsd, r.provider, r.tokens)
    }
  // stopped by a deploy, not dying on its own: the next start continues it without counting it toward the limit
  for (const pr of Object.values(state.prs)) if (pr.job?.state === 'running') pr.job.deployStop = true
  for (const r of Object.values(state.execs)) if (r.state === 'running') r.deployStop = true
  stopAll()
}

/** After shutdown(): the agents gone (their close handlers write each one's last line) and every log line on disk. */
export async function drained(ms = 5000) {
  const end = Date.now() + ms // Docker allows 10s after its SIGTERM before it kills the container
  while (children.size && Date.now() < end) await new Promise((r) => setTimeout(r, 100))
  await Promise.race([
    Promise.allSettled([...queues.values(), eventsWritten()]),
    new Promise((r) => setTimeout(r, Math.max(0, end - Date.now()))),
  ])
}

/** What this part does when the server starts (server/runner.ts calls each part's, in order). */
export function startPrRuns() {
  // a machine has more room than it had: what waits for room is placed now, not at the next look
  onRoom(() => pump())
}
