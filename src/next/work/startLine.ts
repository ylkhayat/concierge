// While a run has not said its first word, the Activity's live line says where its start stands ("Queued: 2 runs ahead",
// "Preparing the workspace", "Starting the agent", "The agent is reading the task") instead of a bare "Working…". The words
// are the server's Now line (server/now.ts), so the header, the dock and this say one thing. Same row, same height: only
// its text changes, so nothing moves.
import type { Checkpoint } from './board.ts'

/** The live row of the history with the start's own words, when the run has no chapter of its own yet (`Working…`). */
export function withStage(cps: Checkpoint[], line?: string, detail?: string): Checkpoint[] {
  if (!line) return cps
  const at = cps.findIndex((c) => c.live && c.key === 'live')
  if (at < 0 || cps[at].label !== 'Working…') return cps
  const text = detail ? `${line.replace(/[:.]$/, '')}: ${detail}` : line
  return cps.map((c, i) => (i === at ? { ...c, label: `${line.split(':')[0]}…`, full: text } : c))
}
