import { createServer, type ServerResponse } from 'node:http'
import { clientFiles } from './client-files'
import { ARENA_PATH } from '../src/net/protocol'
import { resolve } from 'node:path'
import { attachArena } from './arena'
import { makeArena } from '../src/world/site'
import { loadDEM } from './topography'

const dev = process.argv.includes('--dev')
const base = '/soarfpv/'
const root = resolve(dev ? 'public' : 'dist/client')
const port = Number(process.env.PORT || 8787)
const host = process.env.HOST || '127.0.0.1'
const files = dev ? undefined : clientFiles(root)
const fail = (res: ServerResponse, status = 404) =>
  res.writeHead(status, { 'Content-Type': 'text/plain' }).end(status === 404 ? 'Not found' : 'Invalid request')
loadDEM(root)
const server = createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405)
  let path: string
  try {
    path = decodeURIComponent(new URL(req.url ?? '', 'http://localhost').pathname)
  } catch {
    return fail(res, 400)
  }
  if (path === '/' || path === '/soarfpv') return res.writeHead(302, { Location: base }).end()
  if (path === base + 'healthz')
    return res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }).end('SoarFPV')
  if (vite) return vite.middlewares(req, res)
  if (!path.startsWith(base) || path.includes('\0')) return fail(res)
  return files!(req, res, path.slice(base.length) || 'index.html')
})
// The middleware client's development socket must follow the chosen HTTP
// port (and any portal proxy). Never open a second, fixed listener.
const devSocket = '@dev'
const vite: import('vite').ViteDevServer | null = dev
  ? await (
      await import('vite')
    ).createServer({
      server: { middlewareMode: true, hmr: false, ws: { server, path: devSocket } },
      appType: 'spa',
    })
  : null
server.on('upgrade', (req, socket) => {
  const path = req.url?.split('?', 1)[0]
  if (path === ARENA_PATH) return
  if (
    dev &&
    path === base + devSocket &&
    ['vite-hmr', 'vite-ping'].includes(String(req.headers['sec-websocket-protocol']))
  )
    return
  socket.destroy()
})
const closeArena = attachArena(server, makeArena)
server.listen(port, host, () => console.log(`SoarFPV · http://${host}:${port}${base}`))
for (const signal of ['SIGTERM', 'SIGINT'])
  process.once(signal, () => {
    closeArena()
    server.close()
    void vite?.close()
  })
