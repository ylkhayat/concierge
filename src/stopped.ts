// A part of the page that threw while it drew (ui/Caught.tsx), as lines of the server's log: Settings → Machines → logs
// shows them, so what a person saw stop is found there without their console.
const FRAMES = 7

/** What stopped, where and why, then where in the code, then in which component. Pure. */
export function stoppedLines(what: string, at: string, error: Error, components = ''): string[] {
  const frames = (s: string) =>
    s
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => /^(at|in) |@/.test(l))
      .slice(0, FRAMES)
  return [
    `${what} stopped on ${at}: ${error.name}: ${error.message}`,
    ...frames(error.stack ?? ''),
    ...frames(components).map((l) => `in ${l.replace(/^(at|in) /, '')}`),
  ]
}

export const reportStopped = (what: string, error: Error, components?: string | null) =>
  void fetch('/api/debug/ui', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ stopped: true, lines: stoppedLines(what, location.pathname, error, components ?? '') }),
    keepalive: true,
  }).catch(() => {})
