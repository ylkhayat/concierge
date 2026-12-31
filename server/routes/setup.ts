import { bodyOf } from './validate.ts'
import { LevelReset } from '../../shared/api.ts'
import { customs, levelOf, resetOf } from '../level.ts'
import { recipientOf, secretsNote } from '../secretsBackup.ts'
import type { Hono as App } from 'hono'
import { FEATURES, TRACKS, skillFor, skillPath } from '../method.ts'

const trackAt = (t: keyof typeof TRACKS) => Object.keys(TRACKS).indexOf(t)
import { stale } from '../live.ts'
import { hasKey } from '../linear.ts'
import { fleet } from '../fleet.ts'
import { fleetMachines } from '../perMachine.ts'
import { machines, matrix } from '../machines.ts'
import { CONFIG_FILE, WORK_DIR, CODE_DIR_SET, configured, saveConfig, userConfig, workspaces } from '../config.ts'
import {
  brokenSkillLinks,
  notHere,
  reviewIn,
  critInstalled,
  checks,
  cloneRepo,
  findRepos,
  cloneState,
  ensureClones,
  installSourceSkills,
  skillSources,
  skillExists,
  skillsNeeded,
  sourceSkills,
  sourceSyncs,
  suggestions,
  validate,
} from '../setup.ts'
import { config, save, state } from '../store.ts'
import { publishOn } from '../publish.ts'
import { sandboxMode } from '../sandbox.ts'

// --- onboarding and settings: everything the app needs, saved to ~/.config/concierge/config.json ---
// The slow part of the setup view (reading every skill's source, following links, asking CLIs their versions): about
// twelve seconds on a machine with many skills, and Settings waited for it each time it opened. Kept, and given at
// once; read again in the background when it is over a minute old (the page is told when it changed), and at once
// after a change to the configuration
type SlowSetup = {
  checks: Awaited<ReturnType<typeof checks>>
  skills: Awaited<ReturnType<typeof sourceSkills>>
  fetched: Record<string, string> // each source fetched, by its link, and why it could not be ('': it was)
  brokenLinks: Awaited<ReturnType<typeof brokenSkillLinks>>
  needed: Awaited<ReturnType<typeof skillsNeeded>>
  commands: { review: boolean; revise: boolean; stack: boolean }
}
type Asked = { commands: string; sources: string } // the settings an answer is about
let slowSetup: { at: number; v: SlowSetup; said: string; of: Asked } | undefined,
  slowReading: { of: Asked; p: Promise<SlowSetup> } | undefined
// the commands the settings run and the sources of skills, as they are now
const askedNow = (): Asked => ({
  commands: JSON.stringify([
    config.agent.review.command,
    config.agent.revise.command,
    config.agent.stack,
    config.exec.command,
    config.exec.actions.map((x) => x.prompt),
    config.skillsRepo,
  ]),
  sources: JSON.stringify(skillSources()),
})
const same = (a: Asked, b: Asked) => a.commands === b.commands && a.sources === b.sources
function readSlowSetup(): Promise<SlowSetup> {
  const of = askedNow()
  if (slowReading && same(slowReading.of, of)) return slowReading.p
  const before = slowReading?.p // about settings that changed since: this one follows it
  const p = (async () => {
    await before?.catch(() => {})
    const [c, skills, brokenLinks, needed, review, revise, stack] = await Promise.all([
      checks(),
      sourceSkills().catch(() => []),
      brokenSkillLinks(),
      skillsNeeded([
        config.agent.review.command,
        config.agent.revise.command,
        config.agent.stack ?? '',
        config.exec.command,
        ...config.exec.actions.map((x) => x.prompt),
      ]),
      skillExists(config.agent.review.command),
      skillExists(config.agent.revise.command),
      config.agent.stack ? skillExists(config.agent.stack) : Promise.resolve(false),
    ])
    const v: SlowSetup = {
      checks: c,
      skills,
      fetched: Object.fromEntries(Object.entries(sourceSyncs()).map(([u, x]) => [u, x.error ?? ''])),
      brokenLinks,
      needed,
      commands: { review, revise, stack: !!config.agent.stack && stack },
    }
    const said = JSON.stringify(v),
      changed = !!slowSetup && slowSetup.said !== said
    slowSetup = { at: Date.now(), v, said, of }
    if (changed) stale('/setup')
    return v
  })().finally(() => {
    if (slowReading?.p === p) slowReading = undefined
  })
  slowReading = { of, p }
  return p
}
async function slowSetupNow(fresh = false): Promise<SlowSetup> {
  const of = askedNow()
  if (fresh || !slowSetup || slowSetup.of.commands !== of.commands) return readSlowSetup()
  // a source added or taken off: what is kept is given at once, and the page is told when the new one is fetched
  if (slowSetup.of.sources !== of.sources || Date.now() - slowSetup.at > 60_000) void readSlowSetup().catch(() => {})
  return slowSetup.v
}
setTimeout(() => void readSlowSetup().catch(() => {}), 20_000).unref() // ready before Settings is first opened
// light: what the app needs to start, never waiting on the slow part (what is kept of it, if anything). fresh: after
// something that changes it (a skill installed), read again before answering
export const setupView = async (light = false, fresh = false) => {
  const slow = light ? slowSetup?.v : await slowSetupNow(fresh)
  return {
    configured: configured(),
    configFile: CONFIG_FILE,
    checks: slow?.checks,
    skills: slow?.skills ?? [],
    // your skills that are links this machine can't follow (Docker: the folder they point into isn't mounted; the next update mounts it, bin/skill-links)
    brokenLinks: slow?.brokenLinks ?? [],
    skillSources: skillSources(),
    skillsFetched: slow?.fetched ?? {}, // a source not in it is being fetched
    playbook: config.playbook ?? '', // where your standing corrections go (corrections.ts)
    reviewIn: reviewIn(),
    critInstalled: critInstalled(),
    workDir: WORK_DIR,
    clones: cloneState(),
    away: Object.keys(config.repos).filter(notHere),
    machine: fleet.machine,
    machines: fleetMachines(),
    machineNames: config.machineNames ?? {},
    cloneOn: config.cloneOn ?? {},
    removeFrom: config.removeFrom ?? {},
    // where each repository is checked out now: this machine's, and each worker's as it reports (machines.ts)
    checkedOut: {
      ...(fleet.machine && { [fleet.machine]: Object.keys(config.repos).filter((r) => !(r in cloneState())) }),
      ...Object.fromEntries(
        [...machines.values()].filter((m) => m.status?.repos).map((m) => [m.name, m.status!.repos!]),
      ),
    } as Record<string, string[]>,
    config: {
      repos: config.repos,
      connections: {
        scope: config.connections?.scope ?? {},
        talk: config.connections?.talk ?? [],
        use: config.connections?.use ?? {},
      },
      repoAccounts: config.repoAccounts ?? {},
      mergeOnGreen: config.mergeOnGreen ?? [],
      startIn: config.startIn ?? {},
      visuals: config.visuals ?? {},
      review: config.agent.review.command,
      revise: config.agent.revise.command,
      stack: config.agent.stack ?? '',
      workspaces: workspaces(),
      linearDesktop: !!config.linearDesktop,
      sandbox: sandboxMode(),
      // Basic or Advanced, and the settings made in Advanced that still apply (level.ts)
      level: levelOf(),
      // a public age key the keys file is encrypted to in backups, and the quiet note while there is none (secretsBackup.ts)
      secretsRecipient: recipientOf(userConfig()) ?? '',
      secretsNote: secretsNote(userConfig()),
      customs: customs(userConfig(), state.settings),
      terminal: config.terminal,
      compliance: config.compliance ?? {},
      orgs: config.orgs ?? {},
      explainBudgetUsd: config.explainBudgetUsd,
      exec: config.exec,
    },
    linearKey: hasKey(), // whether it is set; the key itself never leaves the server
    // the fleet extension is loaded (fleet/compose.fleet.yml sets it): onboarding then signs Tailscale in after GitHub
    fleet: !!process.env.CONCIERGE_FLEET,
    codeDirSet: CODE_DIR_SET, // CODE_DIR unset: clones go to Concierge's own folder (workDir), and setup says so
    placement: fleet.machine ? matrix() : [], // where each repository's work runs (machines.ts route)
    onboardingStep: state.onboardingStep,
    publish: publishOn(), // the publishing switch (publish.ts), as /health says it too
    // every skill the settings run (and the ones they name), found or missing here: a new machine shows what to sync
    needed:
      slow?.needed ??
      (await skillsNeeded([
        config.agent.review.command,
        config.agent.revise.command,
        config.agent.stack ?? '',
        config.exec.command,
        ...config.exec.actions.map((x) => x.prompt),
      ])),
    commands: slow?.commands ?? {
      review: await skillExists(config.agent.review.command),
      revise: await skillExists(config.agent.revise.command),
      stack: !!config.agent.stack && (await skillExists(config.agent.stack)),
    },
  }
}
export type SetupView = Awaited<ReturnType<typeof setupView>>
// light: what the app needs to start (no CLI checks, no skill source): it shows its boot screen until this answers

export const allowClone = (repo: string, machine: string, on: boolean) => {
  const now = new Set(config.cloneOn?.[repo] ?? []),
    off = new Set(config.removeFrom?.[repo] ?? [])
  if (on) {
    now.add(machine)
    off.delete(machine)
  } else {
    now.delete(machine)
    if (!repo.endsWith('/*')) off.add(machine)
  }
  const removeFrom = { ...config.removeFrom, [repo]: [...off] }
  // a whole organization ticked on a machine: the newest choice wins over an older untick of one of its repositories
  // there (that untick kept the repository off the machine while the main server counted it allowed, and its work
  // waited on a clone that never came: "still being cloned")
  if (on && repo.endsWith('/*'))
    for (const r of Object.keys(removeFrom))
      if (r.startsWith(repo.slice(0, -1))) removeFrom[r] = removeFrom[r].filter((m) => m !== machine)
  saveConfig({ cloneOn: { ...config.cloneOn, [repo]: [...now] }, removeFrom })
}

/** What these routes use from the rest of the server (server/index.ts hands it in). */
type Deps = { alignLater: (only?: string) => void }

export function setupRoutes(app: App, { alignLater }: Deps) {
  app.get('/setup', async (c) => c.json(await setupView(c.req.query('light') === '1', c.req.query('fresh') === '1')))
  app.get('/setup/repos', async (c) => c.json(await suggestions()))
  // the onboarding's repository search: every repository you reach, by name or description, or one pasted as a link
  app.get('/setup/repos/search', async (c) => {
    try {
      return c.json(await findRepos((c.req.query('q') ?? '').slice(0, 200)))
    } catch (e) {
      return c.json({ error: (e as Error).message }, 502)
    }
  })
  // where onboarding was left: the step's id, kept so it opens there again
  app.post('/setup/step', async (c) => {
    const { step } = await c.req.json<{ step?: unknown }>().catch(() => ({ step: undefined }))
    if (typeof step !== 'string' || !/^[a-z]{1,20}$/.test(step)) return c.json({ error: 'Not a step' }, 400)
    if (state.onboardingStep !== step) {
      state.onboardingStep = step
      save()
    }
    return c.json({ ok: true })
  })
  /** Which machines may clone a repository (several machines: a company may keep one off some). Allowing it here clones it. */
  app.post('/repos/clone-on', async (c) => {
    const { repo, machine, on } = (await c.req.json()) as { repo?: string; machine?: string; on?: boolean }
    // a repository, or a whole organization ("owner/*": its repositories now and later)
    const org = repo?.endsWith('/*') ? repo.slice(0, -2) : undefined
    if (!repo || !(org ? Object.keys(config.repos).some((r) => r.startsWith(`${org}/`)) : repo in config.repos))
      return c.json({ error: 'Not a watched repository or organization' }, 400)
    if (!machine || !fleetMachines().includes(machine)) return c.json({ error: 'No such machine' }, 400)
    allowClone(repo, machine, !!on)
    void ensureClones()
    alignLater(machine) // that machine clones it (or takes it off) now, if it is online
    return c.json(await setupView())
  })
  // unticking also takes the checkout off that machine (when nothing would be lost: setup.ts takeOff); ticking again undoes it
  app.post('/setup/clone', async (c) => {
    const { repo } = (await c.req.json()) as { repo: string }
    // cloning it here by hand allows it here
    if (fleet.machine && repo in config.repos) allowClone(String(repo), fleet.machine, true)
    try {
      return c.json(await cloneRepo(String(repo)))
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400)
    }
  })
  app.post('/setup/validate', async (c) => {
    const { repo, path } = (await c.req.json()) as { repo: string; path: string }
    return c.json(await validate(String(repo), String(path)))
  })
  // Basic or Advanced, and the custom settings that still apply (level.ts); one taken back to automatic
  app.get('/level', (c) => c.json({ level: levelOf(), customs: customs(userConfig(), state.settings) }))
  app.post('/level/reset', async (c) => {
    const a = await bodyOf(c, LevelReset)
    if (!a.ok) return a.res
    const r = resetOf(a.body.id, userConfig())
    if (!r) return c.json({ error: 'No such setting' }, 404)
    if (r.config) saveConfig(r.config as Parameters<typeof saveConfig>[0])
    if (r.settings) {
      Object.assign(state.settings, r.settings)
      save()
    }
    return c.json({ level: levelOf(), customs: customs(userConfig(), state.settings) })
  })
  app.post('/setup/skills', async (c) => c.json(await installSourceSkills()))
  // Settings → Skills: which skill each feature uses (method.ts), its default, and whether it is installed here
  app.get('/method', async (c) =>
    c.json({
      source: skillSources().join(', '),
      features: await Promise.all(
        (Object.keys(FEATURES) as (keyof typeof FEATURES)[])
          // by track, in the order the tracks are listed (the page groups them as they come)
          .sort((a, b) => trackAt(FEATURES[a].track) - trackAt(FEATURES[b].track))
          .map(async (k) => ({
            key: k,
            label: FEATURES[k].label,
            hint: FEATURES[k].hint,
            // its track and why it exists (Settings → Skills groups by track); an older page reads neither
            track: FEATURES[k].track,
            trackLabel: TRACKS[FEATURES[k].track].label,
            trackHint: TRACKS[FEATURES[k].track].hint,
            why: FEATURES[k].why,
            default: FEATURES[k].skill,
            skill: skillFor(k),
            found: !!(await skillPath(skillFor(k))),
          })),
      ),
    }),
  )
  // the profile once had the company's name: it isn't kept
  // the settings routes: server/routes/settings.ts
}
