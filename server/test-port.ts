// Imported by a test that loads the app, before it does: the app listens as soon as its parts are loaded (app/align.ts),
// and takes a free port the system hands out, never the usual one, which another test's app may hold
// (testPorts.test.ts fails on a test that forgets).
process.env.CONCIERGE_PORT = '0'
