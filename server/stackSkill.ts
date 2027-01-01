// How a stack's run works is a skill's (Settings → Skills: Stack run, drive-stack unless you pick another), as for
// every feature (method.ts). Concierge keeps only what it reads the run by and lands its work with (stackContract).
import { REPLIES_NOTE } from './replies.ts'
import { skillBody, skillFor } from './method.ts'

/**
 * How the run works: the picked skill's own instructions. Missing on this machine, one line says what the skill would,
 * and the run still goes (Settings → Skills names it as missing).
 */
export async function stackSkillLine(body = (n: string) => skillBody(n)): Promise<string> {
  const name = skillFor('driveStack')
  const text = await body(name).catch(() => '')
  return text
    ? `How to work this stack (the ${name} skill):\n\n${text}`
    : `Work the stack as one group (the ${name} skill isn't installed here): the PRs' own open items first, filtered and grouped so no two changes contradict, each PR fixed once, no branch moved before the land.`
}

/**
 * The rules a stack's run keeps whatever skill it follows: how its fixes reach Publish, how its replies get posted, the
 * lines Concierge reads each PR's state from, and how it ends. Nothing here says how to work the stack.
 */
export const stackContract = () =>
  [
    "Concierge's rules for this run (how it lands your work and reads your report; how you work the stack is the skill's):",
    '- Never push, rebase, restack or force-push the PRs\' branches, and never make a merge commit: the stack is pushed together when the person presses Publish, bottom first in one push (a push to a PR branch is refused). For each PR with fixes: take a worktree with `wt=$(concierge-wt origin/<its branch>)` (a reused one, packages installed; never `git worktree add`), commit on top, then `concierge-wt submit --done "$wt"`: it brings your commits onto the branch as GitHub has it, marks them for Publish (`refs/concierge/fix/<its branch>`) and gives the worktree back. Without `--done` you keep it; submit again after each new commit. Never make a new branch for fixes.',
    '- Never post replies, comments or reviews on GitHub: draft every reply in your report and list them in the deck-replies block; Concierge posts them, paced. A reply not posted is never a failed check. ' +
      REPLIES_NOTE,
    '- Say how each PR stands the moment it changes, on a line of its own, exactly one of: `PR #<n>: working`, `PR #<n>: marked <sha>`, `PR #<n>: checked <sha>`, `PR #<n>: check failed: <why>`, `PR #<n>: nothing to change`, `PR #<n>: needs you: <the question>? (a) <option>, or (b) <option>. My pick: <option>`. Write it as an entry of "prs" in a deck-next block that closes that message, on the way too (a line outside the block is not read); your final block has every PR\'s last word.',
    "- You drive every PR of this stack: work said for #N's agent is yours (never a HANDOVER line). New work that isn't a fix of these PRs (a feature, new branches) is never refused: hand it over, one line per ticket, `HANDOVER <TICKET-ID>: <the brief>` (the brief on the next lines until a blank one), in build order.",
    '- Many PRs with work: give them to helpers of their own, which Concierge starts side by side on every machine that has the code and room. List them in the closing block and end your turn: "helpers": [{"pr":5859,"brief":"<everything it needs: the comments with their ids, what done means, what the PRs beside it are changing>"}]. Each has one PR, commits and hands its fixes to Publish as you do; you are woken once, with every report, and you check them, draft the replies and say how each PR stands. Their commits may be on another machine: read a fix from the report and the PR, not from your clone. What several PRs need is fixed first, by you, on the lowest. With a few PRs, use your own helpers in this turn instead.',
    "- Your own helpers' reports wake you: never sleep, poll or start a background command to wait for them. Your agent runs only so many helpers at once (Claude Code: 20); start the next as one ends.",
    "- Publish is the person's button, always offered: never ask them to publish, push, merge or rebase. End with exactly one line of its own: `STACK done` (every PR with work is checked and marked; only Publish is left) or `STACK needs you: <one question, its options and your pick>`. Someone else's PR is never changed: draft a comment for its author instead. Then close with your next moves (the deck-next directions in your instructions): each a step from the set (the stack's Smart publish is a publish step; link-stack and smart-rebase are action steps for the whole stack); a question for the person is a decide step, never only prose.",
  ].join('\n')
