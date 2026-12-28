// The work in the words of the business (server/domain.ts), as the cards of the Board's Domain page (DomainPage.tsx):
// which part each is in, in the order a role reads them, and a key for every card, made from its words. The key is what
// a tour's step, the agent's pointer and a note name a card by, as they name a box of the map: `domain/rules/<words>`.
// Pure, tested in domainCards.test.ts.
import type { Domain } from '../../../server/domain.ts'
import { DOMAIN } from './boardPages.ts'
import { slug } from './mindmap.ts'

/** Whose reading it is: Product's, or Design's. */
export type Eye = 'product' | 'design'
export type Change = 'added' | 'changed' | 'removed'
export type DomainCard = {
  key: string
  title: string
  /** what it means, or when it happens */
  text?: string
  change?: Change
  /** who does it: a step of the journey */
  actor?: string
  /** the states a screen has */
  states?: string
  /** the things of an area */
  things?: DomainCard[]
}
export const PARTS = ['questions', 'areas', 'journey', 'rules', 'events', 'screens', 'words'] as const
export type PartId = (typeof PARTS)[number]
export type DomainPart = { id: PartId; title: string; cards: DomainCard[] }

// Product reads the areas and the rules first; Design the journey, what people see and the words
const ORDER: Record<Eye, readonly PartId[]> = {
  product: ['questions', 'areas', 'journey', 'rules', 'events', 'screens', 'words'],
  design: ['questions', 'journey', 'screens', 'words', 'areas', 'rules', 'events'],
}
const TITLE: Record<PartId, string> = {
  questions: 'For product to decide',
  areas: 'Areas it changes',
  journey: 'The journey',
  rules: 'Rules',
  events: 'What happens',
  screens: 'What people see',
  words: 'Words',
}
const moved = (c: string): { change?: Change } => (c === 'same' ? {} : { change: c as Change })

type Key = (at: string, words: string) => string
/** The areas the work changes, each with its things; an area only a thing names is one too. */
function areasOf(d: Domain, key: Key): DomainCard[] {
  const named = new Set(d.entities.map((e) => e.context))
  const known = d.contexts.filter((c) => c.touched || named.has(c.name))
  const more = [...named].filter((n) => !known.some((c) => c.name === n)).map((name) => ({ name, meaning: '' }))
  return [...known, ...more].map((c) => {
    const at = key(`${DOMAIN}/areas`, c.name)
    return {
      key: at,
      title: c.name,
      ...(c.meaning && { text: c.meaning }),
      things: d.entities
        .filter((e) => e.context === c.name)
        .map((e) => ({ key: key(at, e.name), title: e.name, text: e.meaning, ...moved(e.change) })),
    }
  })
}
/** The parts with something in them, in the order this role reads them. */
export function partsOf(d: Domain, eye: Eye): DomainPart[] {
  const taken = new Map<string, number>()
  // (two cards with the same words keep two keys: the second says 2)
  const key: Key = (at, words) => {
    const k = `${at}/${slug(words)}`,
      n = (taken.get(k) ?? 0) + 1
    taken.set(k, n)
    return n > 1 ? `${k}-${n}` : k
  }
  const cards: Record<PartId, DomainCard[]> = {
    questions: d.questions.map((q) => ({ key: key(`${DOMAIN}/questions`, q), title: q })),
    areas: areasOf(d, key),
    journey: d.journey.map((s) => ({
      key: key(`${DOMAIN}/journey`, s.step),
      title: s.step,
      actor: s.actor,
      ...moved(s.change),
    })),
    rules: d.rules.map((r) => ({ key: key(`${DOMAIN}/rules`, r.rule), title: r.rule, ...moved(r.change) })),
    events: d.events.map((e) => ({ key: key(`${DOMAIN}/events`, e.name), title: e.name, text: e.when })),
    screens: d.screens.map((s) => ({
      key: key(`${DOMAIN}/screens`, s.name),
      title: s.name,
      text: s.change,
      ...(s.states && { states: s.states }),
    })),
    words: d.glossary.map((g) => ({ key: key(`${DOMAIN}/words`, g.term), title: g.term, text: g.meaning })),
  }
  return ORDER[eye]
    .map((id) => ({
      id,
      title: id === 'questions' && eye === 'design' ? 'For design to decide' : TITLE[id],
      cards: cards[id],
    }))
    .filter((p) => p.cards.length)
}
/** The areas beside it that this work leaves as they are. */
export const besideOf = (d: Domain) =>
  d.contexts.filter((c) => !c.touched && !d.entities.some((e) => e.context === c.name))

/** Every card as a place of the Board: the page itself, then its cards, an area before its things. */
export function placesOf(parts: readonly DomainPart[]): { key: string; title: string; parent?: string }[] {
  if (!parts.length) return []
  return [
    { key: DOMAIN, title: 'Domain' },
    ...parts.flatMap((p) =>
      p.cards.flatMap((c) => [
        { key: c.key, title: c.title, parent: DOMAIN },
        ...(c.things ?? []).map((t) => ({ key: t.key, title: t.title, parent: c.key })),
      ]),
    ),
  ]
}
/** The card a key names: itself, else the nearest one above it that the page has now (the page, when it has none). */
export function cardAt(k: string, keys: ReadonlySet<string>): string | undefined {
  for (let at = k; at; at = at.slice(0, Math.max(0, at.lastIndexOf('/')))) if (keys.has(at)) return at
  return undefined
}
