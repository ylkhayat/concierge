// What the rail says of the page itself: it lost Concierge, or it is older than it. What is wrong with Concierge is in
// the Inbox, under Setup, and on Settings, Machines (shared/setup.ts). Pure.
export type Trouble = { id: 'offline' | 'reload'; word: string; says: string; tone: 'fail' | 'accent' }
/** The one thing to say, none while all is well. */
export const troubleOf = (p: { connected: boolean; stale: boolean }): Trouble | undefined =>
  !p.connected
    ? { id: 'offline', word: 'Offline', says: 'Not connected to Concierge: trying again', tone: 'fail' }
    : p.stale
      ? { id: 'reload', word: 'Reload', says: 'A newer version is running: reload to use it', tone: 'accent' }
      : undefined

/** What the dot on you (and on Machines, in Settings) is for, in a word or two: a machine that is down, else a version to take. */
export const meWord = (p: { down: number; behind: boolean }): string | undefined =>
  p.down === 1 ? 'Machine down' : p.down ? `${p.down} machines down` : p.behind ? 'Update' : undefined
