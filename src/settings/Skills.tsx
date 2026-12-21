import { ArrowUpRight, Search, ChevronDown, CircleAlert, CircleCheck, Plus, Sparkles, Wand, X } from 'lucide-react'
import { useMachineName } from '../machineNames.ts'
import { Tabs } from '../components/Tabs.tsx'
import { AddRow } from './AddRow.tsx'
import { useEffect, useState } from 'react'
import type { SetupView } from '../../server/index.ts'
import { api, designNow } from '../lib.ts'
import { refresh, useApi } from '../query.ts'
import { ago } from '../time.ts'
import { Skeleton } from '../components/Connections.tsx'
import type { Mode, OrgSkill } from '../../server/orgSkills.ts'
import { Group } from '../ui/settings.tsx'
import { Tip } from '../design/Tip.tsx'
import { Empty } from '../design/Empty.tsx'
import { ActBtn, Btn, Button } from '../design/Button.tsx'
import { useAct } from '../act.ts'
import { useBasic } from '../level.ts'
import { type Toast, type SaveConfig } from './shared.ts'
import { SkillHealth } from '../components/skillHealth/SkillHealth.tsx'
import { AutoBudget } from '../components/skillHealth/AutoBudget.tsx'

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
export function FeatureSkills({
  saveConfig,
  flat,
  only,
}: {
  saveConfig: SaveConfig
  flat?: boolean
  /** only these tracks (How it works lists a role's) */
  only?: readonly string[]
}) {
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
  const tracks = flat ? [''] : [...new Set(features.map((f) => f.track ?? ''))].filter((t) => !only || only.includes(t))
  const row = (f: Feat) => (
    <div key={f.key} data-row className="border-t border-line first:border-t-0">
      <div
        className={
          flat
            ? 'flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3.5 py-2.5'
            : 'flex min-h-row-md items-center gap-3 py-1'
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
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-meta ${f.found ? 'bg-fill text-fg-1' : 'bg-fail/10 text-fail-text'}`}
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
                <Tip text={f.why ?? f.hint}>
                  <span className="shrink-0 text-body font-medium text-fg-1">{f.label}</span>
                </Tip>
                <span className="truncate text-meta text-fg-3">{f.hint}</span>
              </div>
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
              className={`w-60 shrink-0 justify-between ${f.found ? '' : 'text-fail-text'}`}
            >
              {f.found ? <CircleCheck className="size-3 text-ok-text" /> : <CircleAlert className="size-3" />}
              <span className="min-w-0 flex-1 truncate text-left">{f.skill}</span>
              <ChevronDown className={`size-3 text-fg-4 transition-transform ${open === f.key ? 'rotate-180' : ''}`} />
            </Button>
          </>
        )}
      </div>
      {open === f.key && (
        <div className="border-t border-line py-2.5">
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
          <ul className="flush-col -mx-2 max-h-64 space-y-0.5 overflow-y-auto px-2">
            {!all && <li className="py-1.5 text-small text-fg-3">Reading the skills on this setup…</li>}
            {shown.map((x) => (
              <li key={x.invoke}>
                <Button
                  variant="bare"
                  onClick={() => void set(f.key, x.name, f.label)}
                  className={`row-inset flex items-start gap-3 py-1.5 text-left transition-colors ${x.name === f.skill ? 'sel' : 'hover:bg-hover'}`}
                >
                  <span className={`shrink-0 text-small text-fg-1 ${flat ? 'font-mono' : ''}`}>{x.name}</span>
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
            hint={flat || !fs[0]?.trackLabel ? FLAT_HINT : undefined}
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
    <div className="card set-flat overflow-hidden">
      {list.length === 0 &&
        (designNow() === 'next' ? (
          <Empty quiet title="No sources yet" className="border-b border-line" />
        ) : (
          <p className="border-b border-line px-3.5 py-2.5 text-small text-fg-3">No sources yet</p>
        ))}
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
      <AddRow
        icon={Plus}
        value={text}
        onChange={setText}
        label="Skill repository links"
        placeholder={
          list.length ? 'Another git repository of skills: its link' : 'A repository of skills: its git link'
        }
        onEnter={() => links.length && !bad.length && save([...list, ...links.filter((l) => !list.includes(l))])}
        error={put.error}
        button={
          <Btn
            variant="outline"
            size="md"
            act={put}
            why="none"
            onClick={() => save([...list, ...links.filter((l) => !list.includes(l))])}
            disabled={!links.length || !!bad.length}
          >
            Add
          </Btn>
        }
      />
      {bad.length > 0 && <p className="text-meta text-fail-text">{`Not a git repository link: ${bad.join(', ')}`}</p>}
    </div>
  )
}

// what each feature runs lives in How it works (HowItWorksNext.tsx), per role; Skills is where they come from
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
  const nx = designNow() === 'next'
  const basic = useBasic() // the Skills view is Advanced's
  if (!setup) return <Skeleton rows={4} />
  const install = () =>
    api('/setup/skills', {}).then(() => {
      toast('Concierge’s skills are up to date for its agents')
      reload()
      refresh('/method')
    })
  const missing = (setup.skills ?? []).filter((s) => !s.installed)

  return (
    <>
      {!nx && <OrgSkills toast={toast} quiet />}
      {(!nx || nx) && (
        <>
          <Group title="Skill sources" hint="Git repositories of skills; on the same name yours wins.">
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
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-meta ${s.installed ? 'bg-fill text-fg-2' : 'bg-wait/10 text-wait-text'}`}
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
          {!basic && <AutoBudget saveConfig={saveConfig} />}
          {!nx ? (
            <SkillHealth />
          ) : (
            !basic && (
              <Button
                variant="ghost"
                size="sm"
                icon={ArrowUpRight}
                onClick={() => dispatchEvent(new CustomEvent('concierge:go', { detail: 'skills' }))}
              >
                Health and changes live in Skills
              </Button>
            )
          )}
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
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-meta ${main ? 'font-semibold text-fg-1' : 'text-fg-2'} ${s.found ? 'bg-fill' : 'bg-fail/10 text-fail-text'}`}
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
          {nx && <OrgSkills toast={toast} />}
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
  const card = (s: OrgSkill) => (
    <div key={s.name} className="flex flex-wrap items-start gap-x-3 gap-y-2 px-3.5 py-3">
      <span
        data-set-tile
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
      hint={`From claude.ai, synced to every machine.${skills.length ? ` ${on} of ${skills.length} reach the agents.` : ''}`}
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
