// Proving a flow (proofs.json, `pnpm prove <flow> [--runs N --seed S]`): the rules of a flow are named functions in a
// *.rules.ts beside its code, and a test checks them over generated cases with fast-check. In the suite a proof runs
// with a fixed seed and a small count, so it is the same every time; `pnpm prove` runs it long, with a seed of its own.
// A failure says how to run that one case again.
import fc from 'fast-check'

const num = (v: string | undefined) => (v && Number.isFinite(Number(v)) ? Number(v) : undefined)
/** The fixed seed of the suite; PROVE_SEED (pnpm prove --seed) is another. */
export const SEED = num(process.env.PROVE_SEED) ?? 20261223
/** How many cases: `ci` in the suite, PROVE_RUNS (pnpm prove --runs) in a long run. */
export const runsOf = (ci: number) => num(process.env.PROVE_RUNS) ?? ci

/** Check one property of `flow`; what fails is shrunk by fast-check and printed with the command that replays it. */
export function prove<T>(flow: string, property: fc.IProperty<T>, ci: number): void
export function prove<T>(flow: string, property: fc.IAsyncProperty<T>, ci: number): Promise<void>
export function prove<T>(flow: string, property: fc.IRawProperty<T>, ci: number): void | Promise<void> {
  const numRuns = runsOf(ci)
  const replay = (e: unknown) => {
    const path = /path: "([^"]+)"/.exec(String((e as Error)?.message))?.[1]
    const again = `PROVE_SEED=${SEED} PROVE_RUNS=${numRuns}${path ? ` PROVE_PATH=${path}` : ''} pnpm prove ${flow}`
    if (e instanceof Error) e.message = `${e.message}\n\nReplay: ${again}`
    console.error(`\nReplay: ${again}\n`)
    throw e
  }
  try {
    const out = fc.assert(property as fc.IProperty<T>, {
      numRuns,
      seed: SEED,
      ...(process.env.PROVE_PATH && { path: process.env.PROVE_PATH }),
    }) as void | Promise<void>
    return out instanceof Promise ? out.catch(replay) : out
  } catch (e) {
    replay(e)
  }
}
