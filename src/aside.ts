// Setting work aside, and bringing it back: a record on the server for each key (`pr:`, `ticket:` or a whole stack's),
// so every device leaves the same things out of its lists.
import { api } from './lib.ts'

export const setAside = (keys: string[], on: boolean) =>
  Promise.all(keys.map((key) => api('/aside', { key, on }) as Promise<unknown>))
