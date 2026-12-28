// A surface that is moved to show things (the Codebase map, panned and scaled; the Board, whose pages turn) is a CAMERA, and says so here. A guide's
// cursor (Cursor.tsx) asks the camera its step is in to show it, and then goes where the step WILL be: the map and the pointer
// leave together and arrive together, one move. The camera says when your own hand took it (a drag, the wheel, a pinch, a page turned): the
// guide then gives way at once, and offers the way back. Nothing here knows the Board; the Board knows nothing of guides.
export type PageRect = { left: number; top: number; width: number; height: number }
export type Camera = {
  /** the field it shows things in: what is outside it is not seen */
  root: Element
  /** the part of it an element is on, where it has several (the Board's pages): what stands around it is there */
  page?: (el: Element) => Element | null
  /** Bring an element of the field comfortably into view. Called again while under way, the move bends to the new place. */
  show: (el: Element) => void
  /** Where a rectangle of the page will be once the camera is at rest. */
  ahead: (r: PageRect) => PageRect
  /** The pace (follow.ts) of the move under way: the guide's pointer and the camera go as one. */
  pace: (p: number) => void
  /** Let go of it: it comes to rest where it is going by itself. */
  settle: () => void
  moving: () => boolean
}

const all = new Set<Camera>()
const subs = new Set<(c: Camera) => void>()
export const cameras = {
  /** A camera is there (its surface is mounted). Returns the way to take it away. */
  add(c: Camera) {
    all.add(c)
    return () => void all.delete(c)
  },
  /** The camera an element is shown by, if it is in one's field. */
  of: (el: Element | undefined | null): Camera | undefined => {
    if (el) for (const c of all) if (c.root.contains(el)) return c
  },
  /** Said by a camera: your own hand moved it. */
  took(c: Camera) {
    for (const f of subs) f(c)
  },
  onTook(f: (c: Camera) => void) {
    subs.add(f)
    return () => void subs.delete(f)
  },
}
