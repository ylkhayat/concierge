// Imported first by worker.test.ts. ES imports run before the importing file's own statements, so setting
// DECK_BEAT_MS inside the test file came after worker.ts had already read it (beats stayed 10s, silence 45s, and the
// test took 50s). A module imported before worker.ts runs first and sets it in time.
process.env.DECK_BEAT_MS = '40' // beats every 40ms here, silence after 180ms
