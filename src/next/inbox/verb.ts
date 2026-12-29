// What the button of an Inbox row does: the verb of the row's state (shared/workState.ts) as the write its page makes,
// or, where the step needs your eyes first (an answer, a review to post, a merge), the page it is done on. Pure: the
// row's data in, what to press out (verb.test.ts); acts.ts presses it.
import type { PrView, TicketView } from '../../../server/index.ts'
import { actionOf } from '../../../shared/workState.ts'
import { prRowDo, ticketRowDo } from '../work/rowAct.ts'
import type { SetupItem } from '../../../shared/setup.ts'
import { inSettings } from '../../copy.ts'
import { CODES_MATCH } from '../../settings/codes.ts'
import type { Item } from './waiting.ts'

export type Verb = {
  word: string
  /** what pressing it does, in one line: the preview says it before the press */
  tip: string
  look: 'publish' | 'act' | 'soft'
  /** while it is sent, and once it went through: the button is as wide as the longest of its words */
  busy?: string
  done?: string
  /** asked once more on the button itself: what it says until the second press */
  sure?: string
  write?: { path: string; body: Record<string, unknown>; start?: true }
  /** no write: the page of the app it opens, or a page elsewhere */
  open?: string
  href?: string
  /** why it can't be pressed now */
  off?: string
}

const enc = encodeURIComponent
const live = (s?: string) => s === 'running' || s === 'queued'
/** The verbs whose step is made on the page: pressing them opens it. Any other verb with no write is only "Open". */
const ON_PAGE: Record<string, string> = {
  Answer: 'Opens it at the question. Your words go to its agent',
  'Post review': 'Opens the review its agent drafted. You post it from there',
}
const opens = (word: string | undefined, id: string): Verb =>
  word && ON_PAGE[word]
    ? { word, tip: ON_PAGE[word], look: 'act', open: id }
    : { word: 'Open', tip: 'Opens its page', look: 'soft', open: id }

/** Publish has its own button (design/PublishButton.tsx), which says what it sends, asks once more and sends it. */
const PUBLISH: Verb = { word: 'Publish', tip: '', look: 'publish' }

/** What a row's facts are read from: the entries it stands for. */
export type Of = {
  setup?: SetupItem
  pr?: PrView
  ticket?: TicketView
  /** a stack's pull requests in the row, bottom first */
  members?: PrView[]
  /** every pull request the app reads: a stack's Publish is said from all of its own */
  prs?: PrView[]
  /** a ticket's group in Ship (ExecList groupOf) */
  group?: string
  /** why nothing can run for its repository now (no machine online) */
  held?: string
  /** a tool this machine lacks for it */
  lacks?: string
}

export function verbOf(item: Pick<Item, 'state' | 'lead'>, of: Of): Verb {
  const { state } = item.state,
    word = actionOf(state),
    { setup, pr, ticket, members = [], held } = of
  if (setup?.join)
    return {
      word: setup.act,
      busy: 'Approving',
      done: 'Approved',
      sure: CODES_MATCH,
      look: 'act',
      tip: 'Lets it in, once you say again that the codes match',
      write: { path: `/machines/joins/${enc(setup.join.id)}`, body: { approve: true } },
    }
  if (setup)
    return { word: setup.act, tip: `Opens ${inSettings(setup.page)}`, look: setup.act === 'Open' ? 'soft' : 'act', open: setup.page } // prettier-ignore
  const off = held && { off: held }
  const quiet = (pr ?? ticket)?.silent
  if (state === 'silent' && quiet)
    return {
      word: word!,
      busy: 'Asking',
      done: 'Asked',
      look: 'act',
      tip: 'Asks its agent what it is doing. It answers between two of its steps',
      write: { path: '/running/ask', body: { key: quiet.key } },
    }
  if (pr) {
    const at = (path: string) => `/prs/${enc(pr.id)}/${path}`
    const stack = members.length > 1
    if (state === 'publish') return PUBLISH
    if (pr.stackEnded && (state === 'failed' || state === 'cut'))
      return {
        word: word!,
        busy: 'Starting',
        done: 'Started',
        look: 'act',
        tip: "The stack's agent goes on where it was, in the same conversation",
        write: { path: '/stacks/drive', body: { pr: pr.id, text: '' } },
        ...off,
      }
    if (state === 'approved')
      return { word: word!, tip: 'Opens the pull request on GitHub, where you merge it', look: 'act', href: pr.url }
    if (state === 'rebase' && pr.mine)
      return {
        word: word!,
        busy: 'Starting',
        done: 'Started',
        look: 'act',
        tip: 'Rebases the branch on its base and pushes it. A conflict goes to its agent',
        write: {
          path: at('actions'),
          body: {
            action: 'smart-rebase',
            scope: pr.stack?.every((x) => x.author === pr.author.login) ? 'stack' : 'this',
          },
        },
        ...off,
      }
    if ((state === 'working' || state === 'queued') && live(pr.job?.state) && !pr.stackRun)
      return {
        word: word!,
        busy: 'Stopping',
        done: 'Stopped',
        sure: 'Stop now',
        look: 'soft',
        tip: 'Stops its agent. What it committed so far is kept',
        write: { path: at('cancel'), body: {} },
      }
    if (state === 'toreview' && stack) {
      const ids = members.filter((p) => p.status === 'new').map((p) => p.id)
      return {
        word: word!,
        busy: 'Starting',
        done: 'Started',
        look: 'act',
        tip: `An agent reads each of ${ids.length} pull requests and drafts a review. Nothing is posted`,
        write: { path: '/review/run', body: { stacks: [ids] } },
        off: held ?? of.lacks,
      }
    }
    const d = state === 'reviewed' ? undefined : prRowDo(pr, of.lacks)
    if (d?.key === 'publish') return state === 'failed' ? PUBLISH : opens(word, pr.id) // (one that failed is pressed again)
    if (!d) return opens(pr.mine && state === 'reviewed' ? undefined : word, pr.id)
    const asks = d.key === 'rerequest'
    return {
      word: word!,
      busy: asks ? 'Asking' : 'Starting',
      done: asks ? 'Asked' : 'Started',
      look: 'act',
      tip: d.tip,
      write: { path: d.path, body: d.body },
      off: held ?? d.off,
    }
  }
  if (ticket) {
    if ((state === 'working' || state === 'queued') && live(ticket.run?.state))
      return {
        word: word!,
        busy: 'Stopping',
        done: 'Stopped',
        sure: 'Stop now',
        look: 'soft',
        tip: 'Stops its agent. What it committed so far is kept',
        write: { path: `/exec/${enc(ticket.run!.id)}/cancel`, body: {} },
      }
    const d = ticketRowDo(ticket, of.group ?? '')
    if (d && word)
      return {
        word,
        busy: 'Starting',
        done: 'Started',
        look: 'act',
        tip: d.tip,
        write: { path: d.path, body: d.body, start: true },
        ...off,
      }
  }
  return opens(word, item.lead.id)
}

/** What the last press of a row's button came to (acts.ts keeps one for each row). */
export type Pressed = {
  phase: 'rest' | 'sure' | 'pending' | 'done'
  /** armed from the keyboard: it waits, with no time running out */
  held?: boolean
  /** why the last one did not go through */
  error?: string
  /** the state the row was in when it was pressed: once it reads otherwise, the press is over */
  was?: string
}
export const REST: Pressed = { phase: 'rest' }
/** What the row's last press came to, as its state is now. */
export const pressedOf = (now: Pressed | undefined, state: string): Pressed =>
  !now || (now.was !== undefined && now.was !== state && now.phase !== 'pending') ? REST : now
