// Where a file a box names can be read: the page that owns the work says (a pull request: the file at its head on
// GitHub, at the lines named). The Board draws a reference as a link when there is an address, as plain words when not.
import { createContext } from 'react'

export type RefAt = (file: string, lines?: string) => string | undefined
export const RefsCtx = createContext<RefAt | undefined>(undefined)

/** A file of a repository at a commit on GitHub, at its lines ("88-104", "12"): undefined for what is not a path. */
export function githubRef(repo: string, sha: string | undefined, file: string, lines?: string): string | undefined {
  if (!repo || !sha || !file || /\s/.test(file) || file.startsWith('/') || file.includes('..')) return undefined
  const m = /^(\d+)(?:\s*[-–]\s*(\d+))?$/.exec((lines ?? '').trim())
  const at = m ? `#L${m[1]}${m[2] ? `-L${m[2]}` : ''}` : ''
  return `https://github.com/${repo}/blob/${sha}/${file.split('/').map(encodeURIComponent).join('/')}${at}`
}
