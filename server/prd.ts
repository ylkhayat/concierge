// A plan's agreement, its PRD: one document on the plan's Linear project ("PRD: <plan>"), kept with the plan until it
// has a project. Between its two parts sits where the code stands (planGround.ts): what the planner read before any
// ticket, and the direction chosen. Two parts. Product's (what we agreed) wins over anything else: the planner proposes changes to it only
// through the draft, and agents follow it. Engineering decisions are the developer's: added as they are settled (a
// planner's op decision, an agent's DECISION line), no approval, each with where it was settled.
import { gql } from './linear.ts'
import type { Plan } from './planOps.ts'

export const PRODUCT = '## Product: what we agreed'
export const ENG = '## Engineering decisions'
export const CODE = '## Where the code stands'
export type Prd = NonNullable<Plan['prd']>

const NONE = '_Nothing agreed yet. Product writes here, or the planner proposes it through the draft._'
export const compose = (title: string, product: string, eng = '', code = '') =>
  `# PRD: ${title}\n\n${PRODUCT}\n\n${product.trim() || NONE}\n\n${code.trim() ? `${CODE}\n\n${code.trim()}\n\n` : ''}${ENG}\n\n${eng.trim()}\n`

/** The two parts of a PRD's text; one written by hand without the headings is all Product's. */
export function partsOf(text: string): { product: string; eng: string; code: string } {
  const e = text.indexOf(ENG),
    upTo = e < 0 ? text : text.slice(0, e),
    c = upTo.indexOf(CODE),
    head = c < 0 ? upTo : upTo.slice(0, c),
    p = head.indexOf(PRODUCT)
  const product = (p < 0 ? head.replace(/^# .*\n/, '') : head.slice(p + PRODUCT.length)).trim()
  return {
    product: product === NONE ? '' : product,
    eng: e < 0 ? '' : text.slice(e + ENG.length).trim(),
    code: c < 0 ? '' : upTo.slice(c + CODE.length).trim(),
  }
}

/** Its text with where the code stands replaced, the rest as it was. */
export function withCode(title: string, text: string, code: string): string {
  const x = partsOf(text)
  return compose(title, x.product, x.eng, code)
}

/** Its text with one more decision, everything else as it was (a hand-written doc gets the heading at its end). */
export function withDecision(text: string, line: string): string {
  if (text.includes(line)) return text
  if (!text.includes(ENG)) return `${text.trimEnd()}\n\n${ENG}\n\n${line}\n`
  return `${text.trimEnd()}\n${line}\n`
}

/** Its text with Product's part replaced, the decisions kept. */
export function withProduct(title: string, text: string, product: string): string {
  const x = partsOf(text)
  return compose(title, product, x.eng, x.code)
}

/** "DECISION: …" lines in an agent's words. */
export const decisionsIn = (text: string) => [
  ...new Set(
    text
      .split('\n')
      .map((l) => /^\s*[-*]?\s*DECISION:\s*(.+?)\s*$/i.exec(l)?.[1])
      .filter((x): x is string => !!x && x.length > 8),
  ),
]

const DOCS = `query($id: String!) { project(id: $id) { documents(first: 50) { nodes { id title content url } } } }`
const CREATE = `mutation($i: DocumentCreateInput!) { documentCreate(input: $i) { document { id url } } }`
const UPDATE = `mutation($id: String!, $i: DocumentUpdateInput!) { documentUpdate(id: $id, input: $i) { success } }`

/** Reads it fresh (Linear when the plan has a project) into p.prd; the caller saves. */
export async function readPrd(p: Plan): Promise<Prd | undefined> {
  if (!p.project) return p.prd
  const r = await gql<{
    project: { documents: { nodes: { id: string; title: string; content?: string; url: string }[] } }
  }>(DOCS, { id: p.project.id })
  const docs = r.project.documents.nodes
  const d = docs.find((x) => x.id === p.prd?.id) ?? docs.find((x) => /^\s*prd\b/i.test(x.title))
  if (d) p.prd = { id: d.id, url: d.url, text: d.content ?? '', at: new Date().toISOString() }
  return p.prd
}

/**
 * What Concierge holds for the PRD and has not published: where the code stands and engineering decisions are kept
 * with the plan (`prdHeld`), and so is a rewrite of Product's part from a draft you applied; they reach the document
 * only when you publish. `mergeHeld` is the document as it will be:
 * Product's part as the document has it now (someone may have edited it there), the held code part, and the
 * document's decisions followed by the held ones it does not have. `heldOf` says what is waiting.
 */
export function mergeHeld(title: string, live: string, held: string, product = false): string {
  const a = partsOf(live),
    b = partsOf(held)
  const more = b.eng.split('\n').filter((l) => l.trim() && !a.eng.includes(l.trim()))
  // (Product's part is the held one only when it was rewritten here, by a draft you applied)
  return compose(title, product ? b.product : a.product, [a.eng, ...more].filter(Boolean).join('\n'), b.code || a.code)
}
export function heldOf(
  live: string,
  held?: string,
  product = false,
): { product: boolean; code: boolean; decisions: number } {
  if (!held) return { product: false, code: false, decisions: 0 }
  const a = partsOf(live),
    b = partsOf(held)
  return {
    product: product && b.product !== a.product,
    code: !!b.code && b.code !== a.code,
    decisions: b.eng.split('\n').filter((l) => l.trim() && !a.eng.includes(l.trim())).length,
  }
}

/** Writes its text (made on the project the first time); the caller saves. */
export async function writePrd(p: Plan, text: string) {
  if (p.project) {
    if (p.prd?.id) await gql(UPDATE, { id: p.prd.id, i: { content: text } })
    else {
      const r = await gql<{ documentCreate: { document: { id: string; url: string } } }>(CREATE, {
        i: { title: `PRD: ${p.title}`, content: text, projectId: p.project.id },
      })
      p.prd = { ...p.prd, id: r.documentCreate.document.id, url: r.documentCreate.document.url, text, at: '' }
    }
  }
  p.prd = { ...p.prd, text, at: new Date().toISOString() }
}

/** What an agent working a ticket of the plan is told. */
export function prdNote(p: Plan): string {
  const t = p.prd?.text?.trim()
  if (!t) return ''
  const { product, eng } = partsOf(t)
  return (
    `\n\nThe agreement for this work, the plan "${p.title}"'s PRD${p.prd?.url ? ` (${p.prd.url})` : ''}:\n${PRODUCT}\n${(product || '(nothing agreed yet)').slice(0, 8000)}\n${ENG}\n${(eng || '(none yet)').slice(-4000)}\n` +
    "Product's part wins: when the ticket, a review comment or your own idea goes against it, follow the PRD and say so. Never change Product's part. " +
    "When you settle an engineering decision the PRD should keep (a choice between approaches, a constraint you found, a departure from Product's part and why), write it in your final message as its own line: DECISION: <one sentence>. Concierge adds it to the PRD. A departure from Product's part is also said plainly in your final message, for the product manager."
  )
}

// ponytail: the one check, run with `node --experimental-strip-types server/prd.ts`
if (typeof process !== 'undefined' && import.meta.url === `file://${process.argv[1]}`) {
  const t = compose('X', 'Users can pause.')
  console.assert(partsOf(t).product === 'Users can pause.' && partsOf(t).eng === '', 'parts')
  const d = withDecision(t, '- a')
  console.assert(partsOf(d).eng === '- a' && withDecision(d, '- a') === d, 'decision once')
  console.assert(
    partsOf(withProduct('X', d, 'New')).product === 'New' && partsOf(withProduct('X', d, 'New')).eng === '- a',
    'product keeps decisions',
  )
  console.assert(
    partsOf('# Doc\nhand written').product === 'hand written' &&
      withDecision('hand', '- b').endsWith(`${ENG}\n\n- b\n`),
    'hand-written',
  )
  console.assert(decisionsIn('ok\nDECISION: keep the old wizard behind a flag\nDECISION: x').length === 1, 'lines')
  console.log('prd ok')
}
