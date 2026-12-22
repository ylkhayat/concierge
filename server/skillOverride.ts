// The layer Concierge puts over the skills it gives its agents (its folder of links, agentHome.ts CONCIERGE_SKILLS),
// redone after every fetch (setup.ts sourceClone): a skill you removed stays removed, a skill held at install is left
// out until you allow it, and a skill you patched locally (an override: hunks of an approved proposal, for a skill we
// can't push to) is a folder of its own whose changed files are written out and the rest link to the original.
import { lstat, mkdir, readdir, readFile, readlink, rm, symlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { commandFiles } from './commandFiles.ts'
import { CONCIERGE_SKILLS, refreshSkills } from './agentHome.ts'
import { config, saveConfig } from './config.ts'
import { applyHunks, hashOf } from './skillHealth.ts'
import { healthStore, saveHealth, type Override } from './skillHealthStore.ts'

export const removedSkills = () => new Set(config.removedSkills ?? [])

/** The removed, held and patched skills, laid over the folder of links. */
export async function applySkillLayers(dir = CONCIERGE_SKILLS) {
  const s = healthStore()
  for (const n of removedSkills()) await rm(join(dir, n), { recursive: true, force: true }) // a link: never what it points to
  let changed = false
  for (const h of Object.values(s.held)) {
    const at = join(dir, h.name)
    const link = await readlink(at).catch(() => undefined)
    if (link && h.link !== link) {
      h.link = link
      changed = true
    }
    await rm(at, { recursive: true, force: true })
  }
  for (const o of Object.values(s.overrides)) {
    if (removedSkills().has(o.name) || s.held[o.name]) continue
    const stale = await materialize(dir, o).catch(() => true)
    if (o.stale !== stale) {
      o.stale = stale
      changed = true
    }
  }
  if (changed) saveHealth()
}

/** The patched files of an override, as they read with its hunks applied to the skill as it is now. */
export async function patched(o: Override): Promise<{ files: Map<string, string>; stale: boolean }> {
  const files = new Map<string, string>()
  let stale = false
  for (const path of new Set(o.hunks.map((h) => h.file))) {
    const now = await readFile(join(o.dir, path), 'utf8').catch(() => '')
    const r = applyHunks(
      now,
      o.hunks.filter((h) => h.file === path),
    )
    if (r.failed.length || hashOf(now) !== o.base[path]) stale = true
    files.set(path, r.text)
  }
  return { files, stale }
}

/** Write an override's folder: its changed files written out, every other entry a link into the original. */
async function materialize(dir: string, o: Override): Promise<boolean> {
  const { files, stale } = await patched(o)
  const at = join(dir, o.name)
  await rm(at, { recursive: true, force: true })
  await mkdir(at, { recursive: true })
  // a command (one file in its commands folder): linked as <name>/SKILL.md (setup.ts), so its patch is that file,
  // with the files it names beside it (references/x.md) written out as patched
  if (o.file) {
    const main = files.get(o.file) ?? (await readFile(join(o.dir, o.file), 'utf8'))
    await writeFile(join(at, 'SKILL.md'), main)
    const beside = new Map((await commandFiles(o.dir, o.file)).slice(1).map((f) => [f.path, f.text]))
    for (const [path, text] of new Map([...beside, ...files]))
      if (path !== o.file) {
        await mkdir(dirname(join(at, path)), { recursive: true })
        await writeFile(join(at, path), text)
      }
    return stale
  }
  const top = new Set([...files.keys()].map((p) => p.split('/')[0]))
  for (const e of await readdir(o.dir).catch(() => [] as string[])) {
    if (e.startsWith('.') && e !== '.claude') continue
    if (!top.has(e)) await symlink(join(o.dir, e), join(at, e)).catch(() => {})
  }
  // a changed file deeper down (references/x.md): its folder is made, the folder's other entries linked
  for (const [path, text] of files) {
    const parts = path.split('/')
    for (let i = 1; i < parts.length; i++) {
      const sub = parts.slice(0, i).join('/')
      if ((await lstat(join(at, sub)).catch(() => undefined))?.isDirectory()) continue
      await mkdir(join(at, sub), { recursive: true })
      const keep = new Set([...files.keys()].filter((p) => p.startsWith(`${sub}/`)).map((p) => p.split('/')[i]))
      for (const e of await readdir(join(o.dir, sub)).catch(() => [] as string[]))
        if (!keep.has(e)) await symlink(join(o.dir, sub, e), join(at, sub, e)).catch(() => {})
    }
    await writeFile(join(at, path), text)
  }
  return stale
}

/** Drop an override: the skill links to its original again. */
export async function removeOverride(name: string, dir = CONCIERGE_SKILLS) {
  const s = healthStore()
  const o = s.overrides[name]
  if (!o) throw new Error(`${name} has no local patch`)
  delete s.overrides[name]
  const p = Object.values(s.proposals).find((x) => x.name === name && x.status === 'overridden')
  if (p) p.status = 'pending'
  saveHealth()
  await rm(join(dir, name), { recursive: true, force: true })
  if (o.place.startsWith('plugin:')) return refreshSkills() // a plugin's skill was only here because of the patch
  await symlink(o.dir, join(dir, name)).catch(() => {})
  await refreshSkills()
}

/**
 * Take a source's skill out of use for good: kept in the settings (removedSkills), so the next fetch doesn't bring it
 * back, its link gone, and a feature that picked it back on its default skill.
 */
export async function removeSourceSkill(name: string, dir = CONCIERGE_SKILLS): Promise<string> {
  saveConfig({ removedSkills: [...removedSkills(), name].filter((x, i, a) => a.indexOf(x) === i).sort() })
  await rm(join(dir, name), { recursive: true, force: true })
  const back = Object.entries(config.skills ?? {}).filter(([, v]) => v?.trim() === name)
  if (back.length)
    saveConfig({
      skills: Object.fromEntries(Object.entries(config.skills ?? {}).filter(([, v]) => v?.trim() !== name)),
    })
  await refreshSkills().catch(() => {})
  return `${name} is removed: no run here loads it, and fetching its source again won't bring it back.${back.length ? ` ${back.map(([f]) => f).join(', ')} ${back.length === 1 ? 'is' : 'are'} back on the default skill.` : ''} Restore it from Settings → Skills.`
}

/** Bring a removed skill back (it is linked again by the next fetch, which `refetch` starts). */
export async function restoreSkill(name: string, refetch: () => Promise<unknown>) {
  saveConfig({ removedSkills: [...removedSkills()].filter((x) => x !== name) })
  await refetch()
}

/** A held skill you looked at and allowed: linked again, and this version never held again. */
export async function allowHeld(name: string, dir = CONCIERGE_SKILLS) {
  const s = healthStore()
  const h = s.held[name]
  if (!h) return
  s.allowed[`${name}@${h.hash}`] = new Date().toISOString()
  delete s.held[name]
  saveHealth()
  if (h.link) await symlink(h.link, join(dir, name)).catch(() => {})
  await refreshSkills().catch(() => {})
}

/** A held skill you don't want: what picked it goes back to its default, and it is removed (restorable). */
export async function useDefaultInstead(name: string, dir = CONCIERGE_SKILLS) {
  const s = healthStore()
  const h = s.held[name]
  delete s.held[name]
  if (h) s.allowed[`${name}@${h.hash}`] = new Date().toISOString()
  saveHealth()
  return removeSourceSkill(name, dir)
}
