// Stands in for node:http, so the mock's `http.createServer(handler).listen(port)` only keeps its handler (boot.mjs calls it).
const server = { handler: undefined }
export default {
  createServer(handler) {
    server.handler = handler
    return { listen: () => server, on: () => server, close() {} }
  },
}
export { server }
