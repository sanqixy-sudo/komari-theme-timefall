// Robinson projection, sampled at five-degree intervals. Interpolate toward
// the local view with the same mix for the dots, coastline, pins and links.
const widths = [1,.9986,.9954,.99,.9822,.973,.96,.9427,.9216,.8962,.8679,.835,.7986,.7597,.7186,.6732,.6213,.5722,.5322]
const heights = [0,.062,.124,.186,.248,.31,.372,.434,.4958,.5571,.6176,.6769,.7346,.7903,.8435,.8936,.9394,.9761,1]
export interface MapView {
  lon0: number
  lon1: number
  lat0: number
  lat1: number
  globe?: number
}

export function projector(view: MapView, width: number, height: number) {
  const g = view.globe || 0
  const dx = (1 - g) * width / (view.lon1 - view.lon0)
  const dy = (1 - g) * height / (view.lat1 - view.lat0)
  const x0 = g * width / 2 - view.lon0 * dx
  const y0 = g * height * 152 / 288 + view.lat1 * dy
  const xs = widths.map(w => dx + g * width * w / 360)
  const ys = heights.map((h, i) => i * 5 * dy + g * height * 109 / 288 * h)
  function point(lat: number, lon: number) {
    const u = Math.min(18, Math.abs(lat) / 5)
    const i = Math.min(17, Math.floor(u))
    return {
      x: x0 + lon * (xs[i] + (xs[i + 1] - xs[i]) * (u - i)),
      y: y0 - Math.sign(lat) * (ys[i] + (ys[i + 1] - ys[i]) * (u - i)),
    }
  }
  function row(y: number) {
    const d = Math.abs(y0 - y)
    if (d > ys[18]) return null
    let i = 0
    while (i < 17 && ys[i + 1] < d) i++
    const f = (d - ys[i]) / (ys[i + 1] - ys[i])
    const lat = Math.sign(y0 - y) * (i + f) * 5
    if (lat > 83 || lat < view.lat0 - 1e-6) return null
    return { lat, step: xs[i] + f * (xs[i + 1] - xs[i]), x0 }
  }
  return { point, row }
}

export const WORLD: MapView = { lon0: -180, lon1: 180, lat0: -58, lat1: 80 }

// Keep the normal framing until a server or the panel needs the southern latitudes.
export function worldView(pts: [number, number][]): MapView {
  return pts.some(([lat]) => lat < WORLD.lat0) ? { ...WORLD, lat0: -100, lat1: 85 } : { ...WORLD }
}

export function fitView(pts: [number, number][], minLon: number, a: number): MapView {
  const lats = pts.map((x) => x[0])
  const lons = pts.map((x) => x[1])
  const cLat = (Math.min(...lats) + Math.max(...lats)) / 2
  const cLon = (Math.min(...lons) + Math.max(...lons)) / 2
  let lonSpan = Math.max(minLon, (Math.max(...lons) - Math.min(...lons)) * 1.5)
  let latSpan = lonSpan / a
  const needLat = Math.max(minLon / a, (Math.max(...lats) - Math.min(...lats)) * 1.6)
  if (latSpan < needLat) {
    latSpan = needLat
    lonSpan = latSpan * a
  }
  // Leave room for the pin at 90°S. Stations can span almost all longitudes
  // while occupying just a narrow latitude band.
  const south = Math.min(...lats) < WORLD.lat0
  if (south) {
    lonSpan = Math.min(lonSpan, 360)
    if (Math.max(...lats) < WORLD.lat0) latSpan = Math.min(latSpan, 54)
  }
  latSpan = Math.min(latSpan, south ? 185 : 150)
  const bottom = south ? -90 - Math.min(10, latSpan * .25) : -60
  const lat1 = Math.min(85, Math.max(cLat + latSpan / 2, bottom + latSpan))
  return { lon0: cLon - lonSpan / 2, lon1: cLon + lonSpan / 2, lat0: lat1 - latSpan, lat1 }
}
