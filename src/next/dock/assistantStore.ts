// The app's guides (guides.ts) and the one assistant card that is drawn: the card of the guide that is shown. A guide that
// is not shown keeps its own card (its answer still arrives); it is on screen again when the person goes to its seat.
import { useSyncExternalStore } from 'react'
import { cursor } from '../cursor/cursor.ts'
import { createGuides } from './guides.ts'

export const guides = createGuides(cursor)
/** The card on screen: the shown guide's. Stop and Close are that guide's. */
export const assistant = {
  get: () => guides.shown()?.card.get(),
  subscribe: guides.subscribe,
  stop: () => guides.shown()?.card.stop() ?? false,
  close: () => guides.shown()?.card.close() ?? false,
}
export const useCard = () => useSyncExternalStore(assistant.subscribe, assistant.get, assistant.get)
export const useGuides = () => useSyncExternalStore(guides.subscribe, guides.get, guides.get)
