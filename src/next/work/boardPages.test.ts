import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  arrowsAre,
  DOMAIN,
  isAskedFor,
  linkOf,
  MAP,
  opensOn,
  pageAt,
  pageBeside,
  pageOfLink,
  pagesOf,
  sideOf,
  pulled,
  swipeOf,
  writesItself,
  type Pull,
} from './boardPages.ts'

const PICS = [
  { key: 'origin', title: 'Origin of the library' },
  { key: 'build', title: 'The build, before and after' },
]
const pages = pagesOf({ domain: true, pictures: PICS })

test('the map, then the domain, then each picture', () => {
  assert.deepEqual(
    pages.map((p) => p.id),
    [MAP, DOMAIN, 'origin', 'build'],
  )
  assert.deepEqual(
    pagesOf({ map: 'Board', pictures: [] }).map((p) => p.title),
    ['Board'],
  )
})

test('a page that is not there is the map, so a link to a picture that is gone still opens', () => {
  assert.equal(pageAt('build', pages).title, 'The build, before and after')
  assert.equal(pageAt('gone', pages).id, MAP)
  assert.equal(pageAt(undefined, pages).id, MAP)
})

test('the page beside, and none past the ends', () => {
  assert.equal(pageBeside(MAP, 1, pages)?.id, DOMAIN)
  assert.equal(pageBeside('origin', -1, pages)?.id, DOMAIN)
  assert.equal(pageBeside(MAP, -1, pages), undefined)
  assert.equal(pageBeside('build', 1, pages), undefined)
  assert.equal(pageBeside('gone', 1, pages)?.id, DOMAIN)
})

test('the pages passed wait at the left, the ones to come at the right', () => {
  assert.deepEqual(
    pages.map((p) => sideOf(p.id, 'origin', pages)),
    ['before', 'before', 'here', 'after'],
  )
})

test('where it opens: the link, then where you left it, then the role', () => {
  assert.equal(opensOn('origin', DOMAIN, true), 'origin')
  assert.equal(opensOn(undefined, MAP, true), MAP)
  assert.equal(opensOn(undefined, undefined, true), DOMAIN)
  assert.equal(opensOn(undefined, undefined, false), MAP)
})

test('the domain is written by itself, once, where it was asked for: by name, or as the page your role opens on', () => {
  const none = { domain: null, writing: false }
  const landed = isAskedFor(undefined, false, undefined, true)
  assert.equal(writesItself(none, landed, false), true, 'Product and Design land on it')
  assert.equal(writesItself(none, landed, true), false, 'once')
  assert.equal(writesItself({ ...none, writing: true }, landed, false), false, 'not beside a write at work')
  assert.equal(
    writesItself({ ...none, failed: 'budget' }, landed, false),
    false,
    'nor again on a reload after one failed',
  )
  assert.equal(writesItself(undefined, landed, false), false, 'nor before it is known that there is none')
  assert.equal(isAskedFor(DOMAIN, true, undefined, false), true, 'picked, or a link to it')
  assert.equal(isAskedFor(DOMAIN, false, DOMAIN, false), false, 'a developer passes through it')
  assert.equal(isAskedFor(DOMAIN, false, DOMAIN, true), false, 'and so does Product, once it has turned a page')
  assert.equal(isAskedFor(undefined, false, DOMAIN, true), false, 'back where this visit left it: nobody asked')
})

test('← and →: a tour first, then a box you picked, then the pages', () => {
  assert.equal(arrowsAre({ touring: true, picked: true }), 'step')
  assert.equal(arrowsAre({ picked: true }), 'box')
  assert.equal(arrowsAre({}), 'page')
})

test('a swipe is long and level: to the left the next page, to the right the one before', () => {
  assert.equal(swipeOf(-80, 10), 1)
  assert.equal(swipeOf(80, -10), -1)
  assert.equal(swipeOf(-80, 60), undefined)
  assert.equal(swipeOf(-30, 0), undefined)
})

test('the page in the URL: said when it is not the one the Board opens on, and an old link to the domain opens its page', () => {
  assert.equal(linkOf(MAP, false), null)
  assert.equal(linkOf(DOMAIN, false), DOMAIN)
  assert.equal(linkOf(MAP, true), MAP)
  assert.equal(linkOf(DOMAIN, true), null)
  assert.equal(pageOfLink('origin', 'board'), 'origin')
  assert.equal(pageOfLink(undefined, 'domain'), DOMAIN)
  assert.equal(pageOfLink(undefined, 'board'), undefined)
})

test('two fingers on a trackpad turn one page, however long they glide', () => {
  let at: Pull = { x: 0, y: 0 }
  const turns: number[] = []
  for (let i = 0; i < 40; i++) {
    const r = pulled(at, 12, i % 2)
    if (!at.done && r.by) turns.push(r.by)
    at = r
  }
  assert.deepEqual(turns, [1])
  assert.equal(pulled({ x: -55, y: 0 }, -20, 0).by, -1)
  assert.equal(pulled({ x: 40, y: 80 }, 40, 40).by, undefined, 'a scroll down that drifts is no swipe')
})
