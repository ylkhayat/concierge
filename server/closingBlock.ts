// The deck-next block of an agent's answer: where it stands, and its JSON. One reader for everything that acts on the
// block (next.ts, threads.ts, notes.ts) and for the check an agent's own turn ends on (bin/stop-check.mjs), so they
// never disagree on whether there is one. What its fields may hold is closingSchema.ts. No imports: the check runs alone.

export type ClosingBlock = {
  at: number // where it starts in the message
  end?: number // none: it was cut off, and what follows its fence may be prose as much as JSON
  raw: string // what stands between its fences
  fields?: Record<string, any> // its JSON object; none: `error` says why it couldn't be read
  error?: string
}

// its fence, with or without a language beside the tag ("```json deck-next"), and a line break before it
const OPEN = /\n?(?<!`)```[ \t]*(?:jsonc?[ \t]+)?deck-next(?:[ \t]+jsonc?)?[ \t]*\r?\n/g
const CLOSE = /(?:^|\n)[ \t]*```/
const TRAILING_COMMA = /"(?:[^"\\]|\\.)*"|,(?=\s*[}\]])/g // strings are matched first, so a comma inside one is never touched

/** The JSON of a block. A comma left before a closing bracket is taken out; nothing else in it is guessed at. */
function parse(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch (e) {
    try {
      return JSON.parse(raw.replace(TRAILING_COMMA, (m) => (m === ',' ? '' : m)))
    } catch {
      throw e
    }
  }
}

/** The last deck-next block of a message, wherever it stands in it; nothing when there is none. */
export function closingBlock(message: string): ClosingBlock | undefined {
  const open = [...message.matchAll(OPEN)].at(-1)
  if (!open) return undefined
  const at = open.index,
    from = at + open[0].length,
    rest = message.slice(from),
    close = CLOSE.exec(rest)
  if (!close) return { at, raw: rest, error: 'its closing ``` fence is missing' }
  const raw = rest.slice(0, close.index),
    end = from + close.index + close[0].length
  try {
    const fields = parse(raw)
    return fields && typeof fields === 'object' && !Array.isArray(fields)
      ? { at, end, raw, fields }
      : { at, end, raw, error: 'it holds no JSON object' }
  } catch (e) {
    return { at, end, raw, error: `its JSON does not parse: ${(e as Error).message}` }
  }
}
