import { useEffect, useState } from 'react'

/**
 * What you are writing to an agent, kept per PR or ticket outside the box: the panel swaps its boxes as runs start
 * and stop (Tell the agent, then Steer), and a box that remounts, or a reload, gets your words back. Cleared when sent.
 */
const kept = new Map<string, string>()
const stored = (k: string) => {
  try {
    return sessionStorage.getItem(`draft:${k}`) ?? ''
  } catch {
    return ''
  }
}

/** A target's draft, read and written outside a box (the dock, its tests). */
export const draftOf = (key: string) => kept.get(key) ?? stored(key)
export function setDraft(key: string, v: string) {
  if (v) kept.set(key, v)
  else kept.delete(key)
  try {
    if (v) sessionStorage.setItem(`draft:${key}`, v)
    else sessionStorage.removeItem(`draft:${key}`)
  } catch {
    /* private window */
  }
}

export function useDraft(key: string) {
  const [state, setState] = useState(() => ({ key, text: kept.get(key) ?? stored(key) }))
  // another PR or ticket in the same box: its own draft
  const text = state.key === key ? state.text : (kept.get(key) ?? stored(key))
  const setText = (v: string) => {
    setState({ key, text: v })
    setDraft(key, v)
  }
  // words added from elsewhere (a passage quoted from the panel beside the chat) show in the open box at once
  useEffect(() => {
    const on = () => setState({ key, text: kept.get(key) ?? stored(key) })
    addEventListener(`draft:${key}`, on)
    return () => removeEventListener(`draft:${key}`, on)
  }, [key])
  return [text, setText] as const
}

// what the page itself put in a draft (a suggestion, a passage asked about): not words you typed
const given = new Map<string, string[]>()
export const give = (key: string, text: string) => void given.set(key, [...(given.get(key) ?? []), text.trim()])
/** The words of `text` you typed yourself, as it is sent: what the page put in this draft is taken out, and forgotten. */
export function typedBy(key: string, text: string): string {
  const own = (given.get(key) ?? []).reduce((t, g) => t.replace(g, () => ''), text).trim()
  given.delete(key)
  return own
}

/** Add to a PR's or ticket's draft from outside its box: a quoted passage, then a blank line to write under it. */
export function appendDraft(key: string, add: string) {
  give(key, add)
  const now = kept.get(key) ?? stored(key)
  const v = `${now.trim() ? `${now.trimEnd()}\n\n` : ''}${add}`
  kept.set(key, v)
  try {
    sessionStorage.setItem(`draft:${key}`, v)
  } catch {
    /* private window */
  }
  dispatchEvent(new CustomEvent(`draft:${key}`))
}
