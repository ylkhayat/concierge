// Whether a pull request offers Publish, from the state every list and page reads (workState.ts), and what it would do
// (publish.ts). Pages, rows and the phone ask this one.
import { publishOf, type PublishFacts, type Publishing } from './publish.ts'
import { stateOfPr, type PrFacts } from './workState.ts'

type Pr = PublishFacts & PrFacts & { flow: { next?: string; why?: string }; op?: PublishFacts['op'] }

/** What Publish would do for this pull request; nothing when it holds nothing and nothing of it is being published.
 *  `asked`: you chose Publish though its next step is another (it asks you something, or its checks fail). */
export function publishFor(p: Pr, prs: Pr[], asked = false): Publishing | undefined {
  if (!p.mine || p.closed) return undefined
  // an agent's run that was to push and post, and did not: it is Publish that failed, and Publish that is pressed again
  if (p.flow.next === 'retry' && p.job?.kind === 'publish') {
    const v = publishOf(p, prs, true)
    return v && { ...v, failed: v.failed ?? p.flow.why }
  }
  const { state } = stateOfPr(p)
  // (an agent that posts something else of it: a review, an answer)
  if (state === 'publishing' && p.status === 'posting' && p.job?.kind !== 'publish') return undefined
  // (one that works, asks or is red is not offered its stack's Publish: that one is on the stack's page)
  if (state !== 'publish' && state !== 'publishing' && !(asked && p.held)) return undefined
  return publishOf(p, prs, true)
}
