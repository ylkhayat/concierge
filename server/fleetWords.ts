// What is said when machines keep work waiting: short, since it is read in a notice and in a row of Setup. Pure.
import { loginText } from './providers.ts'

const and = (l: readonly string[]) => (l.length < 2 ? (l[0] ?? '') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`)

/** The repositories no machine can work on, those held by the same thing said together (machines.ts route's `why`). */
export function placementSays(held: readonly { repo: string; why?: string }[]) {
  if (!held.length) return undefined
  const by = new Map<string, string[]>()
  for (const { repo, why = '' } of held) {
    // (the reason first: a notice shows the first lines)
    const says = why.startsWith(`${repo} `)
      ? why
          .slice(repo.length + 1)
          .replace(/^is(?:n't| )/, (m) => (m === 'is ' ? '' : 'not'))
          .trim()
      : why
    by.set(says, [...(by.get(says) ?? []), repo.split('/')[1] ?? repo])
  }
  const names = [...by.values()].flat()
  return {
    title: `No machine can work on ${names.length === 1 ? names[0] : `${names.length} repositories`}`,
    text: `${[...by].map(([says, l]) => `${says[0].toUpperCase()}${says.slice(1)}: ${and(l)}`).join('. ')}. Their work waits.`,
  }
}

export type OtherLogin = { label: string; login: string; on: readonly (readonly [machine: string, who: string])[] }
/** A machine that runs on the setup token because its sign-in ended: signed out, not signed in as someone else. */
export const signInEnded = (login: string, who: string) => login.startsWith('login:') && who.startsWith('token:')
/** The accounts that machines are not signed in to as themselves. */
export function otherLoginsSay(off: readonly OtherLogin[]) {
  if (!off.length) return undefined
  const ended = off.flatMap((a) => {
      const on = a.on.filter(([, who]) => signInEnded(a.login, who)).map(([m]) => m)
      return on.length ? [{ ...a, on }] : []
    }),
    others = off.flatMap((a) =>
      a.on
        .filter(([, who]) => !signInEnded(a.login, who))
        .map(([m, who]) => `${m} has ${a.label} signed in as ${loginText(who)}, not ${loginText(a.login)}`),
    )
  const text = [
    ...ended.map((a) => `Sign in to ${a.label} again on ${and(a.on)}, as ${loginText(a.login)}`),
    ...others,
    'Until then none of its work runs there',
  ].join('. ')
  const only = ended.length === 1 && !others.length ? ended[0] : undefined
  return only
    ? {
        title: `${only.label} is signed out on ${and(only.on)}`,
        text: `Sign in there again as ${loginText(only.login)}. None of its work runs there until then.`,
      }
    : `${text}.`
}
