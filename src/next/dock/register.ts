// How a page binds the dock: a layout effect that publishes what the box is for it on every commit (the store drops what has
// not changed), and gives the box up when the page goes: unmounted, or hidden behind another (React ends a hidden Activity's
// effects), in the same commit in which the page now shown registers. So a switch between two kept-alive pages is one change
// for the dock, never an empty box in between (the cleanups of a commit run before its effects).
import { useLayoutEffect } from 'react'
import type { DockCtx } from './context.ts'
import { dock } from './store.ts'

export function useRegisterDock(ctx: DockCtx) {
  useLayoutEffect(() => dock.publish(ctx)) // every commit: the page's closures are new each render
  useLayoutEffect(() => () => dock.release(ctx.id), [ctx.id])
}
