import { continent, zones } from '../../komari/regions'
import { t, tCount } from '../i18n'
import { h, setText } from './dom'
import { cityName, rate, regionName } from './fmt'
import { projector, type MapView } from './mapView'
import type { StatusServer } from './types'

export const mobileMap = matchMedia('(max-width: 720px)')

export function paintMobileMap(
  ctx: CanvasRenderingContext2D, w: number, h: number, view: MapView,
  land: (lat: number, lon: number) => boolean,
  coast: { pts: Float32Array; box: [number, number, number, number] }[] | null,
) {
  const { row, point } = projector(view, w, h)
  const globe = view.globe ?? 0
  ctx.lineWidth = .55
  ctx.strokeStyle = 'rgba(175,208,255,.15)'
  ctx.beginPath()
  const grid = w / 9
  for (let x = w / 2; x < w; x += grid) {
    for (const xx of [x, w - x]) { ctx.moveTo(xx, 8); ctx.lineTo(xx, h - 8) }
  }
  for (let y = 13; y < h; y += grid) { ctx.moveTo(6, y); ctx.lineTo(w - 6, y) }
  ctx.stroke()
  if (coast) {
    ctx.strokeStyle = 'rgba(148,197,255,.5)'
    ctx.lineWidth = .62 - .19 * globe
    ctx.beginPath()
    for (const { pts: xy, box } of coast) {
      if (box[3] === -90) continue // polygon seam, not a shoreline
      if (globe === 0 && (box[2] < view.lon0 || box[0] > view.lon1 || box[3] < view.lat0 || box[1] > view.lat1)) continue
      let start = true
      for (let i = 0; i < xy.length; i += 2) {
        const lat = xy[i + 1]
        if (lat > 83 || (globe && lat < view.lat0)) { start = true; continue }
        const { x, y } = point(lat, xy[i])
        if (start) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
        start = false
      }
    }
    ctx.stroke()
  }
  const step = (4.6 - 1.42 * globe) * Math.min(1.15, Math.max(.91, w / 390))
  const r = step * .31
  ctx.beginPath()
  for (let y = 1.5; y < h; y += step) {
    const coords = row(y)
    if (!coords) continue
    for (let x = 1.5; x < w; x += step) {
      const lon = (x - coords.x0) / coords.step
      if (Math.abs(lon) > 180 || !land(coords.lat, lon)) continue
      ctx.moveTo(x + r, y)
      ctx.arc(x, y, r, 0, Math.PI * 2)
    }
  }
  ctx.fillStyle = 'rgba(150,197,255,' + (.57 + globe * .3) + ')'
  ctx.fill()
}

export const zoneOf = (sv: StatusServer) => continent.get(sv.cc) ?? 'Other'
const countryOf = (cc: string) => cc === '?' ? t('Unknown') : regionName(cc) || cc

export function mapGroups(servers: StatusServer[]) {
  const groups = new Map<string, StatusServer[]>()
  for (const sv of servers) {
    const key = sv.cc || '?'
    const group = groups.get(key)
    if (group) group.push(sv)
    else groups.set(key, [sv])
  }
  return groups
}

export function updateMobilePanel(root: HTMLElement, servers: StatusServer[], zone: string, country: string | null,
  selectZone: (name: string) => void, selectCountry: (cc: string) => void, open: (id: number, el: HTMLElement) => void) {
  const tabs = root.querySelector<HTMLElement>('.sd-zones')!
  const rows = root.querySelector<HTMLElement>('.sd-locations')!
  const located = servers.filter(s => s.loc)
  const available = new Set(located.map(zoneOf))
  const regions = ['', ...[...Object.keys(zones), 'Other'].filter(z => available.has(z))]
  const active = zone
  if (tabs.dataset.zones !== regions.join('|')) {
    tabs.dataset.zones = regions.join('|')
    tabs.replaceChildren(...regions.map(name => h('button', { type: 'button', onclick: () => selectZone(name) }, t(name || 'World'))))
  }
  Array.from(tabs.children).forEach((b, i) => b.setAttribute('aria-pressed', String(active === regions[i])))
  const list = located.filter(s => country ? (s.cc || '?') === country : !zone || zoneOf(s) === zone)
  const groups = country ? list.map(s => [String(s.id), [s]] as const) : [...mapGroups(list)].sort((a, b) => b[1].length - a[1].length)
  const summary = (country ? countryOf(country) : tCount(groups.length, '{n} region', '{n} regions')) + ' · ' + tCount(list.length, '{n} server', '{n} servers')
  setText(root.querySelector('.sd-map-summary'), summary)
  setText(root.querySelector('.sd-map-online'), list.filter(s => s.online).length + ' / ' + list.length + ' ' + t('Online'))
  rows.hidden = tabs.hidden = !located.length
  const key = JSON.stringify([country, groups.map(([id, group]) => [id, country && group[0].name, country && group[0].city])])
  if (rows.dataset.key !== key) {
    rows.dataset.key = key
    rows.replaceChildren(h('div.sd-place.sd-place-head', [country ? t('Server') : t('Region'), t('Online'), t('Sent'), t('Received'), ''].map(s => h('span', s))))
    for (const [id, group] of groups) {
      const name = country ? group[0].name : countryOf(id)
      const city = country && cityName(group[0].city)
      const sub = city && city !== countryOf(country) && /\p{L}/u.test(city) ? h('small', city) : null
      const row = h('button.sd-place', { type: 'button', title: name }, h('span', name, sub), h('span'), h('span'), h('span'), h('span', '›'))
      row.onclick = () => country ? open(Number(id), row) : selectCountry(id)
      rows.append(row)
    }
  }
  groups.forEach(([, group], i) => {
    const on = group.filter(s => s.online)
    const row = rows.children[i + 1] as HTMLElement
    row.dataset.level = on.length < group.length ? 'crit' : 'good'
    setText(row.children[1], country ? t(on.length ? 'Online' : 'Offline') : on.length + ' / ' + group.length)
    for (const [i, dir] of (['up', 'down'] as const).entries()) {
      setText(row.children[i + 2], on.length ? rate(on.reduce((sum, s) => sum + (s.speed?.[dir] ?? 0), 0), 1) : '—')
    }
  })
}
