
import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'

export default function Autopilot({ targets, bodyRef, enabled, onFinished }) 
{

  const next = useRef(0)
  const finished = useRef(false)

useFrame(() => {
    

if (!enabled) {
  finished.current = false
  next.current = 0
  return
}


const body = bodyRef.current
const target = targets[next.current]

if (!body) return

if (!target) {
  body.setLinvel({ x: 0, y: body.linvel().y, z: 0 }, true)   // stop dead

if ( !finished.current) {      // only if it hasn't been called yet
  finished.current = true     // flip the flag so the next frame skips this
  onFinished?.()              // runs once
}
return
}   

const p = body.translation()
const dx = target[0] - p.x
const dz = target[1] - p.z
const dist = Math.hypot(dx, dz)
if (dist < 3) {
  next.current++
  return
}
body.setLinvel({ x: (dx / dist) * 14, y: body.linvel().y, z: (dz / dist) * 14 }, true)


  })
//console.log(targets)
  return null

}