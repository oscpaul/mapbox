import { useEffect, useMemo, useRef, useState } from 'react'

import { useFrame } from '@react-three/fiber'
import type { RapierRigidBody } from '@react-three/rapier'
import type { Map as MapboxMap } from 'mapbox-gl'
import type { BuildingColliderManager } from '../physics/BuildingColliderManager'

import { DoubleSide, type Group, type Mesh, type MeshBasicMaterial } from 'three'


export type Checkpoint = {
  id: string
  xz?: [number, number]        // meters from the Coordinates origin
  lngLat?: [number, number]    // or lng/lat (needs the `project` prop)
}

type Props = {
  bodyRef: React.RefObject<RapierRigidBody | null>
  map: MapboxMap | null
  points: Checkpoint[]
  project?: (lngLat: [number, number]) => [number, number]
  managerRef: React.RefObject<BuildingColliderManager | null>
  clickedIds: (string | number)[]
  radius?: number
  lightRadius?: number
  alwaysAnimate?: boolean
  onEnter?: (id: string) => void
}


function Splash({ x, z, radius, onDone }: { x: number; z: number; radius: number; onDone: () => void }) {
  const mesh = useRef<Mesh>(null)
  const start = useRef(performance.now() / 1000)

  useFrame(() => {
    const m = mesh.current
    if (!m) return
    const k = Math.min(1, (performance.now() / 1000 - start.current) / 1.3)
    m.scale.setScalar(radius * (1 + k * 4.5))
    ;(m.material as MeshBasicMaterial).opacity = 1 - k
    if (k >= 1) onDone()
  })

  return (
    <mesh ref={mesh} position={[x, 0.4, z]} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[0.9, 1, 64]} />
      <meshBasicMaterial color="#6dffb0" transparent side={DoubleSide} depthWrite={false} />
    </mesh>
  )
}

export default function CheckpointMarkers({ bodyRef, map, points, project, managerRef, clickedIds, radius = 8, lightRadius = 12, onEnter }: Props) {
  const placed = useMemo(
    () =>
      points.flatMap((p) => {
        const xz = p.xz ?? (p.lngLat && project ? project(p.lngLat) : null)
        return xz ? [{ id: p.id, x: xz[0], z: xz[1] }] : []
      }),
    [points, project],
  )

const lightNear = (x: number, z: number) => {
  const mgr = managerRef.current
  if (!mgr) return
  const clicked = clickedIds.map(String)
  for (const b of mgr.nearbyFootprints(x, z, lightRadius)) {
  const id = String(b.featureId)
  const hit = clicked.some((k) => k === id || k.split(/\D+/).includes(id))
  if (hit && map) {
    map.setFeatureState(
      { source: 'composite', sourceLayer: 'building', id: b.featureId! },
      { glow: 1 },
    )
  }
}
map?.triggerRepaint()
}

useEffect(() => {
  visited.current.forEach((v) => lightNear(v.x, v.z))
}, [clickedIds]) // eslint-disable-line react-hooks/exhaustive-deps

const [done, setDone] = useState<string[]>([])
const group = useRef<Group>(null)
const [splashes, setSplashes] = useState<string[]>([])

const visited = useRef<{ x: number; z: number }[]>([])

useFrame(() => {
  const p = bodyRef.current?.translation()
  if (!p) return

  for (const m of placed) {
    if (done.includes(m.id)) continue
    if (p.y < 6 && Math.hypot(p.x - m.x, p.z - m.z) < radius) {
      setDone((d) => [...d, m.id])
setSplashes((s) => [...s, m.id])
onEnter?.(m.id)
lightNear(m.x, m.z)
visited.current.push({ x: m.x, z: m.z })

    }
  }
})

useFrame(({ invalidate }) => {
  const t = performance.now() / 1000
  group.current?.children.forEach((disc, i) => {
    disc.scale.setScalar(1 + Math.sin(t * 3 + i) * 0.2)
  })
  invalidate()
  map?.triggerRepaint()
})

  return (
<group ref={group}>
      {placed.map((p) => (
        <mesh key={p.id} position={[p.x, 0.35, p.z]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[radius, 48]} />
<meshBasicMaterial color={done.includes(p.id) ? '#6dffb0' : '#3ef0ff'} transparent opacity={0.6} />
        </mesh>
      ))}
{placed
  .filter((p) => done.includes(p.id))
  .map((p) => (
     <Splash
      key={p.id}
      x={p.x}
      z={p.z}
      radius={radius}
      onDone={() => setSplashes((s) => s.filter((id) => id !== p.id))}
    />
  ))}
    </group>
  )
}