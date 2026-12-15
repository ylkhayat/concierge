import { Check, Plus, RotateCcw, Sparkles, Trash2 } from 'lucide-react'
import { Tabs } from '../components/Tabs.tsx'
import { PickPill } from '../ui/Pick.tsx'
import { useState, type ReactNode } from 'react'
import type { SetupView } from '../../server/index.ts'
import {
  CERTIFICATIONS,
  DATA,
  REGIONS,
  REVIEWS,
  ROLES as TEAM_ROLES,
  type Compliance,
  type Member,
} from '../../server/readiness.ts'
import type { ComplianceSuggestion } from '../../server/complianceScan.ts'
import { useApi } from '../query.ts'
import { Skeleton } from '../components/Connections.tsx'
import { Group, input, Toggle } from '../ui/settings.tsx'
import { PlanningRules } from '../components/PlanningRules.tsx'
import { ActBtn, Button } from '../design/Button.tsx'
import { Spinner } from '../design/Spinner.tsx'
import { type Org, type Toast, type SaveConfig } from './shared.ts'

/**
 * What every plan is checked against (readiness.ts): where its users are, what it is certified for, what data it
 * handles, which reviews it requires, and the people who build it. Each click saves. Plans turn it into the obligations they
 * must cover (a DPIA, change review, a security review…) and compare their scope with the team's capacity.
 */
/**
 * Fill the profile for you: Linear (its teams and everyone on them, a role from their teams and a
 * pace from the points they finished in six weeks) and your code (what it shows of regions, certifications, data and
 * reviews, with the files it was read from). Shown as suggestions: take them all, or one by one.
 */
export function FillCompliance({ c, saveConfig }: { c: Compliance; saveConfig: SaveConfig }) {
  const [on, setOn] = useState(false),
    [fresh, setFresh] = useState(0)
  const q = useApi<ComplianceSuggestion>(on ? `/compliance/suggest${fresh ? '?fresh=1' : ''}` : undefined, {
    staleTime: 10 * 60_000,
  })
  const v = q.data
  const label = (k: 'regions' | 'certifications' | 'data' | 'reviews', id: string) =>
    ({ regions: REGIONS, certifications: CERTIFICATIONS, data: DATA, reviews: REVIEWS })[k].find(
      ([x]) => x === id,
    )?.[1] ?? id
  const newIds = (k: 'regions' | 'certifications' | 'data' | 'reviews') =>
    (v?.[k] ?? []).filter((e) => !(c[k] ?? []).includes(e.id))
  const team = c.team ?? []
  const known = (m: Member) => team.find((x) => (m.linearId && x.linearId === m.linearId) || x.name === m.name)
  const newPeople = (v?.team ?? []).filter((m) => !known(m))
  // people already here, with what Linear knows that they lack: their teams, their Linear id, a pace
  const updates = (v?.team ?? []).filter((m) => {
    const x = known(m)
    return (
      x &&
      (!x.linearId ||
        JSON.stringify([...(x.teams ?? [])].sort()) !== JSON.stringify([...(m.teams ?? [])].sort()) ||
        (!x.pace && m.pace))
    )
  })
  const merged = (): Compliance => ({
    ...c,
    ...Object.fromEntries(
      (['regions', 'certifications', 'data', 'reviews'] as const).map((k) => [
        k,
        [...new Set([...(c[k] ?? []), ...newIds(k).map((e) => e.id)])],
      ]),
    ),
    team: [
      ...team.map((x) => {
        const m = (v?.team ?? []).find((y) => (x.linearId && y.linearId === x.linearId) || y.name === x.name)
        return m ? { ...x, teams: m.teams, linearId: m.linearId, pace: x.pace ?? m.pace } : x
      }),
      ...newPeople.map(({ done6w: _, ...m }) => m),
    ],
  })
  const total =
    (['regions', 'certifications', 'data', 'reviews'] as const).reduce((a, k) => a + newIds(k).length, 0) +
    newPeople.length +
    updates.length
  if (!on)
    return (
      <Button
        variant="bare"
        onClick={() => setOn(true)}
        className="flex w-full items-center gap-3 rounded-card border border-dashed border-accent/40 bg-accent-soft/40 px-4 py-3 text-left transition-colors hover:bg-accent-soft"
      >
        <Sparkles className="size-5 shrink-0 text-accent-text" />
        <span className="min-w-0 flex-1">
          <span className="block text-small font-semibold text-fg-1">Fill it from Linear and your code</span>
          <span className="block text-meta text-fg-3">
            Your teams and everyone on them, each one’s pace, and what your repositories show of regions, certifications
            and data. You pick what to keep.
          </span>
        </span>
      </Button>
    )
  return (
    <section className="card space-y-3 p-4">
      <div className="flex items-center gap-2">
        <Sparkles className="size-4 text-accent-text" />
        <h3 className="text-small font-semibold text-fg-1">From Linear and your code</h3>
        {v && (
          <span className="text-meta text-fg-4">
            · read {v.scanned.length} repositor{v.scanned.length === 1 ? 'y' : 'ies'}
            {v.teams.length ? ` and ${v.teams.length} Linear team${v.teams.length === 1 ? '' : 's'}` : ''}
          </span>
        )}
        <span className="ml-auto inline-flex items-center gap-1.5">
          {v && (
            <Button
              variant="outline"
              onClick={() => setFresh((n) => n + 1)}
              disabled={q.isFetching}
              className="shrink-0"
              tip="Read them again"
            >
              <RotateCcw className={`size-3.5 ${q.isFetching ? 'animate-spin' : ''}`} />
            </Button>
          )}
          <Button variant="outline" onClick={() => setOn(false)} className="shrink-0">
            Close
          </Button>
        </span>
      </div>
      {!v ? (
        <p className="flex items-center gap-2 text-small text-fg-3">
          <Spinner size="md" />
          Reading Linear and your repositories… (a big codebase takes a little while)
        </p>
      ) : (
        <>
          {v.error && <p className="rounded-ctl bg-wait/10 px-3 py-2 text-small text-wait-text">{v.error}</p>}
          {(['regions', 'certifications', 'data', 'reviews'] as const).map(
            (k) =>
              newIds(k).length > 0 && (
                <div key={k} className="flex flex-wrap items-center gap-1.5">
                  <span className="label w-28 shrink-0 text-fg-4">{k}</span>
                  {newIds(k).map((e) => (
                    <Button
                      variant="bare"
                      key={e.id}
                      onClick={() =>
                        saveConfig({ compliance: { ...c, [k]: [...(c[k] ?? []), e.id] } }, `${label(k, e.id)}: on`)
                      }
                      tip={`Found in ${e.hits} file${e.hits === 1 ? '' : 's'}:\n${e.files.join('\n')}`}
                      className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-accent/50 px-2.5 py-1 text-small text-fg-1 transition-colors hover:bg-accent-soft"
                    >
                      <Plus className="size-3 text-accent-text" />
                      {label(k, e.id)}
                      <span className="text-micro text-fg-4">
                        {e.hits} file{e.hits === 1 ? '' : 's'}
                      </span>
                    </Button>
                  ))}
                </div>
              ),
          )}
          {(newPeople.length > 0 || updates.length > 0) && (
            <div className="space-y-1.5">
              <p className="label text-fg-4">
                People {newPeople.length > 0 && `· ${newPeople.length} new`}
                {updates.length > 0 && ` · ${updates.length} to update`}
              </p>
              <ul className="max-h-48 space-y-0.5 overflow-y-auto">
                {[...newPeople, ...updates].map((m) => (
                  <li
                    key={m.linearId ?? m.name}
                    className="flex flex-wrap items-center gap-2 rounded-ctl px-2 py-1 text-small hover:bg-hover"
                  >
                    <span className="min-w-0 flex-1 truncate text-fg-1">
                      {m.name}
                      {known(m) && <span className="ml-1.5 text-micro text-fg-4">already here</span>}
                    </span>
                    <span className="font-mono text-meta text-fg-3">{m.teams?.join(' · ')}</span>
                    <span
                      className="w-20 text-right text-meta tabular-nums text-fg-3"
                      title={`${m.done6w} points finished in six weeks`}
                    >
                      {m.pace ? `${m.pace} pt/wk` : 'no points'}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {total ? (
            <div className="flex items-center gap-2 border-t border-line pt-3">
              <ActBtn
                variant="primary"
                icon={Check}
                run={async () => {
                  await saveConfig({ compliance: merged() }, `Filled from Linear and your code`)
                }}
                className="shrink-0"
              >
                Use all {total}
              </ActBtn>
              <span className="text-meta text-fg-3">
                Or take them one by one above. Each suggestion shows where it was read on hover.
              </span>
            </div>
          ) : (
            <p className="text-small text-fg-3">Nothing new: your profile already has all of it.</p>
          )}
        </>
      )}
    </section>
  )
}

/**
 * Compliance, per organization: each one's plans are checked against its own profile (where its users are, what it is
 * certified for, the data it handles, the reviews it requires, the people who build it), or not at all. An
 * organization without its own uses the shared one of before; your personal one starts off.
 */
export function ComplianceSettings({
  setup,
  saveConfig: saveShared,
  toast,
}: {
  setup?: SetupView
  saveConfig: SaveConfig
  toast: Toast
}) {
  const [name, setName] = useState(''),
    [role, setRole] = useState('engineer')
  const teamsQ = useApi<{ teams: { key: string; name: string }[] }>(setup?.linearKey ? '/plans/teams' : undefined, {
    staleTime: 10 * 60_000,
  })
  const orgsQ = useApi<Org[]>('/orgs', { staleTime: 10 * 60_000 })
  // opened for one organization (a plan's "Turn them on": ?org=…), else the first company one
  const [owner, setOwner] = useState<string | undefined>(
    () => new URLSearchParams(location.search).get('org') ?? undefined,
  )
  if (!setup) return <Skeleton rows={4} />
  const orgs = orgsQ.data ?? []
  const o = orgs.find((x) => x.owner === owner) ?? orgs.find((x) => !x.personal) ?? orgs[0]
  const own = o
    ? (setup.config.orgs as Record<string, { compliance?: Compliance }> | undefined)?.[o.owner]?.compliance
    : undefined
  const c: Compliance = o
    ? (own ?? (o.personal ? { off: true } : (setup.config.compliance ?? {})))
    : (setup.config.compliance ?? {})
  // what changes here is the picked organization's own profile (the shared one stays for those without one)
  const saveConfig: SaveConfig = (body, msg) => {
    const b = body as { compliance?: Compliance }
    return o && b.compliance
      ? saveShared({ orgCompliance: { owner: o.owner, compliance: b.compliance } }, msg)
      : saveShared(body, msg)
  }
  const toggle = (k: 'regions' | 'certifications' | 'data' | 'reviews', id: string, label: string) => {
    const on = (c[k] ?? []).includes(id)
    saveConfig(
      { compliance: { ...c, [k]: on ? (c[k] ?? []).filter((x) => x !== id) : [...(c[k] ?? []), id] } },
      `${label}: ${on ? 'off' : 'on'}`,
    )
  }
  const team = c.team ?? []
  const setTeam = (t: NonNullable<Compliance['team']>, msg: string) =>
    saveConfig({ compliance: { ...c, team: t } }, msg)
  const add = () => {
    const n = name.trim()
    if (!n || team.some((m) => m.name === n)) return
    setTeam([...team, { name: n, role }], `${n} added`)
    setName('')
  }
  const group = (
    k: 'regions' | 'certifications' | 'data' | 'reviews',
    title: string,
    hint: string,
    list: [string, string][],
  ) => (
    <Group title={title} hint={hint}>
      <div className="flex flex-wrap gap-1.5 px-3.5 py-3">
        {list.map(([id, label]) => (
          <Chip key={id} on={(c[k] ?? []).includes(id)} onClick={() => toggle(k, id, label)}>
            {label}
          </Chip>
        ))}
      </div>
    </Group>
  )
  const teamKeys = teamsQ.data?.teams.map((t) => t.key) ?? [...new Set(team.flatMap((m) => m.teams ?? []))]
  return (
    <>
      {o && (
        <Group title="Workspace" hint="Each workspace's plans are checked against its own profile, or not at all.">
          {orgs.length > 1 && (
            <div className="px-3.5 pt-3">
              <Tabs
                size="sm"
                as="tab"
                label="Workspace"
                value={o.owner}
                onChange={setOwner}
                options={orgs.map((x) => ({ id: x.owner, label: x.personal ? `${x.owner} (you)` : x.owner }))}
              />
            </div>
          )}
          <div className="flex items-center gap-3 px-3.5 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-small font-medium text-fg-1">Compliance checks for {o.owner}</p>
              <p className="text-meta text-fg-3">
                {c.off
                  ? 'Off: its plans are not checked for privacy law, certifications or required reviews.'
                  : own
                    ? 'On, with its own profile below.'
                    : 'On, with the shared profile below (changing it gives this workspace its own).'}
              </p>
            </div>
            <Toggle
              on={!c.off}
              label={`Compliance checks for ${o.owner}`}
              onChange={(v) =>
                saveConfig(
                  { compliance: { ...c, off: v ? undefined : true } },
                  `Compliance for ${o.owner}: ${v ? 'on' : 'off'}`,
                )
              }
            />
          </div>
        </Group>
      )}
      {o && o.tracker !== 'github' && (
        <Group
          title="Ticket rules"
          hint="What the planner may do when it makes or changes tickets in this workspace. A plan whose tickets break them offers a fix."
        >
          <div className="px-3.5 py-3">
            <PlanningRules owner={o.owner} toast={toast} />
          </div>
        </Group>
      )}
      {!c.off && (
        <>
          <FillCompliance c={c} saveConfig={saveConfig} />
          {group(
            'regions',
            'Where your users are',
            'Each brings its privacy law: a plan that handles their data owes what it requires.',
            REGIONS,
          )}
          {group(
            'certifications',
            'Certifications',
            'What you are certified for, or working toward: each adds controls every plan must keep.',
            CERTIFICATIONS,
          )}
          {group(
            'data',
            'Data you handle',
            'What your product processes. A plan that touches it is checked for consent, retention and safeguards.',
            DATA,
          )}
          {group(
            'reviews',
            'Reviews you require',
            'Sign-offs a change needs before it ships. Counted as covered roles on the team.',
            REVIEWS,
          )}
        </>
      )}
      <Group
        title="Capacity"
        hint="Who builds it, and in which role: plans compare their scope with what these people finish inside the appetite."
      >
        {team.map((m) => (
          <div key={m.name} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-2.5">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-fill text-micro font-semibold text-fg-2">
              {m.name
                .split(/\s+/)
                .map((w) => w[0])
                .slice(0, 2)
                .join('')
                .toUpperCase()}
            </span>
            <span className="min-w-0 flex-1 basis-28 truncate text-small font-medium text-fg-1">{m.name}</span>
            <div className="flex flex-wrap gap-1.5">
              {TEAM_ROLES.map(([id, label]) => (
                <Chip
                  key={id}
                  on={m.role === id}
                  onClick={() =>
                    m.role !== id &&
                    setTeam(
                      team.map((x) => (x.name === m.name ? { ...x, role: id } : x)),
                      `${m.name}: ${label}`,
                    )
                  }
                >
                  {label}
                </Chip>
              ))}
            </div>
            {teamKeys.length > 0 && (
              <div className="flex basis-full flex-wrap items-center gap-1.5 pl-10" aria-label={`${m.name}: teams`}>
                <span className="text-meta text-fg-4">Teams</span>
                {teamKeys.map((k) => {
                  const on = !!m.teams?.includes(k)
                  return (
                    <Chip
                      key={k}
                      mono
                      on={on}
                      onClick={() =>
                        setTeam(
                          team.map((x) =>
                            x.name === m.name
                              ? { ...x, teams: on ? (x.teams ?? []).filter((t) => t !== k) : [...(x.teams ?? []), k] }
                              : x,
                          ),
                          `${m.name}: ${on ? 'off' : 'on'} ${k}`,
                        )
                      }
                    >
                      {k}
                    </Chip>
                  )
                })}
              </div>
            )}
            <span
              className="inline-flex items-center gap-1 rounded-ctl bg-fill text-small"
              title="Points a week (unset: the plan's pace)"
            >
              <Button
                variant="bare"
                onClick={() =>
                  setTeam(
                    team.map((x) => (x.name === m.name ? { ...x, pace: Math.max(1, (x.pace ?? 5) - 1) } : x)),
                    `${m.name}: ${Math.max(1, (m.pace ?? 5) - 1)} pt a week`,
                  )
                }
                className="px-2 py-1 text-fg-3 hover:text-fg-1"
                aria-label="Slower"
              >
                −
              </Button>
              <b className="min-w-12 text-center font-semibold tabular-nums text-fg-1">
                {m.pace ?? '–'}
                <span className="font-normal text-fg-4"> /wk</span>
              </b>
              <Button
                variant="bare"
                onClick={() =>
                  setTeam(
                    team.map((x) => (x.name === m.name ? { ...x, pace: Math.min(50, (x.pace ?? 5) + 1) } : x)),
                    `${m.name}: ${Math.min(50, (m.pace ?? 5) + 1)} pt a week`,
                  )
                }
                className="px-2 py-1 text-fg-3 hover:text-fg-1"
                aria-label="Faster"
              >
                +
              </Button>
            </span>
            <Button
              variant="bare"
              onClick={() =>
                setTeam(
                  team.filter((x) => x.name !== m.name),
                  `${m.name} removed`,
                )
              }
              aria-label={`Remove ${m.name}`}
              className="rounded-ctl p-1.5 text-fg-4 transition-colors hover:bg-fail/10 hover:text-fail-text"
            >
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-2 px-3.5 py-2.5">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') add()
            }}
            placeholder="Name"
            aria-label="Name"
            className={`${input} w-44`}
          />
          <div className="flex flex-wrap gap-1.5">
            {TEAM_ROLES.map(([id, label]) => (
              <Chip key={id} on={role === id} onClick={() => setRole(id)}>
                {label}
              </Chip>
            ))}
          </div>
          <Button variant="primary" onClick={add} disabled={!name.trim()} className="shrink-0">
            <Plus className="size-3.5" />
            Add
          </Button>
        </div>
      </Group>
    </>
  )
}

/** A choice that toggles: the app's one pill (ui/Pick.tsx). */
export const Chip = ({
  on,
  onClick,
  children,
  title,
  mono,
}: {
  on: boolean
  onClick: () => void
  children: ReactNode
  title?: string
  mono?: boolean
}) => (
  <PickPill on={on} onClick={onClick} title={title} mono={mono} check>
    {children}
  </PickPill>
)
