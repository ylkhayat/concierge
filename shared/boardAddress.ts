// Board node addresses: one stable, deterministic id for every node of the Board, computed by ONE pure function from the
// board's own structure, the same on the server (which validates a tour against them) and in the page (which finds the node).
//
// An address holds two meanings:
//  - SEMANTIC: `id`, the dotted path of what the node is: `problem`, `solution.process`, `solution.process.step-5`,
//    `outcome.1`, `thread.8700`. It comes from the node's key (a path, 'solution/process/4'): '/' and ':' become '.', and a path segment that is a
//    numeric segment (a 0-based index in the key) is written 1-based (`step-5` under `process`, a bare `1` elsewhere).
//    So the id says what the node is, and does not change when the board is redrawn or drilled
//    into, and a card of the Domain page (`domain.rules.…`) is one as a box of the map is: a node is the same node wherever it is drawn.
//  - POSITIONAL: `pos`, the 1-based ordinal chain from the root (`[2, 2, 5]`: the 2nd box of the root, its 2nd, its 5th),
//    `ord` (the last of it: "the 5th of its siblings"), `depth`, and `parent`. Positional meaning depends on what is drawn
//    now, so it is computed from the node list in order (addressesOf), never from the key alone.
// The DOM carries both: `data-node="<id>"`, `data-path="2.2.5"` (pos), `data-ord="5"`.
//
// The AI never sees or sends coordinates: it is given the list of addresses (id + title) as data and returns only
// `{ node: <id>, text }` steps in the order to visit. Anything not in the list is dropped (validTourNodes).

export type NodeIn = { key: string; parent?: string; title?: string }
export type Address = {
  id: string
  key: string
  parent?: string // the parent's id
  ord: number
  pos: number[]
  depth: number
  title?: string
}

const word = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

/** The id a key has: a pure function of the key alone (so the server can map keys it was sent to ids, and back). */
export function addressOf(key: string): string {
  const parts = key.split('/').filter(Boolean)
  const out: string[] = []
  parts.forEach((p, i) => {
    if (/^\d+$/.test(p)) out.push(i > 0 && parts[i - 1] === 'process' ? `step-${+p + 1}` : String(+p + 1))
    else
      out.push(
        p
          .split(':')
          .map((x) => word(x) || 'x')
          .join('.'),
      ) // ('thread:8700': a name and a value, kept as they are)
  })
  return out.join('.') || 'x'
}

/** Every node's address, from the nodes in drawing order (parents before their children, siblings in order). Ids are
 *  unique: a clash (two keys that write the same) keeps the first plain and marks the next `~2`, `~3`. */
export function addressesOf(nodes: readonly NodeIn[]): Address[] {
  const byKey = new Map<string, Address>(),
    seen = new Map<string, number>(),
    count = new Map<string, number>(),
    out: Address[] = []
  for (const n of nodes) {
    if (byKey.has(n.key)) continue
    const parent = n.parent ? byKey.get(n.parent) : undefined
    if (n.parent && !parent) continue // (a box whose parent is not drawn: not drawn: no address)
    let id = addressOf(n.key)
    const c = (seen.get(id) ?? 0) + 1
    seen.set(id, c)
    if (c > 1) id = `${id}~${c}`
    const sib = (count.get(parent?.key ?? '') ?? 0) + 1
    count.set(parent?.key ?? '', sib)
    const a: Address = {
      id,
      key: n.key,
      ...(parent && { parent: parent.id }),
      ord: sib,
      pos: [...(parent?.pos ?? []), sib],
      depth: parent ? parent.depth + 1 : 0,
      ...(n.title && { title: n.title }),
    }
    byKey.set(n.key, a)
    out.push(a)
  }
  return out
}

/** The id → key map of a list of addresses (a tour's `node` back to the key the page draws it by). */
export const keyOfId = (as: readonly Address[]) => new Map(as.map((a) => [a.id, a.key]))
/** The DOM's data attributes of an address. */
export const attrsOf = (a: Address) => ({ 'data-node': a.id, 'data-path': a.pos.join('.'), 'data-ord': a.ord })
