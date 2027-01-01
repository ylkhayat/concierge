// What Concierge writes for you, feature by feature: the skill each runs by default, its name, what it makes, the
// track it serves and why it exists. Pure data, so the preview's mock reads it as it is; method.ts runs it.
/** The tracks the features serve, in the order Settings → Skills lists them: each a name and what it is about. */
export const TRACKS = {
  review: { label: 'Reviewing a PR', hint: 'Reading a change and deciding on it' },
  stacks: { label: 'Stacks', hint: 'Several pull requests that ship as one' },
  plans: { label: 'Plans and tickets', hint: 'From a brief to tickets, and your day' },
  design: { label: 'Design', hint: 'What a change looks like' },
  base: { label: 'Across Concierge', hint: 'Under every run' },
} as const
export type Track = keyof typeof TRACKS

// each feature: the skill it runs by default, its name, what it makes (hint), its track, and why it exists. `code`: a
// plan's step that reads the repository, so it goes to a machine that has it (machines.ts codeAt); the others work from
// what Concierge holds, on any. A ticket's and a pull request's run always works in the code (machines.ts place)
export const FEATURES = {
  everyRun: {
    skill: 'work-from-concierge',
    label: 'Every run',
    hint: 'Ground rules added to every agent run',
    track: 'base',
    why: 'So every agent Concierge starts follows the same ground rules, whatever it was asked',
  },
  explainChange: {
    skill: 'explain-change',
    label: 'Explain a PR',
    hint: 'The map and the guided tour of a pull request',
    track: 'review',
    why: "So you can review a PR you didn't write: what it changes, in the order to read it",
  },
  explainCodebase: {
    skill: 'explain-codebase',
    label: 'Map a codebase',
    hint: 'One entry per folder of the default branch',
    track: 'review',
    why: "So a repository you don't know has a map before you review in it",
  },
  explainDomain: {
    skill: 'explain-domain',
    label: 'Domain',
    hint: 'A change in the language of the business',
    track: 'review',
    why: 'So someone outside the code can follow what a change means for the business',
  },
  stackTour: {
    skill: 'stack-tour',
    label: 'Stack tour',
    hint: 'How a stack of PRs fits together',
    track: 'stacks',
    why: 'So a stack reads as one change, not as unrelated PRs',
  },
  stackPlan: {
    skill: 'simplify-stack-steps',
    label: 'Stack answer',
    hint: "Boiling down what a stack's agents wait on into a few decisions and steps",
    track: 'stacks',
    why: "So the many questions a stack's agents ask become a few decisions for you",
  },
  driveStack: {
    skill: 'drive-stack',
    label: 'Stack run',
    hint: 'How one agent works a whole stack of pull requests: what it reads, groups and fixes',
    track: 'stacks',
    why: 'So one agent carries a whole stack instead of one run per PR',
  },
  stackCheck: {
    skill: 'check-stack',
    label: 'Stack check',
    hint: 'Whether the PRs of a stack agree with each other',
    track: 'stacks',
    why: "So the PRs of one stack don't contradict each other",
  },
  turns: {
    skill: 'pr-turns',
    label: 'PR turns',
    hint: 'How a PR changed direction with a push',
    track: 'review',
    why: "So a new push doesn't hide that the PR changed its mind",
  },
  intent: {
    skill: 'settle-intent',
    label: 'Intent',
    hint: 'Settling what AI-built work is meant to do',
    track: 'review',
    why: 'So AI-built work is checked against what it was meant to do, not only against itself',
  },
  understanding: {
    skill: 'check-understanding',
    label: 'Understanding',
    hint: 'Making sure you understand a change',
    track: 'review',
    why: 'So nothing is approved that nobody understood',
  },
  brief: {
    skill: 'brief-ticket',
    label: 'Briefs',
    hint: 'A ticket and its PRs in two or three sentences',
    track: 'plans',
    why: 'So you know what a ticket is about at a glance, in the inbox and on its page',
  },
  standup: {
    skill: 'write-standup',
    label: 'Standup',
    hint: 'Your daily update',
    track: 'plans',
    why: 'So your daily update writes itself from what you actually did',
  },
  stacks: {
    skill: 'plan-stacks',
    label: 'Stacking tickets',
    hint: 'Which tickets ship together, before a run of several',
    track: 'stacks',
    why: 'So tickets that touch the same code ship together as a stack, not in conflict',
  },
  ground: {
    skill: 'assess-codebase',
    label: 'Plans: reading the code',
    hint: 'Where the code stands for a brief, before any ticket',
    code: true,
    track: 'plans',
    why: 'So a plan starts from what the repository already has, and you choose the way to go',
  },
  challenge: {
    skill: 'challenge-plan',
    label: 'Plans: challenging a new project',
    hint: 'Independent reviewers on the idea, the design and the split, once its tickets are drafted',
    code: true,
    track: 'plans',
    why: 'So a weak project changes direction while that is still free',
  },
  plan: {
    skill: 'plan-project',
    label: 'Plans',
    hint: 'Breaking a brief down into a project',
    track: 'plans',
    why: 'So a brief becomes a project that ships in weeks, with tickets for Linear or GitHub',
  },
  skills: {
    skill: 'improve-skills',
    label: 'Skill reviews',
    hint: 'Judging your skills from their runs',
    track: 'base',
    why: 'So the skills behind everything else get better from what their runs actually did',
  },
  // Design (visuals.ts): without the skill on a machine, Concierge's own words for it are used
  visuals: {
    skill: 'capture-visuals',
    label: 'Visuals',
    hint: "A pull request's screens, before and after: the changed components in focus, where they show",
    track: 'design',
    why: 'So a reviewer sees what a UI change looks like without running it',
  },
  blueprint: {
    skill: 'draw-blueprint',
    label: 'Blueprint',
    hint: 'The map of a project: its screens by domain and step, every component marked',
    track: 'design',
    why: "So design and code share one map of the product's screens",
  },
  storybook: {
    skill: 'set-up-storybook',
    label: 'Storybook setup',
    hint: 'Giving a repository its Storybook, as a pull request',
    track: 'design',
    why: 'So a repository shows its components on their own, which Visuals and Blueprint read',
  },
} as const
