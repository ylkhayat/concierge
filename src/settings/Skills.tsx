import { ArrowUpRight, CircleAlert, CircleCheck, Plus, Sparkles, Wand, X } from 'lucide-react'
import { useMachineName } from '../machineNames.ts'
import { Tabs } from '../components/Tabs.tsx'
import { AddRow } from './AddRow.tsx'
import { Playbook } from './Playbook.tsx'
import { useEffect, useState } from 'react'
import type { SetupView } from '../../server/index.ts'
import { api } from '../lib.ts'
import { refresh, useApi } from '../query.ts'
import { ago } from '../time.ts'
import { Skeleton } from '../components/Connections.tsx'
import type { Mode, OrgSkill } from '../../server/orgSkills.ts'
import { Group } from '../ui/settings.tsx'
import { Tip } from '../design/Tip.tsx'
import { Select, type SelectOption } from '../design/Menu.tsx'
import { Empty } from '../design/Empty.tsx'
import { ActBtn, Btn, Button } from '../design/Button.tsx'
import { useAct } from '../act.ts'
import { useBasic } from '../level.ts'
import { type Toast, type SaveConfig } from './shared.ts'
import { AutoBudget } from '../components/skillHealth/AutoBudget.tsx'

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
  only,
}: {
  saveConfig: SaveConfig
  /** only these tracks (How it works lists a role's) */
  only?: readonly string[]
}) {
  const q = useApi<{ features: Feat[] }>('/method')
  const [all, setAll] = useState<FoundSkill[]>()
  useEffect(() => {
    void skillsFor('review').then(setAll)
  }, [])
  const set = (key: string, name: string, label: string) =>
    saveConfig({ skills: { [key]: name } }, `${label}: ${name || 'default'}`).then(() => refresh('/method'))
  if (!q.data) return <Skeleton rows={4} error={q.error} retry={() => void q.refetch()} />
  const features = q.data.features
  const tracks = [...new Set(features.map((f) => f.track ?? ''))].filter((t) => !only || only.includes(t))
  // the skills a feature can run: the one it runs now and its default first (found or not), then the setup's
  const optionsFor = (f: Feat): SelectOption<string>[] => {
    const known = new Map((all ?? []).map((x) => [x.name, x]))
    const names = [...new Set([f.skill, f.default, ...known.keys()])]
    return names.map((name) => ({
      value: name,
      label: name,
      hint: known.get(name)?.description,
      icon: name === f.skill ? (f.found ? CircleCheck : CircleAlert) : undefined,
      aside: name === f.skill && !f.found ? 'not installed' : name === f.default ? 'default' : known.get(name)?.source,
    }))
  }
  const row = (f: Feat) => (
    <div key={f.key} data-row className="border-t border-line first:border-t-0">
      <div className="flex min-h-row-md items-center gap-3 py-1">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-baseline gap-2">
            <Tip text={f.why ?? f.hint}>
              <span className="shrink-0 text-body font-medium text-fg-1">{f.label}</span>
            </Tip>
            <span className="truncate text-meta text-fg-3">{f.hint}</span>
          </div>
        </div>
        {/* the skill it runs: a list over the page, under its button (the rows of the card keep their place) */}
        <Select
          size="sm"
          search
          align="end"
          label={`${f.label} runs`}
          value={f.skill}
          onChange={(name) => name !== f.skill && void set(f.key, name === f.default ? '' : name, f.label)}
          options={optionsFor(f)}
          className={`w-60 shrink-0 ${f.found ? '' : 'text-fail-text'}`}
        />
      </div>
    </div>
  )
  return (
    <>
      {tracks.map((t) => {
        const fs = features.filter((f) => (f.track ?? '') === t)
        return (
          <Group key={t || 'all'} title={fs[0]?.trackLabel ?? 'What each feature runs'}>
            {fs.map(row)}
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
  fetched,
  onSave,
}: {
  list: string[]
  skills: SetupView['skills']
  fetched: SetupView['skillsFetched']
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
      {list.length === 0 && <Empty quiet title="No sources yet" className="border-b border-line" />}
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
                  : fetched[url] === undefined
                    ? 'Fetching…'
                    : fetched[url]
                      ? `Could not be fetched: ${fetched[url]}`
                      : 'No skills found there'}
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
      <div className="px-3.5">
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
      <>
        <Group
          title="Skill sources"
          hint="Git repositories of skills; on the same name yours wins. One you can't push to is used a week behind."
        >
          <div className="p-3">
            <SkillSources
              list={setup.skillSources}
              skills={setup.skills}
              fetched={setup.skillsFetched}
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
            className={`flex flex-wrap gap-1.5 px-3.5 ${!setup.skills.length && !setup.skillSources.length ? '' : 'py-3'}`}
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
        <Playbook repo={setup.playbook} saveConfig={saveConfig} />
        {!basic && <AutoBudget saveConfig={saveConfig} />}
        {!basic && (
          <Button
            variant="ghost"
            size="sm"
            icon={ArrowUpRight}
            onClick={() => dispatchEvent(new CustomEvent('concierge:go', { detail: 'skills' }))}
          >
            Health and changes live in Skills
          </Button>
        )}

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
        <OrgSkills toast={toast} />
      </>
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
  const [more, setMore] = useState(false),
    [failed, setFailed] = useState<Error>()
  const read = () => {
    setFailed(undefined)
    void api('/org-skills?fresh=1').then(setSkills, setFailed)
  }
  useEffect(read, [])
  // quiet (the current design): nothing until there are some, as before the tabs
  if (quiet && !skills?.length) return null
  if (!skills) return <Skeleton rows={3} error={failed} retry={read} />
  const setMode = (s: OrgSkill, mode: Mode) => {
    const put = (to: Mode) => setSkills((l) => l?.map((x) => (x.name === s.name ? { ...x, mode: to } : x)))
    put(mode)
    api(`/org-skills/${encodeURIComponent(s.name)}/mode`, { mode }).then(
      () => toast(`${s.name}: ${MODES.find(([m]) => m === mode)![1].toLowerCase()}`),
      (e: Error) => {
        put(s.mode) // the write failed: as it was
        toast(e.message, 'error')
      },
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
              {how === 'mirror' && ' (through Concierge)'}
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

export const skillCache = new Map<string, Promise<FoundSkill[] | undefined>>()

/** Read the skills again on the next ask: a skill source was added or taken off. */
export const forgetSkills = () => skillCache.clear()

export const skillsFor = (work: string) => {
  if (!skillCache.has(work))
    skillCache.set(
      work,
      // a read that failed is not "none": nothing is known yet, and the next ask reads again
      api(`/skills?work=${work}`).catch(() => void skillCache.delete(work)),
    )
  return skillCache.get(work)!
}
