// Settings: built-in defaults, overridden by what the user saved (only `repos` is required).
// Templates use {number} {repo} {event} {note} {gif}.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import { CONFIG_DIR, setting, STATE_DIR } from './paths.ts'
import { fleet } from './fleet.ts'

/** A skill a ticket run loads by rule (Config.exec.rules). `match`/`unless`: regular expressions over the ticket's
 *  title and description (case-insensitive). `bug`: only for a bug report, `env`: only about that environment. */
export type SkillRule = {
  skill: string
  why: string
  match?: string
  unless?: string
  bug?: boolean
  env?: 'prod' | 'dev'
}

export type Config = {
  repos: Record<string, string> // "owner/repo" → its checkout: a folder name in this machine's working directory (WORK_DIR), or an absolute path
  // with several machines: the ones each repository (or organization, "owner/*") may be cloned onto (a company may keep a repository off some). A
  // new machine clones none until you allow it; a checkout already there stays (delete the folder to take it off)
  reviewIn?: 'crit' | 'concierge' // where review findings are read and answered: crit, or Concierge itself (no crit needed). Unset: Concierge
  machineNames?: Record<string, string> // what you call each machine (its id stays DECK_NAME): shown everywhere instead
  cloneOn?: Record<string, string[]>
  // the code graph (codeGraph.ts) is built for every repository; the ones listed here are switched off
  codeGraph?: { off?: string[] }
  startIn?: Record<string, string> // "owner/repo" → the folder in it its runs start in (a repo that refuses Claude at its root)
  // the machines a repository was unticked on: each takes its checkout off (only when nothing would be lost)
  removeFrom?: Record<string, string[]>
  port: number
  pollSeconds: number
  hooks?: { port?: number } // the GitHub webhook listener's own port on 127.0.0.1 (hooks.ts); unset: 8790
  maxJobs: number
  autoStart: boolean
  explainBudgetUsd: number // per explain run, passed as --max-budget-usd; its parts share it (explainParts.ts)
  explainTier?: 'auto' | 'small' | 'large' // which model writes an explanation's parts: auto picks by the size of the change, the large one for the voice (Advanced; none: auto)
  explainAhead?: boolean // explain your PRs and the ones you review in the background when they appear or move, behind your own work (explainAhead.ts; none: on)
  assistantCapUsd?: number // the most the assistant may spend a day (none: $0.50, assistant.ts); Advanced
  conductorCapUsd?: number // the most one conductor may spend in all (conductor.ts; none: $2)
  conductorMaxRuns?: number // the most runs one conductor may start (none: 6)
  repoAccounts?: Record<string, string> // "owner/repo" → the one account its work runs on (none: the order in Accounts)
  ciGate?: Record<string, string> // "owner/repo" → the check that decides its CI ("CI passed"): other checks, an autofix that fails by design, never turn a PR red (ci.ts)
  mergeOnGreen?: string[] // repositories whose Ship as one PR runs merge their PR themselves once its checks pass (your own projects)
  // Design's visuals (visuals.ts): per workspace (organization) and per repository, a repository's own first; none: off
  visuals?: {
    orgs?: Record<string, import('./visuals.ts').VisualsMode>
    repos?: Record<string, import('./visuals.ts').VisualsMode>
  }
  replyCaps?: Partial<Record<'answer' | 'edit' | 'change', number>> // most one reply run may spend, per route (replyRoute.ts)
  terminal: 'Terminal' | 'iTerm'
  // who does the work: a provider per kind of work, the order to fall back in when one is over its budget or limit,
  // a daily budget each, and the models OpenAI and Llama run (providers.ts)
  planRules?: Record<string, Partial<import('./planRules.ts').Rules>> // a workspace's planning rules, by its GitHub owner (planRules.ts)
  connections?: {
    bankOnly?: boolean
    scope?: Record<string, string[]>
    talk?: string[]
    use?: Record<string, Partial<Record<'agents' | 'discussions' | 'planner', boolean>>>
    sets?: Partial<Record<import('./connectorSets.ts').RunKind, Record<string, string[]>>> // per kind of run, per repository ('*': all): the connectors its runs start (connectorSets.ts); unset: inferred from the runs
    skillSets?: Partial<Record<import('./connectorSets.ts').RunKind, Record<string, string[]>>> // the same for the skills its runs list, beside the always kept (skillSets.ts); unset: inferred
    trims?: Partial<Record<import('./connectorSets.ts').RunKind, { servers?: string[]; skills?: string[] }>> // what Analyse took out of a kind's runs: connectors and skills its measured runs never used (runTrim.ts); one asked for 3+ times a week comes back
  } // use: what each connection is in for (launch.ts); talk: the switch before it, read as discussions and planner // scope: a connection's name → the workspaces (GitHub owners) whose runs may use it; none listed, every one (launch.ts reach). bankOnly: every run gets exactly the connection bank, nothing of the account's own (bank.ts)
  providers?: {
    use?: Partial<Record<import('./providers.ts').Work, string>>
    fallback?: string[]
    budgets?: Record<string, number>
    models?: Record<string, { large?: string; small?: string; reading?: string; planner?: string; subagents?: string }> // per account: agents (large), quick calls (small), and for Claude the deeper reads and plans; unset: inherit
    stopAt?: number // how full (percent) a Claude plan window may get before its agents pause; 100: until Claude refuses
  }
  // accounts beyond the built-in Claude, OpenAI and Llama (or settings for those): each with its own sign-in (providers.ts)
  accounts?: import('./providers.ts').Account[]
  // accounts you removed: every machine deletes their sign-in when it reads this, one that was off included (signin.ts)
  removedAccounts?: import('./signinRules.ts').Removed[]
  playbook?: string // owner/repo: the private repository your standing corrections are added to (corrections.ts); unset: none are taken
  skillAutoBudgetUsd?: number // what Analyse may spend a month on its own, on the costliest skills of yours (skillAuto.ts); unset: $10
  skillsRepo?: string | string[] // git checkouts of your skills (e.g. ~/.claude, ~/.claude/private): pulled every hour, so a second machine keeps up
  // Basic (unset) or Advanced: how much of Concierge to tune (level.ts); the same on every machine and browser
  level?: 'basic' | 'advanced'
  secretsRecipient?: string // a PUBLIC age key (age1...): backups of the keys file are encrypted to it (secretsBackup.ts); the private half is never here
  sandbox?: 'off' | 'log' | 'enforce' // the agent sandbox's mode (sandbox.ts, docs/sandbox.md): off (runs are not sandboxed), log hosts and confine nothing, or enforce the host list and write confinement; unset: log
  sandboxHosts?: string[] // hosts the sandbox lets agents reach, beyond its table (sandbox.ts HOSTS)
  linearDesktop?: boolean // open Linear links in the Linear desktop app (linear://) instead of the browser
  workspaces?: Workspace[] // which halves of the app you use; unset: Review, plus Exec once it has a command
  // the areas of your code and the words that point to each ({"web-app": ["frontend", "settings page"]}): a PR's area
  // when its title has no conventional scope, and which PR a ticket's next step is about
  areas?: Record<string, string[]>
  access?: { logins: string[] } // who may open it through the tailnet link (access.ts), by their Tailscale login
  compliance?: import('./readiness.ts').Compliance // where its users are, its certifications, data, required reviews, and the people who build it: what every plan is checked against
  skills?: Partial<Record<import('./method.ts').Feature, string>> // which skill each feature uses (method.ts); unset: its default
  skillSource?: string // the git repo a new setup's skills come from (Settings → Skills); unset: github.com/ylkhayat/agent-skills
  // where each organization manages its work (orgs.ts), and what its plans are checked against (its own compliance
  // profile, readiness.ts profileFor; none: the shared one, or off for your personal one)
  // workspace: added as a workspace in Settings → Workspaces (one with watched repositories is one anyway)
  orgs?: Record<
    string,
    { tracker?: 'linear' | 'github'; compliance?: import('./readiness.ts').Compliance; workspace?: boolean }
  >
  skillSources?: string[] // git repositories of skills you added (onboarding, Settings → Skills): their skills reach the agents (setup.ts)
  sourceNames?: Record<string, string> // a name you gave a skill source ("Personal", "Work"), by its link: shown wherever it is named
  skillHomes?: { skills: Record<string, string>; prefixes: Record<string, string> } // where you moved a local skill (by name, by its prefix like globex-): offered first next time, never used without your pick
  removedSkills?: string[] // skills of the sources you took out of use (Settings → Skills): never linked again, until you restore one (skillOverride.ts)
  // Exec mode: ship your Linear tickets with a command such as /my-exec
  exec: {
    command: string // {ids} becomes the ticket ids in order, space separated; '' turns exec mode off
    teams: string[] // Linear team keys to show; empty means all
    syncStatus?: boolean // a ticket's Linear status follows the work done here (linearSync.ts); false: never
    repoByPrefix: Record<string, string> // ticket prefix ("BLI") → owner/repo in `repos`
    allowedTools: string[]
    // One-click ways past a ticket that waits on you. {id} {title} {url} {slug} {note} are filled in;
    // {note} is what you typed (empty when you typed nothing).
    actions: ExecAction[]
    // skills a ticket run loads first, by rule: when the ticket's text matches (and not `unless`), and for a bug, in
    // the environment it is about. Anything less clear goes to a small model that reads the ticket against the catalog
    rules?: SkillRule[]
  }
  agent: {
    review: { command: string; instructions: string } // someone asked you to review
    revise: { command: string; instructions: string } // your own PR has feedback
    post: string // resume prompt: submit the review as comments, or approve ({event} {note} {gif})
    publish: string // resume prompt: push fixes and post replies on your own PR
    allowedTools: string[] // what headless runs may do without asking
    // Optional: where your review skill keeps its PR worktree. Lets the app spot a crit session for a
    // review you started by hand, and lets Explain reuse that checkout. e.g. "{repoPath}/.claude/worktrees/review-pr-{number}"
    worktree?: string
    // Optional: your stack command, opened in the terminal from a stacked PR. {stack} is GitHub's stack number. e.g. "/review-stack {stack}"
    stack?: string
  }
}

export type Workspace = 'review' | 'exec'

export type ExecAction = {
  id: string
  label: string
  hint: string
  icon?: 'play' | 'file' | 'reply' | 'wand' | 'search'
  prompt: string // the slash command and instructions for an unattended run, from the ticket's repo
  confirm?: string // asked before running, for actions that push or post
  env?: 'prod' | 'dev' // offered only on tickets about this environment (or when it is unknown)
  allowedTools?: string[] // replaces exec.allowedTools for this action's runs (an investigation gets read-only tools)
}

// Reading from the shell: what agents glue their commands with (cd …; grep … | head). Claude Code checks each part of
// a compound command, so one missing part denies it all. Nothing here writes, deletes or publishes.
export const SHELL_READS = [
  'cd',
  'ls',
  'cat',
  'head',
  'tail',
  'grep',
  'rg',
  'wc',
  'sort',
  'uniq',
  'cut',
  'diff',
  'echo',
  'printf',
  'sed -n',
  'basename',
  'dirname',
  'realpath',
  'pwd',
  'true',
  'ps',
  'date',
  'stat',
] // ps: is my test run still going; date/stat: how old is this file
  .map((c) => `Bash(${c}:*)`)

export const DEFAULTS: Config = {
  repos: {},
  port: 4747,
  pollSeconds: 60,
  maxJobs: 2,
  autoStart: true,
  explainBudgetUsd: 1.5,
  terminal: 'Terminal',
  exec: {
    command: '',
    teams: [],
    repoByPrefix: {},
    allowedTools: [
      'Read',
      'Grep',
      'Glob',
      'Edit',
      'Write',
      'Agent',
      'Skill',
      'ToolSearch',
      'TodoWrite',
      'Bash(git:*)',
      'Bash(gh:*)',
      'Bash(pnpm:*)',
      'Bash(npx:*)',
      'Bash(uv:*)',
      'Bash(make:*)',
      'Bash(curl:*)',
      'Bash(claude:*)',
      ...SHELL_READS,
      'Bash(jq:*)',
      'Bash(python3:*)',
      'Bash(mkdir:*)',
      'Bash(rm -rf /tmp:*)',
      'mcp__plugin_productivity_linear',
      'mcp__claude_ai_Linear',
      'mcp__claude_ai_Sentry',
    ],
    actions: [
      {
        id: 'proceed',
        label: 'Proceed with implementation',
        icon: 'play',
        hint: 'Re-run with your decision to build now instead of refining further.',
        prompt:
          '{command}\n\nDecision from the ticket owner, made in Concierge: proceed with the implementation of {id} now. ' +
          'Treat the decisions in the latest human comments on {id} as settled and do not route it back to refinement; ' +
          'put anything still open in the PR description instead. Remove the "Refinement" label.{note}',
      },
    ],
  },
  agent: {
    review: {
      command: '/review-pr {number}',
      instructions:
        'Launched headless by Concierge. Prepare the review: start crit, print the line "crit is at http://localhost:<port>", ' +
        'and author your findings as crit comments. Then end your turn with a short summary. Do not wait for Finish Review ' +
        'and post nothing to GitHub unless the prompt says the reviewer asked. The reviewer will resume this session to finalize.',
    },
    revise: {
      command: '/revise {repo}#{number}',
      instructions:
        "Launched headless by Concierge for the PR author. Bring the reviewers' open threads into crit, print the line " +
        '"crit is at http://localhost:<port>", then end your turn with a short summary. Do not edit code, push, or post to GitHub ' +
        'unless the prompt says the author asked to publish. The author will resume this session to fix and finalize.',
    },
    post:
      'The reviewer clicked "{event}" in Concierge: submit this review to GitHub now as event {event}.\n' +
      'Reviewer note: {note}\nGIF: {gif}\n' +
      'Both answers are here, so do not ask for them. You are headless and nobody can answer questions. ' +
      'If something blocks submission, stop and explain it instead of asking. End with the review URL.',
    publish:
      'The author clicked "Publish" in Concierge. That is the explicit instruction to publish: push the fix commits. ' +
      'The drafted replies are posted by Concierge, not by you: list them in your final message. Never rewrite published history. If nothing is fixed or drafted yet, say so and publish nothing. ' +
      'You are headless and nobody can answer questions. If something blocks publishing, stop and explain it instead of asking. End with the PR URL.',
    allowedTools: [
      'Read',
      'Grep',
      'Glob',
      'Agent',
      'Write',
      'Edit',
      'Skill',
      'ToolSearch',
      'TodoWrite',
      'Bash(gh:*)',
      'Bash(git:*)',
      'Bash(crit:*)',
      'Bash(nohup crit:*)',
      'Bash(jq:*)',
      'Bash(python3:*)',
      // shell glue the review skills use; nothing here can delete or publish
      'Bash(mkdir:*)',
      'Bash(export:*)',
      'Bash(curl -s:*)',
      'Bash(sleep:*)',
      'Bash(seq:*)',
      'Bash(tr:*)',
      ...SHELL_READS,
      'Bash(npm:*)',
      'Bash(pnpm:*)',
      'Bash(yarn:*)',
      'Bash(bun:*)',
    ],
  },
}

export type UserConfig = Partial<Omit<Config, 'agent' | 'exec'>> & { exec?: Partial<Config['exec']> } & {
  agent?: Partial<Omit<Config['agent'], 'review' | 'revise'>> & {
    review?: Partial<Config['agent']['review']>
    revise?: Partial<Config['agent']['revise']>
  }
  // two values for one setting, from machines that had not seen each other's change (settingsLog.ts): yours to choose
  syncConflicts?: Record<string, import('./settingsLog.ts').Conflict>
}

// Saved by the onboarding / Settings in the app; nobody needs to edit it by hand.
export const CONFIG_FILE = join(CONFIG_DIR, 'config.json')
const LEGACY = new URL('../config.json', import.meta.url) // older installs kept it in the repo

function load(): UserConfig {
  if (existsSync(CONFIG_FILE)) return JSON.parse(readFileSync(CONFIG_FILE, 'utf8'))
  if (existsSync(LEGACY) && !process.env.NODE_TEST_CONTEXT) {
    const legacy = JSON.parse(readFileSync(LEGACY, 'utf8'))
    write(legacy) // migrate once; the repo copy can be deleted afterwards
    return legacy
  }
  return {}
}
function write(u: UserConfig) {
  mkdirSync(dirname(CONFIG_FILE), { recursive: true })
  writeFileSync(CONFIG_FILE + '.tmp', JSON.stringify(u, null, 2))
  renameSync(CONFIG_FILE + '.tmp', CONFIG_FILE)
}

const expand = (p: string) => p.replace(/^~(?=\/|$)/, homedir())
/** Whether this machine says where its clones live (CODE_DIR); without it they go to Concierge's own folder below. */
export const CODE_DIR_SET = !!(process.env.DECK_CODE || process.env.CODE_DIR)
/** This machine's working directory: where its repositories live, and where a missing one is cloned (each machine's
 *  CODE_DIR, mounted in the container at DECK_CODE). Neither: ~/code on a native install that has one, else
 *  Concierge's own codebases folder in its state (docker-compose.yml mounts the same one). */
export const WORK_DIR = expand(
  process.env.DECK_CODE ||
    process.env.CODE_DIR ||
    (!process.env.CLAUDE_CONFIG_DIR && existsSync(join(homedir(), 'code')) ? '~/code' : join(STATE_DIR, 'codebases')),
)
/** A repository's checkout on this machine: a bare folder name sits in the working directory. */
export const repoPath = (v: string) => {
  const p = expand(v)
  return isAbsolute(p) ? p : join(WORK_DIR, p)
}
/** Concierge's own clones, on every machine: agents never work in the person's clones, and in Docker they sit on a volume
 *  of the container's own (git through the macOS bind mount took minutes per worktree, there seconds). A native install
 *  keeps them in its state. DECK_CLONES= (empty) works in the configured clones instead. */
export const CLONES = process.env.DECK_CLONES ?? join(STATE_DIR, 'clones')
/** Where worktrees go: next to Concierge's own clones when it has them, so they sit on the same fast disk. */
export const WT_DIR = CLONES ? join(CLONES, '.worktrees') : join(STATE_DIR, 'worktrees')
const ready = new Set<string>() // repos whose own clone is made: config.repos points there
const ownClone = (k: string) => join(CLONES, k.replace(/\//g, '__'))
/** Make Concierge's own clone of each repo, one at a time, in the background; each repo switches over once its clone is
 *  whole. The pending fix marks (refs/concierge/*) come along. Safe to call again: a made clone is skipped. */
export async function makeClones() {
  if (!CLONES) return
  const { execFile } = await import('node:child_process')
  const { promisify } = await import('node:util')
  const { rm, access, rename } = await import('node:fs/promises')
  const run = promisify(execFile)
  const git = (...a: string[]) =>
    run('git', a, {
      timeout: 3 * 3600_000,
      maxBuffer: 1 << 24,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    }).then((r) => r.stdout.trim())
  for (const [k, v] of Object.entries(user.repos ?? {})) {
    const src = repoPath(v),
      dest = ownClone(k)
    if (ready.has(k)) continue
    // a repo this machine has no clone of (one allowed only elsewhere): nothing to copy, nothing to say
    if (
      !(await access(src).then(
        () => true,
        () => false,
      ))
    )
      continue
    try {
      if (
        !(await access(join(dest, '.git')).then(
          () => true,
          () => false,
        ))
      ) {
        const url = await git('-C', src, 'remote', 'get-url', 'origin')
        await rm(dest + '.part', { recursive: true, force: true })
        // its objects from the clone on disk, only what that lacks from GitHub (a fresh download is minutes and gigabytes)
        await git('clone', '-q', '--reference-if-able', src, '--dissociate', url, dest + '.part')
        const hooks = await git('-C', src, 'config', '--local', '--get', 'core.hooksPath').catch(() => '')
        if (hooks) await git('-C', dest + '.part', 'config', 'core.hooksPath', hooks)
        await rename(dest + '.part', dest)
      }
      // its packages, before anything works in it: the repo's own commit hooks (husky: oxfmt, lint-staged) run from
      // them, and every worktree inside the clone finds them by walking up. Scripts off: the hooks need the tools, not
      // their native builds
      if (
        !(await access(join(dest, 'node_modules')).then(
          () => true,
          () => false,
        ))
      ) {
        const has = (f: string) =>
          access(join(dest, f)).then(
            () => true,
            () => false,
          )
        const inst = (await has('pnpm-lock.yaml'))
          ? ['pnpm', 'install', '--frozen-lockfile', '--prefer-offline', '--ignore-scripts']
          : (await has('yarn.lock'))
            ? ['yarn', 'install', '--frozen-lockfile', '--ignore-scripts']
            : (await has('package-lock.json'))
              ? ['npm', 'ci', '--ignore-scripts']
              : undefined
        if (inst) {
          console.log(`own clone ${k}: installing its packages (${inst.join(' ')})`)
          await run(inst[0], inst.slice(1), {
            cwd: dest,
            timeout: 3600_000,
            maxBuffer: 1 << 26,
            env: { ...process.env, CI: '1' },
          })
        }
      }
      // marks made in the old clone since: copied every start until nothing is left there to copy
      await git('-C', dest, 'fetch', '-q', src, '+refs/concierge/*:refs/concierge/*').catch(() => '')
      // the agents' branches there too (those its worktrees in Concierge's state have out, and revise-*), so a run on
      // the PR finds a commit still waiting to be pushed. Only ever moved forward (no +): never over what this clone has
      // since. Your own branches stay in your clone
      const trees = await git('-C', src, 'worktree', 'list', '--porcelain').catch(() => '')
      const agents = new Set(
        trees
          .split('\n\n')
          .filter((b) => b.match(/^worktree (.+)$/m)?.[1]?.startsWith(STATE_DIR + '/'))
          .map((b) => b.match(/^branch refs\/heads\/(.+)$/m)?.[1])
          .filter((b): b is string => !!b),
      )
      for (const b of (
        await git('-C', src, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/revise-*').catch(() => '')
      ).split('\n'))
        if (b) agents.add(b)
      if (agents.size)
        await git('-C', dest, 'fetch', '-q', src, ...[...agents].map((b) => `refs/heads/${b}:refs/heads/${b}`)).catch(
          () => '',
        )
      ready.add(k)
      Object.assign(config, resolve(user))
      console.log(`own clone ready: ${k} at ${dest}`)
    } catch (e) {
      console.error(`own clone of ${k} failed (it keeps using ${src}):`, (e as Error).message)
    }
  }
}
/** The clones repos used before their own one: the worktrees made there (and runs still in them) belong to those. */
export const formerRepos = (): Record<string, string> =>
  Object.fromEntries(
    Object.entries(user.repos ?? {})
      .filter(([k]) => ready.has(k))
      .map(([k, v]) => [k, repoPath(v)])
      .filter(([k, p]) => p !== ownClone(k)),
  )
function resolve(u: UserConfig): Config {
  return {
    ...DEFAULTS,
    ...u,
    // was `company` before it was the compliance profile: read from there until the next save moves it
    compliance: u.compliance ?? (u as { company?: Config['compliance'] }).company,
    playbook: u.playbook, // (named here, so one taken off on another machine is off here too: Object.assign keeps what is absent)
    exec: { ...DEFAULTS.exec, ...u.exec },
    agent: {
      ...DEFAULTS.agent,
      ...u.agent,
      review: { ...DEFAULTS.agent.review, ...u.agent?.review },
      revise: { ...DEFAULTS.agent.revise, ...u.agent?.revise },
    },
    repos: Object.fromEntries(
      Object.entries(u.repos ?? {}).map(([k, v]) => [k, ready.has(k) ? ownClone(k) : repoPath(v)]),
    ),
    ...(setting('PORT') && { port: Number(setting('PORT')) }),
  }
}

let user = load()
/** Live settings. Modules hold this object, so saving updates it in place and nothing needs a restart. */
export const config: Config = resolve(user)
export const configured = () => Object.keys(config.repos).length > 0
export const userConfig = () => user

const withReads = (l: string[]) => [...new Set([...l, ...SHELL_READS])]
// a settings file written before SHELL_READS existed has its own review list, which replaces the defaults: add them
if (user.agent?.allowedTools && SHELL_READS.some((t) => !user.agent!.allowedTools!.includes(t)))
  queueMicrotask(() => saveConfig({ agent: { allowedTools: withReads(user.agent!.allowedTools!) } }))
if (
  [user.exec?.allowedTools, ...(user.exec?.actions ?? []).map((a) => a.allowedTools)].some(
    (l) => l && SHELL_READS.some((t) => !l.includes(t)),
  )
)
  queueMicrotask(() =>
    saveConfig({
      exec: {
        ...(user.exec?.allowedTools && { allowedTools: withReads(user.exec.allowedTools) }),
        ...(user.exec?.actions && {
          actions: user.exec.actions.map((a) =>
            a.allowedTools ? { ...a, allowedTools: withReads(a.allowedTools) } : a,
          ),
        }),
      },
    }),
  )

/** Told of every change to the settings made on this machine (settingsSync.ts takes them to the other machines). */
export const onSave = new Set<(before: UserConfig, after: UserConfig) => void>()
/** The settings replaced as a whole: as the log of changes has them (kept on disk here whichever machine runs
 *  Concierge: the log is the same on all), or, `told`, a change made here that the other machines must hear of. */
export function replaceUser(next: UserConfig, told = false) {
  const before = user
  user = next
  if (!told || !fleet.elsewhere()) write(user)
  Object.assign(config, resolve(user))
  if (told) for (const f of onSave) f(before, user)
}

export function saveConfig(patch: UserConfig) {
  const before = user
  user = {
    ...user,
    ...patch,
    ...(patch.agent && { agent: { ...user.agent, ...patch.agent } }),
    ...(patch.exec && { exec: { ...user.exec, ...patch.exec } }),
  }
  // a worker (another machine is the control plane) keeps it in memory only: config.json syncs, and two machines
  // writing it at once would leave conflict copies. The control plane writes the same change
  if (!fleet.elsewhere()) write(user)
  Object.assign(config, resolve(user))
  for (const f of onSave) f(before, user)
}

/** Fill {placeholders}; unknown ones are left as-is. */
export const fill = (t: string, vars: Record<string, string | number>) =>
  t.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m))

export const workspaces = (): Workspace[] =>
  config.workspaces?.length ? config.workspaces : config.exec.command ? ['review', 'exec'] : ['review']

let readAt = 0
/** config.json as another machine saved it (the file syncs): read again when it changed. */
export async function reloadConfig() {
  const m = await stat(CONFIG_FILE).then(
    (s) => s.mtimeMs,
    () => 0,
  )
  if (!m || m === readAt) return
  readAt = m
  try {
    user = JSON.parse(await readFile(CONFIG_FILE, 'utf8'))
    Object.assign(config, resolve(user))
  } catch {
    /* mid-sync: next time */
  }
}
