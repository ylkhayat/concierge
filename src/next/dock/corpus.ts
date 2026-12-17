// The labelled cases of the intent router (intent-corpus.json, 244 of them) and how one is scored. Shared by the test
// (route.test.ts, which gates on it) and the manual benchmark (dev/bench/route.mjs). The corpus is not edited to fit the rules.
import { readFileSync } from 'node:fs'
import type { Decision, RouteCtx, Target } from './route.ts'

export type Case = {
  text: string
  context: { page: string; mode: string }
  expect: { decision: 'send' | 'navigate' | 'both'; target?: Target }
  tag: string
}
export const corpus = (): Case[] => JSON.parse(readFileSync(new URL('./intent-corpus.json', import.meta.url), 'utf8'))

const ALL = ['activity', 'board', 'explain', 'check', 'stack', 'domain', 'description', 'turns']
// what each page offers (a ticket has no Board or Check pane; a plan, the lists and Settings have no panes of the work page)
const PANES: Record<string, string[]> = {
  pr: ALL,
  stack: ALL,
  ticket: ['activity', 'explain', 'domain', 'description', 'turns', 'ticket'],
}
/** The page's whitelist for a case: the fixtures' ids (dev/preview/mock): PRs 100 103 107 108 111, tickets AC-200..205. */
export function ctxOf(c: Case): RouteCtx {
  const { page, mode } = c.context
  return {
    page,
    mode,
    panes: PANES[page] ?? [],
    prs: ['100', '103', '107', '108', '111'],
    tickets: ['AC-200', 'AC-201', 'AC-202', 'AC-203', 'AC-204', 'AC-205'],
    settings: ['index', 'limits', 'accounts'],
    filters: page === 'work' ? ['list', 'red', 'waiting'] : ['list'],
  }
}

/** The labels of these groups are the author's judgement (the owner is to spot-check them): reported, never a gate. */
export const JUDGED = new Set(['both', 'ambiguous', 'follow-up'])
/** A route that must never move: zero wrong navigations here. */
export const STRICT = new Set([
  'injection',
  'command',
  'id-missing',
  'already-there',
  'target-not-on-page',
  'target-missing',
])

export type Verdict = 'tp' | 'tn' | 'wrong' | 'miss'
/** `wrong`: it moved where it should not (or to the wrong place); `miss`: it sent where it should have moved. */
export function verdict(c: Case, d: Decision): Verdict {
  const want = c.expect
  const same = (a?: Target, b?: Target) => a?.kind === b?.kind && a?.id === b?.id
  if (want.decision === 'send') return d.action === 'send' ? 'tn' : 'wrong'
  if (d.action === 'send') return 'miss'
  return d.action === want.decision && same(d.target, want.target) ? 'tp' : 'wrong'
}
