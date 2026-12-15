// Agent runs: starting them, following their stream, ending them, and the queue that decides which start.
// Its parts are in server/run/: base (shared words and state), sessions (one agent session per PR or ticket),
// orchestrator (accounts, the queue, the pump), oneRun (spawn and follow one process), prRuns (a PR's runs: review,
// chat, visuals, setup; and shutdown), execRuns (ticket runs). Everything they export is exported from here too, and
// each part's start-up work runs here, in this order.
export * from './run/base.ts'
export * from './run/sessions.ts'
export * from './run/orchestrator.ts'
export * from './run/oneRun.ts'
export * from './run/prRuns.ts'
export * from './run/execRuns.ts'

import { startRunBase } from './run/base.ts'
import { startOrchestrator } from './run/orchestrator.ts'
import { startPrRuns } from './run/prRuns.ts'
import { startExecRuns } from './run/execRuns.ts'

startRunBase()
startOrchestrator()
startPrRuns()
startExecRuns()
