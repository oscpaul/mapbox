export function findIntersections(map, project) {
  // steps go here


const roads = map.querySourceFeatures('composite', {
  sourceLayer: 'road',
  filter: [
    'all',
    ['match', ['get', 'class'], ['motorway','trunk','primary','secondary','tertiary','street','street_limited'], true, false],
    ['==', ['get', 'structure'], 'none'],
  ],
})

//console.log('roads found:', roads.length)

const snap = (v: number) => Math.round(v * 5e4)
const nodes = new Map<string, { lng: number; lat: number; roads: Set<string> }>()


let lineCount = 0

for (const f of roads) {

const name = f.properties?.name
  if (!name) continue

  const g = f.geometry as any
  const lines: number[][][] =
    g.type === 'LineString' ? [g.coordinates] :
    g.type === 'MultiLineString' ? g.coordinates : []

  for (const line of lines) {
    for (const [lng, lat] of line) {
      const key = `${snap(lng)},${snap(lat)}`
      let n = nodes.get(key)
      if (!n) {
        n = { lng, lat, roads: new Set() }
        nodes.set(key, n)
      }
      n.roads.add(String(name))
    }
  }
}

const intersections = []
const spots: [number, number][] = []

for (const n of nodes.values()) {
  if (n.roads.size < 2) continue
 // intersections.push(n)
 const [x, z] = project([n.lng, n.lat])
  const d = Math.hypot(x, z)

  if (d > 150 || d < 12) continue

  spots.push([x, z])
}

const doubled = spots.filter((a, i) =>
  spots.some((b, j) => i !== j && Math.hypot(a[0] - b[0], a[1] - b[1]) < 15)
).length
//console.log('spots with a neighbor:', doubled)
  return spots
}