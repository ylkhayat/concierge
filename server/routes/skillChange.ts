// A change across skills (skillChange.ts): start one from an instruction, read it, take or skip its edits and skills,
// redraft it with a note, discard it, land it (one commit or PR per source, `confirm` first: it pushes).
import type { Hono as App } from 'hono'
import { mustChange } from '../roles.ts'
import { stale } from '../live.ts'
import {
  changeDetail,
  changeSources,
  changesView,
  decideEdits,
  decideSkill,
  discard,
  fixReference,
  land,
  markDropped,
  redraft,
  startChange,
  whenChangesChange,
} from '../skillChange.ts'

type Body = {
  id?: string
  instruction?: string
  sources?: string[]
  focus?: string
  note?: string
  skill?: string
  ids?: string[]
  decision?: 'accept' | 'reject'
  take?: boolean
  passage?: string
  file?: string
  line?: number
  ref?: string
  dropped?: boolean
  how?: 'push' | 'pr'
  confirm?: boolean
}

export function skillChangeRoutes(app: App) {
  whenChangesChange(() => stale('/skills/changes', '/skills/change', '/skills/health'))
  app.get('/skills/changes', (c) => c.json({ changes: changesView(), sources: changeSources() }))
  app.get('/skills/change', (c) => {
    try {
      return c.json(changeDetail(String(c.req.query('id'))))
    } catch (e) {
      return c.json({ error: (e as Error).message }, 404)
    }
  })
  const act = (path: string, f: (b: Body) => Promise<unknown> | unknown) =>
    app.post(path, async (c) => {
      const b = await c.req.json<Body>().catch(() => ({}) as Body)
      try {
        mustChange('skillSources')
        return c.json({ ok: true, result: (await f(b)) ?? null })
      } catch (e) {
        return c.json({ error: (e as Error).message }, 400)
      }
    })
  // the draft runs in the background: the page reads `drafting` and `since`, then the draft. No sources: the server picks
  // them from the words (pickSources: the skills and sources they name, else agent-skills)
  act('/skills/change/draft', (b) =>
    startChange({ instruction: String(b.instruction ?? ''), sources: b.sources, focus: b.focus }),
  )
  act('/skills/change/redraft', (b) => redraft(String(b.id), b.note))
  act('/skills/change/hunk', (b) =>
    decideEdits(
      String(b.id),
      String(b.skill),
      (b.ids ?? []).map(String),
      b.decision === 'reject' ? 'reject' : 'accept',
    ),
  )
  act('/skills/change/skill', (b) => decideSkill(String(b.id), String(b.skill), b.take !== false))
  act('/skills/change/dropped', (b) => markDropped(String(b.id), String(b.passage), b.dropped !== false))
  // a broken reference's fix, applied to the draft in place
  act('/skills/change/fix', (b) =>
    fixReference(String(b.id), {
      skill: String(b.skill),
      file: String(b.file ?? ''),
      line: Number(b.line),
      ref: String(b.ref),
    }),
  )
  act('/skills/change/discard', (b) => discard(String(b.id)))
  act('/skills/change/land', (b) => {
    if (b.confirm !== true) throw new Error('Confirm first: this pushes a branch to each source')
    return land(String(b.id), b.how === 'push' ? 'push' : 'pr')
  })
}
