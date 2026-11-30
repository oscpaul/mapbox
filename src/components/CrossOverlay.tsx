import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { RapierRigidBody } from '@react-three/rapier'
import type { BuildingColliderManager } from './physics/BuildingColliderManager'

function roundedPolygon(pts: THREE.Vector2[], r: number) {
  const shape = new THREE.Shape()
  const n = pts.length
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n], cur = pts[i], next = pts[(i + 1) % n]
    const a = cur.clone().sub(prev).normalize()
    const b = cur.clone().sub(next).normalize()
    const start = cur.clone().sub(a.multiplyScalar(r))
    const end = cur.clone().sub(b.multiplyScalar(r))
    if (i === 0) shape.moveTo(start.x, start.y)
    else shape.lineTo(start.x, start.y)
    shape.quadraticCurveTo(cur.x, cur.y, end.x, end.y)
  }
  shape.closePath()
  return shape
}

type Props = {
  bodyRef: React.RefObject<RapierRigidBody | null>
  managerRef: React.RefObject<BuildingColliderManager | null>
  rotationRef: React.MutableRefObject<number> // radians, rotation about Y (xz plane)
  halfLength?: number
  halfWidth?: number
  radius?: number
}

export default function CrossOverlay({
  bodyRef, managerRef, rotationRef,
  halfLength = 60, halfWidth = 10, radius = 5, // radius must be < halfWidth
}: Props) {
  const group = useRef<THREE.Group>(null)

  const geometry = useMemo(() => {
    const h = halfWidth, L = halfLength
    const v = (x: number, y: number) => new THREE.Vector2(x, y)
    const pts = [
      v(h, L), v(-h, L), v(-h, h), v(-L, h), v(-L, -h), v(-h, -h),
      v(-h, -L), v(h, -L), v(h, -h), v(L, -h), v(L, h), v(h, h),
    ]
    return new THREE.ShapeGeometry(roundedPolygon(pts, radius), 16)
  }, [halfLength, halfWidth, radius])

  useFrame(() => {
    const g = group.current
    const t = bodyRef.current?.translation()
    if (!g || !t) return
    g.position.set(t.x, 0.3, t.z)
    g.rotation.y = rotationRef.current
    managerRef.current?.setCrossRotation(rotationRef.current)
  })

  return (
    <group ref={group}>
      <mesh geometry={geometry} rotation-x={-Math.PI / 2}>
        <meshBasicMaterial color="cyan" transparent opacity={0.25}
          side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
    </group>
  )
}