// The skills on a setup, as a real one lists them (server/skills.ts): some fifty, of several sources, their
// descriptions a sentence or a paragraph long. What a skill picker is opened on (Settings → How it works, Workflows).
const JOBS = [
  ['review-pr', 'yours', 'Reviews a pull request for correctness, tests and naming'],
  ['revise-pr', 'yours', 'Works through the review threads of your own pull request'],
  ['my-brief', 'yours', 'Writes a brief for a ticket in the words of the team'],
  ['commit', 'yours', 'Writes a commit message from the staged change'],
  ['write-changelog', 'yours', 'Turns merged pull requests into a changelog entry'],
  ['name-things', 'yours', 'Proposes names for modules, functions and flags'],
  ['migrate-database', 'yours', 'Plans and writes a migration with its way back'],
  ['ship-ticket', 'yours', 'Implements a ticket end to end and leaves it ready to publish'],
  ['trace-bug', 'yours', 'Finds the cause of a failure before anything is changed'],
  ['a-skill-with-a-very-long-name-that-says-everything-it-does-at-once', 'yours', 'Has a name longer than its row'],
  ['explain-change', 'concierge', 'Explains what a change does and why, for a reader who has not seen the code'],
  ['explain-codebase', 'concierge', 'Draws how a repository is put together, from its entry points down'],
  ['explain-domain', 'concierge', 'Tells a change in the words of the business, with no code in it'],
  ['stack-tour', 'concierge', 'Walks a stack of pull requests from the bottom to the top'],
  ['simplify-stack-steps', 'concierge', 'Shortens the steps of a stack tour to what a reader needs'],
  ['drive-stack', 'concierge', 'Works a whole stack in one pass and marks each fix for Publish'],
  ['check-stack', 'concierge', 'Checks that the pull requests of a stack agree with one another'],
  ['pr-turns', 'concierge', 'Groups the turns of a pull request by what they settled'],
  ['settle-intent', 'concierge', 'Says what a change is for, once, before anyone reviews how'],
  ['check-understanding', 'concierge', 'Holds what was built against what was asked for'],
  ['brief-ticket', 'concierge', 'Reads a ticket and its links and says what is to be done'],
  ['write-standup', 'concierge', 'Writes the standup from what was merged, reviewed and left open'],
  ['plan-stacks', 'concierge', 'Splits a plan into stacks small enough to review'],
  ['assess-codebase', 'concierge', 'Rates the health of a repository, with the evidence for each mark'],
  ['plan-project', 'concierge', 'Breaks a brief down into epics, tickets and their order'],
  ['improve-skills', 'concierge', 'Proposes changes to a skill from the runs that loaded it'],
  ['capture-visuals', 'concierge', 'Takes pictures of the screens a pull request changes'],
  ['draw-blueprint', 'concierge', 'Draws the screens and flows of an idea before any code'],
  ...['react', 'postgres', 'graphql', 'terraform', 'swift', 'kotlin'].flatMap((x) => [
    [`${x}-review`, 'acme-skills', `Reviews ${x} code against the conventions the team wrote down`],
    [`${x}-upgrade`, 'acme-skills', `Upgrades ${x} one version at a time, running the tests between`],
  ]),
  ['accessibility-review', 'design', 'Audits a page for contrast, focus order and names read aloud'],
  ['design-critique', 'design', 'Reads a screen as a designer would: hierarchy, spacing, words'],
  ['design-handoff', 'design', 'Writes down sizes, states and tokens for whoever builds it'],
  ['ux-copy', 'design', 'Writes the words of buttons, errors and empty states'],
  ['incident-response', 'operations', 'Leads an incident from the first alert to the write-up'],
  ['deploy-checklist', 'operations', 'Lists what must hold before a release goes out'],
  ['runbook', 'operations', 'Writes the steps of a procedure somebody else will follow'],
  ['capacity-plan', 'operations', 'Works out what the next quarter needs, and what it costs'],
  ['data-visualization', 'data', 'Chooses a chart for a question and draws it'],
  ['sql-queries', 'data', 'Writes and explains a query, and says what it leaves out'],
]
// every third says at length when to use it, as skills written for an agent do
const WHEN =
  '. Use when a pull request, a ticket or a person asks for it by name or describes the same need in other words; also when a run is about to touch the same files, when an earlier answer was sent back, or when the change is larger than one person can read in a sitting. Do NOT use it for a question that a search answers.'

export const setupSkills = JOBS.map(([name, source, what], i) => ({
  name,
  invoke: `/${name}`,
  description: what + (i % 3 ? '.' : WHEN),
  source,
  kind: 'skill',
  command: `/${name} {number}`,
  args: [],
}))
