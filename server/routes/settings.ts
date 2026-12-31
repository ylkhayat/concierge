// The settings routes, out of server/index.ts: mounted on the API there (same paths, same behaviour).
import { FEATURES, rereadMethods } from '../method.ts'
import { relative } from 'node:path'
import { VISUALS_MODES, type VisualsMode } from '../visuals.ts'
import { fleet } from '../fleet.ts'
import { machines } from '../machines.ts'
import { bus, pump } from '../runner.ts'
import { WORK_DIR, repoPath, saveConfig, userConfig, type Workspace } from '../config.ts'
import { accounts } from '../providers.ts'
import { CERTIFICATIONS, DATA, REGIONS, REVIEWS, ROLES, type Compliance } from '../readiness.ts'
import { allowed as allowedLogins, whoFrom } from '../access.ts'
import { notHere, ensureClones, repoOf, validate } from '../setup.ts'
import { condition } from '../conditions.ts'
import { playbookProblem, sendCorrections } from './corrections.ts'
import { config, save, state, type Settings } from '../store.ts'
import { setting } from '../paths.ts'
import { validHost } from '../sandbox.ts'
import { setCompliance } from '../orgs.ts'
import type { Hono as App } from 'hono'
import { bodyOf } from './validate.ts'
import { validRecipient } from '../secretsBackup.ts'
import { backups, secretsBackupRoutes, startBackups } from '../secretsSchedule.ts'
import { AccessBody, ConfigBody, SettingsBody } from '../../shared/api.ts'

// what these routes use that lives in index.ts
type Deps = Pick<
  typeof import('../index.ts'),
  'doPoll' | 'pollTickets' | 'allowClone' | 'alignLater' | 'setupView' | 'healthView'
>

export function settingsRoutes(app: App, { doPoll, pollTickets, allowClone, alignLater, setupView, healthView }: Deps) {
  const withoutName = (c?: Compliance) => {
    const { name: _, ...rest } = (c ?? {}) as Compliance & { name?: string }
    return rest
  }
  // the compliance profile, filled for you: from Linear and your code, as suggestions to take (complianceScan.ts)
  app.get('/access', (c) =>
    c.json({
      logins: allowedLogins(),
      you: whoFrom((n) => c.req.header(n)).login,
      proxied: whoFrom((n) => c.req.header(n)).proxied,
      fromEnv: (setting('ALLOW') ?? '')
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
    }),
  )
  app.post('/access', async (c) => {
    const a = await bodyOf(c, AccessBody)
    if (!a.ok) return a.res
    const { logins } = a.body
    if (
      !Array.isArray(logins) ||
      logins.some(
        (l) => typeof l !== 'string' || !/^[^\s@]+@[^\s@]+$|^[\w.-]+@github$|^[\w.-]+$/.test(l) || l.length > 120,
      )
    )
      return c.json({ error: 'A login is an email, as Tailscale shows it' }, 400)
    const you = whoFrom((n) => c.req.header(n)).login
    if (you && !logins.includes(you))
      return c.json({ error: 'Keep yourself on the list: you would lose access from here' }, 400)
    saveConfig({ access: { logins: [...new Set(logins.map((l) => l.trim()))] } })
    return c.json({ logins: allowedLogins(), you })
  })
  secretsBackupRoutes(app)
  startBackups()
  app.post('/config', async (c) => {
    const checked = await bodyOf(c, ConfigBody)
    if (!checked.ok) return checked.res
    const b = checked.body as {
      visuals?: { orgs?: Record<string, string>; repos?: Record<string, string> }
      mergeOnGreen?: string[]
      reviewIn?: 'crit' | 'concierge'
      playbook?: string
      repos?: Record<string, string>
      repoAccounts?: Record<string, string>
      review?: string
      revise?: string
      stack?: string
      workspaces?: Workspace[]
      linearDesktop?: boolean
      sandbox?: 'off' | 'log' | 'enforce'
      sandboxHosts?: string[]
      level?: 'basic' | 'advanced'
      secretsRecipient?: string
      terminal?: string
      explainBudgetUsd?: number
      skillAutoBudgetUsd?: number
      exec?: Partial<typeof config.exec>
      compliance?: Compliance
      orgCompliance?: { owner: string; compliance: Compliance | null }
      skills?: Record<string, string>
      skillSource?: string
      skillSources?: string[]
    }
    const errors: string[] = []
    if (b.repos) {
      if (!Object.keys(b.repos).length) errors.push('Pick at least one repository')
      for (const [repo, path] of Object.entries(b.repos)) {
        if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) errors.push(`${repo}: not an owner/repo name`)
        // only what is new or moved is checked, and only where it may be checked out: a repository kept off this machine
        // has no folder here by design (adding another one failed on it)
        else if ((config.repos[repo] && repoPath(path) === config.repos[repo]) || notHere(repo)) continue
        else {
          const v = await validate(repo, path)
          if (!v.ok) errors.push(`${repo}: ${v.error}`)
        }
      }
    }
    // a repository kept to one account: a watched repository, and an account that exists
    if (
      b.repoAccounts !== undefined &&
      (typeof b.repoAccounts !== 'object' ||
        Object.entries(b.repoAccounts).some(
          ([r, a]) => !(r in (b.repos ?? config.repos)) || typeof a !== 'string' || !accounts().some((x) => x.id === a),
        ))
    )
      errors.push('Each repository takes one of your accounts')
    if (b.secretsRecipient && !validRecipient(b.secretsRecipient))
      errors.push('That is not an age public key (it starts with age1; never paste the private one)')
    for (const k of ['review', 'revise'] as const) {
      const v = b[k]
      if (v !== undefined && (typeof v !== 'string' || !v.trim() || v.length > 200))
        errors.push(`The ${k} command can't be empty`)
    }
    if (
      b.stack !== undefined &&
      (typeof b.stack !== 'string' || b.stack.length > 200 || (b.stack.trim() && !b.stack.includes('{stack}')))
    )
      errors.push('The stack command must include {stack}')
    if (
      b.workspaces !== undefined &&
      (!Array.isArray(b.workspaces) || !b.workspaces.length || b.workspaces.some((w) => w !== 'review' && w !== 'exec'))
    )
      errors.push('Pick at least one workspace')
    if (b.terminal !== undefined && b.terminal !== 'Terminal' && b.terminal !== 'iTerm')
      errors.push('Terminal must be Terminal or iTerm')
    if (
      b.explainBudgetUsd !== undefined &&
      !(typeof b.explainBudgetUsd === 'number' && b.explainBudgetUsd >= 0.1 && b.explainBudgetUsd <= 20)
    )
      errors.push('Explain budget must be between $0.10 and $20')
    if (
      b.skillAutoBudgetUsd !== undefined &&
      !(typeof b.skillAutoBudgetUsd === 'number' && b.skillAutoBudgetUsd >= 0 && b.skillAutoBudgetUsd <= 200)
    )
      errors.push('The analysis budget must be between $0 and $200 a month')
    if (b.exec) {
      const x = b.exec
      if (
        x.command !== undefined &&
        (typeof x.command !== 'string' || x.command.length > 200 || (x.command && !x.command.includes('{ids}')))
      )
        errors.push('The exec command must include {ids}')
      if (x.teams !== undefined && (!Array.isArray(x.teams) || x.teams.some((t) => !/^[A-Z][A-Z0-9]*$/.test(t))))
        errors.push('Teams are Linear team keys like BLI')
      if (
        x.repoByPrefix !== undefined &&
        (typeof x.repoByPrefix !== 'object' ||
          Object.entries(x.repoByPrefix).some(
            ([k, v]) => !/^[A-Z][A-Z0-9]*$/.test(k) || !(v in (b.repos ?? config.repos)),
          ))
      )
        errors.push('Each prefix must map to a watched repository')
      if (
        x.allowedTools !== undefined &&
        (!Array.isArray(x.allowedTools) ||
          x.allowedTools.some((t) => typeof t !== 'string' || !t.trim() || t.length > 200))
      )
        errors.push('Allowed tools must be a list of tool rules')
    }
    // which skill each feature uses (method.ts): a skill name, or empty for its default
    if (
      b.skills !== undefined &&
      (typeof b.skills !== 'object' ||
        Object.entries(b.skills).some(
          ([k, v]) => !(k in FEATURES) || typeof v !== 'string' || !/^[\w:./-]{0,120}$/.test(v),
        ))
    )
      errors.push('Each feature takes a skill name')
    if (
      b.skillSource !== undefined &&
      (typeof b.skillSource !== 'string' ||
        (b.skillSource.trim() && !/^(https:\/\/|git@)[\w.@:/~-]+$/.test(b.skillSource.trim())))
    )
      errors.push('The skill source is a git repository URL (https:// or git@)')
    if (
      b.skillSources !== undefined &&
      (!Array.isArray(b.skillSources) ||
        b.skillSources.length > 20 ||
        b.skillSources.some((u) => typeof u !== 'string' || !/^(https:\/\/|git@)[\w.@:/~-]+$/.test(u.trim())))
    )
      errors.push('Each skill source is a git repository link (https:// or git@)')
    const checkCompliance = (k: Compliance) => {
      if (k.off !== undefined && typeof k.off !== 'boolean') errors.push('Compliance is on or off')
      const known: Record<string, [string, string][]> = {
        regions: REGIONS,
        certifications: CERTIFICATIONS,
        data: DATA,
        reviews: REVIEWS,
      }
      for (const [f, list] of Object.entries(known)) {
        const v = (k as Record<string, unknown>)[f]
        if (v !== undefined && (!Array.isArray(v) || v.some((x) => !list.some(([id]) => id === x))))
          errors.push(`Unknown ${f}`)
      }
      if (
        k.team !== undefined &&
        (!Array.isArray(k.team) ||
          k.team.length > 50 ||
          k.team.some(
            (m) =>
              typeof m?.name !== 'string' ||
              !m.name.trim() ||
              m.name.length > 60 ||
              !ROLES.some(([id]) => id === m.role) ||
              (m.pace !== undefined && !(Number(m.pace) > 0 && Number(m.pace) <= 50)) ||
              (m.teams !== undefined && (!Array.isArray(m.teams) || m.teams.some((t) => !/^[A-Z][A-Z0-9]*$/.test(t)))),
          ))
      )
        errors.push('Each person needs a name and a role')
    }
    if (b.compliance !== undefined) checkCompliance(b.compliance)
    // an organization's own profile (Settings → Compliance, per organization); null: back to the shared one
    const oc = b.orgCompliance
    if (
      oc !== undefined &&
      (typeof oc?.owner !== 'string' ||
        !/^[\w.-]{1,100}$/.test(oc.owner) ||
        (oc.compliance !== null && typeof oc.compliance !== 'object'))
    )
      errors.push('Which organization, and its profile')
    else if (oc?.compliance) checkCompliance(oc.compliance)
    if (b.reviewIn !== undefined && b.reviewIn !== 'crit' && b.reviewIn !== 'concierge')
      errors.push('Reviews happen in crit or in Concierge')
    // your playbook: a repository your sign-in can write to, asked of GitHub before it is kept
    const playbook = b.playbook?.trim() && repoOf(b.playbook)
    if (b.playbook?.trim()) {
      const no = playbook
        ? await playbookProblem(playbook)
        : 'Your playbook is a GitHub repository: owner/name or its link'
      if (no) errors.push(no)
    }
    if (errors.length) return c.json({ error: errors.join('. ') }, 400)

    const prev = userConfig().agent,
      prevRepos = Object.keys(config.repos)
    saveConfig({
      // kept as a folder name when it sits in the working directory: then each machine finds it in its own
      ...(b.repos && {
        repos: Object.fromEntries(
          Object.entries(b.repos).map(([r, p]) => {
            const rel = relative(WORK_DIR, repoPath(p))
            return [r, /^[\w-][\w.-]*$/.test(rel) ? rel : p]
          }),
        ),
      }),
      ...(b.repoAccounts && { repoAccounts: b.repoAccounts }),
      ...(Array.isArray(b.mergeOnGreen) && {
        mergeOnGreen: b.mergeOnGreen.filter((r) => typeof r === 'string' && r in config.repos),
      }),
      // Design's visuals: off, auto or always, per workspace and per repository (visuals.ts); anything else is dropped
      ...(b.visuals &&
        typeof b.visuals === 'object' && {
          visuals: {
            orgs: Object.fromEntries(
              Object.entries(b.visuals.orgs ?? {}).filter(
                ([o, m]) => /^[\w.-]+$/.test(o) && VISUALS_MODES.includes(m as VisualsMode),
              ),
            ) as Record<string, VisualsMode>,
            repos: Object.fromEntries(
              Object.entries(b.visuals.repos ?? {}).filter(
                ([r, m]) => r in config.repos && VISUALS_MODES.includes(m as VisualsMode),
              ),
            ) as Record<string, VisualsMode>,
          },
        }),
      ...(b.reviewIn && { reviewIn: b.reviewIn }),
      ...(b.playbook !== undefined && { playbook: playbook || undefined }),
      ...(b.terminal && { terminal: b.terminal as 'Terminal' | 'iTerm' }),
      ...(b.workspaces && { workspaces: [...new Set(b.workspaces)] }),
      ...(typeof b.linearDesktop === 'boolean' && { linearDesktop: b.linearDesktop }),
      ...((b.sandbox === 'off' || b.sandbox === 'log' || b.sandbox === 'enforce') && { sandbox: b.sandbox }),
      ...(Array.isArray(b.sandboxHosts) &&
        b.sandboxHosts.every(validHost) && {
          sandboxHosts: [...new Set(b.sandboxHosts.map((h) => h.toLowerCase()))].slice(0, 100),
        }),
      ...((b.level === 'basic' || b.level === 'advanced') && { level: b.level }),
      ...(b.secretsRecipient !== undefined && { secretsRecipient: b.secretsRecipient || undefined }),
      ...(b.explainBudgetUsd !== undefined && { explainBudgetUsd: b.explainBudgetUsd }),
      ...(b.skillAutoBudgetUsd !== undefined && { skillAutoBudgetUsd: b.skillAutoBudgetUsd }),
      ...(b.exec && { exec: b.exec }),
      // the profile moves off its old key (company) on the first save
      ...(b.compliance && { compliance: { ...withoutName(config.compliance), ...b.compliance }, company: undefined }),
      ...(b.skills && {
        skills: Object.fromEntries(Object.entries({ ...config.skills, ...b.skills }).filter(([, v]) => v?.trim())),
      }),
      ...(b.skillSource !== undefined && { skillSource: b.skillSource.trim() || undefined }),
      // the list replaces the single source of before
      ...(b.skillSources !== undefined && {
        skillSources: [...new Set(b.skillSources.map((u) => u.trim().replace(/\/$/, '')))],
        skillSource: undefined,
      }),
      ...((b.review || b.revise || b.stack !== undefined) && {
        agent: {
          ...(b.stack !== undefined && { stack: b.stack.trim() }),
          ...(b.review && { review: { ...prev?.review, command: b.review.trim() } }),
          ...(b.revise && { revise: { ...prev?.revise, command: b.revise.trim() } }),
        },
      }),
    })
    if (b.playbook !== undefined) {
      condition('playbook', undefined)
      void sendCorrections() // (what waited for it goes now)
    }
    if (b.skills) void rereadMethods()
    doPoll() // pick up the newly watched repos right away
    if (b.exec) pollTickets()
    bus.emit('change')
    // a repository added from this machine's page may be cloned here (other machines wait until you allow them)
    if (b.repos && fleet.machine)
      for (const r of Object.keys(b.repos)) if (!(prevRepos as string[]).includes(r)) allowClone(r, fleet.machine, true)
    if (b.repos) void ensureClones() // a repository new to this machine is cloned in the background
    if (b.orgCompliance)
      setCompliance(b.orgCompliance.owner, b.orgCompliance.compliance && withoutName(b.orgCompliance.compliance))
    if (b.repos || b.skillSources !== undefined || b.skillSource !== undefined) alignLater() // every machine follows (clones, skill sources)
    // a key just set: the first backup exists at once
    if (b.secretsRecipient) await backups.run().catch((e) => console.warn(`secrets backup: ${e.message}`))
    return c.json(await setupView())
  })
  app.post('/settings', async (c) => {
    const checked = await bodyOf(c, SettingsBody)
    if (!checked.ok) return checked.res
    const b = checked.body as Partial<Settings>
    const before = JSON.stringify(state.settings)
    if (b.timezone !== undefined) {
      try {
        new Intl.DateTimeFormat('en', { timeZone: b.timezone })
      } catch {
        return c.json({ error: 'Unknown time zone' }, 400)
      }
      state.settings.timezone = b.timezone
    }
    // the machine jobs run on (one on your VPN): a fleet machine's name, or empty for the one that runs Concierge
    if (b.jobMachine !== undefined) {
      if (b.jobMachine && b.jobMachine !== fleet.machine && !machines.has(b.jobMachine))
        return c.json({ error: `No machine called ${b.jobMachine}` }, 400)
      if (b.jobMachine) state.settings.jobMachine = b.jobMachine
      else delete state.settings.jobMachine
    }
    if (b.maxJobs !== undefined) {
      if (!Number.isInteger(b.maxJobs) || b.maxJobs < 1 || b.maxJobs > 8)
        return c.json({ error: 'parallel reviews must be 1 to 8' }, 400)
      state.settings.maxJobs = b.maxJobs
    }
    if (b.replanCapUsd !== undefined) {
      if (!(typeof b.replanCapUsd === 'number' && b.replanCapUsd >= 0 && b.replanCapUsd <= 100))
        return c.json({ error: 're-planning a day must be 0 to 100 dollars' }, 400)
      state.settings.replanCapUsd = b.replanCapUsd
    }
    // the publishing switch (publish.ts): on only by a person's click in a browser (a page's request says how it was
    // made: a script asking for it doesn't, and is refused); off at once, from anywhere
    if (b.publish !== undefined) {
      if (b.publish === true && !c.req.header('sec-fetch-mode'))
        return c.json(
          { error: 'Publishing is turned on from the switch on the page, by you', code: 'publish-click' },
          403,
        )
      const was = state.settings.publish === true
      if (b.publish) state.settings.publish = true
      else delete state.settings.publish
      if (b.publish && !was) bus.emit('publish-on') // what waited for it goes now (index.ts)
    }
    if (b.dailyBudgetUsd !== undefined) {
      if (
        b.dailyBudgetUsd !== null &&
        !(typeof b.dailyBudgetUsd === 'number' && b.dailyBudgetUsd >= 0 && b.dailyBudgetUsd <= 10000)
      )
        return c.json({ error: 'budget must be a dollar amount or empty' }, 400)
      state.settings.dailyBudgetUsd = b.dailyBudgetUsd
    }
    // nothing changed (the Standup page says its time zone each time it opens): nothing saved, no page told to read again
    if (JSON.stringify(state.settings) === before) return c.json(healthView())
    save()
    pump() // a higher cap may free queued reviews
    bus.emit('health')
    return c.json(healthView())
  })
}
