import { useEffect, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import mapboxgl from 'mapbox-gl'
import type { RapierRigidBody } from '@react-three/rapier'

type Props = {
  map: mapboxgl.Map | null
  body: React.RefObject<RapierRigidBody | null>
  origin: [number, number]
  active: boolean
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

export default function FirstPersonCamera({ map, body, origin, active }: Props) {

  const look = useRef({ bearing: 0, pitch: 80 })

  useFrame(() => {
    if (!active || !map) return

    const t = body.current?.translation()
    if (!t) return

    const o = mapboxgl.MercatorCoordinate.fromLngLat(origin, 0)
const s = o.meterInMercatorCoordinateUnits()

const cam = map.getFreeCameraOptions()
    cam.position = new mapboxgl.MercatorCoordinate(
      o.x + t.x * s,
      o.y + t.z * s,
      (t.y + 1.7) * s,
    )
cam.setPitchBearing(look.current.pitch, look.current.bearing)
    map.setFreeCameraOptions(cam)
    map.triggerRepaint()


  })



useEffect(() => {
  if (!map || !active) return
  const canvas = map.getCanvas()
  let dragging = false
canvas.addEventListener('contextmenu', e => e.preventDefault())
  const down = (e: MouseEvent) => {
if (e.button === 2) dragging = true
  }
  const up = () => {
    dragging = false
  }
  const move = (e: MouseEvent) => {
    if (!dragging) return
    look.current.bearing += e.movementX * 0.2
    look.current.pitch = clamp(look.current.pitch - e.movementY * 0.2, 20, 85)
  }

  canvas.addEventListener('mousedown', down)
  window.addEventListener('mouseup', up)
  window.addEventListener('mousemove', move)
  return () => {
    canvas.removeEventListener('mousedown', down)
    window.removeEventListener('mouseup', up)
    window.removeEventListener('mousemove', move)
  }
}, [map, active])


const wasActive = useRef(false)

useEffect(() => {
  if (!map) return
  if (wasActive.current && !active) {
    map.easeTo({ zoom: 17.5, pitch: 55, duration: 800 })
  }
  wasActive.current = active
}, [active, map])

  return null
}