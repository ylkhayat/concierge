// How Concierge does each thing it writes for you (explains a change, briefs a ticket, writes the standup…) is a
// skill you pick, not text in Concierge: it brings the facts and the output format its page reads back, the skill
// brings the method. Settings → Skills sets which skill each one uses; the defaults are the names in the skill source
// (config.skillSource, github.com/ylkhayat/agent-skills unless you pick another).
import { uses } from './deps.ts'
import { readFile } from 'node:fs/promises'
import { config, saveConfig } from './config.ts'
import { pluginSkill, skillFile, sourcesAnswered } from './setup.ts'
import { clear, pickedAndGone, strike, type Strikes } from './skillGuard.ts'
import { every } from './every.ts'

export { FEATURES, TRACKS, type Track } from './features.ts'
import { FEATURES } from './features.ts'
export type Feature = keyof typeof FEATURES

/** The skill a feature uses: yours from Settings, else its default. */
/** Whether a step of a plan reads the code, so it goes where the code is (features.ts). */
export const readsCode = (f: Feature) => 'code' in FEATURES[f]
export const skillFor = (f: Feature) => config.skills?.[f]?.trim() || FEATURES[f].skill

/** Where a skill's file is: yours (~/.claude/skills, commands), else a plugin's (`plugin:name` or a bare name). */
export async function skillPath(name: string) {
  const bare = name.replace(/^\//, '')
  return (
    (await skillFile(bare).catch(() => undefined)) ?? (await pluginSkill(bare.split(':').pop()!).catch(() => undefined))
  )
}

/** A skill's instructions, without its frontmatter. */
export async function skillBody(name: string) {
  uses('skill', name) // (whatever is being written from it rests on it: deps.ts)
  const file = await skillPath(name)
  if (!file) throw new Error(`The skill "${name}" isn't installed: install it, or pick another in Settings → Skills`)
  return (await readFile(file, 'utf8')).replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '').trim()
}

/** The method for a feature: its skill's instructions, then the output format Concierge reads back (`format`). */
export async function method(f: Feature, format = '') {
  return `${await skillBody(skillFor(f))}${format ? `\n\n${format}` : ''}`
}

// for what is built without waiting (a run's arguments, a discussion's turn): read in the background, at start and then
// every minute; undefined until read, or while its skill is missing
const SYNC: Feature[] = ['everyRun', 'intent', 'understanding']
const kept = new Map<Feature, string | undefined>()
/** A feature's method as last read; undefined while its skill is missing (or not read yet). */
export const keptBody = (f: Feature) => kept.get(f)
/** The ground rules for a run, as last read; '' while missing (the run goes ahead without them). */
export const keptMethod = (f: Feature) => (kept.get(f) ? `\n\n${kept.get(f)}` : '')
export const missing = (f: Feature) =>
  `${FEATURES[f].label} needs the skill "${skillFor(f)}", which isn't installed: install it, or pick another in Settings → Skills`
// a skill you picked for a feature that is not there any more, while every source answers, goes back to the default after
// several checks over time (skillGuard.ts): the pick is deleted, so Settings shows the default again
const doubts: Strikes = new Map()
async function forgetGonePicks() {
  const picks = config.skills
  if (!picks || !sourcesAnswered()) return
  const found = new Set<string>()
  for (const s of new Set(Object.values(picks))) if (s?.trim() && (await skillPath(s.trim()))) found.add(s.trim())
  const defaults = Object.fromEntries(Object.entries(FEATURES).map(([f, x]) => [f, x.skill]))
  const gone = pickedAndGone(picks, defaults, (s) => found.has(s))
  for (const f of Object.keys(picks)) if (!gone.includes(f)) clear(doubts, f)
  const confirmed = gone.filter((f) => strike(doubts, `${f}:${picks[f as Feature]}`))
  if (!confirmed.length) return
  const rest = Object.fromEntries(Object.entries(picks).filter(([f]) => !confirmed.includes(f)))
  saveConfig({ skills: rest })
  for (const f of confirmed) clear(doubts, `${f}:${picks[f as Feature]}`)
  const says = confirmed
    .map(
      (f) =>
        `${FEATURES[f as Feature]?.label ?? f}: “${picks[f as Feature]}” is gone, now ${FEATURES[f as Feature]?.skill}`,
    )
    .join('; ')
  console.warn(`skills: picks no longer there, back to the defaults (${says})`)
  const { skillNote } = await import('./skillNews.ts')
  skillNote('A skill you picked is gone', `Its feature is back on the default skill. ${says}.`)
}
async function keep() {
  await forgetGonePicks().catch((e: Error) => console.warn('skills:', e.message))
  for (const f of SYNC) kept.set(f, await skillBody(skillFor(f)).catch(() => undefined))
}
void keep()
every('method', () => keep(), 60_000)
/** Read again now (after Settings changed a skill). */
export const rereadMethods = () => keep()
