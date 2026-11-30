import { useEffect, useRef,useState} from 'react'
import { useRapier } from '@react-three/rapier'
import type { Map as MapboxMap } from 'mapbox-gl'
import { BuildingColliderManager, type BuildingColliderOptions } from './BuildingColliderManager'




type Props = Omit<BuildingColliderOptions, 'RAPIER' | 'world'> & {
  map: MapboxMap | null
  /** Called once the manager exists, so you can call setFocus(), on('add'), stats(), etc. */
  onReady?: (manager: BuildingColliderManager) => void
}

/**
 * Render inside <Physics>. Creates the manager for the current map + world, starts it, and disposes it
 * (removing every collider) on unmount. Options are read when the manager is created; change the `key`
 * prop to rebuild with new ones.
 */
export default function BuildingColliders({ map, onReady, ...opts }: Props) {
  const { rapier, world } = useRapier()
  const optsRef = useRef(opts)
  optsRef.current = opts
  const readyRef = useRef(onReady)
  readyRef.current = onReady


const addCount = useRef(0)

const removeCount = useRef(0)


 const [shown, setShown] = useState<
  {
    key: string; x: number; z: number
    vertices: Float32Array; indices: Uint32Array
    bounds: { minX: number; maxX: number; minZ: number; maxZ: number }
  }[]
>([])




  useEffect(() => {
    if (!map) return
    const manager = new BuildingColliderManager(map, {
      ...optsRef.current,
      RAPIER: rapier,
      world: world as unknown as BuildingColliderOptions['world'],
    })
    manager.start()




manager.on('add', (h) => {

 addCount.current++

  const t = h.body.translation()
setShown((s) => [
                    ...s,
                    {
                      key: h.key,
                      x: t.x,
                      z: t.z,
                      vertices: h.collider.vertices(),
                      indices: h.collider.indices()!,
bounds: h.bounds,
                    },
                  ])


                })

              
  manager.on('remove', (h) => {
  removeCount.current++

                  setShown((s) => s.filter((b) => b.key !== h.key))
                })






console.log('NEW manager created')
manager.setFocus({ x: 0, z: 0 })
    readyRef.current?.(manager)
    return () => manager.dispose()
  }, [map, rapier, world])

  return (

 



shown.map((b) => (
  <group key={b.key}>
    <mesh position={[b.x, 0, b.z]}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[b.vertices, 3]} />
        <bufferAttribute attach="index" args={[b.indices, 1]} />
      </bufferGeometry>
      <meshBasicMaterial color="lime" wireframe />
    </mesh>

    <mesh
      position={[(b.bounds.minX + b.bounds.maxX) / 2, 0.5, (b.bounds.minZ + b.bounds.maxZ) / 2]}
      rotation-x={-Math.PI / 2}
    >
      <planeGeometry args={[b.bounds.maxX - b.bounds.minX, b.bounds.maxZ - b.bounds.minZ]} />
      <meshBasicMaterial color="orange" wireframe />
    </mesh>
  </group>
))

  






)
}
