// Your corrections on their way to your playbook (corrections.ts has the rules): what you type is kept as the box says
// it, a run's end names the corrections, and the machine that runs Concierge adds each to the playbook's inbox with your
// own GitHub sign-in. You are told on the run, in one line.
import { allowed, whoFrom } from '../access.ts'
import { agentNameOfKind } from '../agentName.ts'
import { condition } from '../conditions.ts'
import { config } from '../config.ts'
import { addCorrections, correctionsIn, fileOf, keepTyped, namesOf, tookIt } from '../corrections.ts'
import { fleet } from '../fleet.ts'
import { issueKeys } from '../issues.ts'
import { ghCall } from '../github.ts'
import { kindOf } from '../providers.ts'
import { withGrant } from '../publish.ts'
import { bodyOf } from './validate.ts'
import { bus, note } from '../run/base.ts'
import { scrub } from '../scrub.ts'
import { save, state } from '../store.ts'
import { TypedBody } from '../../shared/api.ts'
import type { Hono as App } from 'hono'

/** Why corrections can't be kept in `repo`, if they can't: your sign-in must be able to write there, and it must be
 *  private, as your words go into it. */
export async function playbookProblem(repo: string): Promise<string | undefined> {
  const r = await ghCall<{ private?: boolean; archived?: boolean; permissions?: { push?: boolean } }>(
    'GET',
    `/repos/${repo}`,
  ).catch((e: Error) => e.message)
  if (typeof r === 'string') return `GitHub didn't answer: ${r}`
  if (r.status !== 200) return `Your GitHub sign-in can't see ${repo}`
  if (!r.json.private) return `${repo} is public: your corrections carry your own words, so it must be private`
  if (!r.json.permissions?.push || r.json.archived) return `Your GitHub sign-in can't write to ${repo}`
  return undefined
}

const names = () => namesOf([...Object.keys(config.repos), ...(config.playbook ? [config.playbook] : [])])
const say = (key: string, text: string) => note(key, { at: new Date().toISOString(), kind: 'event', text })

/** A run ended: the corrections its answer names, checked and held, then sent. */
function takeCorrections(key: string, message: string, workOf: Deps['workOf']) {
  if (!config.playbook || !fleet.mayWrite()) return
  const named = correctionsIn(message)
  if (!named.length) return
  const run = key.startsWith('exec:') ? state.execs[key.slice(5)] : undefined,
    p = run ? undefined : state.prs[key]
  // what this run is on: its pull request, or its tickets and the pull requests of its stack
  const targets = run
    ? [
        ...run.ids.map((t) => `ticket:${t}`),
        ...run.prs.map((x) => `pr:${x.repo}#${x.number}`),
        ...run.stack.map((x) => `pr:${x}`),
      ]
    : [`pr:${key}`]
  const { added, refused } = addCorrections((state.corrections ??= {}), state.typed ?? {}, named, {
    key,
    source: p?.url ?? `Concierge, ${run?.ids.join(', ') ?? key}`,
    agent: agentNameOfKind(kindOf(run?.provider ?? p?.job?.provider ?? 'claude')),
    untrusted: !!p && !p.mine,
    names: names(),
    prefixes: [
      ...Object.keys(config.exec.repoByPrefix),
      ...issueKeys.keys(),
      ...(run?.ids ?? []).map((id) => id.split('-')[0]),
    ],
    on: [...new Set(targets.flatMap(workOf))],
    scrub,
  })
  if (added.length || refused.length) save('corrections')
  for (const r of refused) say(key, `Not saved to your playbook, as it names ${r.why}: “${r.rule}”`)
  void sendCorrections()
}

let sending = false
/** Adds each held correction to the playbook, one after the other. One that can't go now is tried again later. */
export async function sendCorrections() {
  const repo = config.playbook
  if (sending || !repo || !fleet.mayWrite() || fleet.elsewhere()) return
  sending = true
  try {
    for (const c of Object.values(state.corrections ?? {}).filter((x) => x.state === 'held')) {
      const f = fileOf(c)
      // you turned this on for this repository, so it goes with the publishing switch off too: there, and nowhere else
      const r = await withGrant(
        'a correction to your playbook',
        () =>
          ghCall('PUT', `/repos/${repo}/contents/${f.path}`, {
            message: f.message,
            content: Buffer.from(f.text).toString('base64'),
          }),
        { repo },
      ).catch((e: Error) => {
        console.warn('playbook: a correction waits', e)
        return undefined
      })
      const went = r ? tookIt(r) : 'later'
      if (went === 'no-access')
        condition(
          'playbook',
          `GitHub refused to add to ${repo} with your sign-in. Your corrections are kept here and go once it can write there again (Settings → Skills).`,
        )
      if (went === 'later' && Date.now() - Date.parse(c.at) > 3600_000)
        condition(
          'playbook',
          `Your corrections have not reached ${repo} for over an hour. They are kept here and tried every few minutes.`,
        )
      if (went === 'no-access' || went === 'later') return
      condition('playbook', undefined)
      c.state = went
      save('corrections')
      if (went === 'sent') say(c.key, `Saved to your playbook: “${c.rule}”`)
      else console.warn('playbook: GitHub would not take a correction', { path: f.path, said: r?.json.message })
      bus.emit('change')
    }
  } finally {
    sending = false
  }
}

type Deps = { /** a piece of work and all it is one Work with (app/works.ts) */ workOf: (key: string) => string[] }
/** You, in a page: not someone else you let in (the playbook is yours), nor a program on this machine, which has no
 *  browser's mark. (One could write the mark too; its words must still be on the same work, and you are told each time.) */
export function isYou(h: (name: string) => string | undefined): boolean {
  const who = whoFrom(h),
    owner = allowed()[0]
  return !!h('sec-fetch-mode') && (!who.proxied || !owner || who.login === owner)
}

export function correctionRoutes(app: App, { workOf }: Deps) {
  // the box says what you typed as you send it, wherever the words go from there (src/components/NextSteps.tsx)
  app.post('/typed', async (c) => {
    const b = await bodyOf(c, TypedBody)
    if (!b.ok) return b.res
    const { text, on } = b.body
    if (
      config.playbook &&
      isYou((h) => c.req.header(h)) &&
      keepTyped((state.typed ??= {}), scrub(text), on.replace(/^stack:/, 'pr:'))
    )
      save('typed')
    return c.json({ ok: true })
  })
  bus.on('corrections', (key: string, message: string) => takeCorrections(key, message, workOf))
  setInterval(() => void sendCorrections(), 5 * 60_000).unref()
}
