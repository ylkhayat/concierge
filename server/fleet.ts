// One machine, by default: everything runs here, and nothing else needs asking. An extension can make this one of
// several machines that take turns: set CONCIERGE_FLEET to a module whose default export fills in some of Fleet.
// Loaded before the state (store.ts imports this), so it must find its own paths.
export type Fleet = {
  elsewhere(): string | undefined // another machine runs it now: its name. Nothing new starts here meanwhile
  mayWrite(): boolean // this machine may save its state
  whyNot?(): string | undefined // when it may not: why, in a sentence (the lease unreadable, the other machine holds it…)
  term?(): number | undefined // the highest lease term this machine knows (a newer holder has a higher one); none: an extension from before terms
  machine?: string // this machine's name, among several
  reach?: { from: string; to: string } // a page opened at <from>… reaches this machine at <to>… (a shared link)
  view?(): Promise<Record<string, unknown>> // the machines, for Settings → About
  watch?(raise: (id: string, title: string, text?: string) => void): void // what is wrong with its own machines, said and taken back (Settings → Machines)
  carry?(): Carry | undefined // the mailbox, once this machine is connected to one
  mailbox?: MailboxSetup
}

/** The lease as a carrier has it: who writes, in which term, and the number of the last entry written. */
export type CarryLease = { holder: string; term: number; head: number }
/**
 * A way for what this machine decides to reach machines that are off, and for theirs to reach it (the fleet's mailbox).
 * A log only the lease's holder writes, read by every machine in the same order; asks, which any machine leaves for
 * the holder; and the lease. A refusal is an Error with `status` (409: this machine is not the writer, or has not read
 * everything). Concierge does not know where it goes.
 */
export type Carry = {
  read(after: number): Promise<{
    entries: { seq: number; id: string; machine: string; data: unknown }[]
    missed: boolean // entries after that one are gone: the log alone will not bring this machine up to date
    lease: CarryLease
  }>
  append(term: number, id: string, data: unknown): Promise<number>
  seen(seq: number): Promise<unknown>
  ask(id: string, data: unknown): Promise<void>
  asks(after?: number): Promise<{ id: string; machine: string; data: unknown }[]>
  done(term: number, ids: string[]): Promise<unknown>
  lease(): Promise<{ lease: CarryLease; seen: number }>
  take(term: number): Promise<CarryLease>
  keep(term: number): Promise<CarryLease>
}
/** Connecting this machine to the fleet's mailbox, for Settings → Machines. Only an extension that has one says this. */
export type MailboxSetup = {
  where(): { url: string; canInvite: boolean } | undefined // none: not connected
  connect(o: { url: string; code?: string; fleetKey?: string }): Promise<void> // a code from another machine, or the fleet's key (the first machine)
  invite(name: string): Promise<string> // a code for another machine, once, for ten minutes
  disconnect(): Promise<void>
}

const single: Fleet = { elsewhere: () => undefined, mayWrite: () => true }
async function load(): Promise<Fleet> {
  const from = process.env.CONCIERGE_FLEET
  if (!from) return single
  try {
    return { ...single, ...(await import(from)).default }
  } catch (e) {
    console.error(`fleet: can't load ${from} (${(e as Error).message}); going on as one machine`)
    return single
  }
}
export const fleet: Fleet = await load()
