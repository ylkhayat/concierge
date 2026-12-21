// A skill to open on the Skills page, asked for elsewhere (the Inbox's line for a ready plan): taken once it opens.
let wanted: string | undefined
const subs = new Set<() => void>()
export const openSkill = {
  want(name: string) {
    wanted = name
    for (const s of subs) s()
    dispatchEvent(new CustomEvent('concierge:go', { detail: 'skills' }))
  },
  take() {
    const n = wanted
    wanted = undefined
    return n
  },
  subscribe(f: () => void) {
    subs.add(f)
    return () => void subs.delete(f)
  },
}
