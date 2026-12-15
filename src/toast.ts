// Toasts are for what you can't see where you are: an error, and a thing that happened elsewhere. A click's own result
// shows on its control (Btn, act.ts), so a caller whose success is already in sight passes { quiet: true } and nothing
// pops. The same message said again is one toast with a count, not a pile (a failing poll said it every few seconds).
import { toast as sonner } from 'sonner'

export type Tone = 'ok' | 'error'
export type Say = (msg: string, tone?: Tone, opts?: { quiet?: boolean; undo?: () => void }) => void

const counts = new Map<string, number>()
/** The count a message is at once said again (1 the first time), and forgotten when its toast goes. */
export const said = (key: string, m = counts) => {
  const n = (m.get(key) ?? 0) + 1
  m.set(key, n)
  return n
}

export const toast: Say = (msg, tone = 'ok', opts) => {
  if (opts?.quiet && tone === 'ok') return // an error is never quiet
  const key = `${tone}:${msg}`,
    n = said(key)
  const gone = () => {
    counts.delete(key)
  }
  // the same id: sonner changes the toast in place and restarts its time, instead of adding one
  // an error stays long enough to be read: it is a sentence, and what went wrong is not on the page
  ;(tone === 'ok' ? sonner.success : sonner.error)(n > 1 ? `${msg} (×${n})` : msg, {
    id: key,
    onDismiss: gone,
    onAutoClose: gone,
    duration: tone === 'ok' ? (opts?.undo ? 6000 : 4000) : 9000,
    ...(opts?.undo && { action: { label: 'Undo', onClick: opts.undo } }),
  })
}
/** How many show at once: the rest wait behind them. */
export const TOASTS_AT_ONCE = 3

/** Every Toaster's settings. Each toast shows whole, one above the other, and stays that way: stacked (sonner's
 *  default) the ones behind were cut to the front one's height, an error among them unreadable, and resting the
 *  pointer on them opened the pile, which grew over the page. Their look is the app's own (index.css). */
export const TOASTER = {
  expand: true,
  closeButton: true,
  gap: 8,
  visibleToasts: TOASTS_AT_ONCE,
  toastOptions: { className: 'font-sans' },
} as const
