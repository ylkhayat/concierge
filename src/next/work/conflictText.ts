// "Behind the PR below", or, when a merge of the two would conflict (server/worktree/conflicts.ts, git merge-tree), the first
// file in conflict by name and how many more: short, because the facts column is narrow and clips what doesn't fit.
const base = (f: string) => f.split('/').pop() || f

export function behindText(files?: string[]): string {
  if (!files?.length) return 'Behind the PR below'
  return `Conflicts in ${base(files[0])}${files.length > 1 ? ` +${files.length - 1}` : ''}`
}
