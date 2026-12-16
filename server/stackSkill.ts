// How a stack's run works is a skill's, not Concierge's: drive-stack (or the one Settings names), yours when you have
// it, else the one Concierge ships in skills/drive-stack. Concierge keeps only what it reads the run by (stackContract).
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { skillExists } from './setup.ts'
import { REPLIES_NOTE } from './replies.ts'
import { config } from './store.ts'

export const BUNDLED = join(import.meta.dirname, '..', 'skills', 'drive-stack', 'SKILL.md')
export const stackSkillName = () => config.agent?.driveStack?.trim().replace(/^\//, '') || 'drive-stack'
/** A skill's text without its front matter. */
export const bodyOf = (md: string) => md.replace(/^---\n[\s\S]*?\n---\n/, '').trim()

/**
 * The line that tells the run how to work: use the skill when the agents can load it; else (a skill the machine
 * doesn't have, a native install without it) the shipped skill's own text, so the run never goes without one.
 */
export async function stackSkillLine(has = skillExists, read = (f: string) => readFile(f, 'utf8')): Promise<string> {
  const name = stackSkillName()
  if (await has(`/${name}`)) return `Use the ${name} skill.`
  const text = await read(BUNDLED).then(bodyOf, () => '')
  return text
    ? `Work the stack this way (the drive-stack skill Concierge ships):\n\n${text}`
    : 'Work the stack as one group: every PR read first, its feedback grouped and checked for contradictions, each PR fixed once.'
}

/**
 * The rules a stack's run keeps whatever skill it follows: how its fixes reach Publish, how its replies get posted, the
 * lines Concierge reads each PR's state from, and how it ends. Nothing here says how to work the stack.
 */
export const stackContract = () =>
  [
    "Concierge's rules for this run (how it lands your work and reads your report; how you work the stack is the skill's):",
    '- Never push, rebase, restack or force-push the PRs\' branches, and never make a merge commit: the stack is pushed together when the person presses Publish, bottom first in one push (a push to a PR branch is refused). For each PR with fixes: take a worktree with `wt=$(concierge-wt origin/<its branch>)` (a reused one, packages installed; never `git worktree add`), commit on top, mark the fixes for Publish with `git update-ref refs/concierge/fix/<its branch> HEAD` (move it after each new commit), then `concierge-wt done "$wt"`. Never make a new branch for fixes.',
    '- Never post replies, comments or reviews on GitHub: draft every reply in your report and list them in the deck-replies block; Concierge posts them, paced. A reply not posted is never a failed check. ' +
      REPLIES_NOTE,
    "- Say how each PR stands the moment it changes, on a line of its own, exactly one of: `PR #<n>: working`, `PR #<n>: marked <sha>`, `PR #<n>: checked <sha>`, `PR #<n>: check failed: <why>`, `PR #<n>: nothing to change`, `PR #<n>: needs you: <the question>? (a) <option>, or (b) <option>. My pick: <option>`. Your final message repeats each PR's last line.",
    "- You drive every PR of this stack: work said for #N's agent is yours (never a HANDOVER line). New work that isn't a fix of these PRs (a feature, new branches) is never refused: hand it over, one line per ticket, `HANDOVER <TICKET-ID>: <the brief>` (the brief on the next lines until a blank one), in build order.",
    "- Helpers' reports wake you: never sleep, poll or start a background command to wait for them. Claude Code runs at most 20 helpers at once.",
    "- Publish is the person's button, always offered: never ask them to publish, push, merge or rebase. When only Publish is left, end with `STACK done`. Then close with your next moves (the deck-next directions in your instructions): each a step from the set (the stack's Smart publish is a publish step; link-stack, smart-rebase and straighten-stack are action steps for the whole stack; a PR beside the line, two on one base, is straighten-stack); a question for the person is a decide step, never only prose.",
  ].join('\n')
