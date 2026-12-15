// The glossary: a project word, underlined with dots wherever it shows, its plain meaning on hover or focus.
import { createContext, Fragment, useContext, useId, useRef, type CSSProperties } from 'react'
import type { Term } from '../../server/levels.ts'

export const Glossary = createContext<Term[]>([])
/** Said as words: code marks (`like this`) dropped, so a line reads as a sentence. */
export const said = (x?: string) => x?.replace(/`([^`]+)`/g, '$1')
const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// A glossary's matcher, made once per glossary: every Termed on a card (dozens) sorted the terms and built the same
// regular expression again on each render.
type Matcher = { re: RegExp; by: Map<string, Term> }
const matchers = new WeakMap<Term[], Matcher | null>()
export function matcherOf(terms: Term[]): Matcher | null {
  let m = matchers.get(terms)
  if (m === undefined) {
    const sorted = terms.filter((x) => x.term.trim()).sort((a, b) => b.term.length - a.term.length)
    m = sorted.length
      ? {
          re: new RegExp(`(?<![\\w-])(${sorted.map((x) => esc(x.term)).join('|')})(?![\\w-])`, 'gi'),
          by: new Map(sorted.map((x) => [x.term.toLowerCase(), x] as const).reverse()),
        }
      : null
    matchers.set(terms, m)
  }
  return m
}

/** Text with its project words marked (the first time each shows in it); without a glossary, the text as it is. */
export function Termed({ text }: { text?: string }) {
  const terms = useContext(Glossary)
  const t = said(text) ?? ''
  const found = t && terms.length ? matcherOf(terms) : null
  if (!found) return <>{t}</>
  const seen = new Set<string>()
  return (
    <>
      {t.split(found.re).map((part, i) => {
        const m = i % 2 ? found.by.get(part.toLowerCase()) : undefined
        if (!m || seen.has(m.term)) return <Fragment key={i}>{part}</Fragment>
        seen.add(m.term)
        return <TermTip key={i} t={m} shown={part} />
      })}
    </>
  )
}
function TermTip({ t, shown }: { t: Term; shown: string }) {
  const name = '--t' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const tip = useRef<HTMLSpanElement>(null)
  const show = (on: boolean) => {
    try {
      if (on) tip.current?.showPopover()
      else tip.current?.hidePopover()
    } catch {
      /* already so */
    }
  }
  return (
    <>
      <span
        tabIndex={0}
        onMouseEnter={() => show(true)}
        onMouseLeave={() => show(false)}
        onFocus={() => show(true)}
        onBlur={() => show(false)}
        style={{ anchorName: name } as CSSProperties}
        className="cursor-help underline decoration-fg-4 decoration-dotted underline-offset-[3px] outline-none focus-visible:decoration-accent"
      >
        {shown}
      </span>
      <span
        ref={tip}
        popover="manual"
        role="tooltip"
        style={
          {
            positionAnchor: name,
            positionArea: 'bottom span-right',
            positionTryFallbacks: 'flip-block, flip-inline',
            inset: 'auto',
          } as CSSProperties
        }
        className="pointer-events-none m-0 mt-1 w-[min(260px,calc(100vw/var(--z)-24px))] rounded-card border-0 bg-surface-2 px-3 py-2 text-left shadow-e2 ring-1 ring-line-strong"
      >
        <span className="block text-small font-semibold text-fg-1">{t.term}</span>
        <span className="mt-0.5 block text-small leading-snug text-fg-2">{t.means}</span>
      </span>
    </>
  )
}
