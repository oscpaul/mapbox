import Map from 'react-map-gl/mapbox'
import { Suspense, useRef, useState, useEffect, useCallback, useMemo } from 'react'
import { Canvas, Coordinates, coordsToVector3 } from 'react-three-map'
import { Physics, RigidBody, CuboidCollider, useAfterPhysicsStep } from '@react-three/rapier'
import type { Map as MapboxMap } from 'mapbox-gl'
import BuildingColliders from './physics/BuildingColliders'
import type { BuildingColliderManager } from './physics/BuildingColliderManager'
import Character from './components/Character'
import { Perf } from 'r3f-perf'
import Compass from './Compass'
import FirstPersonCamera from './components/FirstPersonCamera'
import CrossOverlay from './components/CrossOverlay'
import { saveClickedBuilding, loadClickedBuildings, buildingKey } from './saves'
import { useFrame } from '@react-three/fiber'




import mapboxgl from 'mapbox-gl'


import { Canvas as FiberCanvas, useThree } from '@react-three/fiber'
import { EffectComposer, Noise, Glitch, Vignette, ToneMapping } from '@react-three/postprocessing'
import { BlendFunction, GlitchMode, ToneMappingMode } from 'postprocessing'
import * as THREE from 'three'


import CheckpointMarkers, { type Checkpoint } from './components/CheckpointMarkers'

import { useControls, button } from 'leva'      // add `button` to your existing leva import
import Autopilot from './components/Autopilot'

import { findIntersections } from './findIntersections'




function MapQuad({ map }: { map: MapboxMap }) {
  const invalidate = useThree((s) => s.invalidate)
  const viewport = useThree((s) => s.viewport)
  const tex = useMemo(() => {
    const t = new THREE.CanvasTexture(map.getCanvas())
    t.colorSpace = THREE.SRGBColorSpace
    return t
  }, [map])

  useEffect(() => {
    const onRender = () => {
      tex.needsUpdate = true
      invalidate()
    }
    map.on('render', onRender)
    return () => { map.off('render', onRender) }
  }, [map, tex, invalidate])

  return (
    <mesh scale={[viewport.width, viewport.height, 1]}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial map={tex} toneMapped={false} />
    </mesh>
  )
}

function PostFX({ map, effect }: { map: MapboxMap; effect: string }) {
  return (
    <FiberCanvas
      orthographic
      frameloop={effect === 'glitch' ? 'always' : 'demand'}
      camera={{ position: [0, 0, 1], near: 0, far: 10 }}
      style={{ position: 'absolute', inset: 0, zIndex: 1, pointerEvents: 'none' }}
    >
      <MapQuad map={map} />

      {effect === 'noise' && (
        <EffectComposer key="noise">
          <Noise opacity={0.4} blendFunction={BlendFunction.OVERLAY} />
        </EffectComposer>
      )}
      {effect === 'glitch' && (
        <EffectComposer key="glitch">
          <Glitch mode={GlitchMode.SPORADIC} delay={[1.5, 3.5]} duration={[0.2, 0.6]} strength={[0.3, 1]} />
        </EffectComposer>
      )}
      {effect === 'vignette' && (
        <EffectComposer key="vignette">
          <Vignette offset={0.3} darkness={0.7} />
        </EffectComposer>
      )}
      {effect === 'tone mapping' && (
        <EffectComposer key="tone">
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        </EffectComposer>
      )}
    </FiberCanvas>
  )
}


const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN as string
const TOKEN = import.meta.env.VITE_MAPBOX_TOKEN
const ORIGIN: [number, number] = [-73.98475032704127, 40.7484]



function add3DBuildings(map: MapboxMap) {
  if (map.getLayer('3d-buildings')) return
  const labelLayerId = map
    .getStyle()
    ?.layers.find((l) => l.type === 'symbol' && l.layout?.['text-field'])?.id

  map.addLayer(
    {
      id: '3d-buildings',
      source: 'composite',
      'source-layer': 'building',
      filter: ['==', 'extrude', 'true'],
      type: 'fill-extrusion',
      minzoom: 15,
      paint: {

        
'fill-extrusion-color': [
  'interpolate', ['linear'], ['coalesce', ['feature-state', 'glow'], 0],
  0, '#e8e4dc',
  0.6, '#ffffff',
  1, '#ffd27a',
],

'fill-extrusion-height': ['get', 'height'],
        'fill-extrusion-base': ['get', 'min_height'],
        'fill-extrusion-opacity': 0.9,
      },
    },
    labelLayerId,
  )
}

function addSky(map: MapboxMap) {
  if (map.getLayer('sky')) return
  map.addLayer({
    id: 'sky',
    type: 'sky',
    paint: {
      'sky-type': 'atmosphere',
      'sky-atmosphere-sun': [0.0, 70.0], // [azimuth, altitude] in degrees
      'sky-atmosphere-sun-intensity': 10,
    },
  })
}


function addLights(map: MapboxMap) {
  map.setLights([
    {
      id: 'sun',
      type: 'directional',
      properties: {
        direction: [210, 35],      // [azimuth, polar angle]; lower polar = higher sun
        color: '#fff1d6',
        intensity: 1.0,            // max strength
        'cast-shadows': true,
        'shadow-intensity': 0.1,
      },
    },
    {
      id: 'ambient',
      type: 'ambient',
      properties: { color: '#8fa8d6', intensity: 0.25 }, // lower = more contrast
    },
  ])
}



function LoadingOverlay({ loaded }: { loaded: boolean }) {
  const [pct, setPct] = useState(0)
  const [hidden, setHidden] = useState(false)

  // creep toward 90% while waiting
  useEffect(() => {
    if (loaded) return
    const id = setInterval(() => setPct((p) => p + (90 - p) * 0.5), 100)
    return () => clearInterval(id)
  }, [loaded])

  // when loaded: snap to 100%, then fade out
  useEffect(() => {
    if (!loaded) return
    setPct(100)
    const t = setTimeout(() => setHidden(true), 50)
    return () => clearTimeout(t)
  }, [loaded])

  // safety net: never block the screen for more than 10s
  useEffect(() => {
    const t = setTimeout(() => setHidden(true), 10000)
    return () => clearTimeout(t)
  }, [])

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        background: '#000',
        zIndex: 10,
        opacity: hidden ? 0 : 1,
        transition: 'opacity .5s ease',
        pointerEvents: hidden ? 'none' : 'auto',
      }}
    >
      <div
        style={{
          position: 'absolute',
          top: '50%',
          width: '100%',
          height: 2,
          background: '#fff',
          transformOrigin: 'top left',
          transform: `scaleX(${pct / 100})`,
          transition: 'transform 0.03s',
        }}
      />
    </div>
  )
}










function StepCounter() {
  const steps = useRef(0)
  const frames = useRef(0)
  useAfterPhysicsStep(() => { steps.current++ })
  useFrame(() => { frames.current++ })
  useEffect(() => {
    const id = setInterval(() => {
    //  console.log(`physics steps/sec: ${steps.current}  frames/sec: ${frames.current}`)
      steps.current = 0
      frames.current = 0
    }, 1000)
    return () => clearInterval(id)
  }, [])
  return null
}










export default function App() {
  const managerRef = useRef<BuildingColliderManager | null>(null)
  const [map, setMap] = useState<MapboxMap | null>(null)



  const [origin, setOrigin] = useState<[number, number]>(ORIGIN)
  const [ready, setReady] = useState(true)
const project_ = useCallback(([lng, lat]: [number, number]): [number, number] => {
    const [x, , z] = coordsToVector3(
      { longitude: lng, latitude: lat },
      { longitude: origin[0], latitude: origin[1] },
    )
    return [x, z]
  }, [origin])






const characterBodyRef = useRef<RapierRigidBody | null>(null)



const [firstPerson, setFirstPerson] = useState(false)

// press V to toggle
useEffect(() => {
  const onKey = (e: KeyboardEvent) => {
    if (e.code === 'KeyV' && !(e.target instanceof HTMLInputElement)) {
      setFirstPerson((v) => !v)
    }
  }
  window.addEventListener('keydown', onKey)
  return () => window.removeEventListener('keydown', onKey)
}, [])

  const jumpTo = (lng: number, lat: number) => {
  if (!map) return
  console.log('1 jump start')
  managerRef.current?.dispose()
  managerRef.current = null
 // setShown([])
  setReady(false)
  map.jumpTo({ center: [lng, lat], zoom: 17.5, pitch: 55 })
  map.once('idle', () => {
    console.log('2 idle fired, remounting')
    setOrigin([lng, lat])
    setReady(true)
  })
}


useEffect(() => {
//  const t = setTimeout(() => console.log('App ref', characterBodyRef.current), 2000)
  return () => clearTimeout(t)
}, [])


useEffect(() => {
  if (!map) return

  // --- counters + spy ---
  let renders = 0
  let calls = 0
  let traces = 0
  const original = map.triggerRepaint.bind(map)

  map.triggerRepaint = () => {
    calls++
    if (traces < 6) {
      traces++
      console.log('caller:', new Error().stack)
    }
    original()
  }

  const onRender = () => {
    renders++
  }
  map.on('render', onRender)

  const id = setInterval(() => {
  
  //console.log(`renders/sec: ${renders}  triggerRepaint/sec: ${calls}`)
    renders = 0
    calls = 0
  }, 1000)

  // --- your click handler ---
  const onClick = (e: any) => {
    const hit = map.queryRenderedFeatures(e.point, { layers: ['3d-buildings'] })[0]

if (!hit) return


console.log('CLICK hit.id =', hit.id)
if (hit.id != null) setClickedIds((prev) => [...prev, hit.id!])



new mapboxgl.Popup()
  .setLngLat(e.lngLat)
.setText(`Height: ${hit.properties?.height} meters`)
  .addTo(map)
//   console.log('click', 'hit?', !!hit, 'id', hit?.id, 'manager?', !!managerRef.current)
    if (hit?.id != null) console.log(managerRef.current?.pick(hit.id))
  }
  map.on('click', onClick)

  // --- cleanup ---
  return () => {
    clearInterval(id)
    map.off('render', onRender)
    map.off('click', onClick)
    map.triggerRepaint = original
  }
}, [map])







useEffect(() => {
  if (!map) return


const onBuildingClick = async (e: any) => {
const hit = map.queryRenderedFeatures(e.point, { layers: ['3d-buildings'] })[0]
  if (!hit) return

const popup = new mapboxgl.Popup()
  .setLngLat(e.lngLat)
  .setText('Looking up address...')
  .addTo(map)

const { lng, lat } = e.lngLat
const url =
  `https://api.mapbox.com/search/geocode/v6/reverse` +
  `?longitude=${lng}&latitude=${lat}&types=address` +
 `&access_token=${MAPBOX_TOKEN}`
const res = await fetch(url)
const data = await res.json()
const address = data.features?.[0]?.properties?.full_address

popup.setText(address ?? 'No address found')


saveClickedBuilding({
  building_key: buildingKey(hit),
  lng,
  lat,
  height: Number(hit.properties?.height) || null,
  address: address ?? null,
})
}
map.on('click', onBuildingClick)

  return () => {
  map.off('click', onBuildingClick)
  }

}, [map])




useEffect(() => {
  if (!map) return
  let markers: mapboxgl.Marker[] = []
  let cancelled = false

  loadClickedBuildings().then((rows) => {
    if (cancelled) return

//console.log('saved building_keys:', rows.map((r) => r.building_key))
setClickedIds((prev) => [...prev, ...rows.map((r) => r.building_key)])


    console.log('my saved buildings', rows)
console.log(rows.map((r) => [r.lng, r.lat]))
    markers = rows.map((r) => {
  const marker = new mapboxgl.Marker()
    .setLngLat([r.lng, r.lat])
    .setPopup(
      new mapboxgl.Popup({ closeOnClick: false, closeButton: false, offset: 25 })
        .setText(`Clicked at ${new Date(r.created_at).toLocaleString()}`)
    )
    .addTo(map)
  marker.togglePopup() // open it now
  return marker
})

  })

  return () => {
    cancelled = true
    markers.forEach((m) => m.remove())
  }
}, [map])



const renderCount = useRef(0)
renderCount.current++

const prev = useRef<any>({})




useEffect(() => {
  const o = mapboxgl.MercatorCoordinate.fromLngLat([-73.9857, 40.7484], 0)
  const s = o.meterInMercatorCoordinateUnits()
  const p = new mapboxgl.MercatorCoordinate(o.x + 80 * s, o.y, 0).toLngLat()
  console.log('new origin:', p.lng, p.lat)
}, [])



function Probe() {
  useFrame(() => console.log('probe frame'))
  return null
}


const { perfVisible, effect,alwaysAnimate  } = useControls({
  perfVisible: false,
alwaysAnimate: false, 
'record run': button(() => startRunRef.current()),
  effect: {
    value: 'none',
    options: ['none', 'noise', 'glitch', 'vignette', 'tone mapping'],
  },
})
const crossRotation = useRef(0)

// e.g. keep the long arm pointing where the map camera faces:
useEffect(() => {
  if (!map) return
  const sync = () => { crossRotation.current = -(map.getBearing() * Math.PI) / 180 }
  sync()
  map.on('rotate', sync)
  return () => { map.off('rotate', sync) }
}, [map])






const [checked, setChecked] = useState(0)
const [clickedIds, setClickedIds] = useState<(string | number)[]>([])










const [checkpoints, setCheckpoints] = useState<Checkpoint[]>([])

useEffect(() => {
  if (!map || !ready) return
  const run = () => {
    //const spots = findIntersections(map, project_, { maxDist: 120, max: 6 })
    const spots = findIntersections(map, project_)

    console.log('intersections found:', spots)
    setCheckpoints(spots.map((xz, i) => ({ id: `x${i}`, xz })))
  }
  if (map.loaded()) run()
  else map.once('idle', run)
}, [map, ready, project_])




const [runKey, setRunKey] = useState(0)
const [autopilot, setAutopilot] = useState(false)
const recorder = useRef<MediaRecorder | null>(null)

// spots the capsule will walk to, in list order
const targets = useMemo(() => checkpoints.map((p) => p.xz!), [checkpoints])

const startRecording = () => {
  if (!map || recorder.current) return
  const stream = map.getCanvas().captureStream(30)
  const mime = ['video/webm;codecs=vp9', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m))
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000 })
  const chunks: Blob[] = []
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data) }
  rec.onstop = () => {
    const url = URL.createObjectURL(new Blob(chunks, { type: 'video/webm' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'checkpoint-run.webm'
    a.click()
    URL.revokeObjectURL(url)
    recorder.current = null
  }
  rec.start()
  recorder.current = rec
}

const startRun = () => {
 
  setRunKey((k) => k + 1)        // rebuilds the checkpoints so they're unvisited again
  startRecording()
  setAutopilot(true)
}

const onRunFinished = () => {
  setTimeout(() => {           // let the last splash play out
    recorder.current?.stop()
    setAutopilot(false)
  }, 2500)
}

// Leva's button would remember an old startRun, so always call the newest one
const startRunRef = useRef(startRun)
startRunRef.current = startRun











  return (

    <>
    <Map preserveDrawingBuffer maxPitch={85}
      
      mapboxAccessToken={TOKEN}
      initialViewState={{ longitude: ORIGIN[0], latitude: ORIGIN[1], zoom: 17.5, pitch: 55 }}
      mapStyle="mapbox://styles/mapbox/streets-v12"
      style={{ position: 'absolute', inset: 0 }}
      onLoad={(e) => {
addLights(e.target)
addSky(e.target)
        add3DBuildings(e.target)
        setMap(e.target)
      }}
    >


<LoadingOverlay loaded={!!map} />
{map && effect !== 'none' && <PostFX map={map} effect={effect} />}


{ /* <Compass map={map} /> */}
<div style={{ position: 'absolute', top: 10, right: 300, zIndex: 1, display: 'flex', gap: 8 }}>
  <input
    placeholder="lng, lat"
    onKeyDown={(e) => {
      if (e.key !== 'Enter') return
      const [lng, lat] = e.currentTarget.value.split(',').map(Number)
      if (!isNaN(lng) && !isNaN(lat)) jumpTo(lng, lat)
    }}
  />
  <button onClick={() => setFirstPerson((v) => !v)}>
    {firstPerson ? 'Exit first person' : 'First person'}
  </button>
</div>



<Canvas
  longitude={ORIGIN[0]}
  latitude={ORIGIN[1]}
  shadows
  frameloop={perfVisible ? 'always' : 'demand'}
>



  {perfVisible && <Perf position="top-left" />}
 {ready && (
    <Coordinates key={origin.join(',')} longitude={origin[0]} latitude={origin[1]}>

        <Suspense fallback={null}>
          <Physics gravity={[0, -9.81, 0]} debug={false} updateLoop="independent">
            <RigidBody type="fixed">
              <CuboidCollider args={[2000, 0.5, 2000]} position={[0, -0.5, 0]} />
            </RigidBody>

            <BuildingColliders
              map={map}
          
              project={project_}
              radius={250}
              onReady={(m) => {
console.log('onReady called')

                managerRef.current = m

                












              }}
            />

      

<StepCounter />

<Character
  managerRef={managerRef}
  bodyRef={characterBodyRef}
  map={map}
  followCamera={firstPerson}
/>
<CrossOverlay
  bodyRef={characterBodyRef}
  managerRef={managerRef}
  rotationRef={crossRotation}
  halfWidth={2}
  radius={1}
/>

<Autopilot targets={targets} enabled={autopilot} onFinished={onRunFinished} bodyRef={characterBodyRef}/>

<CheckpointMarkers
points={checkpoints}
key={runKey}
  bodyRef={characterBodyRef}
  map={map}
  project={project_}
  managerRef={managerRef}
  clickedIds={clickedIds}
  lightRadius={40}
  onEnter={() => setChecked((c) => c + 1)}
alwaysAnimate={alwaysAnimate}
/>


<FirstPersonCamera map={map} body={characterBodyRef} origin={origin} active={firstPerson} debug />

          </Physics>
        </Suspense>
  </Coordinates>
  )}




      </Canvas>
    </Map>


  </>
  )
}