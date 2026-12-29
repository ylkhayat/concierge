// First import of the demo: the mock (dev/preview/mock.mjs) reads process.env as it loads, and there is no process in a browser.
globalThis.process = {
  env: {
    NODE_ENV: 'production',
    MOCK_LIST: '12',
    MOCK_MS: '120',
    MOCK_REPLY_MS: '1400',
    MOCK_READS: '1',
    MOCK_DOCS: '1',
  },
  argv: [],
  on() {},
  cwd: () => '/',
}
// the skill checks size a text by its bytes
globalThis.Buffer ??= { byteLength: (text) => new TextEncoder().encode(text).length }
// the new design, Basic, as a first visit sees it; a page at /inbox so the app's own addresses work in the frame
try {
  localStorage.setItem('design', 'next')
  localStorage.setItem('role', 'developer')
} catch {}
// (?at=/running: the page around the frame asks for another one)
const at = new URLSearchParams(location.search).get('at')
if (/\.html$/.test(location.pathname)) history.replaceState(null, '', at && /^\/[a-z]/.test(at) ? at : '/inbox')
