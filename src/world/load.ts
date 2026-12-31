import { hasDEM, registerDEM, type Locale } from './terrain'

export async function loadDEM(place:Locale){
  if(!place.dem||hasDEM(place.id))return
  const response=await fetch('./dem/'+place.id+'.gz')
  if(!response.ok||!response.body)throw new Error('地形下载失败，请重试')
  const decoded=response.body.pipeThrough(new DecompressionStream('gzip'))
  registerDEM(place.id,new Uint8Array(await new Response(decoded).arrayBuffer()))
}
