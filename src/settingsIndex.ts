// Every setting by name, for Settings' search: what you'd type, the page it is on, and the words it is titled with on
// that page (`has`: found there and lit when you pick the result). A test reads the pages' source for each `has`, so a
// setting renamed or removed can't stay in the search under its old name.
import type { SettingsPage } from './copy.ts'

/** `sub`: the tab of its page it is on (Settings → Skills), opened before it is looked for;
 *  `fold`: in a repository's row, closed until pressed: the first one is opened */
export type Found = { say: string; page: SettingsPage; has: string; sub?: string; fold?: true }
/** Fired when a search result picks a page's tab (the address's `sub`): the page opens that tab. */
export const SETTINGS_SUB = 'concierge:settings-sub'

/** The element of a page that carries a title: its own words, apart from what sits in it (a row's title holds its "What
 *  is this?" button too). */
export const titled = (page: ParentNode | null, has: string): HTMLElement | undefined =>
  [...(page?.querySelectorAll<HTMLElement>('h1, h2, h3, div, p, span, label, button') ?? [])].find(
    (e) =>
      [...e.childNodes]
        .filter((n) => n.nodeType === 3)
        .map((n) => n.textContent)
        .join('')
        .trim() === has,
  )

export const SETTINGS_INDEX: Found[] = [
  { say: 'Review command or skill', page: 'workflows', has: 'Review someone’s PR' },
  { say: 'Auto-review: start a review as soon as it is requested', page: 'workflows', has: 'Review someone’s PR' },
  { say: 'Revise command or skill', page: 'workflows', has: 'Revise your PR' },
  { say: 'Stack command', page: 'workflows', has: 'Work a whole stack' },
  { say: 'Ship command', page: 'workflows', has: 'Ship a ticket' },
  { say: 'Views: Review and Ship', page: 'workflows', has: 'Views' },
  {
    say: 'Where you read reviews: in Concierge or in crit',
    page: 'workflows',
    has: 'Where you read and answer reviews',
  },
  { say: 'Organization skills', page: 'skills', has: 'Organization skills', sub: 'org' },
  { say: 'Your playbook: where your corrections go', page: 'skills', has: 'Your playbook', sub: 'sources' },
  { say: 'Skill sources: where skills come from', page: 'skills', has: 'Skill sources', sub: 'sources' },
  {
    say: 'Which skill each feature runs: explain, brief, standup, plans',
    page: 'skills',
    has: 'How it works',
    sub: 'features',
  },
  { say: 'Skills this setup runs', page: 'skills', has: 'Skills this setup runs', sub: 'sources' },
  { say: 'Parallel runs: how many agents at once', page: 'limits', has: 'Parallel runs' },
  { say: 'Daily budget: the most all runs may spend in a day', page: 'limits', has: 'Daily budget' },
  { say: 'Per explanation: the most one Explain run may spend (budget)', page: 'limits', has: 'Per explanation' },
  {
    say: 'Re-planning: the most a piece of work may spend again a day (budget)',
    page: 'limits',
    has: 'Re-planning, per piece of work',
  },
  { say: 'GitHub API limit', page: 'limits', has: 'GitHub API' },
  { say: 'Allowed tools: what a run may use without asking', page: 'limits', has: 'Allowed tools' },
  { say: 'Roles: developer, product, design', page: 'roles', has: 'How it works' },
  { say: 'Accounts and sign-in: Claude, OpenAI, Llama', page: 'accounts', has: 'Accounts' },
  { say: 'Who does what: which account takes which work', page: 'accounts', has: 'Who does what' },
  { say: 'Fallback order', page: 'accounts', has: 'The order' },
  { say: 'Pause agents at a share of the limit', page: 'accounts', has: 'Pause agents at' },
  { say: 'What the runs cost', page: 'spend', has: 'By day' },
  {
    say: 'Compliance: GDPR, SOC 2, HIPAA, PCI, regions, data, reviews',
    page: 'compliance',
    has: 'Where your users are',
  },
  { say: 'Certifications', page: 'compliance', has: 'Certifications' },
  { say: 'Capacity: the people who build it, roles and pace', page: 'compliance', has: 'Capacity' },
  { say: 'Workspaces: organizations and their repositories', page: 'repos', has: 'Add a workspace' },
  { say: 'Linear teams: which repository each team is worked in', page: 'repos', has: 'Linear teams' },
  { say: 'Visuals: capture a PR’s screens', page: 'repos', has: 'Visuals' },
  { say: 'Clone on: which machines keep a repository', page: 'repos', has: 'Clone on' },
  { say: 'Ship as one PR: merge when the checks pass', page: 'repos', has: 'Ship as one PR', fold: true },
  { say: 'Start in: the folder a run starts in', page: 'repos', has: 'Start in', fold: true },
  { say: 'GitHub sign-in: GITHUB_TOKEN', page: 'connections', has: 'Sign-in' },
  { say: 'Linear key: LINEAR_API_KEY', page: 'connections', has: 'Key' },
  {
    say: 'Shared connections: MCP servers, databases (MongoDB), Twilio',
    page: 'connections',
    has: 'Shared connections',
  },
  { say: 'Connectors: Sentry, Linear, Slack', page: 'connections', has: 'Connectors' },
  { say: 'Azure', page: 'connections', has: 'Azure' },
  { say: 'Who can open Concierge', page: 'machines', has: 'Who can open it', sub: 'access' },
  { say: 'Update now', page: 'machines', has: 'Updates', sub: 'updates' },
  { say: 'Live updates (GitHub webhooks)', page: 'machines', has: 'Live updates (GitHub webhooks)', sub: 'live' },
  { say: 'Notifications: something new waits on you', page: 'appearance', has: 'Something new waits on you' },
  { say: 'Notifications: something you started failed', page: 'appearance', has: 'Something you started failed' },
  { say: 'Theme: light, dark, system', page: 'appearance', has: 'Theme' },
  { say: 'Palette', page: 'appearance', has: 'Palette' },
  { say: 'Texture', page: 'appearance', has: 'Texture' },
  { say: 'Interface size', page: 'appearance', has: 'Interface size' },
  { say: 'Open Linear links in the app', page: 'appearance', has: 'Open Linear links in the app' },
  { say: 'Terminal for Resume', page: 'appearance', has: 'Terminal for Resume' },
  { say: 'Run setup again', page: 'about', has: 'Run setup again' },
  { say: 'Settings file', page: 'about', has: 'Settings file' },
  { say: 'Keyboard shortcuts', page: 'about', has: 'Go to' },
]
