// A stack in the chat box: opened from the list (a click on "Stack of 3"), it is what the box talks to. Plain words go to the
// agent that drives the stack (drive-stack, POST /stacks/drive: StackPage.tsx's box), the same way a PR's go to the PR's agent;
// the dock's subject chip names it and the slash list has its verbs. Pure (stackChat.test.ts).
import type { Suggest, Verbs } from '../dock/verbs.ts'

type Member = { repo: string; number: number }
/** The stack's name for the box: its ticket when it has one ("ENG-412"), else its bottom PR ("app#103"). */
export const stackName = (members: Member[], tickets: { id: string }[]): string => {
  if (tickets[0]) return tickets[0].id
  const b = members[0]
  return b ? `${b.repo.split('/').pop()}#${b.number}` : 'the stack'
}

export const stackPlaceholder = (name: string) => `Steer stack ${name}: one agent works it through, bottom first…`

/** Its verbs, as the stack's agent hears them: land, rebase, split one, answer the reviews. */
export const stackSuggest = (members: Member[]): Suggest[] => {
  const tip = members[members.length - 1]
  return [
    {
      id: 'stack-land',
      label: 'Land the stack',
      hint: 'bottom first, one at a time',
      fill: 'land the stack, bottom first',
    },
    { id: 'stack-rebase', label: 'Rebase it on main', hint: 'every PR, in order', fill: 'rebase the stack on main' },
    {
      id: 'stack-split',
      label: 'Split a PR in two',
      hint: 'a new PR stacked on it',
      fill: `split #${tip?.number ?? ''} in two: `,
    },
    {
      id: 'stack-reviews',
      label: 'Answer the reviews',
      hint: 'the open threads of every PR',
      fill: 'answer the open review threads across the stack',
    },
  ]
}

/** The stack page's say in the dock while its box is the dock's: its subject and its suggestions; its words stay the agent's. */
export const stackVerbs = (key: string, members: Member[], tickets: { id: string }[]): Verbs => {
  const name = stackName(members, tickets)
  return {
    key,
    subject: { kind: 'stack', id: key, label: `Stack ${name}` },
    placeholder: stackPlaceholder(name),
    suggest: stackSuggest(members),
  }
}
