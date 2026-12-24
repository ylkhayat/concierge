// Machines: one context at a time, a tab each, kept in the address (?sub=) like Skills. The machines
// themselves first (how loaded, what differs between them); then who may open Concierge, its updates, GitHub's live
// updates, and the network under it (control plane, machine key, tailnet). Was one long page of all five.
import { Download, Inbox, KeyRound, Network, Radio, Server } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Tabs } from '../components/Tabs.tsx'
import { LiveUpdates } from '../components/LiveUpdates.tsx'
import { MachinesSettings } from '../components/MachinesSettings.tsx'
import { SETTINGS_SUB } from '../settingsIndex.ts'
import { Access, BackupKey, JoinRequests, MachineKey, Machines, Tailnet, Update } from './Machines.tsx'
import type { Toast } from './shared.ts'
import { Sync, useSync } from './Sync.tsx'

const SUBS = ['machines', 'access', 'updates', 'live', 'network', 'sync'] as const
type Sub = (typeof SUBS)[number]
const subNow = (): Sub => {
  const t = new URLSearchParams(location.search).get('sub') as Sub
  return SUBS.includes(t) ? t : 'machines'
}

export function MachinesPage({ toast }: { toast: Toast }) {
  const [tab, setTab] = useState<Sub>(subNow)
  useEffect(() => {
    const on = () => setTab(subNow())
    addEventListener(SETTINGS_SUB, on)
    return () => removeEventListener(SETTINGS_SUB, on)
  }, [])
  const sync = useSync()
  const pick = (t: Sub) => {
    const u = new URL(location.href)
    u.searchParams.set('sub', t)
    history.replaceState(history.state, '', u)
    setTab(t)
  }
  return (
    <>
      <Tabs
        label="Machines"
        value={tab}
        onChange={pick}
        options={[
          { id: 'machines', label: 'Machines', icon: Server },
          { id: 'access', label: 'Access', icon: KeyRound },
          { id: 'updates', label: 'Updates', icon: Download },
          { id: 'live', label: 'Live updates', icon: Radio },
          { id: 'network', label: 'Network', icon: Network },
          // only a fleet with a mailbox has it; a number when two values wait for a choice
          ...(sync?.available
            ? [
                {
                  id: 'sync' as const,
                  label: sync.conflicts.length ? `Sync · ${sync.conflicts.length}` : 'Sync',
                  icon: Inbox,
                },
              ]
            : []),
        ]}
      />
      {tab === 'machines' && <MachinesSettings />}
      {tab === 'access' && (
        <>
          <Access toast={toast} />
          <JoinRequests />
        </>
      )}
      {tab === 'sync' && <Sync />}
      {tab === 'updates' && <Update />}
      {tab === 'live' && <LiveUpdates toast={toast} />}
      {tab === 'network' && (
        <>
          <Machines />
          <MachineKey />
          <BackupKey />
          <Tailnet />
        </>
      )}
    </>
  )
}
