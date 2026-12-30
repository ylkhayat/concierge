// A skill source you can't push to is someone else's text, read by agents that write code: a new version of it is taken
// a week after it came out, long enough for a bad one to be seen and taken back by its authors. Your own sources are
// taken as they are.
//
//   when it came out   the time this machine first saw it at the tip of the source, kept in the clone (SEEN). Never a
//                      commit's date, which whoever writes the commit can set. Only the first clone goes by dates: you
//                      just chose the source, and there is nothing older to go by
//   rewritten history  a version that is no longer in the source's history is never taken; until one there now is a week
//                      old, what is in use stays
import { access, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export const WAIT_DAYS = 7
const WAIT = WAIT_DAYS * 86400_000
type Seen = { sha: string; at: number } // a version at the source's tip, and when it was first seen there
type Git = (args: string[], timeout: number) => Promise<{ stdout: string }>

// in the clone's .git: it goes with the clone, and says the source is not yours
const SEEN = (dir: string) => join(dir, '.git', 'concierge-seen.json')
export const isOutside = (dir: string) =>
  access(SEEN(dir)).then(
    () => true,
    () => false,
  )
/** The source is yours (again): nothing in it waits. */
export const noWait = (dir: string) => rm(SEEN(dir), { force: true })

/** The version to use: the newest one seen a week ago that is still in the source's history; none: what is in use stays. */
export const dueOf = (seen: Seen[], inHistory: Set<string>, now: number): Seen | undefined =>
  seen.filter((s) => now - s.at >= WAIT && inHistory.has(s.sha)).sort((a, b) => b.at - a.at)[0]

/** Bring an outside source's clone (made with its history, never shallow) to the version to use. */
export async function settleOutside(dir: string, run: Git, now = Date.now()): Promise<void> {
  const git = (args: string[], timeout = 10_000) => run(['-C', dir, ...args], timeout).then((r) => r.stdout.trim())
  await git(['fetch', '-q', 'origin', 'HEAD'], 60_000)
  const tip = await git(['rev-parse', 'FETCH_HEAD'])
  let seen = await readFile(SEEN(dir), 'utf8').then(
    (t) => JSON.parse(t) as Seen[],
    () => undefined,
  )
  if (!seen) {
    const before = String(Math.floor((now - WAIT) / 1000))
    // a source younger than a week has nothing older: you added it as it is, and what comes next waits
    const first = (await git(['rev-list', '-1', '--first-parent', `--before=${before}`, tip])) || tip
    seen = [{ sha: first, at: now - WAIT }]
  }
  if (!seen.some((s) => s.sha === tip)) seen.push({ sha: tip, at: now })
  const inHistory = new Set<string>()
  for (const s of seen)
    if (
      await git(['merge-base', '--is-ancestor', s.sha, tip]).then(
        () => true,
        () => false,
      )
    )
      inHistory.add(s.sha)
  const due = dueOf(seen, inHistory, now)
  if (due) await git(['reset', '-q', '--hard', due.sha], 60_000)
  // kept: what is in use, and what waits
  await writeFile(SEEN(dir), JSON.stringify(seen.filter((s) => s === due || !due || s.at > due.at)))
}
