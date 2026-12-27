// What nobody waits for. Work started and left to itself says its own failure (`unawaited`); what still gets past every
// catch is met at the process (`guardProcess`): Node's default for either is to end the server, and every agent with it.

/** Start work and go on: a failure is logged under its name, never thrown at the process. */
export function unawaited(name: string, work: Promise<unknown>) {
  work.catch((e) => console.error(`${name}: failed in the background`, e))
}

/**
 * A rejection nobody caught is one piece of work that failed: logged with its stack, and the server stays up. An
 * exception nobody caught leaves a state nobody can vouch for: logged, then `stop` (save and exit).
 */
export function guardProcess(stop: () => void) {
  process.on('unhandledRejection', (e) => console.error('a rejection nobody caught: the server goes on', e))
  process.on('uncaughtException', (e) => {
    console.error('an exception nobody caught: the server stops', e)
    stop()
  })
}
