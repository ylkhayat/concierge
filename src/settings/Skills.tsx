import {
  Building2,
  GitBranch,
  Search,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  Plus,
  Sparkles,
  Wand,
  X,
} from 'lucide-react'
import { useMachineName } from '../machineNames.ts'
import { Tabs } from '../components/Tabs.tsx'
import { useEffect, useState } from 'react'
import type { SetupView } from '../../server/index.ts'
import { api, designNow } from '../lib.ts'
import { refresh, useApi } from '../query.ts'
import { ago } from '../time.ts'
import { Skeleton } from '../components/Connections.tsx'
import type { Mode, OrgSkill } from '../../server/orgSkills.ts'
import { Group, input } from '../ui/settings.tsx'
import { ActBtn, Btn, Button, Why } from '../design/Button.tsx'
import { useAct } from '../act.ts'
import { type Toast, type SaveConfig } from './shared.ts'
import { SETTINGS_SUB } from '../settingsIndex.ts'

const FLAT_HINT =
  'How Concierge explains, briefs, plans and writes is a skill of yours. It brings the facts and the format its pages read; the skill brings the method.'

type Feat = {
  key: string
  label: string
  hint: string
  default: string
  skill: string
  found: boolean
  // its track and why it exists (server/method.ts); an older server sends neither: listed under one heading
  track?: string
  trackLabel?: string
  trackHint?: string
  why?: string
}

/** What each thing Concierge writes for you runs, by track: why each feature exists, and the skill it runs (method.ts),
 *  changed in place from the skill's name. */
export function FeatureSkills({ saveConfig, flat }: { saveConfig: SaveConfig; flat?: boolean }) {
  const q = useApi<{ features: Feat[] }>('/method')
  const [open, setOpen] = useState<string>()
  const [all, setAll] = useState<FoundSkill[]>()
  const [filter, setFilter] = useState('')
  useEffect(() => {
    if (open && !all) void skillsFor('review').then(setAll)
  }, [open, all])
  const set = (key: string, name: string, label: string) =>
    saveConfig({ skills: { [key]: name } }, `${label}: ${name || 'default'}`).then(() => {
      setOpen(undefined)
      refresh('/method')
    })
  const shown = (all ?? [])
    .filter(
      (x) =>
        !filter ||
        x.name.toLowerCase().includes(filter.toLowerCase()) ||
        x.description?.toLowerCase().includes(filter.toLowerCase()),
    )
    .slice(0, 40)
  // the current design (flat): one list, its skill a pill beside Change, as before the tracks
  if (!q.data && !flat) return <Skeleton rows={4} />
  const features = q.data?.features ?? []
  const tracks = flat ? [''] : [...new Set(features.map((f) => f.track ?? ''))]
  const row = (f: Feat) => (
    <div key={f.key} data-row className="border-t border-line first:border-t-0">
      <div
        className={
          flat ? 'flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3.5 py-2.5' : 'flex items-center gap-3 px-3.5 py-2.5'
        }
      >
        {flat ? (
          <>
            <div className="min-w-0 flex-1 basis-48">
              <div className="text-body font-medium text-fg-1">{f.label}</div>
              <div className="text-meta text-fg-3">{f.hint}</div>
            </div>
            <span
              title={f.found ? 'Installed' : 'Not installed: this feature fails until it is, or you pick another'}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-meta ${f.found ? 'bg-fill text-fg-1' : 'bg-fail/10 text-fail-text ring-1 ring-fail/30'}`}
            >
              {f.found ? <CircleCheck className="size-3 text-ok-text" /> : <CircleAlert className="size-3" />}
              {f.skill}
            </span>
            {f.skill !== f.default && (
              <Button
                variant="outline"
                onClick={() => void set(f.key, '', f.label)}
                className="shrink-0"
                tip={`Back to ${f.default}`}
              >
                Default
              </Button>
            )}
            <Button
              variant="outline"
              onClick={() => {
                setOpen(open === f.key ? undefined : f.key)
                setFilter('')
              }}
              className="shrink-0"
            >
              {open === f.key ? 'Close' : 'Change'}
            </Button>
          </>
        ) : (
          <>
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-baseline gap-2">
                <span className="shrink-0 text-body font-medium text-fg-1">{f.label}</span>
                <span className="truncate text-meta text-fg-3">{f.hint}</span>
              </div>
              {f.why && <p className="text-small text-fg-2">{f.why}</p>}
            </div>
            <Button
              variant="outline"
              size="sm"
              aria-expanded={open === f.key}
              aria-label={`${f.label}: runs ${f.skill}${f.found ? '' : ', not installed'}. Change it`}
              onClick={() => {
                setOpen(open === f.key ? undefined : f.key)
                setFilter('')
              }}
              className={`shrink-0 font-mono ${f.found ? '' : 'text-fail-text'}`}
            >
              {f.found ? <CircleCheck className="size-3 text-ok-text" /> : <CircleAlert className="size-3" />}
              {f.skill}
              <ChevronDown className={`size-3 text-fg-4 transition-transform ${open === f.key ? 'rotate-180' : ''}`} />
            </Button>
          </>
        )}
      </div>
      {open === f.key && (
        <div className="border-t border-line bg-fill/30 px-3.5 py-2.5">
          <div className="mb-1.5 flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-ctl bg-fill px-2 py-1">
              <Search className="size-3.5 text-fg-4" />
              <input
                autoFocus
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter"
                aria-label="Filter skills"
                className="w-40 bg-transparent text-small outline-none placeholder:text-fg-4"
              />
            </span>
            {!flat && !f.found && (
              <span className="text-meta text-fail-text">Not installed: it fails until it is, or you pick another</span>
            )}
            <span className="flex-1" />
            {!flat && f.skill !== f.default && (
              <Button variant="ghost" size="sm" onClick={() => void set(f.key, '', f.label)}>
                Back to {f.default}
              </Button>
            )}
          </div>
          <ul className="max-h-64 space-y-0.5 overflow-y-auto">
            {!all && <li className="px-2 py-1.5 text-small text-fg-3">Reading the skills on this setup…</li>}
            {shown.map((x) => (
              <li key={x.invoke}>
                <Button
                  variant="bare"
                  onClick={() => void set(f.key, x.name, f.label)}
                  className={`flex w-full items-start gap-3 rounded-ctl px-2.5 py-1.5 text-left transition-colors ${x.name === f.skill ? 'sel' : 'hover:bg-hover'}`}
                >
                  <span className="shrink-0 font-mono text-small text-fg-1">{x.name}</span>
                  <span className="min-w-0 flex-1 truncate text-meta text-fg-3">{x.description}</span>
                  <span className="shrink-0 text-micro text-fg-4">{x.source}</span>
                </Button>
              </li>
            ))}
            {all && !shown.length && (
              <li className="px-2 py-1.5 text-small text-fg-3">
                {filter ? 'No skill matches.' : 'No skills found on this setup.'}
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  )
  return (
    <>
      {tracks.map((t) => {
        const fs = flat ? features : features.filter((f) => (f.track ?? '') === t)
        return (
          <Group
            key={t || 'all'}
            title={flat || !fs[0]?.trackLabel ? 'What each feature runs' : fs[0].trackLabel}
            hint={flat || !fs[0]?.trackLabel ? FLAT_HINT : fs[0].trackHint}
          >
            {q.data ? (
              fs.map(row)
            ) : (
              <div className="px-4 py-3">
                <Skeleton rows={3} />
              </div>
            )}
          </Group>
        )
      })}
    </>
  )
}

// --- Skills ----------------------------------------------------------------------------------------

/**
 * The git repositories of skills you added: paste one link or several (any space or line between them), take any off.
 * Each is fetched into Concierge's own folder for its agents; your ~/.claude is never touched. `skills`: what they give.
 */
export function SkillSources({
  list,
  skills,
  onSave,
}: {
  list: string[]
  skills: SetupView['skills']
  onSave: (list: string[]) => Promise<unknown>
}) {
  const [text, setText] = useState('')
  const links = text
    .split(/[\s,]+/)
    .map((x) => x.trim().replace(/\/$/, ''))
    .filter(Boolean)
  const bad = links.filter((l) => !/^(https:\/\/|git@)[\w.@:/~-]+$/.test(l))
  const put = useAct((next: string[]) => onSave(next), { onDone: () => setText('') })
  const busy = put.pending
  const save = (next: string[]) => void put.run(next)
  const name = (url: string) =>
    url
      .replace(/^https:\/\/(www\.)?github\.com\//, '')
      .replace(/^git@github\.com:/, '')
      .replace(/\.git$/, '')
  const slug = (url: string) =>
    url
      .replace(/\.git$/, '')
      .split(/[/:]/)
      .filter(Boolean)
      .slice(-2)
      .join('-')
      .replace(/[^\w.-]/g, '_')
  return (
    <div className="card overflow-hidden">
      {list.map((url) => {
        const from = skills.filter((x) => x.source === slug(url))
        return (
          <div key={url} className="flex items-center gap-3 border-b border-line px-3.5 py-2.5">
            <Sparkles className="size-4 shrink-0 text-accent" />
            <div className="min-w-0 flex-1">
              <div className="truncate font-mono text-small font-medium text-fg-1" title={url}>
                {name(url)}
              </div>
              <div className="truncate text-meta text-fg-3" title={from.map((x) => x.name).join(', ')}>
                {from.length
                  ? `${from.length} skill${from.length === 1 ? '' : 's'}: ${from.map((x) => x.name).join(', ')}`
                  : busy
                    ? 'Fetching…'
                    : 'No skills found there yet'}
              </div>
            </div>
            <Btn
              variant="outline"
              icon={X}
              label={`Take ${name(url)} off`}
              tip="Take it off: its skills leave the agents"
              onClick={() => save(list.filter((x) => x !== url))}
              busy={busy}
              why="none"
              className="shrink-0 px-2"
            />
          </div>
        )
      })}
      <div className="space-y-1.5 px-3.5 py-3">
        <div className="flex gap-2">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            spellCheck={false}
            aria-label="Skill repository links"
            placeholder={
              list.length ? 'Another git repository of skills: its link' : 'A repository of skills: its git link'
            }
            onKeyDown={(e) =>
              e.key === 'Enter' &&
              links.length &&
              !bad.length &&
              save([...list, ...links.filter((l) => !list.includes(l))])
            }
            className={`${input} min-w-0 flex-1 font-mono`}
          />
          <Btn
            variant="primary"
            icon={Plus}
            act={put}
            why="none"
            onClick={() => save([...list, ...links.filter((l) => !list.includes(l))])}
            disabled={!links.length || !!bad.length}
            className="shrink-0"
          >
            Add
          </Btn>
        </div>
        <Why>{put.error}</Why>
        {bad.length > 0 && <p className="text-meta text-fail-text">{`Not a git repository link: ${bad.join(', ')}`}</p>}
      </div>
    </div>
  )
}

type SkillsTab = 'features' | 'sources' | 'org'
const tabNow = (): SkillsTab => {
  const t = new URLSearchParams(location.search).get('sub')
  return t === 'sources' || t === 'org' ? t : 'features'
}

export function Skills({
  setup,
  toast,
  saveConfig,
  reload,
}: {
  setup?: SetupView
  toast: Toast
  saveConfig: SaveConfig
  reload: () => void
}) {
  // one context at a time (a tab each), kept in the address so a reload or a search result lands on it
  const [tab, setTab] = useState<SkillsTab>(tabNow)
  useEffect(() => {
    const on = () => setTab(tabNow())
    addEventListener(SETTINGS_SUB, on)
    return () => removeEventListener(SETTINGS_SUB, on)
  }, [])
  const pick = (t: SkillsTab) => {
    const u = new URL(location.href)
    u.searchParams.set('sub', t)
    history.replaceState(history.state, '', u)
    setTab(t)
  }
  const nx = designNow() === 'next'
  if (!setup) return <Skeleton rows={4} />
  const install = () =>
    api('/setup/skills', {}).then(() => {
      toast('Concierge’s skills are up to date for its agents')
      reload()
      refresh('/method')
    })
  const missing = (setup.skills ?? []).filter((s) => !s.installed)
  const lacking = setup.needed.filter((s) => s.from === 'settings' || setup.needed.some((t) => t.name === s.from))
  const short = missing.length + lacking.filter((s) => !s.found).length

  return (
    <>
      {nx && (
        <Tabs
          label="Skills"
          value={tab}
          onChange={pick}
          options={[
            { id: 'features', label: 'Features', icon: Wand },
            { id: 'sources', label: 'Sources', icon: GitBranch, ...(short ? { dot: 'warn' as const } : {}) },
            { id: 'org', label: 'Organization', icon: Building2 },
          ]}
        />
      )}
      {!nx && <OrgSkills toast={toast} quiet />}
      {nx && tab === 'features' && (
        <>
          <h3 className="text-body font-semibold text-fg-1">What each feature runs</h3>
          <p className="-mt-4 text-small text-fg-3">
            Each feature runs a skill of yours: Concierge brings the facts and the format its pages read, the skill
            brings the method. Pick another from its skill's name.
          </p>
          <FeatureSkills saveConfig={saveConfig} />
        </>
      )}
      {nx && tab === 'org' && <OrgSkills toast={toast} />}
      {(!nx || tab === 'sources') && (
        <>
          <Group
            title="Skill sources"
            hint="Git repositories of skills, kept in Concierge's own folder: on the same name yours wins. Nothing is written into ~/.claude."
          >
            <div className="p-3">
              <SkillSources
                list={setup.skillSources}
                skills={setup.skills}
                onSave={(list) =>
                  Promise.resolve(saveConfig({ skillSources: list }, 'Skill sources saved')).then(() => {
                    forgetSkills()
                    refresh('/method')
                  })
                }
              />
              {setup.skillSources.length > 0 && (
                <span className="mt-2 flex items-center gap-2">
                  <ActBtn variant="outline" icon={Sparkles} run={install} className="shrink-0">
                    {missing.length ? `Get ${missing.length} missing` : 'Fetch them again now'}
                  </ActBtn>
                </span>
              )}
            </div>
            <div
              className={`flex flex-wrap gap-1.5 px-3.5 ${nx && !setup.skills.length && !setup.skillSources.length ? '' : 'pb-3'}`}
            >
              {setup.skills.map((s) => (
                <span
                  key={s.name}
                  title={
                    s.yours
                      ? 'Yours (~/.claude/skills): the agents use it'
                      : s.installed
                        ? "Concierge's copy, in its own folder"
                        : 'Not available to the agents here'
                  }
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-meta ${s.installed ? 'bg-fill text-fg-2' : 'bg-wait/10 text-wait-text ring-1 ring-wait/30'}`}
                >
                  {s.installed ? <CircleCheck className="size-3 text-ok-text" /> : <CircleAlert className="size-3" />}
                  {s.name}
                </span>
              ))}
              {!setup.skills.length && setup.skillSources.length > 0 && (
                <span className="text-small text-fg-3">
                  Can't read {setup.skillSources.length === 1 ? 'this source' : 'these sources'} right now.
                </span>
              )}
            </div>
          </Group>
          {!nx && <FeatureSkills saveConfig={saveConfig} flat />}
          {setup.needed.some((s) => s.from === 'settings') && (
            <Group
              title="Skills this setup runs"
              hint="Every skill your settings name, and the ones they use. Each must exist on every machine."
            >
              {setup.needed
                .filter((s) => s.from === 'settings')
                .map((top) => {
                  const uses = setup.needed.filter((s) => s.from === top.name)
                  const pill = (s: typeof top, main?: boolean) => (
                    <span
                      key={s.name}
                      title={s.found ? 'On this machine' : 'Missing on this machine'}
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-meta ${main ? 'font-semibold text-fg-1' : 'text-fg-2'} ${s.found ? 'bg-fill' : 'bg-fail/10 text-fail-text ring-1 ring-fail/30'}`}
                    >
                      {s.found ? <CircleCheck className="size-3 text-ok-text" /> : <CircleAlert className="size-3" />}/
                      {s.name}
                    </span>
                  )
                  return (
                    <div key={top.name} className="flex flex-wrap items-center gap-1.5 px-3.5 py-2.5">
                      {pill(top, true)}
                      {uses.length > 0 && <span className="px-1 text-meta text-fg-4">uses</span>}
                      {uses.map((u) => pill(u))}
                    </div>
                  )
                })}
            </Group>
          )}
        </>
      )}
    </>
  )
}

// --- who does the work: accounts (Claude, OpenAI through Codex, Llama on Ollama), each signed in on its own ------------

export const MODES: [Mode, string, string][] = [
  ['auto', 'By fit', 'Offered to every run; the agent loads it when the task fits its description'],
  ['always', 'Always', 'Loaded at the start of every run'],
  ['off', 'Off', 'Never offered to the agents'],
]

/** Your organization's skills from claude.ai: on which machines, how the agents use them, and how often they did. */
export function OrgSkills({ toast, quiet }: { toast: Toast; quiet?: boolean }) {
  const called = useMachineName()
  const [skills, setSkills] = useState<OrgSkill[]>()
  const [more, setMore] = useState(false)
  useEffect(() => {
    api('/org-skills?fresh=1').then(setSkills, () => setSkills([]))
  }, [])
  // quiet (the current design): nothing until there are some, as before the tabs
  if (quiet && !skills?.length) return null
  if (!skills) return <Skeleton rows={3} />
  const setMode = (s: OrgSkill, mode: Mode) => {
    setSkills(skills.map((x) => (x.name === s.name ? { ...x, mode } : x)))
    api(`/org-skills/${encodeURIComponent(s.name)}/mode`, { mode }).then(
      () => toast(`${s.name}: ${MODES.find(([m]) => m === mode)![1].toLowerCase()}`),
      (e: Error) => toast(e.message, 'error'),
    )
  }
  const ours = skills.filter((s) => s.company),
    theirs = skills.filter((s) => !s.company)
  const on = skills.filter((s) => s.mode !== 'off').length
  const runs = skills.reduce((n, s) => n + (s.used?.count ?? 0), 0)
  const card = (s: OrgSkill) => (
    <div key={s.name} className="flex flex-wrap items-start gap-x-3 gap-y-2 px-3.5 py-3">
      <span
        className={`flex size-7 shrink-0 items-center justify-center rounded-ctl ${s.mode === 'off' ? 'bg-fill text-fg-3' : 'bg-accent/10 text-accent-text'}`}
      >
        <Wand className="size-3.5" aria-hidden />
      </span>
      <div className="min-w-0 flex-1 basis-64">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-small font-semibold">{s.name}</span>
          {s.used && (
            <span
              title={`Last: ${s.used.lastFor}, ${ago(s.used.lastAt)}`}
              className="rounded-full bg-ok/10 px-1.5 text-micro font-semibold text-ok-text"
            >
              used {s.used.count}×
            </span>
          )}
        </div>
        <p className="mt-0.5 line-clamp-2 text-meta leading-snug text-fg-3" title={s.description}>
          {s.description}
        </p>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-meta text-fg-3">
          <span>updated {ago(s.updatedAt)}</span>
          {Object.entries(s.machines).map(([m, how]) => (
            <span
              key={m}
              title={
                how === 'current'
                  ? `${m} has the newest from claude.ai`
                  : `${m} runs the newest through Concierge's sync`
              }
              className="inline-flex items-center gap-1"
            >
              <span className={`size-1.5 rounded-full ${how === 'current' ? 'bg-ok' : 'bg-run'}`} />
              {called(m)}
              {how === 'mirror' && ' (via deck)'}
            </span>
          ))}
          {s.used && <span className="truncate">last in {s.used.lastFor}</span>}
        </p>
      </div>
      <Tabs
        size="sm"
        label={`${s.name}: when agents use it`}
        value={s.mode}
        onChange={(m) => setMode(s, m)}
        options={MODES.map(([m, label, hint]) => ({ id: m, label, title: hint }))}
      />
    </div>
  )
  return (
    <Group
      title="Organization skills"
      hint={`From your organization on claude.ai, kept in sync on every machine that runs Concierge.${skills.length ? ` ${on} of ${skills.length} reach the agents${runs ? `; runs loaded them ${runs} time${runs === 1 ? '' : 's'}` : ''}.` : ''}`}
    >
      {!skills.length && (
        <p className="px-3.5 py-3 text-small text-fg-3">Your organization on claude.ai has no skills here yet.</p>
      )}
      {ours.map(card)}
      {theirs.length > 0 &&
        (more ? (
          theirs.map(card)
        ) : (
          <Button
            variant="bare"
            onClick={() => setMore(true)}
            className="w-full px-4 py-2.5 text-left text-small font-medium text-accent-text hover:underline"
          >
            +{theirs.length} from Anthropic ({theirs.filter((s) => s.mode !== 'off').length} on)
          </Button>
        ))}
    </Group>
  )
}

// --- Exec ------------------------------------------------------------------------------------------

export type FoundSkill = {
  name: string
  invoke: string
  description?: string
  argumentHint?: string
  source: string
  kind: 'skill' | 'command'
  command: string
  args: { word: string; token?: string }[]
}

export const skillCache = new Map<string, Promise<FoundSkill[]>>()

/** Read the skills again on the next ask: a skill source was added or taken off. */
export const forgetSkills = () => skillCache.clear()

export const skillsFor = (work: string) => {
  if (!skillCache.has(work))
    skillCache.set(
      work,
      api(`/skills?work=${work}`).catch(() => []),
    )
  return skillCache.get(work)!
}
