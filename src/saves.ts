import { createClient } from '@supabase/supabase-js'

const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY
)




// An ID for a building. Mapbox often gives no id, so fall back to the first corner of its outline.
export function buildingKey(hit: any): string {
  if (hit.id != null) return String(hit.id)
  const g = hit.geometry
  const p = g.type === 'MultiPolygon' ? g.coordinates[0][0][0] : g.coordinates[0][0]
  return `${p[0].toFixed(6)},${p[1].toFixed(6)}`
}
export type ClickedBuilding = {
  building_key: string
  lng: number
  lat: number
  height: number | null
  address: string | null
}


let userReady: Promise<void> | null = null

function ensureUser() {
  userReady ??= (async () => {
    const { data } = await supabase.auth.getSession()
    if (data.session) return
    const { error } = await supabase.auth.signInAnonymously()
    if (error) console.error(error)
  })()
  return userReady
}


export async function saveClickedBuilding(b: ClickedBuilding) {
  await ensureUser()
  const { error } = await supabase
    .from('clicked_buildings')
    .upsert(b, { onConflict: 'user_id,building_key', ignoreDuplicates: true })
  if (error) console.error(error)
}

export async function loadClickedBuildings() {
  await ensureUser()
  const { data, error } = await supabase
    .from('clicked_buildings')
    .select('building_key, lng, lat, height, address, created_at')
    .order('created_at', { ascending: false })
  if (error) console.error(error)
  return data ?? []
}