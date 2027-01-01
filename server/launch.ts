// Every agent Concierge starts says what it is for (its purpose), and this file decides, the same way for all of them,
// what it may reach: which built-in tools, which connectors, and how. Before, each feature built its own flags, so each
// fix landed in one caller and stayed broken in the next (the planner loaded every connector whole, 208k tokens before
// its first word, and stopped at once; discussions saw no connector at all; a big PR's prompt passed the argument limit).
//
//   purpose      what it is                                connectors
//   agent        a run: Ship, a review, a revise, visuals  its kind's set in its repository (connectorSets.ts: what
//                                                          such runs used), less those off for agents or kept to
//                                                          other workspaces; no set yet: every connection on for agents
//   discussion   Intent, Understanding                      only those on for discussions (off by default)
//   planner      Plans                                      only those on for the planner (off by default)
//
// Out means absent: a connector a run may not use never starts (Claude Code's allowedMcpServers / deniedMcpServers in
// the run's --settings), so neither its tool names nor its instructions reach the model. Refusing its tools by name
// (--disallowedTools) only hid the names: the server still started and its instructions went into every call.
//   explain      Explain, codebase maps, stack tours        none: they read the code
//   small        one short structured answer (a verdict)    none
//   conductor    the conductor's plan, a decision, a report  none (bare: no tools at all)
//   chore        a fix it makes itself (a rebase's conflicts) none
//
// Wherever connectors come in, their tools are deferred (ToolSearch: names only, a tool loaded when it is about to be
// used), so a run never carries every connector's definitions. The rest that holds for every launch lives in
// spawnAgent (providers.ts), on every machine: the push gate, the deferral switch, a long prompt sent on stdin, and the
// context each purpose starts with, measured.
import { homedir } from 'node:os'
import { join } from 'node:path'
import { bankArgs, wholeBankArgs } from './bank.ts'
import {
  allowedFor,
  everyKnown,
  mcpSettings,
  pluginsIn,
  pluginsOut,
  setFlag,
  skillsOf,
  type RunKind,
} from './connectorSets.ts'
import { keptFor, skillsOut } from './skillSets.ts'
import { kindOf, type ProviderId } from './providers.ts'
import { config } from './store.ts'
import { knownConnections, ownServers } from './connections.ts'

export const PURPOSES = [
  'agent',
  'discussion',
  'planner',
  'challenge',
  'explain',
  'small',
  'assistant',
  'conductor',
  'chore',
] as const
export type Purpose = (typeof PURPOSES)[number]
/** The purposes a connection can be let into (Settings → Connections), and whether it is in by default. */
export const USES = { agents: true, discussions: false, planner: false } as const
export type Use = keyof typeof USES
const USE_OF: Partial<Record<Purpose, Use>> = { agent: 'agents', discussion: 'discussions', planner: 'planner' }

// Linear's reads, by name: all a discussion, the planner or a run that may not publish may use of it. A tool not named
// here is not allowed, and nobody is there to allow it, so a write tool Linear adds is closed from its first day. A
// discussion or the planner changes Linear through the draft (op linear), approved with Apply: told not to write wasn't
// enough, the planner renamed 27 tickets directly. Two spellings: Linear's own MCP server's, and its claude.ai connector's
const LINEAR_READS = [
  'get_issue',
  'list_issues',
  'list_comments',
  'get_project',
  'list_projects',
  'get_document',
  'list_documents',
  'get_team',
  'list_teams',
  'get_user',
  'list_users',
  'list_cycles',
  'get_issue_status',
  'list_issue_statuses',
  'list_issue_labels',
  'list_project_labels',
  'get_milestone',
  'list_milestones',
  'get_initiative',
  'list_initiatives',
  'search_documentation',
  'extract_images',
  'get_agent_skill',
  'get_attachment',
  'get_diff',
  'get_diff_threads',
  'get_notifications',
  'get_release',
  'get_release_note',
  'get_status_updates',
  'get_template',
  'get_triage_responsibility',
  'get_workspace',
  'list_agent_skills',
  'list_custom_views',
  'list_diffs',
  'list_home_resources',
  'list_initiative_labels',
  'list_release_notes',
  'list_release_pipelines',
  'list_releases',
  'list_review_criteria',
  'list_templates',
  'SearchEntities',
  'RetrieveEntities',
  'DescribeEntityTypes',
  'ReadSkillGuide',
  'SearchDocumentation',
  'GetCurrentUser',
  'ListIssues',
  'ListIssueLabels',
  'ListIssueTemplates',
  'ListIssueViews',
  'QueryIssueActivity',
  'ListProjects',
  'ListProjectLabels',
  'ListProjectUpdates',
  'QueryProjectActivity',
  'ListInitiativeUpdates',
  'ListInitiativeLabels',
  'QueryInitiativeActivity',
  'ListDocuments',
  'ListCycles',
  'ListReleases',
  'ListReleaseNotes',
  'ListTeams',
  'ListTeamMembers',
  'ListUsers',
  'ListPullRequests',
  'GetPullRequestDiff',
  'GetPullRequestFile',
  'GetPullRequestCheckLogs',
  'ReadFile',
  'ViewImage',
  'ExtractImages',
  'AggregateInitiatives',
  'AggregateProjects',
  'CheckTriageResponsibility',
  'GetProjectUpdateDraft',
  'GetRiskAssessment',
  'ListAutomationRepositories',
  'ListAutomations',
  'ListCodingSessions',
  'ListDocumentTemplates',
  'ListEligibleTeamsForSkillSharing',
  'ListInboxNotifications',
  'ListInitiativesInView',
  'ListInitiativeViews',
  'ListProjectTemplates',
  'ListProjectViews',
  'ListReleasePipelines',
  'ListReviewCriteria',
  'ListTeamResources',
  'ListUserSkills',
  'ListWorkspaceResources',
  'ReadCodingSessionTrace',
]
/** An allowed-tools list with Linear held to its reads: the whole server becomes them, a write named in it goes. */
export const linearReadsOnly = (allowed: string[]): string[] => [
  ...new Set(
    allowed.flatMap((t) => {
      const [, server, tool] = /^(mcp__.+?)(?:__(.+))?$/.exec(t) ?? []
      if (!server || !/linear/i.test(server)) return [t]
      if (tool && tool !== '*') return LINEAR_READS.includes(tool) ? [t] : []
      return LINEAR_READS.map((r) => `${server}__${r}`)
    }),
  ),
]
// …and its writes refused too, which holds where the account's own settings allow the whole server (a refusal wins over
// any allowance): the ones its MCP server names, and the connector's by the verb they start with
const LINEAR_WRITES = [
  ...[
    'Add',
    'Bulk',
    'Create',
    'Delete',
    'Edit',
    'Enable',
    'Merge',
    'Pin',
    'Post',
    'Prepare',
    'Prompt',
    'Remove',
    'Rerun',
    'Resolve',
    'Restore',
    'Retire',
    'Retry',
    'Run',
    'Save',
    'Set',
    'Share',
    'Stop',
    'Submit',
    'Update',
    'Upsert',
  ].map((verb) => `${verb}*`),
  'save_issue',
  'save_comment',
  'save_project',
  'save_document',
  'save_milestone',
  'save_initiative',
  'save_status_update',
  'save_issue_label',
  'save_project_label',
  'save_initiative_label',
  'save_release',
  'save_release_note',
  'save_diff_comment',
  'create_issue',
  'create_comment',
  'create_project',
  'create_document',
  'create_attachment',
  'create_attachment_from_upload',
  'create_issue_label',
  'create_initiative_label',
  'update_issue',
  'update_project',
  'update_document',
  'update_diff',
  'delete_comment',
  'delete_attachment',
  'delete_status_update',
  'delete_diff_comment',
  'merge_diff',
  'mark_notification',
  'resolve_diff_thread',
  'restore_issue_label',
  'restore_project_label',
  'restore_initiative_label',
  'retire_issue_label',
  'retire_project_label',
  'retire_initiative_label',
  'share_issue',
  'unshare_issue',
  'submit_diff_review',
  'prepare_file_upload',
  'prepare_attachment_upload',
  'delete_home_resource',
  'delete_review_criterion',
  'save_home_pin',
  'save_home_section',
  'save_review_criterion',
  'request_linear_review',
  'share_document',
  'unshare_document',
  'update_diff_finding',
  'delete_issue',
  'delete_project',
  'delete_document',
]
// Linear's servers by every name a run may have it under: Concierge's key, claude.ai's connector, the plugins', and any
// connection whose name says Linear (Settings → Connections, the account's own list as last read)
const LINEAR_NAMES = [
  'linear-key',
  'claude.ai Linear',
  'plugin:productivity:linear',
  'plugin:engineering:linear',
  'linear',
]
const SENTRY_NAMES = ['sentry-token', 'claude.ai Sentry', 'plugin:sentry:sentry', 'sentry']
// Sentry's writes (its MCP server's tool names): the rest of its tools read
const SENTRY_WRITES = [
  'update_issue',
  'update_project',
  'create_team',
  'create_project',
  'create_dsn',
  'analyze_issue_with_seer',
]
const named = () => [
  ...new Set([
    ...LINEAR_NAMES,
    ...SENTRY_NAMES,
    ...knownConnections(),
    ...ownServers().map((s) => s.name),
    ...Object.keys(config.connections?.use ?? {}),
  ]),
]
export const linearWrites = () =>
  named()
    .filter((n) => /linear/i.test(n))
    .flatMap((s) => LINEAR_WRITES.map((t) => `${toolsOf(s)}__${t}`))

// what a run that may not publish is refused by name, on top of the gh and git that refuse (gate.ts bin-ro): the shell's
// publishing commands, and Concierge's own API (a run could ask it to publish for it). Belt and braces
const BASH_SENDS = [
  'git push',
  'git send-pack',
  'gh pr create',
  'gh pr edit',
  'gh pr ready',
  'gh pr merge',
  'gh pr close',
  'gh pr reopen',
  'gh pr review',
  'gh pr comment',
  'gh issue create',
  'gh issue edit',
  'gh issue comment',
  'gh issue close',
  'gh issue reopen',
  'gh issue delete',
  'gh issue transfer',
  'gh issue lock',
  'gh label create',
  'gh label edit',
  'gh label delete',
  'gh release',
  'gh repo create',
  'gh repo edit',
  'gh repo delete',
  'gh repo fork',
  'gh repo rename',
  'gh repo archive',
  'gh repo sync',
  'gh workflow run',
  'gh workflow enable',
  'gh workflow disable',
  'gh run rerun',
  'gh run cancel',
  'gh run delete',
  'gh secret',
  'gh variable set',
  'gh variable delete',
  'gh gist create',
  'gh gist edit',
  'gh gist delete',
  'gh stack link',
  'gh stack submit',
  'gh auth token',
  'gh api -X',
  'gh api --method',
  'gh api graphql -f query=mutation',
  'npm publish',
  'pnpm publish',
  'yarn publish',
  'vercel deploy',
  'netlify deploy',
].map((c) => `Bash(${c}:*)`)
const OWN_API = ['Bash(*127.0.0.1:4747*)', 'Bash(*localhost:4747*)', 'Bash(*127.0.0.1:4748*)', 'Bash(*localhost:4748*)']
/**
 * Every tool a run without the right to publish is refused (Claude Code's --disallowedTools): Linear's and Sentry's
 * writes by name (Linear is held to its reads besides: linearReadsOnly), every other connector whole (its reads can't be told from its writes by name, so it is off for the
 * run), and the shell's publishing commands.
 */
export function offDeny(): string[] {
  const out: string[] = []
  for (const n of named()) {
    if (/linear/i.test(n)) out.push(...LINEAR_WRITES.map((t) => `${toolsOf(n)}__${t}`))
    else if (/sentry/i.test(n)) out.push(...SENTRY_WRITES.map((t) => `${toolsOf(n)}__${t}`))
    else out.push(toolsOf(n))
  }
  return [...out, ...BASH_SENDS, ...OWN_API]
}

/** A connection's tools as Claude Code names them: "claude.ai Globex Dev" → mcp__claude_ai_Globex_Dev. */
export const toolsOf = (name: string) => `mcp__${name.replace(/[^A-Za-z0-9_-]/g, '_')}`

/** Whether a connection is in for a use: what Settings says, else the default (talk: the switch before this one). */
// the tracker the planner plans into: in for it unless turned off, so it can read what exists before it changes anything
// (its changes still go through the draft: op linear)
const PLANNER_DEFAULT = new Set(['linear-key'])
export function uses(name: string, use: Use): boolean {
  const set = config.connections?.use?.[name]?.[use]
  if (set !== undefined) return set
  if (use !== 'agents' && config.connections?.talk?.includes(name)) return true
  if (use === 'planner' && PLANNER_DEFAULT.has(name) && !!process.env.LINEAR_API_KEY) return true
  return USES[use]
}
/** The connections in for a use, by name: the ones Settings names (a default-on use counts every one not turned off). */
export const usedFor = (use: Use) =>
  [
    ...new Set([
      ...Object.keys(config.connections?.use ?? {}),
      ...(config.connections?.talk ?? []),
      ...(use === 'planner' ? PLANNER_DEFAULT : []),
    ]),
  ].filter((n) => uses(n, use))

/** The connections a run in this repository's workspace may not use: kept to other workspaces. */
function outOfWorkspace(repo?: string): string[] {
  const owner = repo?.split('/')[0]
  return Object.entries(config.connections?.scope ?? {})
    .filter(([, owners]) => owners.length && !(owner && owners.includes(owner)))
    .map(([n]) => n)
}

export type Reach = {
  purpose: Purpose
  provider: ProviderId
  repo?: string // the repository it works in: its workspace decides which connections it may use
  tools?: string[] // the built-in tools it has at all (--tools); left out, Claude Code's own set
  allowed?: string[] // the built-in tools it may use without asking (--allowedTools)
  bank?: false // no part of the bank: a run reading someone else's work is kept away from your keys (untrusted.ts)
  kind?: RunKind // an agent run's kind: its set of connectors (connectorSets.ts)
}
/** The connectors there are now, by name: the first account's list as last read, and the bank's. */
export const knownNow = () => [...new Set([...knownConnections(), ...ownServers().map((s) => s.name)])]
// the Claude home the agents' plugins are enabled in (agentHome.ts: Concierge's own folder, or yours natively): read only
export const claudeHome = () => process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')
/**
 * What keeps out what a run may not use: Claude Code's --settings (connectorSets.ts mcpSettings) and, for the other
 * tools, the set itself (setFlag); none when every connection is in.
 */
export function agentMcp(kind: RunKind | undefined, repo: string | undefined, off: string[], claude = true): string[] {
  const now = knownNow(),
    set = kind ? allowedFor(kind, repo, now) : undefined
  const allowed = set?.filter((n) => !off.includes(n))
  // its skills (skillSets.ts): what it keeps, and what it drops from the listing; none: the whole listing
  const kept = kind ? keptFor(kind, repo) : undefined,
    out = kind ? skillsOut(kind, repo) : undefined
  const plugins = claude && kind && (allowed || kept) ? pluginsIn(claudeHome()) : []
  // a marketplace plugin's skills go only with the plugin (skillOverrides doesn't reach them): named by the plugin's off
  const ofPlugin = (n: string) => plugins.some((p) => n.startsWith(`${p.name}:`))
  const settings = mcpSettings({
    allowed,
    known: everyKnown(now),
    denied: off,
    // no skill set: only a plugin with connectors may go, as before (its skills kept when the kind's runs load one)
    pluginsOff: plugins.length
      ? pluginsOut(kept ? plugins : plugins.filter((p) => p.servers.length), allowed, kept ?? skillsOf(kind!, repo))
      : [],
    skillsOff: claude ? out?.filter((n) => !ofPlugin(n)) : undefined,
  })
  if (!settings && !out?.length) return []
  return claude
    ? settings
      ? ['--settings', settings]
      : []
    : setFlag({
        ...(allowed && { allow: allowed }),
        ...(off.length && { deny: off }),
        ...(out?.length && { skillsOff: [...new Set(out.map((n) => n.slice(n.lastIndexOf(':') + 1)))].sort() }),
      })
}

/**
 * The flags that set what an agent may reach, for Claude Code (other tools take what they can of these: providers.ts).
 * No connector for its purpose: none starts (--strict-mcp-config), fast and cheap. Some: the bank and the account's
 * connectors start, their tools deferred, and only the ones in for this purpose (and its workspace) may be used.
 */
export function reach(r: Reach): string[] {
  const use = USE_OF[r.purpose],
    claude = kindOf(r.provider) === 'claude' || kindOf(r.provider) === 'llama'
  const tools = (t: string[] | undefined, more: string[] = []) =>
    t ? ['--tools', ...([...t, ...more].length ? [...t, ...more] : [''])] : [] // '': none
  const allow = (a: string[]) => (a.length ? ['--allowedTools', ...a] : [])
  if (!use) return [...tools(r.tools), ...allow(r.allowed ?? []), '--strict-mcp-config']
  if (use === 'agents') {
    // a run: every connection in for agents, less the ones off for agents or kept to other workspaces (refused by name)
    const off = [
      ...new Set([
        ...outOfWorkspace(r.repo),
        ...Object.keys(config.connections?.use ?? {}).filter((n) => !uses(n, 'agents')),
      ]),
    ]
    return [
      ...tools(r.tools),
      ...allow(r.allowed ?? []),
      ...(r.bank === false ? [] : bankArgs(r.provider)),
      ...(claude && off.length ? ['--disallowedTools', ...off.map(toolsOf)] : []),
      ...agentMcp(r.kind, r.repo, off, claude),
    ]
  }
  const on = usedFor(use).filter((n) => !outOfWorkspace(r.repo).includes(n))
  if (!on.length) return [...tools(r.tools), ...allow(r.allowed ?? []), '--strict-mcp-config']
  // ToolSearch is how a deferred tool is found: kept even where the caller has no tools of its own
  // the whole bank (each connection let in must really be there), and the account's own connectors beside it
  return [
    ...tools(r.tools, ['ToolSearch']),
    ...(kindOf(r.provider) === 'claude'
      ? wholeBankArgs()
      : bankArgs(r.provider).filter((a) => a !== '--strict-mcp-config')),
    '--allowedTools',
    ...(r.allowed ?? []),
    'ToolSearch',
    ...linearReadsOnly(on.map(toolsOf)),
    ...(claude ? ['--disallowedTools', ...linearWrites()] : []),
    // only those start: the account's other connectors (claude.ai's, the plugins') never load their instructions
    ...(claude ? ['--settings', mcpSettings({ allowed: on, known: everyKnown(knownNow()) })!] : setFlag({ allow: on })),
  ]
}

/**
 * One --settings for Claude Code: it reads only the last one given, so the run's own (its Stop hook) and what keeps
 * connectors out (reach) are merged into the first's place. Objects merge, lists join; a file path is left as it is.
 */
export function mergeSettings(args: string[]): string[] {
  const at: number[] = []
  args.forEach((a, i) => a === '--settings' && i + 1 < args.length && at.push(i))
  if (at.length < 2) return args
  const parsed = at.map((i) => {
    try {
      const v = JSON.parse(args[i + 1]) as unknown
      return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined
    } catch {
      return undefined
    }
  })
  if (parsed.some((p) => !p)) return args
  const merge = (a: Record<string, unknown>, b: Record<string, unknown>): Record<string, unknown> => {
    const out = { ...a }
    for (const [k, v] of Object.entries(b)) {
      const w = out[k]
      out[k] =
        Array.isArray(w) && Array.isArray(v)
          ? [...w, ...v]
          : w && v && typeof w === 'object' && typeof v === 'object' && !Array.isArray(w) && !Array.isArray(v)
            ? merge(w as Record<string, unknown>, v as Record<string, unknown>)
            : v
    }
    return out
  }
  const one = JSON.stringify(parsed.reduce((a, b) => merge(a!, b!), {}))
  const drop = new Set(at.flatMap((i) => [i, i + 1]))
  return args.flatMap((a, i) => (i === at[0] ? ['--settings', one] : drop.has(i) ? [] : [a]))
}

/** A line for its prompt when a discussion or the planner has connectors: which, and when to use them. */
export function reachNote(purpose: Purpose, repo?: string): string {
  const use = USE_OF[purpose]
  if (!use || use === 'agents') return ''
  const on = usedFor(use).filter((n) => !outOfWorkspace(repo).includes(n))
  return on.length
    ? `\nYou can look things up with these connected tools: ${on.join(', ')} (for example a meeting's notes or transcript, a ticket, an error). Use them when the developer points to something outside the code, or when it would settle a question; say what you looked at.${purpose === 'planner' && on.includes('linear-key') ? ' Linear (linear-key) is for reading what exists: every change to Linear goes through your op lines (op linear for what is already there), so the product manager approves it with Apply. Never write to Linear with its tools.' : ''}`
    : ''
}
