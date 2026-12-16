// How it works, in the new design: the one place that says, per role, what Concierge runs. A tab per role (join and
// leave here), what the role sees, the commands it runs (its own, else the developer's), the skill each of its features
// runs, and the account each kind of work goes to. Roles and Skills' Features tab were the same story told three
// times; they live here now, and Skills keeps where the skills come from.
import { ArrowRight } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../design/Button.tsx'
import { Tabs } from '../components/Tabs.tsx'
import { Skeleton } from '../components/Connections.tsx'
import { api } from '../lib.ts'
import { refresh, remember, useApi } from '../query.ts'
import { ROLES, setRole, useRole, type Role, type RolesView } from '../role.ts'
import { type SaveConfig } from './shared.ts'
import { type SettingsTab } from './shared.ts'
import type { ProvidersView } from './Accounts.tsx'
import { FeatureSkills } from './Skills.tsx'
import { RoleSlots } from './Workflows.tsx'

// the tracks of features (server/features.ts) each role works in, in the order it meets them
const TRACKS_OF: Record<Role, readonly string[]> = {
  developer: ['review', 'stacks', 'plans', 'base'],
  product: ['plans', 'base'],
  design: ['design', 'review', 'base'],
}
// the views a role has in the new shell (its rail, in the new names)
const VIEW: Record<string, string> = {
  review: 'Inbox',
  exec: 'Work',
  running: 'Agents',
  plans: 'Plans',
  standup: 'Standup',
  skills: 'Skills',
  design: 'Design',
}
// the kinds of work an account takes (Accounts → Who does what), as How it works says them
const WORK: [string, string][] = [
  ['review', 'Reviews and talk'],
  ['revise', 'Revisions'],
  ['exec', 'Tickets'],
  ['small', 'Quick calls'],
]

export function HowItWorksNext({ saveConfig, go }: { saveConfig: SaveConfig; go: (t: SettingsTab) => void }) {
  const q = useApi<RolesView>('/roles')
  const routing = useApi<ProvidersView>('/providers').data?.routing ?? []
  const working = useRole()
  const [shown, setShown] = useState<Role>(working)
  const [err, setErr] = useState<string>()
  const v = q.data
  if (!v) return <Skeleton error={q.error} retry={() => void q.refetch()} />
  const roles = (Object.keys(ROLES) as Role[]).filter((r) => !ROLES[r].pending)
  const role = roles.includes(shown) ? shown : working
  const joined = v.joined.includes(role)
  const post = (joined: Role[]) => {
    setErr(undefined)
    return api('/roles', { joined }).then(
      () => refresh('/roles'),
      (e: Error) => setErr(e.message),
    )
  }
  const x = ROLES[role]
  const views = [...new Set(x.rail.map((k) => VIEW[k] ?? k))]
  const on = (w: string) => routing.find((r) => r.work === w)?.label
  return (
    <>
      <Tabs
        label="Role"
        value={role}
        onChange={setShown}
        options={roles.map((r) => ({
          id: r,
          label: v.joined.includes(r) ? ROLES[r].label : `${ROLES[r].label} · join`,
          icon: ROLES[r].icon,
        }))}
      />
      {/* the role: what it is about, what it sees, and whether you are in it */}
      <div className="flex items-center gap-3">
        <p className="min-w-0 flex-1 text-small text-fg-3">
          {x.hint}. <span className="text-fg-2">Sees {views.join(', ')}.</span>
        </p>
        {joined ? (
          <span className="flex shrink-0 items-center gap-1">
            {working === role ? (
              <span className="px-2 text-meta text-fg-3">You work as this</span>
            ) : (
              <Button variant="ghost" size="sm" onClick={() => setRole(role)}>
                Work as {x.label}
              </Button>
            )}
            {v.joined.length > 1 && (
              <Button variant="ghost" size="sm" onClick={() => void post(v.joined.filter((y) => y !== role))}>
                Leave
              </Button>
            )}
          </span>
        ) : (
          <Button
            variant="primary"
            size="sm"
            icon={x.icon}
            onClick={() => void post([...v.joined, role]).then(() => setRole(role))}
            className="shrink-0"
          >
            Join as {x.label}
          </Button>
        )}
      </div>
      {err && (
        <p role="alert" className="rounded-ctl bg-fail/10 px-3 py-2 text-small text-fail-text">
          {err}
        </p>
      )}
      {/* what it runs: a role's own commands; the developer's are under Workflows, with when they start */}
      {role === 'developer' ? (
        <p className="flex items-center gap-1 text-small text-fg-3">
          Its commands, and when they start, are under
          <Button variant="ghost" size="sm" onClick={() => go('workflows')} className="!px-1">
            Workflows <ArrowRight aria-hidden className="size-3.5" />
          </Button>
        </p>
      ) : (
        <RoleSlots role={role} v={v} onSaved={(y) => remember('/roles', { ...v, ...y })} />
      )}
      {/* the skill each of its features runs, by track */}
      <h3 className="text-body font-semibold text-fg-1">What each feature runs</h3>
      <p className="-mt-4 text-small text-fg-3">
        Concierge brings the facts and the format its pages read; the skill brings the method. Pick another by its name.
      </p>
      <FeatureSkills saveConfig={saveConfig} only={TRACKS_OF[role]} />
      {/* on which account: the work and who takes it, one line */}
      {routing.length > 0 && (
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-small text-fg-3">
          {WORK.filter(([w]) => on(w)).map(([w, say]) => (
            <span key={w}>
              {say} <span className="text-fg-1">{on(w)}</span>
            </span>
          ))}
          <Button variant="ghost" size="sm" onClick={() => go('accounts')} className="!px-1">
            Accounts <ArrowRight aria-hidden className="size-3.5" />
          </Button>
        </p>
      )}
    </>
  )
}
