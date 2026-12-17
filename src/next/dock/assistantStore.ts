// The app's one assistant card (assistant.ts createAssistant): one card, for the page it was asked on.
import { useSyncExternalStore } from 'react'
import { createAssistant } from './assistant.ts'

export const assistant = createAssistant()
export const useCard = () => useSyncExternalStore(assistant.subscribe, assistant.get, assistant.get)
