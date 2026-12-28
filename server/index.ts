// first: the keys every machine shares go into the environment before any module reads it
// Its parts are in server/app/ (one module per concern); this file puts them together: everything they export is
// exported from here too, and each part's start-up work runs here, in this order.
export * from './app/core.ts'
export * from './app/webhookIntake.ts'
export * from './app/alertsFeed.ts'
export * from './app/ticketHandover.ts'
export * from './app/linked.ts'
export * from './app/works.ts'
export * from './app/scopeView.ts'
export * from './app/webhookSetup.ts'
export * from './app/ticketBoard.ts'
export * from './app/logins.ts'
export * from './app/drive.ts'
export * from './app/runs.ts'
export * from './app/selfCheck.ts'
export * from './app/answers.ts'
export * from './app/drivers.ts'
export * from './app/handoff.ts'
export * from './app/stackMoves.ts'
export * from './app/stream.ts'
export * from './app/align.ts'
export { allowClone, setupView, type SetupView } from './routes/setup.ts'
import { startCore } from './app/core.ts'
import { startWebhookIntake } from './app/webhookIntake.ts'
import { startAlertsFeed } from './app/alertsFeed.ts'
import { startTicketHandover } from './app/ticketHandover.ts'
import { startWorks } from './app/works.ts'
import { startScopeView } from './app/scopeView.ts'
import { startWebhookSetup } from './app/webhookSetup.ts'
import { startRuns } from './app/runs.ts'
import { startTicketBoard } from './app/ticketBoard.ts'
import { startLogins } from './app/logins.ts'
import { startDrive } from './app/drive.ts'
import { startConductor } from './conductorWire.ts'
import { startSelfCheck } from './app/selfCheck.ts'
import { startAnswers } from './app/answers.ts'
import { startDrivers } from './app/drivers.ts'
import { startHandoff } from './app/handoff.ts'
import { startStackMoves } from './app/stackMoves.ts'
import { startStream } from './app/stream.ts'
import { startSignals } from './app/signals.ts'
import { server, startAlign, stopServer } from './app/align.ts'
import { startFrontDesk } from './app/frontDesk.ts'
import { sweepStale } from './proc.ts'
import { startSettingsSync } from './settingsSync.ts'
import { guardProcess } from './unawaited.ts'

// (one that never got its port saves nothing: another server is at work on this state)
guardProcess(() => (server.listening ? void stopServer('crashed') : process.exit(1)))
// children a server that died without cleaning up left running (proc.ts): before anything starts new ones
sweepStale().then(
  (k) => k.length && console.warn(`swept ${k.length} leftover agent process group(s): ${k.join(', ')}`),
  () => {},
)
startCore()
startWebhookIntake()
startAlertsFeed()
startTicketHandover()
startWorks()
startScopeView()
startWebhookSetup()
startTicketBoard()
startRuns()
startLogins()
startDrive()
startConductor()
startSelfCheck()
startAnswers()
startDrivers()
startHandoff()
startStackMoves()
startFrontDesk()
startStream()
startSignals()
startAlign()
startSettingsSync()
