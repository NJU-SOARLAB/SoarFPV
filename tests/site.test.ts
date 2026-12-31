import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { loadDEM } from '../server/topography'
import { fleet, supported } from '../src/sim/fleet'
import { places } from '../src/world/terrain'
import { passage, touchesGate } from '../src/world/course'
import { Site,makeArena } from '../src/world/site'
import { neutral } from '../src/sim/aero'
import { Grid } from '../src/world/objects'
loadDEM('public')
for(const place of places){
  test(place.id+': race, battle and cold spawn envelopes',()=>{
    const problems:string[]=[]
    for(const f of fleet){
      if(!supported(f,place.indoor))continue
      const site=new Site(place,f)
      const flights=[site.cold(),site.airborne()]
      for(let slot=0;slot<8;slot++)flights.push(site.battle(slot))
      for(const [i,s] of flights.entries()) {
        for(let j=0;j<36;j++)s.step(neutral(f))
        const obstacle=site.collision(s.pos,s.pos,.13)
        if(obstacle||s.fault)problems.push([f.id,'start '+i,obstacle||s.fault].join(' '))
      }
      site.activeCourse=true
      for(const [i,g] of site.gates.entries()){
        const a=g.center.clone().addScaledVector(g.axis,-1)
        const b=g.center.clone().addScaledVector(g.axis,1)
        assert.ok(passage(g,a,b))
        assert.equal(passage(g,b,a),false)
        a.y+=g.radius
        b.y+=g.radius
        assert.ok(touchesGate(g,a,b,.1))
        const error=site.collision(g.center,g.center,.25)
        if(error)problems.push(f.id+' gate '+i+' '+error)
        for(let slot=0;slot<8;slot++){
          const s=site.race(slot,i)
          for(let j=0;j<24;j++)s.step(neutral(f))
          if(s.fault)problems.push([f.id,'gate spawn',i,slot,s.fault].join(' '))
        }
      }
    }
    assert.deepEqual(problems,[])
  })
}
test('terrain blocks a shot, indoor maps block jets, no unsupported maps',()=>{
  const a=makeArena('field','spark5')!
  assert.ok(a.obstructed([0,-1,0],[0,-1,20]))
  assert.ok(!a.obstructed([0,5,0],[0,5,20]))
  assert.equal(makeArena('garage','turbine'),undefined)
  assert.equal(makeArena('invalid','whoop3'),undefined)
})
test('swept collision prevents tunnelling through a thin post',()=>{
  const g=new Grid([{x:0,y:1,z:0,w:1,h:2,d:.08}],4)
  assert.equal(g.test(new Vector3(0,1,-2),new Vector3(0,1,2),.1),true)
  assert.equal(g.test(new Vector3(.8,1,-2),new Vector3(.8,1,2),.1),false)
})
