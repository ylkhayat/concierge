// Every agent Concierge starts says what it is for (its purpose), and this file decides, the same way for all of them,
// what it may reach: which built-in tools, which connectors, and how. Before, each feature built its own flags, so each
// fix landed in one caller and stayed broken in the next (the planner loaded every connector whole, 208k tokens before
// its first word, and stopped at once; discussions saw no connector at all; a big PR's prompt passed the argument limit).
//
//   purpose      what it is                                connectors
//   agent        a run: Ship, a review, a revise, visuals  every connection on for agents (Settings → Connections,
//                                                          on by default), less those kept to other workspaces
//   discussion   Intent, Understanding                      only those on for discussions (off by default)
//   planner      Plans                                      only those on for the planner (off by default)
//   explain      Explain, codebase maps, stack tours        none: they read the code
//   small        one short structured answer (a verdict)    none
//   chore        a fix it makes itself (a rebase's conflicts) none
//
// Wherever connectors come in, their tools are deferred (ToolSearch: names only, a tool loaded when it is about to be
// used), so a run never carries every connector's definitions. The rest that holds for every launch lives in
// spawnAgent (providers.ts), on every machine: the push gate, the deferral switch, a long prompt sent on stdin, and the
// context each purpose starts with, measured.
import { bankArgs, wholeBankArgs } from './bank.ts'
import { kindOf, type ProviderId } from './providers.ts'
import { config } from './store.ts'

export const PURPOSES = ['agent', 'discussion', 'planner', 'explain', 'small', 'chore'] as const
export type Purpose = (typeof PURPOSES)[number]
/** The purposes a connection can be let into (Settings → Connections), and whether it is in by default. */
export const USES = { agents: true, discussions: false, planner: false } as const
export type Use = keyof typeof USES
const USE_OF: Partial<Record<Purpose, Use>> = { agent: 'agents', discussion: 'discussions', planner: 'planner' }

// Linear's writes (its MCP server's tool names, the same through the key and through claude.ai): a discussion or the
// planner reads Linear, and its changes go through the draft (op linear), so the product manager approves them with
// Apply. Told not to wasn't enough: the planner renamed 27 tickets with these directly.
// ponytail: a list of today's names; a new write tool Linear adds is open until it is listed here
const LINEAR_WRITES = ['save_issue', 'save_comment', 'save_project', 'save_document', 'save_milestone', 'save_initiative', 'save_status_update', 'save_issue_label', 'save_project_label', 'save_initiative_label', 'save_release', 'save_release_note', 'save_diff_comment',
  'create_issue', 'create_comment', 'create_project', 'create_document', 'create_attachment', 'create_attachment_from_upload', 'create_issue_label', 'create_initiative_label', 'update_issue', 'update_project', 'update_document', 'update_diff',
  'delete_comment', 'delete_attachment', 'delete_status_update', 'delete_diff_comment', 'merge_diff', 'mark_notification', 'resolve_diff_thread', 'restore_issue_label', 'restore_project_label', 'restore_initiative_label',
  'retire_issue_label', 'retire_project_label', 'retire_initiative_label', 'share_issue', 'unshare_issue', 'submit_diff_review', 'prepare_file_upload', 'prepare_attachment_upload']
export const linearWrites = () => ['mcp__linear-key', 'mcp__claude_ai_Linear'].flatMap((s) => LINEAR_WRITES.map((t) => `${s}__${t}`))

/** A connection's tools as Claude Code names them: "claude.ai Bliro Dev" → mcp__claude_ai_Bliro_Dev. */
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
export const usedFor = (use: Use) => [...new Set([...Object.keys(config.connections?.use ?? {}), ...(config.connections?.talk ?? []), ...(use === 'planner' ? PLANNER_DEFAULT : [])])].filter((n) => uses(n, use))

/** The connections a run in this repository's workspace may not use: kept to other workspaces. */
function outOfWorkspace(repo?: string): string[] {
  const owner = repo?.split('/')[0]
  return Object.entries(config.connections?.scope ?? {}).filter(([, owners]) => owners.length && !(owner && owners.includes(owner))).map(([n]) => n)
}

export type Reach = {
  purpose: Purpose
  provider: ProviderId
  repo?: string // the repository it works in: its workspace decides which connections it may use
  tools?: string[] // the built-in tools it has at all (--tools); left out, Claude Code's own set
  allowed?: string[] // the built-in tools it may use without asking (--allowedTools)
  bank?: false // no part of the bank: a run reading someone else's work is kept away from your keys (untrusted.ts)
}

/**
 * The flags that set what an agent may reach, for Claude Code (other tools take what they can of these: providers.ts).
 * No connector for its purpose: none starts (--strict-mcp-config), fast and cheap. Some: the bank and the account's
 * connectors start, their tools deferred, and only the ones in for this purpose (and its workspace) may be used.
 */
export function reach(r: Reach): string[] {
  const use = USE_OF[r.purpose], claude = kindOf(r.provider) === 'claude' || kindOf(r.provider) === 'llama'
  const tools = (t: string[] | undefined, more: string[] = []) => (t ? ['--tools', ...([...t, ...more].length ? [...t, ...more] : [''])] : []) // '': none
  const allow = (a: string[]) => (a.length ? ['--allowedTools', ...a] : [])
  if (!use) return [...tools(r.tools), ...allow(r.allowed ?? []), '--strict-mcp-config']
  if (use === 'agents') {
    // a run: every connection in for agents, less the ones off for agents or kept to other workspaces (refused by name)
    const off = [...new Set([...outOfWorkspace(r.repo), ...Object.keys(config.connections?.use ?? {}).filter((n) => !uses(n, 'agents'))])]
    return [...tools(r.tools), ...allow(r.allowed ?? []), ...(r.bank === false ? [] : bankArgs(r.provider)), ...(claude && off.length ? ['--disallowedTools', ...off.map(toolsOf)] : [])]
  }
  const on = usedFor(use).filter((n) => !outOfWorkspace(r.repo).includes(n))
  if (!on.length) return [...tools(r.tools), ...allow(r.allowed ?? []), '--strict-mcp-config']
  // ToolSearch is how a deferred tool is found: kept even where the caller has no tools of its own
  // the whole bank (each connection let in must really be there), and the account's own connectors beside it
  return [...tools(r.tools, ['ToolSearch']), ...(kindOf(r.provider) === 'claude' ? wholeBankArgs() : bankArgs(r.provider).filter((a) => a !== '--strict-mcp-config')), '--allowedTools', ...(r.allowed ?? []), 'ToolSearch', ...on.map(toolsOf), ...(claude ? ['--disallowedTools', ...linearWrites()] : [])]
}

/** A line for its prompt when a discussion or the planner has connectors: which, and when to use them. */
export function reachNote(purpose: Purpose, repo?: string): string {
  const use = USE_OF[purpose]
  if (!use || use === 'agents') return ''
  const on = usedFor(use).filter((n) => !outOfWorkspace(repo).includes(n))
  return on.length ? `\nYou can look things up with these connected tools: ${on.join(', ')} (for example a meeting's notes or transcript, a ticket, an error). Use them when the developer points to something outside the code, or when it would settle a question; say what you looked at.${purpose === 'planner' && on.includes('linear-key') ? ' Linear (linear-key) is for reading what exists: every change to Linear goes through your op lines (op linear for what is already there), so the product manager approves it with Apply. Never write to Linear with its tools.' : ''}` : ''
}
