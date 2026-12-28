// The machines routes, out of server/index.ts: mounted on the API there (same paths, same behaviour).
import { recentLines } from '../logRing.ts'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { stale, shared } from '../live.ts'
import { inControl, infraView } from '../infra.ts'
import { randomBytes } from 'node:crypto'
import { freemem } from 'node:os'
import { fleet } from '../fleet.ts'
import { onMoved, settingsSync } from '../settingsSync.ts'
import { behind, latestHeads } from '../versions.ts'
import {
  capped,
  machines,
  slotsHere,
  token as machineToken,
  rotateToken,
  ask,
  askPeers,
  statsHere,
  type Stats,
} from '../machines.ts'
import { call } from '../worker.ts'
import { children, pump } from '../runner.ts'
import { ownUsage } from '../load.ts'
import { scrub } from '../scrub.ts'
import { saveConfig } from '../config.ts'
import { peers as replicaPeers, replicaExtras } from '../replica.ts'
import { decide as joinDecide, waiting as joinsWaiting } from '../join.ts'
import { config, save, state, STATE_DIR } from '../store.ts'
import { nearbyMachines, tailscaleView, tsStatus, type TsPeer } from '../tailscale.ts'
import type { Hono as App } from 'hono'

// what these routes use that lives in index.ts
type Deps = Pick<typeof import('../index.ts'), 'signinHere' | 'forgetMachine'>

export function machinesRoutes(app: App, { signinHere, forgetMachine }: Deps) {
  // --- the settings across machines that are off (settingsSync.ts): only a fleet with a mailbox has any of this
  const syncView = () => {
    const at = fleet.mailbox?.where()
    return {
      available: !!fleet.mailbox,
      connected: !!at,
      url: at?.url,
      canInvite: !!at?.canInvite,
      machine: fleet.machine,
      ...settingsSync.status(),
    }
  }
  onMoved.add(() => stale('/fleet/sync'))
  app.get('/fleet/sync', (c) => c.json(syncView()))
  const said = (e: unknown) => ({ error: (e as Error).message })
  app.post('/fleet/sync/connect', async (c) => {
    if (!fleet.mailbox) return c.json({ error: 'This Concierge has no fleet' }, 404)
    const b = await c.req.json<{ url?: string; code?: string; fleetKey?: string }>().catch(() => ({}) as never)
    const url = String(b.url ?? '').trim()
    if (!/^https:\/\/[\w.-]+(:\d+)?\/?$/.test(url))
      return c.json({ error: 'Give the mailbox address, like https://name.workers.dev' }, 400)
    if (!b.code?.trim() && !b.fleetKey?.trim())
      return c.json({ error: 'Give the code another machine made, or the fleet key' }, 400)
    try {
      await fleet.mailbox.connect({ url, code: b.code?.trim() || undefined, fleetKey: b.fleetKey?.trim() || undefined })
    } catch (e) {
      return c.json(said(e), 400)
    }
    settingsSync.forget()
    await settingsSync.tick()
    return c.json(syncView())
  })
  app.post('/fleet/sync/invite', async (c) => {
    const { name } = await c.req.json<{ name?: string }>().catch(() => ({ name: undefined }))
    if (!fleet.mailbox?.where()?.canInvite)
      return c.json({ error: 'This machine cannot let another in: it has no fleet key' }, 400)
    if (!/^[a-z0-9-]{1,30}$/.test(name ?? ''))
      return c.json({ error: "The machine's name: lower case letters, digits and dashes" }, 400)
    try {
      return c.json({ code: await fleet.mailbox.invite(name!) })
    } catch (e) {
      return c.json(said(e), 400)
    }
  })
  app.post('/fleet/sync/disconnect', async (c) => {
    await fleet.mailbox?.disconnect()
    settingsSync.forget()
    return c.json(syncView())
  })
  app.post('/fleet/sync/now', async (c) => {
    await settingsSync.tick()
    return c.json(syncView())
  })
  app.post('/fleet/sync/conflicts/:id', async (c) => {
    const { take } = await c.req.json<{ take?: string }>().catch(() => ({ take: undefined }))
    if (take !== 'theirs' && take !== 'ours') return c.json({ error: 'Which value?' }, 400)
    if (!settingsSync.choose(c.req.param('id'), take)) return c.json({ error: 'That one is settled already' }, 404)
    void settingsSync.tick()
    return c.json(syncView())
  })
  // the machines that run agents (several machines: machines.ts): this one, every one that beats, how full each is, and
  // which one you work on. Settings → Machines
  app.get('/machines', async (c) => {
    const beats =
      ((await infraView()) as { beats?: { name: string; role?: string; active?: boolean; agoS?: number }[] }).beats ??
      []
    const here = [...children.values()].filter((x) => !(x as { machine?: string }).machine).length
    const me = fleet.machine ?? 'this machine',
      own = slotsHere(state.settings.maxJobs)
    const list = [
      {
        name: me,
        role: process.env.DECK_ROLE,
        control: fleet.mayWrite(),
        online: true,
        slots: own,
        room: capped(fleet.machine, own),
        running: here,
        freeMb: Math.round(freemem() / 1048576),
      },
    ]
    for (const b of beats) {
      if (b.name === fleet.machine || b.name.includes('.sync-conflict-')) continue
      const m = machines.get(b.name),
        s = m?.status
      // a standby doesn't poll the other machines' workers (the control plane does): their heartbeat says they are up
      list.push({
        name: b.name,
        role: b.role,
        control: inControl(b),
        online: !!s || (b.agoS ?? Infinity) < 90,
        slots: s?.slots ?? 0,
        room: capped(b.name, s?.slots ?? 0),
        running: s?.running ?? 0,
        freeMb: s?.freeMb ?? 0,
      })
    }
    return c.json({
      machines: list,
      workMachine: state.settings.workMachine,
      workSlots: state.settings.workSlots ?? 1,
      several: !!fleet.machine,
    })
  })
  // a machine's recent log (scrubbed), this one's or another's through its worker
  app.get('/machines/:name/logs', async (c) => {
    const name = c.req.param('name')
    if (name === (fleet.machine ?? 'this machine')) return c.json({ lines: recentLines().map(scrub) })
    const m = machines.get(name)
    if (!m) return c.json({ error: `${name} isn't connected` }, 404)
    try {
      return c.json(await call<{ lines: string[] }>(m.base, machineToken(), 'GET', '/logs'))
    } catch (e) {
      return c.json({ error: (e as Error).message }, 502)
    }
  })
  // restart a machine's Concierge: a note its bin/standby acts on within ~10s (sent to that machine over the machines'
  // link). The only thing it does; nothing a note can say runs anything else
  // a machine that is gone for good (renamed, retired): its heartbeat is taken out of the list, here and on every machine.
  // Never this one, nor one that says it runs Concierge; one that beats again is simply back in the list
  app.post('/machines/:name/forget', async (c) => {
    const name = c.req.param('name')
    if (!/^[\w.-]{1,64}$/.test(name) || !fleet.machine || name === fleet.machine)
      return c.json({ error: 'Unknown machine' }, 400)
    await forgetMachine(name)
    if (machines.size) void ask('forget', { name }).catch(() => {})
    stale('/infra', '/machines')
    return c.json({ ok: true })
  })
  app.post('/machines/:name/restart', async (c) => {
    const name = c.req.param('name')
    if (!/^[\w.-]{1,64}$/.test(name) || !fleet.machine) return c.json({ error: 'Unknown machine' }, 400)
    if (name === fleet.machine) await replicaExtras['ask-restart']({ by: fleet.machine })
    else {
      const peer = (await replicaPeers()).find((p) => p.name === name)
      if (!peer) return c.json({ error: `${name} doesn't answer` }, 502)
      try {
        await call(peer.base, machineToken(), 'POST', '/x/ask-restart', { by: fleet.machine })
      } catch (e) {
        return c.json({ error: `${name}: ${(e as Error).message}` }, 502)
      }
    }
    console.log(`machines: asked ${name} to restart`)
    return c.json({ ok: true })
  })
  // machines asking to join from another Tailscale login (join.ts): yours to approve or deny
  app.get('/machines/joins', (c) => c.json({ joins: joinsWaiting() }))
  app.post('/machines/joins/:id', async (c) => {
    const { approve } = await c.req.json<{ approve?: boolean }>()
    try {
      const j = joinDecide(c.req.param('id'), !!approve)
      return c.json({ ok: true, name: j.name, state: j.state })
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400)
    }
  })
  // a new machine key: sent to every other machine with the old one first (they keep the old one 10 minutes), then used
  app.post('/machines/rotate-key', async (c) => {
    const next = randomBytes(32).toString('hex'),
      old = machineToken()
    const sent = await Promise.all(
      (await replicaPeers()).map((p) =>
        call(p.base, old, 'POST', '/x/token', { token: next }).then(
          () => p.name,
          () => undefined,
        ),
      ),
    )
    rotateToken(next)
    console.log(`machines: rotated the machine key (${sent.filter(Boolean).join(', ') || 'no other machine answered'})`)
    return c.json({ ok: true })
  })
  app.post('/machines', async (c) => {
    const b = (await c.req.json()) as {
      workMachine?: string | null
      workSlots?: number
      rename?: { machine?: string; name?: string }
    }
    if (b.rename) {
      const id = String(b.rename.machine ?? ''),
        name = String(b.rename.name ?? '').trim()
      if (!/^[\w.-]{1,64}$/.test(id)) return c.json({ error: 'Unknown machine' }, 400)
      if (name.length > 40) return c.json({ error: 'A name is 40 characters at most' }, 400)
      const { [id]: _, ...rest } = config.machineNames ?? {}
      saveConfig({ machineNames: name && name !== id ? { ...rest, [id]: name } : rest }) // empty: back to its own name
      return c.json({ ok: true, names: config.machineNames })
    }
    if (b.workMachine !== undefined) {
      if (b.workMachine !== null && !/^[\w.-]{1,64}$/.test(b.workMachine))
        return c.json({ error: 'Unknown machine' }, 400)
      if (b.workMachine === null) delete state.settings.workMachine
      else state.settings.workMachine = b.workMachine
    }
    if (b.workSlots !== undefined) {
      if (!Number.isInteger(b.workSlots) || b.workSlots < 0 || b.workSlots > 8)
        return c.json({ error: 'agents on the work machine must be 0 to 8' }, 400)
      state.settings.workSlots = b.workSlots
    }
    save()
    pump()
    return c.json({ ok: true })
  })
  // the tailnet as this machine's Tailscale sees it (Settings → Machines), read-only; no Tailscale here says so
  app.get('/tailnet', async (c) => {
    const j = await tsStatus()
    if (!j) return c.json({ available: false })
    const dev = (p: TsPeer, self: boolean) => ({
      name: p.HostName ?? p.DNSName?.split('.')[0] ?? '?',
      dns: p.DNSName?.replace(/\.$/, ''),
      os: p.OS,
      online: self || !!p.Online,
      tagged: !!p.Tags?.length,
      ip: p.TailscaleIPs?.[0],
      lastSeen: p.LastSeen,
      self,
    })
    return c.json({
      available: true,
      tailnet: j.CurrentTailnet?.Name,
      devices: [...(j.Self ? [dev(j.Self, true)] : []), ...Object.values(j.Peer ?? {}).map((p) => dev(p, false))],
    })
  })
  // onboarding with the fleet: is the link's Tailscale signed in, and if not, the address that signs it in
  app.get('/tailscale', async (c) => c.json(await tailscaleView()))
  // the other Concierge machines on the tailnet (online or not), and whether this one is with them yet: a machine that
  // isn't joins them by itself once one is online (the fleet's standby runs bin/join --wait, and says how it goes in
  // join.json), never as the main one
  const JOIN_NOTE = join(STATE_DIR, 'join.json')
  app.get('/fleet/nearby', async (c) => {
    const near = await nearbyMachines()
    const mine = new Set([fleet.machine, ...machines.keys()].filter(Boolean))
    const joining = await readFile(JOIN_NOTE, 'utf8').then(
      (t) => JSON.parse(t) as Record<string, unknown>,
      () => undefined,
    )
    return c.json({
      joined: !!fleet.machine,
      machine: fleet.machine,
      joining,
      machines: near.map((m) => ({ ...m, ours: mine.has(m.name) })),
    })
  })
  // every machine's numbers, this one first (Settings → Machines)
  app.get('/machines/stats', async (c) => {
    const here = [...children.values()].filter((x) => !(x as { machine?: string }).machine).length
    // every machine is asked: once for every page looking, at most every 4s (each page asked every 5s on its own)
    const [mine, others] = await shared('/machines/stats', 4000, () =>
      Promise.all([
        statsHere(ownUsage, here, slotsHere(state.settings.maxJobs)),
        // (on a machine that does not run Concierge the others are asked directly: it keeps no list of them)
        fleet.machine && fleet.elsewhere() ? askPeers<Stats>('stats', {}) : ask<Stats>('stats', {}),
      ]),
    )
    const all = [mine, ...others.flatMap(([, r]) => (r ? [r] : []))]
    return c.json({
      machines: all.map((m) => ({
        ...m,
        room: capped(m.name, m.slots),
        work: m.name === state.settings.workMachine,
        behind: behind(m),
      })),
      workSlots: state.settings.workSlots ?? 1,
      several: !!fleet.machine,
      latest: latestHeads(),
    })
  })
  // sign an account in on a machine from here: the page shows the address to approve and relays the code back
  app.post('/machines/:name/signin', async (c) => {
    const name = c.req.param('name'),
      b = (await c.req.json()) as { account?: string; step?: string; input?: string }
    try {
      if (name === (fleet.machine ?? 'this machine')) return c.json(await signinHere(b))
      // only a machine reporting in is asked: none answering is said in words, never as a crash of an empty answer
      const r = (await ask('signin', b, name))[0]?.[1]
      if (!machines.get(name)?.status)
        return c.json(
          {
            error: `${name} isn't reachable from here right now: is it on and online? Try again once it shows online under Settings → Machines`,
          },
          502,
        )
      return r
        ? c.json(r)
        : c.json(
            { error: `${name} didn't answer the sign-in (an older version there? It updates itself when idle)` },
            502,
          )
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400)
    }
  })
}
