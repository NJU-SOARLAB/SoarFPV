import { createServer, type ServerResponse } from 'node:http'
import { createReadStream,stat } from 'node:fs'
import { extname,resolve,sep } from 'node:path'
import { attachArena } from './arena'
import { makeArena } from '../src/world/site'
import { loadDEM } from './topography'

const dev=process.argv.includes('--dev')
const base='/soarfpv/'
const root=resolve(dev?'public':'dist/client')
const port=Number(process.env.PORT||8787)
const host=process.env.HOST||'127.0.0.1'
const mime:Record<string,string>={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.woff2':'font/woff2','.woff':'font/woff','.jpg':'image/jpeg','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml','.gz':'application/octet-stream','.hdr':'application/octet-stream','.glb':'model/gltf-binary','.txt':'text/plain','.json':'application/json'}
const fail=(res:ServerResponse,status=404)=>res.writeHead(status,{'Content-Type':'text/plain'}).end(status===404?'Not found':'Invalid request')
loadDEM(root)
const vite=dev?await (await import('vite')).createServer({server:{middlewareMode:true,hmr:false},appType:'spa'}):null
const server=createServer((req,res)=>{
  if(req.method!=='GET'&&req.method!=='HEAD')return fail(res,405)
  let path:string
  try{path=decodeURIComponent(new URL(req.url??'','http://localhost').pathname)}
  catch{return fail(res,400)}
  if(path==='/'||path==='/soarfpv')return res.writeHead(302,{Location:base}).end()
  if(path===base+'healthz')return res.writeHead(200,{'Content-Type':'text/plain','Cache-Control':'no-store'}).end('SoarFPV')
  if(vite)return vite.middlewares(req,res)
  if(!path.startsWith(base)||path.includes('\0'))return fail(res)
  const file=resolve(root,path.slice(base.length)||'index.html')
  const type=mime[extname(file)]
  if(!file.startsWith(root+sep)||!type)return fail(res)
  stat(file,(err,info)=>{
    if(err||!info.isFile())return fail(res)
    res.writeHead(200,{
      'Content-Type':type,
      'Content-Length':info.size,
      'Cache-Control':path.startsWith(base+'assets/')?'public, max-age=31536000, immutable':'no-cache',
      'X-Content-Type-Options':'nosniff',
      'Referrer-Policy':'no-referrer',
      'Content-Security-Policy':"default-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'self'; form-action 'none'",
      'Permissions-Policy':'microphone=(), camera=(), geolocation=(), gamepad=(self)',
    })
    if(req.method==='HEAD')return res.end()
    createReadStream(file).on('error',()=>res.destroy()).pipe(res)
  })
})
const closeArena=attachArena(server,makeArena)
server.listen(port,host,()=>console.log(`SoarFPV · http://${host}:${port}${base}`))
for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>{
  closeArena()
  server.close()
  void vite?.close()
})
