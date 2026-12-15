// Checking a request body against a schema from shared/api.ts. A wrong shape is a 400 { error, code: 'invalid' }; an empty
// body is {} (the routes that took one with `.catch(() => ({}))` keep that); what the routes check beyond the shape
// (a blank text, a length, an unknown name) stays in them, with the words they already had.
import * as v from 'valibot'
import type { Context } from 'hono'

export type Checked<S extends v.GenericSchema> = { ok: true; body: v.InferOutput<S> } | { ok: false; res: Response }

/** The words for what is wrong, from the first issue: "text must be a string". */
export function why(issues: [v.BaseIssue<unknown>, ...v.BaseIssue<unknown>[]]): string {
  const i = issues[0],
    at = v.getDotPath(i)
  return at ? `${at}: ${i.message.replace(/^Invalid type: /, '').replace(/^Invalid /, 'invalid ')}` : i.message
}

export async function bodyOf<S extends v.GenericSchema>(c: Context, schema: S): Promise<Checked<S>> {
  const bad = (error: string): Checked<S> => ({ ok: false, res: c.json({ error, code: 'invalid' }, 400) })
  const raw = await c.req.text().catch(() => '')
  let json: unknown = {}
  if (raw.trim()) {
    try {
      json = JSON.parse(raw)
    } catch {
      return bad('The request body is not JSON')
    }
  }
  if (typeof json !== 'object' || json === null || Array.isArray(json))
    return bad('The request body must be a JSON object')
  const r = v.safeParse(schema, json)
  return r.success ? { ok: true, body: r.output } : bad(`The request is not what this expects (${why(r.issues)})`)
}
