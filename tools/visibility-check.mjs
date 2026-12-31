// CPU reference for the GPU compactor. This module is loaded only by the
// development benchmark and is called strictly AFTER its timing window.
// Atomic appends have no ordering guarantee, so compare multisets, not rows.
const f32=async(renderer,attr)=>new Float32Array(await renderer.getArrayBufferAsync(attr))
const key=(m,i,c)=>{
  let s=m.subarray(i*16,i*16+16).join(',')
  if(c)s+=':'+c.subarray(i*4,i*4+3).join(',')
  return s
}
function reference(bounds,planes,band,eye){
  const accepted=[]
  for(let i=0;i<bounds.length;i+=4){
    const x=bounds[i],y=bounds[i+1],z=bounds[i+2],r=bounds[i+3]
    let d=Infinity
    for(const p of planes)d=Math.min(d,p.x*x+p.y*y+p.z*z+p.w+r)
    if(band){
      const dist=Math.hypot(x-eye.x,y-eye.y,z-eye.z)
      d=Math.min(d,dist-band.min,band.max-dist)
    }
    // GPU plane coefficients and sphere coordinates use f32. Within this
    // narrow strip both results are valid at the maps' kilometre scale.
    accepted.push(d>.002?1:d<-.002?-1:0)
  }
  return accepted
}

async function validate(renderer,b,mesh,n,planes,withColor,deep,eye){
  const ref=reference(b.bounds.array,planes,b.band,eye)
  const min=ref.filter(x=>x===1).length,max=ref.filter(x=>x!==-1).length
  if(n<min||n>max)throw Error('Visibility '+(withColor?'camera':'shadow')+': '+n+' outside '+min+'..'+max+' / '+ref.length)
  if(!deep||n===0)return
  const [models,colors]=await Promise.all([f32(renderer,mesh.instanceMatrix),withColor?f32(renderer,mesh.instanceColor):null])
  if(models.length!==16*ref.length||colors&&colors.length!==4*ref.length)throw Error('Unexpected storage alignment')
  const pool=new Map()
  for(let i=0;i<ref.length;i++){
    if(ref[i]===-1)continue
    const k=key(b.matrices.array,i,withColor?b.colors.array:null)
    const item=pool.get(k)??{min:0,max:0}
    item.max++
    if(ref[i]===1)item.min++
    pool.set(k,item)
  }
  for(let i=0;i<n;i++){
    const k=key(models,i,colors)
    const item=pool.get(k)
    if(!item||item.max===0)throw Error('Unexpected or duplicate instance in '+(withColor?'view':'shadow')+': '+k)
    item.max--;item.min--
  }
  for(const [k,item] of pool)if(item.min>0)throw Error('Missing instance: '+k)
}

export async function readVisibility(game,deep=false){
  const v=game.scene.decor.visibility
  const totals={batches:v.batches.length,draws:0,testedInstances:0,camera:0,shadow:0,triangles:0}
  await Promise.all(v.batches.map(async b=>{
    const a=new Uint32Array(await game.renderer.getArrayBufferAsync(b.args))
    for(let i=0;i<10;i++)if(i!==1&&i!==6&&a[i]!==b.args.array[i])throw Error('Corrupt indirect arguments')
    await validate(game.renderer,b,b.view,a[1],v.eye,true,deep,v.origin)
    if(b.caster)await validate(game.renderer,b,b.caster,a[6],v.light,false,deep,v.origin)
    else if(a[6]!==0)throw Error('Unexpected shadow count')
    totals.draws+=b.caster?2:1
    totals.testedInstances+=b.bounds.count
    totals.camera+=a[1]
    totals.shadow+=a[6]
    totals.triangles+=(a[0]*a[1]+a[5]*a[6])/3
  }))
  return totals
}

export async function checkTurns(game){
  const seen=[]
  const {camera,scene,renderer}=game
  for(let i=0;i<5;i++){
    camera.rotation.set(-.17,i*1.42,i*.07,'YXZ')
    camera.position.x+=scene.site.indoor?1:100
    camera.updateProjectionMatrix()
    scene.update(camera,0)
    scene.cull(renderer)
    const counts=await readVisibility(game,true)
    seen.push(counts.camera)
  }
  if(seen[0]>0&&new Set(seen).size===1)throw Error('Camera turns did not change visibility')
  return seen
}
