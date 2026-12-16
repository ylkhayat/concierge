// HTTPS echo server for the spike: prints one JSON line per request (host + Authorization header it received)
import https from 'node:https'
import fs from 'node:fs'
https
  .createServer(
    { key: fs.readFileSync('/spike/pki/srv.key'), cert: fs.readFileSync('/spike/pki/srv.crt') },
    (req, res) => {
      console.log(JSON.stringify({ host: req.headers.host, authorization: req.headers.authorization ?? null }))
      res.end(`echo-server saw host=${req.headers.host} authorization=${req.headers.authorization}\n`)
    },
  )
  .listen(8443, '0.0.0.0', () => console.log('listening'))
