// A watch an agent leaves: something to check later (a CI run finishing, a deploy, a job) and what to do once it holds.
// Concierge checks it on a timer, so no agent sleeps, polls or asks you to "retry later"; when the check holds (or the
// watch runs out of time) the agent that set it is woken with what it said to do. Set by a deck-watch block in its
// final message, so it works wherever the run ran (a fleet worker too). Only your own runs set one: the check is a
// command Concierge runs, and a review of someone else's PR mustn't get to choose that.
import { gateEnv } from './gate.ts'
import { mayPublish, offEnv } from './publish.ts'
import { launch } from './sandbox.ts'
import { exec, execFile, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { finished } from 'node:stream/promises'
import { promisify } from 'node:util'
import { onText } from './chunks.ts'

export type Watch = {
  id: string
  key: string // the run it wakes: a PR's id, or exec:<run>
  repo: string // where the check runs (its clone)
  check: string // a shell command: exit 0 means it holds (a condition's: only its label)
  blocked?: { why: string; action?: string } // its last read: it can't hold as things are (conds.ts)
  cond?: import('./conds.ts').Cond // a condition Concierge knows, read from the PR's facts with all its endings (conds.ts)
  then: string // what the agent said it will do once it holds
  every: number // seconds between checks
  until: string // when it gives up
  at: string
  lastAt?: string
  out?: string // the last check's output, a few lines
  // a job: a command Concierge runs for the agent, on the side, in a worktree of its own; the watch holds once it exits
  on?: string // a job: the machine it runs on, when not this one (Settings: jobs run on…)
  need?: string // a job: where it must run (vpn: the machine on your VPN; else a machine's name)
  group?: string // the go it belongs to (moves.ts): its agent is woken once, when the last of them ends
  job?: { cmd: string; at?: string; dir?: string; log?: string; exit?: string; pid?: number; error?: string }
}

export const WATCH_NOTE =
  '\n\nWhen something must finish before you can act (a CI run, a deploy, a job in progress), never ask me to wait or retry later, never sleep or poll yourself, and never leave a step like "rerun after it completes" for me. Leave a watch instead and end your run: Concierge checks it and wakes you when it holds. In your final message, one fenced block tagged deck-watch holding a JSON array: `[{"check": "<a shell command that exits 0 once it holds, e.g. gh run view 123 -R owner/repo --json status -q .status | grep -qx completed>", "then": "<what you will do then, e.g. rerun the failed jobs: gh run rerun 123 --failed>", "every": <seconds between checks, 60 or more>, "for": <minutes before giving up, at most 720>}]`. The check runs in the repository\'s clone, with gh signed in. Say in your message what you are watching for.\n\nA command you can\'t run in your session (an eval, a full suite, anything needing a VPN, credentials or a network your sandbox lacks) is a Concierge job, not a CI workflow: never look for a workflow to dispatch for it. Offer it as a job step in your next moves (deck-next), so I choose it. When I already told you to run it ("run it as a job", "run it yourself"), start it at once instead, in the same deck-watch block: `{"run": "<the exact shell command, from the repository\'s root>", "then": "<what you will do with its result>", "at": "<git ref, optional: this branch by default>", "for": <minutes, at most 720>}`, and end your run. Never offer me "you run it and paste the result". Say in your message what it runs and why.'

const BLOCK = /```deck-watch[^\n]*\n([\s\S]*?)\n```/g
export type Asked = {
  check: string
  then: string
  every?: number
  for?: number
  run?: string
  at?: string
  cond?: import('./conds.ts').Cond
}
/** The watches a message asks for (its last deck-watch block); none when there is none or it doesn't parse. */
export function watchesIn(text: string): Asked[] {
  const last = [...text.matchAll(BLOCK)].at(-1)?.[1]
  if (!last) return []
  try {
    const v = JSON.parse(last)
    const str = (x: unknown) => typeof x === 'string' && !!x.trim()
    return (Array.isArray(v) ? v : [v])
      .filter((x) => x && (str(x.check) || str(x.run)) && str(x.then))
      .slice(0, 5)
      .map((x) => ({
        check: str(x.run) ? '' : x.check.trim().slice(0, 1000),
        then: x.then.trim().slice(0, 2000),
        every: Number(x.every) || undefined,
        for: Number(x.for) || undefined,
        ...(str(x.run) && { run: x.run.trim().slice(0, 4000), ...(str(x.at) && { at: x.at.trim().slice(0, 200) }) }),
      }))
  } catch {
    return []
  }
}
/** A message without its deck-watch block: what the chat shows. */
export const withoutWatch = (text: string) => text.replace(/\n?```deck-watch[^\n]*\n[\s\S]*?\n```/g, '')

/** Record what a run asked for. The same check from the same run replaces the one before (a run says it again). */
export function addWatches(
  all: Record<string, Watch>,
  key: string,
  repo: string,
  asked: Asked[],
  now = Date.now(),
): Watch[] {
  return asked.map((a) => {
    // the same check (or the same job) from the same run replaces the one before; a job already running is kept
    const same = Object.values(all).find(
      (w) => w.key === key && (a.run ? w.job?.cmd === a.run : !w.job && w.check === a.check),
    )
    if (same?.job?.pid) return same
    if (same) delete all[same.id]
    const every = a.run ? 30 : Math.min(3600, Math.max(30, a.every ?? 60)),
      mins = Math.min(720, Math.max(1, a.for ?? 360))
    const w: Watch = {
      id: `w${randomUUID().slice(0, 7)}`,
      key,
      repo,
      check: a.check,
      then: a.then,
      every,
      until: new Date(now + mins * 60_000).toISOString(),
      at: new Date(now).toISOString(),
      ...(a.cond && { cond: a.cond }),
      ...(a.run && { job: { cmd: a.run, ...(a.at && { at: a.at }) } }),
    }
    return (all[w.id] = w)
  })
}

// a command an agent asked for (a check, a job) runs behind its agent's own gate: the push gate, the publishing
// switch, and none of the keys a run that may not publish is not given (gate.ts, publish.ts). It has this machine's
// network, which the agent has not; only 'enforce' confines it as it does the agent (sandbox.ts launch)
export const jobEnv = (base: NodeJS.ProcessEnv = process.env) => {
  const publish = mayPublish(undefined)
  return gateEnv(publish ? base : offEnv(base), publish)
}
const startAsked = (cmd: string, cwd: string | undefined, env: NodeJS.ProcessEnv): ChildProcess =>
  launch('job', '/bin/sh', ['-c', cmd], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] })

const CHECK_MS = 60_000
const checkOut = (text: string) => text.trim().split('\n').slice(-5).join('\n').slice(0, 600)
/** Run a check an agent wrote: exit 0 holds. Off the thread, with a time limit; a check that hangs counts as not yet. */
export const runCheck = (cmd: string, cwd: string | undefined, env: NodeJS.ProcessEnv = jobEnv()) =>
  new Promise<{ ok: boolean; out: string }>((done) => {
    const child = startAsked(cmd, cwd, env)
    let out = '',
      err = ''
    // only the end is shown: what a check prints is never kept whole
    onText(child.stdout!, (d) => (out = (out + d).slice(-20_000)))
    onText(child.stderr!, (d) => (err = (err + d).slice(-20_000)))
    const timer = setTimeout(() => child.kill('SIGTERM'), CHECK_MS)
    const end = (ok: boolean, text: string) => {
      clearTimeout(timer)
      done({ ok, out: checkOut(text) })
    }
    child.on('error', (e) => end(false, e.message))
    // the sandbox's own notes come on the same stderr: they are not what the check printed
    child.once('close', (code) => end(code === 0, out + err.replace(/^\[sandbox\] .*\n?/gm, '')))
  })
/** Run the check Concierge wrote for a job (startJob): it looks at the job's process, which a sandbox would hide. */
export const jobCheck = (check: string) =>
  new Promise<{ ok: boolean; out: string }>((done) => {
    exec(check, { timeout: CHECK_MS, shell: '/bin/sh' }, (e, stdout, stderr) =>
      done({ ok: !e, out: checkOut(`${stdout}${stderr}`) }),
    )
  })

/**
 * One pass over the watches due now: each checked at most once per its interval, one at a time. Met or out of time:
 * removed and its agent woken (wake decides how; it says false when that run can't take it now, and the watch stays to
 * try again on the next pass). Returns whether anything changed.
 */
// blocked: it can't hold as things are (conds.ts), so it ends now, its agent told why, never left to run out its hours
export async function tickWatches(
  all: Record<string, Watch>,
  check: (w: Watch) => Promise<{ ok: boolean; out: string; blocked?: boolean }>,
  wake: (w: Watch, met: boolean, blocked?: boolean) => boolean | Promise<boolean>,
  now = () => Date.now(),
): Promise<boolean> {
  let changed = false
  for (const w of Object.values(all)) {
    if (!all[w.id]) continue
    if (w.lastAt && now() - Date.parse(w.lastAt) < w.every * 1000) continue
    const r = await check(w)
    w.lastAt = new Date(now()).toISOString()
    w.out = r.out
    changed = true
    const expired = now() > Date.parse(w.until)
    if ((r.ok || r.blocked || expired) && (await wake(w, r.ok, r.blocked))) delete all[w.id]
  }
  return changed
}

/** What the woken agent is told. */
export const wakeText = (w: Watch, met: boolean) =>
  met
    ? `The watch you left holds now (\`${w.check}\`${w.out ? `, it printed: ${w.out}` : ''}). Do what you said you would: ${w.then}`
    : `The watch you left never held: \`${w.check}\` still fails after ${Math.round((Date.parse(w.until) - Date.parse(w.at)) / 60_000)} minutes${w.out ? ` (last output: ${w.out})` : ''}. You meant to: ${w.then}. Find out why it didn't happen, and either do what you can now, leave a new watch, or say what needs me.`

const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`
/**
 * Start a job: a worktree from the agents' pool at its ref (leased to the job's own process, CONCIERGE_RUN=side-<id>,
 * so it is free again the moment the job ends, a restart included), the command started in it as an agent's own
 * process is, its output to a log and its exit code to a file. Both files are written here, not by the command: a
 * confined job can't write in the state folder. The watch then holds once the exit file is there, or once its process
 * is gone (a restart ended it). Never throws: a job that can't start says why in job.error, and the watch holds at once.
 */
export async function startJob(w: Watch, clone: string, ref: string, tool: string, logs: string): Promise<void> {
  const j = w.job!
  await mkdir(logs, { recursive: true })
  j.log = join(logs, `${w.id}.log`)
  j.exit = join(logs, `${w.id}.exit`)
  // as its agent's (jobEnv), and the right to publish only when the switch is on (a job a run asked for has no click)
  const env = { ...jobEnv(), CONCIERGE_RUN: `side-${w.id}` }
  try {
    j.dir = (await promisify(execFile)(tool, [ref], { cwd: clone, env, timeout: 1_800_000, maxBuffer: 1 << 24 })).stdout
      .trim()
      .split('\n')
      .pop()!
    j.pid = await started(startAsked(j.cmd, j.dir, env), j.log, j.exit)
  } catch (e) {
    j.error = (e as Error).message.slice(0, 500)
  }
  // the exit code is written just after the process is gone: a moment for it to land, before it reads as cut off
  w.check = j.pid ? `test -f ${q(j.exit)} || { ! kill -0 ${j.pid} 2>/dev/null && sleep 5; }` : 'true'
}
/** A job's process once it runs (the sandbox starts it a moment after it is asked), its output and exit code kept. */
function started(child: ChildProcess, log: string, exit: string): Promise<number> {
  const file = createWriteStream(log)
  file.on('error', () => {
    // a log that can't be written costs the output, never the job: it is read on, so the job isn't held
    child.stdout!.resume()
    child.stderr!.resume()
  })
  child.stdout!.pipe(file, { end: false })
  child.stderr!.pipe(file, { end: false })
  child.once('close', async (code) => {
    file.end()
    await finished(file).catch(() => {})
    if (code !== null) await writeFile(exit, `${code}\n`).catch(() => {}) // none: it was stopped, not ended (jobText)
  })
  return new Promise((resolve, reject) => {
    const poll = setInterval(() => {
      if (!child.pid) return
      clearInterval(poll)
      resolve(child.pid)
    }, 20)
    const failed = (e: Error) => {
      clearInterval(poll)
      reject(e)
    }
    child.on('error', failed)
    child.once('close', () => (child.pid ? resolve(child.pid) : failed(new Error('it never started'))))
  })
}
/** What a job's agent is told when it ended: its exit code (or that it never started, or was cut off) and the end of its output. */
export async function jobText(w: Watch, met: boolean): Promise<string> {
  const j = w.job!
  if (j.error)
    return `The job you asked for couldn't start (\`${j.cmd}\`): ${j.error}. You meant to: ${w.then}. Find out why, and either fix the command and ask again, or say what needs me.`
  const code = (await readFile(j.exit ?? '', 'utf8').catch(() => '')).trim()
  const out = (await readFile(j.log ?? '', 'utf8').catch(() => ''))
    .split('\n')
    .slice(-40)
    .join('\n')
    .trim()
    .slice(-4000)
  const how = !met
    ? `is still running after ${Math.round((Date.parse(w.until) - Date.parse(w.at)) / 60_000)} minutes, past the time you gave it, so it was stopped`
    : code
      ? `ended with exit code ${code}`
      : 'stopped before it finished (its process is gone: stopped, or Concierge restarted)'
  return `The job you asked for (\`${j.cmd}\`, in ${j.dir}) ${how}. Its full output is in ${j.log}${out ? `; it ended with:\n\`\`\`\n${out}\n\`\`\`` : ', and it printed nothing'}\nDo what you said you would: ${w.then}`
}
