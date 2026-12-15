// The `claude` CLI that can't start, put right by Concierge itself. A machine's CLI is installed once, globally (npm);
// an install or a self-update that skipped its install step leaves it without its native binary, and from then on
// every run placed there ended in a second with "claude native binary not installed": a failed run per try, for hours,
// until someone opened a terminal on that machine. Now the run that meets it has the CLI repaired where it ran, and
// goes again.
// The repair is the CLI's own: its install step first (the one the error names), then the same package again at the
// version already there. Where the global install can't be written (npm refused in a second on one machine: a folder
// owned by root, or one it couldn't replace), the same package goes into Concierge's own folder and this server's PATH
// leads with it, so every `claude` it starts is that one. A CLI that starts is never touched.
import { execFile } from 'node:child_process'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'
import { STATE_DIR } from './paths.ts'

export const PACKAGE = '@anthropic-ai/claude-code'
const BROKEN = /native binary not installed|install\.cjs/i
/** A run's last words say the CLI itself couldn't start (not that the agent failed). */
export const brokenCli = (text?: string) => BROKEN.test(text ?? '')

export type Repaired = { ok: boolean; how?: string; error?: string }
type Ran = { code: number; out: string }
export type Shell = (cmd: string, args: string[], ms: number, cwd?: string) => Promise<Ran>
const sh: Shell = (cmd, args, ms, cwd) =>
  new Promise((res) =>
    execFile(cmd, args, { timeout: ms, cwd, maxBuffer: 4 << 20 }, (e, out, err) =>
      res({
        code: e
          ? typeof (e as { code?: unknown }).code === 'number'
            ? (e as unknown as { code: number }).code
            : 1
          : 0,
        out: `${out}\n${err}${e && !err ? e.message : ''}`,
      }),
    ),
  )
/** What npm said went wrong: its code and its first words on it, not the closing "a complete log of this run…". */
export function npmWhy(out: string): string {
  const said = out
    .split('\n')
    .map((l) => l.trim().replace(/^npm (?:error|ERR!)\s*/i, ''))
    .filter((l) => l && !/complete log of this run|_logs\//i.test(l))
  const code = said.find((l) => /^code /i.test(l))
  return (
    [code, ...said.filter((l) => l !== code && !/^(?:syscall|errno|path|dest) /i.test(l)).slice(0, 2)]
      .filter(Boolean)
      .join(': ')
      .slice(0, 240) || 'it said nothing'
  )
}

// Concierge's own copy, for a machine whose global one can't be repaired
const OWN = join(STATE_DIR, 'cli'),
  OWN_BIN = join(OWN, 'node_modules', '.bin')
const lead = () => {
  if (!(process.env.PATH ?? '').split(delimiter).includes(OWN_BIN))
    process.env.PATH = `${OWN_BIN}${delimiter}${process.env.PATH ?? ''}`
}
/** At start: a machine repaired this way before keeps using its own copy for as long as the global one stays broken. */
export async function useOwnIfBroken(run: Shell = sh) {
  if (!existsSync(join(OWN_BIN, 'claude'))) return
  const v = await run('claude', ['--version'], 20_000)
  if (v.code !== 0 || brokenCli(v.out)) lead()
}

/** The installed package's folder, from the `claude` on the PATH (a link into it), and its version. */
export function installed(
  bin: string,
  exists: (f: string) => boolean = existsSync,
  read = (f: string) => readFileSync(f, 'utf8'),
  real = realpathSync as (p: string) => string,
): { dir: string; version?: string } | undefined {
  let dir: string
  try {
    dir = dirname(real(bin))
  } catch {
    return undefined
  }
  for (let i = 0; i < 6; i++, dir = dirname(dir)) {
    const pkg = join(dir, 'package.json')
    if (!exists(pkg)) continue
    try {
      const j = JSON.parse(read(pkg)) as { name?: string; version?: string }
      if (j.name === PACKAGE) return { dir, version: j.version }
    } catch {
      /* not it */
    }
  }
  return undefined
}

/** Repair the CLI on this machine. `run`, `find`: the shell and where the package is (a test's own). */
export async function repairHere(
  run: Shell = sh,
  find: (bin: string) => { dir: string; version?: string } | undefined = installed,
): Promise<Repaired> {
  const works = async () => {
    const v = await run('claude', ['--version'], 20_000)
    return v.code === 0 && !brokenCli(v.out)
  }
  if (await works()) return { ok: true, how: 'it starts again' }
  const which = await run('which', ['claude'], 5000),
    bin = which.code === 0 ? which.out.trim().split('\n')[0] : ''
  const at = bin ? find(bin) : undefined
  let said = ''
  if (at && existsSync(join(at.dir, 'install.cjs'))) {
    said = (await run(process.execPath, [join(at.dir, 'install.cjs')], 180_000, at.dir)).out
    if (await works()) return { ok: true, how: 'ran its install step' }
  }
  // the same version again (the one this machine had): a repair, not an upgrade
  said = (await run('npm', ['install', '-g', `${PACKAGE}${at?.version ? `@${at.version}` : ''}`], 300_000)).out
  if (await works()) return { ok: true, how: 'installed it again' }
  const globalWhy = npmWhy(said)
  said = (
    await run(
      'npm',
      ['install', '--prefix', OWN, '--no-fund', '--no-audit', `${PACKAGE}${at?.version ? `@${at.version}` : ''}`],
      300_000,
    )
  ).out
  lead()
  if (await works()) return { ok: true, how: `installed a copy of its own (the global one couldn't be: ${globalWhy})` }
  return { ok: false, error: npmWhy(said) }
}

// one repair at a time on a machine: ten runs that fail together wait for the same one
let going: Promise<Repaired> | undefined
export const repairOnce = (): Promise<Repaired> =>
  (going ??= repairHere().finally(() => {
    going = undefined
  }))

// a run is sent again once per repair, not for ever: the same key again within ten minutes is left failed
const healed = new Map<string, number>()
export function mayHeal(key: string, now = Date.now()): boolean {
  if (now - (healed.get(key) ?? 0) < 10 * 60_000) return false
  healed.set(key, now)
  return true
}
