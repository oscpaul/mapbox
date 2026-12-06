import { useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import type { RapierRigidBody } from '@react-three/rapier'
import type { Map as MapboxMap } from 'mapbox-gl'

type Props = {
  bodyRef: React.RefObject<RapierRigidBody | null>
  map: MapboxMap | null
  targets: [number, number][]   // checkpoint spots in meters, visited in this order
  enabled: boolean
  speed?: number                // meters per second
  arriveRadius?: number         // how close counts as "arrived"
  onFinished?: () => void       // called once, after the last target
}

/** Walks the character in a straight line to each target in turn. Renders nothing. */
export default function Autopilot({
  bodyRef, map, targets, enabled, speed = 14, arriveRadius = 3, onFinished,
}: Props) {
  const invalidate = useThree((s) => s.invalidate)
  const next = useRef(0)          // which target we're heading to
  const finished = useRef(false)
  const wasEnabled = useRef(false)

  useFrame(() => {
    // switching on: start from the first target again
    if (enabled && !wasEnabled.current) {
      next.current = 0
      finished.current = false
    }
    wasEnabled.current = enabled

    const body = bodyRef.current
    if (!enabled || !body || finished.current) return

    const target = targets[next.current]
    if (!target) {
      // ran out of targets: stop and report
      finished.current = true
      body.setLinvel({ x: 0, y: body.linvel().y, z: 0 }, true)
      onFinished?.()
      return
    }

    const p = body.translation()
    const dx = target[0] - p.x
    const dz = target[1] - p.z
    const dist = Math.hypot(dx, dz)

    if (dist < arriveRadius) {
      next.current++                // arrived: aim at the next one on the following frame
    } else {
      body.setLinvel({ x: (dx / dist) * speed, y: body.linvel().y, z: (dz / dist) * speed }, true)
    }

    // canvas only draws on demand, so ask for the next frame
    invalidate()
    map?.triggerRepaint()
  })

  return null
}