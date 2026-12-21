/** An update's steps, in order, as they are said. */
export const UPDATE_STEPS = [
  ['queued', 'Asked'],
  ['building', 'Building'],
  ['draining', 'Waiting for agents'],
  ['restarting', 'Restarting'],
  ['updated', 'Done'],
] as const

export type UpdateView = {
  asked: boolean
  standby?: boolean
  deployed?: string
  log: string[]
  version?: string
  latest?: { sha: string; at: string; n?: number }
  upstream?: { behind: number; at: string; url: string; note?: string; commits: { sha: string; subject: string }[] } // a fork: the original repo
  status?: {
    phase: 'idle' | 'queued' | 'building' | 'draining' | 'restarting' | 'updated' | 'current' | 'failed'
    text: string
    busy: boolean
    sha?: string
    until?: string
  }
}
