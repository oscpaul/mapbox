import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import type { RapierRigidBody } from '@react-three/rapier'
import type { Map as MapboxMap } from 'mapbox-gl'
import type { BuildingColliderManager } from '../physics/BuildingColliderManager'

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
  clickedIds: (string | number)[]   // Mapbox feature ids of buildings you've clicked
  radius?: number                   // circle radius in meters (also the trigger distance)
  lightRadius?: number              // meters from checkpoint to a building's nearest wall
  alwaysAnimate?: boolean           // keep drawing frames even when standing still (off by default)
  onEnter?: (id: string) => void
}

const Y = 0.35
const CYAN = 0x3ef0ff
const GREEN = 0x6dffb0

function checkTexture(color: string, done: boolean) {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')!
  g.beginPath()
  g.arc(128, 128, 120, 0, Math.PI * 2)
  g.fillStyle = done ? 'rgba(40,200,120,.9)' : 'rgba(10,30,50,.85)'
  g.fill()
  g.lineWidth = 10
  g.strokeStyle = color
  g.stroke()
  g.lineWidth = 26
  g.lineCap = g.lineJoin = 'round'
  g.strokeStyle = done ? '#fff' : color
  g.beginPath()
  g.moveTo(70, 134)
  g.lineTo(112, 174)
  g.lineTo(188, 86)
  g.stroke()
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

const glowMat = (color: number, opacity: number) =>
  new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, depthWrite: false, toneMapped: false,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  })
const flat = <T extends THREE.Object3D>(o: T) => { o.rotation.x = -Math.PI / 2; return o }
const ease = (k: number) => 1 - Math.pow(1 - Math.min(Math.max(k, 0), 1), 3)
const clamp01 = (k: number) => Math.min(Math.max(k, 0), 1)
const nowSec = () => performance.now() / 1000

type Mk = {
  id: string; x: number; z: number; phase: number
  group: THREE.Group
  disc: THREE.Mesh; discMat: THREE.MeshBasicMaterial
  ring: THREE.Mesh; spin: THREE.Group
  ripples: THREE.Mesh[]; beacon: THREE.Mesh
  done: boolean; doneAt: number
}
type Fx = (t: number) => boolean // return false when finished
type Ramp = { fid: string | number; t0: number }

export default function CheckpointMarkers({
  bodyRef, map, points, project, managerRef, clickedIds,
  radius = 8, lightRadius = 12, alwaysAnimate = false, onEnter,
}: Props) {
  const invalidate = useThree((s) => s.invalidate)
  const root = useRef<THREE.Group>(null)
  const tickRef = useRef<(() => void) | null>(null)
  useFrame(() => tickRef.current?.()) // runs on every frame r3f draws

  // latest props, readable from the animation loop without restarting it
  const latest = useRef({ map, managerRef, clickedIds, lightRadius, alwaysAnimate, onEnter, invalidate })
  latest.current = { map, managerRef, clickedIds, lightRadius, alwaysAnimate, onEnter, invalidate }

  const st = useRef({
    markers: [] as Mk[],
    fx: [] as Fx[],
    ramps: [] as Ramp[],
    lit: new Set<string>(),
    visited: [] as { id: string; x: number; z: number }[],
  })

  const placed = useMemo(
    () =>
      points.flatMap((p) => {
        const xz = p.xz ?? (p.lngLat && project ? project(p.lngLat) : null)
        return xz ? [{ id: p.id, x: xz[0], z: xz[1] }] : []
      }),
    [points, project],
  )

  const wake = () => {
    latest.current.invalidate()
    latest.current.map?.triggerRepaint()
  }




  // ---- building lighting: clicked buildings with a wall near this checkpoint --------------------
  const lightNear = (id: string, x: number, z: number) => {
    const { map: m, managerRef: mr, clickedIds: ids, lightRadius: lr } = latest.current
    const mgr = mr.current
    if (!m || !mgr) return
    const clickedList = ids.map(String)
    const matches = (fid: string | number | null) => {
      if (fid == null) return false
      const f = String(fid)
      return clickedList.some((k) => k === f || k.split(/\D+/).includes(f))
    }
    const near = mgr.nearbyFootprints(x, z, lr)
    console.log(`[checkpoint ${id}] ${near.length} buildings within ${lr}m, ${clickedList.length} clicked ids`)
    for (const b of near) {
      const hit = matches(b.featureId)
      console.log(`  id=${String(b.featureId)} wall=${b.distance.toFixed(1)}m ${hit ? 'LIGHT' : 'not clicked'}`)
      if (hit && !st.current.lit.has(String(b.featureId))) {
        st.current.lit.add(String(b.featureId))
        st.current.ramps.push({ fid: b.featureId!, t0: nowSec() })
      }
    }
    wake()
  }

  // clicked a building AFTER visiting a checkpoint: re-check those checkpoints
  useEffect(() => {
    st.current.visited.forEach((v) => lightNear(v.id, v.x, v.z))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clickedIds])


useEffect(() => {
  if (alwaysAnimate) wake()
}, [alwaysAnimate])


  // ---- build the markers + run the animation loop ------------------------------------------------
  useEffect(() => {
    const group = root.current
    if (!group) return
    const S = st.current
    S.markers = []
    S.fx = []
    S.ramps = []
    S.visited = []

    const texIdle = checkTexture('#3ef0ff', false)
    const texDone = checkTexture('#6dffb0', true)

    const kill = (o: THREE.Mesh | THREE.Points) => {
      group.remove(o)
      o.geometry.dispose()
      ;(o.material as THREE.Material).dispose()
    }

    // ---- idle look: disc, breathing ring, rotating arcs, two ripples, tall glow pole
    for (const p of placed) {
      const g = new THREE.Group()
      g.position.set(p.x, Y, p.z)

      const discMat = new THREE.MeshBasicMaterial({ map: texIdle, transparent: true, depthWrite: false, toneMapped: false })
      const disc = flat(new THREE.Mesh(new THREE.CircleGeometry(1, 48), discMat))
      disc.scale.setScalar(radius)

      const ring = flat(new THREE.Mesh(new THREE.RingGeometry(1.12, 1.3, 64), glowMat(CYAN, 0.8)))
      ring.position.y = 0.02

      const spinFlat = new THREE.Group()
      spinFlat.rotation.x = -Math.PI / 2
      spinFlat.position.y = 0.03
      const spin = new THREE.Group()
      spin.scale.setScalar(radius)
      for (let i = 0; i < 3; i++) {
        spin.add(new THREE.Mesh(
          new THREE.RingGeometry(1.45, 1.6, 24, 1, (i * 2 * Math.PI) / 3, Math.PI / 3),
          glowMat(CYAN, 0.9),
        ))
      }
      spinFlat.add(spin)

      const ripples = [0, 1].map(() => {
        const r = flat(new THREE.Mesh(new THREE.RingGeometry(0.96, 1, 64), glowMat(CYAN, 0.6)))
        r.position.y = 0.04
        return r
      })

      const beacon = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.2, radius * 0.2, 50, 16, 1, true), glowMat(CYAN, 0.3))
      beacon.position.y = 25

      g.add(disc, ring, spinFlat, ...ripples, beacon)
      group.add(g)
      S.markers.push({
        id: p.id, x: p.x, z: p.z, phase: Math.random() * 6,
        group: g, disc, discMat, ring, spin, ripples, beacon, done: false, doneAt: 0,
      })
    }

    // ---- the splash: rings + flash + beam + sparks (all time-based) -----------------------------
    const splash = (x: number, z: number) => {
      const T0 = nowSec()
      const f = radius / 2.5

      for (let i = 0; i < 3; i++) {
        const m = flat(new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 64), glowMat(GREEN, 1)))
        m.position.set(x, Y + 0.05, z)
        m.visible = false
        group.add(m)
        S.fx.push((t) => {
          const k = (t - T0 - i * 0.15) / 1.3
          if (k < 0) return true
          m.visible = true
          m.scale.setScalar(radius * (1 + ease(k) * 4.5))
          ;(m.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - k)
          if (k >= 1) { kill(m); return false }
          return true
        })
      }

      const flash = flat(new THREE.Mesh(new THREE.CircleGeometry(1, 48), glowMat(0xffffff, 0.9)))
      flash.position.set(x, Y + 0.06, z)
      group.add(flash)
      S.fx.push((t) => {
        const k = (t - T0) / 0.5
        flash.scale.setScalar(radius * (1 + ease(k) * 2))
        ;(flash.material as THREE.MeshBasicMaterial).opacity = 0.9 * Math.pow(1 - clamp01(k), 2)
        if (k >= 1) { kill(flash); return false }
        return true
      })

      const beam = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.45, radius * 0.45, 100, 32, 1, true), glowMat(GREEN, 0.9))
      group.add(beam)
      S.fx.push((t) => {
        const k = (t - T0) / 1.5
        const rise = ease(k / 0.18)
        beam.scale.set(1 - ease(k) * 0.85, Math.max(0.001, rise), 1 - ease(k) * 0.85)
        beam.position.set(x, Y + 50 * rise, z)
        ;(beam.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - clamp01((k - 0.2) / 0.8))
        if (k >= 1) { kill(beam); return false }
        return true
      })

      const N = 220
      const pos = new Float32Array(N * 3)
      const vel: number[][] = []
      for (let i = 0; i < N; i++) {
        pos.set([x, Y, z], i * 3)
        const a = Math.random() * Math.PI * 2
        const s = (4 + Math.random() * 10) * f
        vel.push([Math.cos(a) * s, (14 + Math.random() * 18) * f, Math.sin(a) * s])
      }
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
      const pts = new THREE.Points(geo, new THREE.PointsMaterial({
        color: 0xbfffe0, size: 1.1 * f, transparent: true, depthWrite: false, toneMapped: false,
        blending: THREE.AdditiveBlending,
      }))
      pts.frustumCulled = false
      group.add(pts)
      let last = T0
      S.fx.push((t) => {
        const dt = Math.min(t - last, 0.05)
        last = t
        for (let i = 0; i < N; i++) {
          vel[i][1] -= 45 * f * dt
          pos[i * 3] += vel[i][0] * dt
          pos[i * 3 + 1] = Math.max(Y, pos[i * 3 + 1] + vel[i][1] * dt)
          pos[i * 3 + 2] += vel[i][2] * dt
        }
        geo.attributes.position.needsUpdate = true
        ;(pts.material as THREE.PointsMaterial).opacity = Math.max(0, 1 - (t - T0) / 2)
        if (t - T0 > 2) { kill(pts); return false }
        return true
      })
    }

    // ---- per-frame update (called from useFrame; keeps itself alive via wake()) ------------------
    const tick = () => {
      const t = nowSec()
      const L = latest.current
      const p = bodyRef.current?.translation()
      let animating = L.alwaysAnimate

      for (const m of S.markers) {
        if (!m.done) {
          const w = t * 3 + m.phase
          m.ring.scale.setScalar(radius * (1 + Math.sin(w) * 0.08))
          ;(m.ring.material as THREE.MeshBasicMaterial).opacity = 0.65 + Math.sin(w) * 0.3
          m.disc.scale.setScalar(radius * (1 + Math.sin(w) * 0.04))
          m.spin.rotation.z = t * 1.2 + m.phase
          m.ripples.forEach((r, i) => {
            const k = (((t + m.phase + i * 1.0) % 2.0) + 2.0) % 2.0 / 2.0
            r.scale.setScalar(radius * (1.0 + k * 1.6))
            ;(r.material as THREE.MeshBasicMaterial).opacity = 0.7 * Math.pow(1 - k, 1.5)
          })
          ;(m.beacon.material as THREE.MeshBasicMaterial).opacity = 0.28 + Math.sin(w * 0.7) * 0.1

          if (p) {
            const d = Math.hypot(p.x - m.x, p.z - m.z)
            // p.y < 6: ignore while the character is still falling in from its spawn height
            if (p.y < 6 && d < radius) {
              m.done = true
              m.doneAt = t
              m.discMat.map = texDone
              m.discMat.needsUpdate = true
              ;(m.ring.material as THREE.MeshBasicMaterial).color.set(GREEN)
              ;(m.ring.material as THREE.MeshBasicMaterial).opacity = 0.9
              m.ring.scale.setScalar(radius)
              m.spin.visible = false
              m.ripples.forEach((r) => (r.visible = false))
              m.beacon.visible = false
              splash(m.x, m.z)
              S.visited.push({ id: m.id, x: m.x, z: m.z })
              lightNear(m.id, m.x, m.z)
              L.onEnter?.(m.id)
            }
          }
        } else {
          const k = (t - m.doneAt) / 0.5
          if (k < 1) { m.disc.scale.setScalar(radius * (1 + 0.4 * Math.sin(Math.PI * k))); animating = true }
          else m.disc.scale.setScalar(radius)
        }
      }

      // splash effects
      for (let i = S.fx.length - 1; i >= 0; i--) if (!S.fx[i](t)) S.fx.splice(i, 1)
      if (S.fx.length) animating = true

      // building glow ramps: flash to white, settle to gold
      for (let i = S.ramps.length - 1; i >= 0; i--) {
        const r = S.ramps[i]
        const e = t - r.t0
        const glow = e < 0.3 ? (e / 0.3) * 0.6 : 0.6 + Math.min((e - 0.3) / 0.8, 1) * 0.4
        const target = { source: 'composite', sourceLayer: 'building', id: r.fid }
        if (e >= 1.1) {
          L.map?.setFeatureState(target, { glow: 1, lit: true })
          S.ramps.splice(i, 1)
        } else {
          L.map?.setFeatureState(target, { glow })
        }
        animating = true
      }

      if (animating) wake()
    }
    tickRef.current = tick


    return () => {
      tickRef.current = null
      group.traverse((o) => {
        const m = o as THREE.Mesh
        if (m.geometry) m.geometry.dispose()
        if (m.material) (m.material as THREE.Material).dispose()
      })
      group.clear()
      texIdle.dispose()
      texDone.dispose()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placed, radius, bodyRef])

  return <group ref={root} />
}