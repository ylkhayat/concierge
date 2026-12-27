// An open tab keeps running the code it loaded, so a fix that was deployed meanwhile never reached it. Now and then
// (and when you come back to the tab) it compares the page's script with the one the server serves now: a hidden tab
// reloads by itself; one you are looking at is told, and reloads when you say so. A tab that asks for a file of its
// own build and misses it (an update took it away) reloads at once. Drafts survive (draft.ts); over words that are
// kept nowhere (unsaved.ts) no tab reloads by itself: it is told.
import { useEffect, useState } from 'react'
import { useArm } from './arm.tsx'
import { moveOn, unsaved } from './unsaved.ts'

const SCRIPT = /\/assets\/index-[\w-]+\.js/,
  META = /name="deck-version" content="([^"]+)"/,
  LEFT = 'fresh:left' // the build this tab last left by itself
const mine = () => [...document.scripts].map((s) => s.src.match(SCRIPT)?.[0]).find(Boolean)

const NEWER = 'fresh:newer'
const tell = (version = '') => void dispatchEvent(new CustomEvent(NEWER, { detail: version }))

/** Reload onto a newer build known to be in; with words that would be lost, say it is there instead. */
export const takeNewer = () => (unsaved() ? tell() : location.reload())

/** Look at what is served now, and move on to it: by itself where `may` says so. */
async function look(may: () => boolean) {
  const loaded = mine()
  if (!loaded) return // the dev server: nothing to compare
  const html = await fetch('/', { cache: 'no-store' }).then(
    (r) => r.text(),
    () => '',
  )
  let left: string | undefined
  try {
    left = sessionStorage.getItem(LEFT) ?? undefined
  } catch {
    left = loaded // nothing can be remembered here: never by itself
  }
  const next = moveOn({ loaded, served: html.match(SCRIPT)?.[0], left, may: may(), unsaved: unsaved() })
  if (next === 'tell') tell(html.match(META)?.[1])
  if (next !== 'reload') return
  sessionStorage.setItem(LEFT, loaded)
  location.reload()
}

/** A part of the page that could not be loaded (Vite says so): when an update took its file away, move to the new build. */
export const onMissingPart = () => addEventListener('vite:preloadError', () => void look(() => true))

/** The version deployed when it is newer than the one this tab runs ('' when it can't tell which), else undefined. */
export function useNewVersion() {
  const [newer, setNewer] = useState<string>()
  useEffect(() => {
    const check = () => void look(() => document.hidden)
    const told = (e: Event) => setNewer((e as CustomEvent<string>).detail)
    const t = setInterval(check, 2 * 60_000)
    addEventListener('visibilitychange', check)
    addEventListener(NEWER, told)
    return () => {
      clearInterval(t)
      removeEventListener('visibilitychange', check)
      removeEventListener(NEWER, told)
    }
  }, [])
  return newer
}

/** The Reload button of the bar that says so: over words a reload would lose, the first press says it and a second does it. */
export function useReload() {
  const { armed, arm } = useArm(6000)
  return { warned: !!armed, press: () => (unsaved() ? arm('reload', () => location.reload()) : location.reload()) }
}
