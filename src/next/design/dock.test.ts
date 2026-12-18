// Design on the dock: the keys of what is open, drafts per target, the mode, the places `/` adds, and that the old composer is gone.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { draftOf, setDraft } from '../../draft.ts'
import { MODES, offOf } from '../work/chatModes.ts'
import { navItems, parseNav, routeCtxOf, type NavCtx } from '../dock/nav.ts'
import {
  designDests,
  designKey,
  designOwner,
  designViewOfDest,
  isDesignKey,
  placeholderOf,
  SENDS_TO,
  type DesignKind,
} from './dock.ts'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8')

test('a target per thing open in Design, each with its own key and owner, never taken for a PR, a ticket or a plan', () => {
  assert.equal(designKey('pr', 'acme/web#12'), 'design:pr:acme/web#12')
  assert.equal(designKey('tokens', 'acme/web'), 'design:tokens:acme/web')
  assert.notEqual(designKey('components', 'acme/web'), designKey('tokens', 'acme/web'))
  assert.equal(designOwner('map', 'acme/web'), 'design:map:acme/web')
  assert.ok(isDesignKey(designKey('pr', 'a/b#1')) && !isDesignKey('pr:a/b#1') && !isDesignKey('plan:x'))
  assert.ok(!designKey('map', 'a/b').startsWith('pr:') && !designKey('map', 'a/b').startsWith('ticket:'))
})

test('drafts are per target: words typed on tokens are not in components, and come back', () => {
  const t = designKey('tokens', 'acme/web'),
    c = designKey('components', 'acme/web')
  setDraft(t, 'a warmer accent')
  assert.equal(draftOf(t), 'a warmer accent')
  assert.equal(draftOf(c), '')
  setDraft(c, 'a new state for RuleCard')
  assert.equal(draftOf(t), 'a warmer accent')
  setDraft(t, '')
  setDraft(c, '')
  assert.equal(draftOf(t), '')
})

test('the design mode: its own tint token, the designer named as where words go, no publish and no model', () => {
  const m = MODES.design
  assert.equal(m.tint, 'design')
  assert.deepEqual([...m.controls], ['to', 'hints'])
  assert.match(offOf(m), /ask/)
  assert.match(offOf(m), /model/)
  assert.equal(SENDS_TO, 'The designer')
  for (const k of ['pr', 'map', 'components', 'tokens'] as DesignKind[]) assert.ok(placeholderOf(k).length > 10, k)
})

const noop = () => {}
const nav = (dests: { id: string; label: string }[], dest = 'work'): NavCtx => ({
  shell: {
    dest,
    prs: [],
    tickets: [],
    dests: [{ id: 'work', label: 'Work' }, { id: 'plans', label: 'Plans' }, ...dests],
    settings: [],
    hasList: false,
    goPr: noop,
    goTicket: noop,
    goDest: noop,
    openSettings: noop,
    toList: noop,
    here: () => noop,
  },
})

test('Design adds its places to slash navigation only where the place offers them', () => {
  assert.deepEqual(designDests({ role: 'engineer', basic: false }), [])
  assert.deepEqual(
    designDests({ role: 'design', basic: true }).map((d) => d.id),
    ['design'],
  ) // (Components and Tokens are Advanced's: the menu hides them in Basic)
  assert.deepEqual(
    designDests({ role: 'design', basic: false }).map((d) => d.id),
    ['design', 'components', 'tokens'],
  )
  const adv = nav(designDests({ role: 'design', basic: false }))
  assert.deepEqual(parseNav('/design', adv), { action: { kind: 'dest', id: 'design' } })
  assert.deepEqual(parseNav('/components', adv), { action: { kind: 'dest', id: 'components' } })
  assert.deepEqual(parseNav('/tokens', adv), { action: { kind: 'dest', id: 'tokens' } })
  const basic = nav(designDests({ role: 'design', basic: true }))
  assert.equal(parseNav('/tokens', basic), undefined)
  assert.equal(parseNav('/design', nav([])), undefined)
  assert.deepEqual(
    navItems('/tok', adv).map((i) => i.label),
    ['Tokens'],
  )
  assert.ok(navItems('/', adv).some((i) => i.label === 'Design'))
  assert.ok(
    !navItems('/', nav(designDests({ role: 'design', basic: false }), 'design')).some((i) => i.label === 'Design'),
  )
  assert.ok(routeCtxOf(adv, 'design').page === 'design')
})

test('each place opens its view: /design the map, /components, /tokens', () => {
  assert.equal(designViewOfDest('design'), 'map')
  assert.equal(designViewOfDest('components'), 'components')
  assert.equal(designViewOfDest('tokens'), 'tokens')
  assert.equal(designViewOfDest('plans'), undefined)
})

test('the dock is on Design: no hidden dock, no composer of its own in the new design, one registration per view', () => {
  const app = read('../NextApp.tsx'),
    dockSrc = read('../dock/ChatDock.tsx')
  assert.ok(!/hide:/.test(app) && !/shell\.hide/.test(dockSrc), 'the dock is never hidden on a place')
  for (const f of ['Review', 'Maps', 'Tokens']) {
    const src = read(`../../designmode/${f}.tsx`)
    assert.match(src, /<DesignDock/, `${f} registers with the dock`)
    assert.match(src, /say=\{nx \? undefined/, `${f}: no composer of its own in the new design`)
  }
  const conv = read('../../designmode/Conversation.tsx')
  assert.match(conv, /\{say && <Compose/, 'the old design keeps its composer')
  const reg = read('./DesignDock.tsx')
  assert.match(reg, /useRegisterDock/)
  assert.match(reg, /MODES\.design/)
  assert.match(reg, /shipTo=\{ship\}/)
})
