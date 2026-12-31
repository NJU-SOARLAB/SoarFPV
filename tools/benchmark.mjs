import {chromium} from '@playwright/test'
import {browserOptions} from './browser.mjs'
import {writeFile} from 'node:fs/promises'

const url=process.env.URL||'http://127.0.0.1:8787/soarfpv/'
const width=Number(process.env.WIDTH||1920),height=Number(process.env.HEIGHT||1080)
const cycles=Number(process.env.FRAMES||300)
const sites=process.argv.slice(2)
if(!sites.length)sites.push('hangar','field','sierra','docks')
const browser=await chromium.launch(browserOptions())
const runs=[]
try{
  for(const siteId of sites){
    const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1})
    page.on('pageerror',e=>console.error(e))
    page.on('console',msg=>{if(['warning','error'].includes(msg.type()))console.error(msg.text().slice(0,400))})
    await page.goto(url)
    const result=await page.evaluate(async options=>(await import('./tools/benchmark-client.mjs')).benchmark(options),
      {siteId,cycles,width,height,trace:!!process.env.TRACE})
    console.log(JSON.stringify({...result,raw:undefined}))
    runs.push(result)
    await page.close()
  }
  if(process.env.OUTPUT)await writeFile(process.env.OUTPUT,JSON.stringify({browser:browser.version(),unpaced:process.env.UNPACED==='1',runs},null,2)+'\n')
}finally{
  await browser.close()
}
