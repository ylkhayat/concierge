// Encrypted backups of the keys file, made by the server itself: nothing to install or run. While a public key is set
// (Settings, Machines, Backup key) a copy locked to it is written into BACKUP_DIR every 6 hours, a moment after the keys
// file changes, and when the key is saved; the newest 20 are kept. With no key set nothing is written (no plain copy).
import { existsSync, readdirSync, readFileSync, statSync, unlinkSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import type { Hono as App } from 'hono'
import { condition } from './alerts.ts'
import { userConfig } from './config.ts'
import { every } from './every.ts'
import { CONFIG_DIR } from './paths.ts'
import { applyShared } from './sharedEnv.ts'
import { readSecrets, rereadSecrets, saveSecrets, SECRETS_FILE } from './scrub.ts'
import { backupSecrets, mergeSecrets, recipientOf } from './secretsBackup.ts'

export const KEEP = 20
export const EVERY_MS = 6 * 60 * 60_000
const NAME = /^secrets-\d{8}-\d{6}\.json\.age$/

/** Where backups go: BACKUP_DIR (a synced folder, say), else a folder in the config. */
export const backupDir = () => process.env.BACKUP_DIR || join(CONFIG_DIR, 'backups')

export type BackupFile = { name: string; at: number; size: number }

export function listBackups(dir: string): BackupFile[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((n) => NAME.test(n))
    .map((name) => {
      const s = statSync(join(dir, name))
      return { name, at: s.mtimeMs, size: s.size }
    })
    .sort((a, b) => (a.name < b.name ? 1 : -1)) // newest first (the name is the time)
}

/** The file for `name` inside `dir`, or none: only a backup's own name, never a path. */
export function backupPath(dir: string, name: string): string | undefined {
  if (!NAME.test(name)) return
  const p = resolve(dir, name)
  return p.startsWith(resolve(dir) + sep) && existsSync(p) ? p : undefined
}

type Where = {
  file: () => string
  dir: () => string
  recipient: () => string | undefined
  /** what keeps a backup from being written, or nothing once one was (or none is wanted) */
  told?: (problem: string | undefined) => void
}

/** The alert while backups can't be written: raised once, cleared by the next one that is. */
export const backupProblem = (problem: string | undefined) => condition('secrets-backup', 'Keys backup', problem)

// a file error names the file it was writing, which has the time in it: without it, every try reads the same
const reasonOf = (e: NodeJS.ErrnoException) => (e.code ? e.message.split(', ')[0] : e.message)

export function makeBackups(w: Where) {
  let backedMtime = -1,
    lastTick = -1
  /** Write a backup now, if there is a key and a keys file; trim to the newest KEEP. Returns its path. */
  async function run(now = new Date()): Promise<string | undefined> {
    const recipient = w.recipient()
    if (!recipient) w.told?.(undefined)
    if (!recipient || !existsSync(w.file())) return
    try {
      const out = await backupSecrets(w.file(), w.dir(), recipient, now)
      backedMtime = statSync(w.file()).mtimeMs
      for (const f of listBackups(w.dir()).slice(KEEP))
        try {
          unlinkSync(join(w.dir(), f.name))
        } catch {
          /* gone already */
        }
      w.told?.(undefined)
      return out
    } catch (e) {
      w.told?.(`The encrypted backup of your keys can't be written to ${w.dir()}: ${reasonOf(e as Error)}`)
      throw e
    }
  }
  /** Every few seconds: the keys file changed and has been still for a turn (debounced) -> back it up. */
  async function tick(): Promise<void> {
    if (!w.recipient()) w.told?.(undefined)
    if (!w.recipient() || !existsSync(w.file())) return
    const m = statSync(w.file()).mtimeMs
    const settled = m === lastTick
    lastTick = m
    if (settled && m !== backedMtime) await run()
  }
  return { run, tick, list: () => listBackups(w.dir()) }
}

export const backups = makeBackups({
  file: () => SECRETS_FILE,
  dir: backupDir,
  recipient: () => recipientOf(userConfig()),
  told: backupProblem,
})

let started = false
/** Start the 6-hourly backup and the watch on the keys file (once). */
export function startBackups() {
  if (started) return
  started = true
  // (a failure is the alert's to say, not a log line's at every try)
  const quiet = (f: () => Promise<unknown>) => () => f().catch(() => {})
  every(
    'secrets backup',
    quiet(() => backups.run()),
    EVERY_MS,
  )
  every(
    'secrets watch',
    quiet(() => backups.tick()),
    15_000,
    0,
  )
}

export function secretsBackupRoutes(app: App, b = backups, dir = backupDir) {
  app.get('/secrets/backups', (c) => {
    const files = b.list()
    return c.json({ files, last: files[0]?.at, folder: dir() })
  })
  // the encrypted bytes only: the page opens them with a key that never comes here
  app.get('/secrets/backups/:name', (c) => {
    const p = backupPath(dir(), c.req.param('name'))
    if (!p) return c.json({ error: 'No such backup' }, 404)
    return new Response(new Uint8Array(readFileSync(p)), { headers: { 'content-type': 'application/octet-stream' } })
  })
  // a restored keys file, decrypted in the page: merged by shape, key by key
  app.post('/secrets/restore', async (c) => {
    let body: { secrets?: unknown }
    try {
      body = await c.req.json()
    } catch {
      return c.json({ error: 'Not a keys file' }, 400)
    }
    try {
      const { next, names } = mergeSecrets(readSecrets(), body.secrets)
      saveSecrets(next)
      rereadSecrets()
      applyShared(true)
      return c.json({ ok: true, names })
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400)
    }
  })
}
