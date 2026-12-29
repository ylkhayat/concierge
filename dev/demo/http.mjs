// Stands in for node:http, so the mock's `http.createServer(handler).listen(port)` only keeps its handler (boot.mjs calls it).
// (getConnections: the mock asks who is still on it, to end by itself when nobody is: here that is the page)
const server = { handler: undefined, getConnections() {} }
export default {
  createServer(handler) {
    server.handler = handler
    return { listen: () => server, on: () => server, close() {} }
  },
}
export { server }
