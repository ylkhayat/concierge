// opencode (opencode.ai) as a kind of account: an open-source agent CLI that runs a model of any provider it knows
// (its own free ones with no key at all, the others on an API key). It is driven like Copilot and Gemini, over ACP
// (acp.ts, `opencode acp`). Pure: what Concierge hands it for one run, and how its list of models is read.
//
// Only API keys and its own models: a Claude or Google subscription is never routed through it (their terms are for
// their own tools). Concierge sets no such sign-in up and offers none.
import type { Policy } from './acp.ts'

type Rule = { action: string; resource: string; effect: 'allow' | 'ask' | 'deny' }

/** Claude Code's name for a shell command it refuses (`Bash(git push:*)`) as opencode's pattern (`git push *`). */
export const shellPattern = (deny: string): string | undefined => {
  const m = /^Bash\((.+?)(?::\*|\s\*)?\)$/.exec(deny)
  return m ? `${m[1].trim()} *` : undefined
}

/**
 * One run's configuration (given in OPENCODE_CONFIG_CONTENT, no file written): the model, no self-update, and its
 * permissions. opencode allows everything unless told otherwise, so: everything asks (the question comes to Concierge
 * over ACP and acp.ts `decide` answers it from the run's policy), reading is allowed outright, and what the run may
 * never do is denied here as well. A deny is the better refusal: the tool gets an error and the agent carries on,
 * where a rejected question ends its turn. The last rule that matches wins, so the denials come last.
 */
export function opencodeConfig(model: string | undefined, policy: Policy): string {
  const permissions: Rule[] = [
    { action: '*', resource: '*', effect: 'ask' },
    ...['read', 'glob', 'grep'].map((action): Rule => ({ action, resource: '*', effect: 'allow' })),
    ...(policy.readOnly ? [{ action: 'edit', resource: '*', effect: 'deny' } as Rule] : []),
    ...(policy.publish
      ? []
      : policy.deny
          .map(shellPattern)
          .filter((x): x is string => !!x)
          .map((resource): Rule => ({ action: 'shell', resource, effect: 'deny' }))),
  ]
  return JSON.stringify({ ...(model && { model }), update: 'disable', snapshots: false, permissions })
}

/** `opencode models` as a list: one `provider/model` a line, grouped by provider for the picker. */
export function opencodeModels(out: string): { id: string; label: string; group: string }[] {
  return [...new Set(out.split('\n').map((l) => l.trim()))]
    .filter((l) => /^[\w.-]+\/[\w.:@#/-]+$/.test(l))
    .map((id) => ({ id, label: id.slice(id.indexOf('/') + 1), group: id.slice(0, id.indexOf('/')) }))
}

/** The folders opencode keeps an account's sign-ins, sessions and settings in: its own, under the account's folder. */
export const opencodeEnv = (home: string): NodeJS.ProcessEnv => ({
  XDG_CONFIG_HOME: `${home}/config`,
  XDG_DATA_HOME: `${home}/data`,
  XDG_STATE_HOME: `${home}/state`,
  XDG_CACHE_HOME: `${home}/cache`,
  OPENCODE_DISABLE_AUTOUPDATE: '1',
})
