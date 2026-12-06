import type { Map as MapboxMap } from 'mapbox-gl'

type Opts = {
  maxDist?: number
  minDist?: number
  max?: number
  mergeWithin?: number
}

const STREET_CLASSES = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'street', 'street_limited']

export function findIntersections(
  map: MapboxMap,
  project: (lngLat: [number, number]) => [number, number],
  { maxDist = 150, minDist = 12, max = 6, mergeWithin = 15 }: Opts = {},
): [number, number][] {
  const feats = map.querySourceFeatures('composite', {
    sourceLayer: 'road',
    filter: [
      'all',
      ['match', ['get', 'class'], STREET_CLASSES, true, false],
      ['==', ['get', 'structure'], 'none'],
    ],
  })

  const nodes = new Map<string, { lng: number; lat: number; roads: Set<string> }>()
  const snap = (v: number) => Math.round(v * 5e4)

  for (const f of feats) {
    const name = f.properties?.name
    if (!name) continue
    const g = f.geometry as any
    const lines: number[][][] =
      g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []
    for (const line of lines) {
      for (const [lng, lat] of line) {
        const key = `${snap(lng)},${snap(lat)}`
        let n = nodes.get(key)
        if (!n) { n = { lng, lat, roads: new Set() }; nodes.set(key, n) }
        n.roads.add(String(name))
      }
    }
  }

  const spots: [number, number][] = []
  for (const n of nodes.values()) {
    if (n.roads.size < 2) continue
    const [x, z] = project([n.lng, n.lat])
    const d = Math.hypot(x, z)
    if (d > maxDist || d < minDist) continue
    if (spots.some(([px, pz]) => Math.hypot(px - x, pz - z) < mergeWithin)) continue
    spots.push([x, z])
  }

  spots.sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]))
  const left = spots.slice(0, max)
  const route: [number, number][] = []
  let cur: [number, number] = [0, 0]
  while (left.length) {
    let best = 0
    left.forEach((p, i) => {
      if (Math.hypot(p[0] - cur[0], p[1] - cur[1]) < Math.hypot(left[best][0] - cur[0], left[best][1] - cur[1])) best = i
    })
    cur = left.splice(best, 1)[0]
    route.push(cur)
  }
  return route
}