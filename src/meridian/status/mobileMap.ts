import { t, tCount } from '../i18n'
import { h, setText } from './dom'
import { rate, regionName } from './fmt'
import type { StatusServer } from './types'

export const mobileMap = matchMedia('(max-width: 720px)')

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
    if (lat > 83 || lat < -58) return null
    return { lat, step: xs[i] + f * (xs[i + 1] - xs[i]), x0 }
  }
  return { point, row }
}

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
      if (globe === 0 && (box[2] < view.lon0 || box[0] > view.lon1 || box[3] < view.lat0 || box[1] > view.lat1)) continue
      let start = true
      for (let i = 0; i < xy.length; i += 2) {
        const lat = xy[i + 1]
        if (lat > 83 || lat < -58) { start = true; continue }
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

const zones = {
  Asia: 'AF AM AZ BH BD BT BN KH CN CY GE HK IN ID IR IQ IL JP JO KZ KW KG LA LB MO MY MV MN MM NP KP OM PK PS PH QA SA SG KR LK SY TW TJ TH TL TR TM AE UZ VN YE',
  Europe: 'AL AD AT BY BE BA BG HR CZ DK EE FO FI FR DE GI GR GG VA HU IS IE IM IT JE XK LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SE CH UA GB AX SJ',
  'North America': 'AI AG AW BS BB BZ BM BQ VG CA KY CR CU CW DM DO SV GL GD GP GT HT HN JM MQ MX MS NI PA PR BL KN LC MF PM VC SX TT TC US VI',
  'South America': 'AR BO BR CL CO EC FK GF GY PY PE SR UY VE',
  Oceania: 'AS AU CK FJ PF GU KI MH FM NR NC NZ NU NF MP PW PG PN WS SB TK TO TV VU WF',
  Africa: 'DZ AO BJ BW BF BI CV CM CF TD KM CG CD CI DJ EG GQ ER SZ ET GA GM GH GN GW KE LS LR LY MG MW ML MR MU YT MA MZ NA NE NG RE RW SH ST SN SC SL SO ZA SS SD TZ TG TN UG EH ZM ZW',
}
const continent = new Map(Object.entries(zones).flatMap(([label, codes]) => codes.split(' ').map(cc => [cc, label] as const)))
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
  const key = JSON.stringify([country, groups.map(([id, group]) => [id, country && group[0].name])])
  if (rows.dataset.key !== key) {
    rows.dataset.key = key
    rows.replaceChildren(h('div.sd-place.sd-place-head', [country ? t('Server') : t('Region'), t('Online'), t('Sent'), t('Received'), ''].map(s => h('span', s))))
    for (const [id, group] of groups) {
      const name = country ? group[0].name : countryOf(id)
      const row = h('button.sd-place', { type: 'button', title: name }, h('span', name), h('span'), h('span'), h('span'), h('span', '›'))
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
