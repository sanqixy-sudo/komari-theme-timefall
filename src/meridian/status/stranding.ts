// The Stranding look (stranding.css). It does not restyle the status page: it hides it and builds its
// own, from the same data, over a world drawn live behind it.
//
// The world: the land (sdland.ts - one of two pictures, a green valley on a clear day or a dark
// shore under Timefall with rain over it and figures floating in its sky), pale blue dust rising and -
// while a server is down - black handprints that come and go. Each visit shows one of the two pictures, picked at
// random, and Timefall while a server is down. With less motion asked for, nothing moves.
//
// The page, in chapters: a title (the site's name, the network's state, four figures), I. the map
// (the world flat, its points joined to the panel; a country with several servers opens up to show
// each, and every server opens its own panel), II. the weather (throughput as a ridge of land), III.
// the log (outages and recoveries, and each server's 30 days). The time, the live mark, the look and
// the sign-in are quiet words along the bottom edge. The users' own page and the sign-in keep their
// usual layout, in this look's colours.
import { mobileMap, zoneOf, mapGroups, projector, paintMobileMap, updateMobilePanel, type MapView as View } from './mobileMap'
import { networkIntro } from './intro'
import { currentLang, t, tCount } from '../i18n.ts'
import { dayLevel, downText } from './avail'
import { type Land, type SceneryConfig, landImage } from './sdland'
import { clear, h, s, setText } from './dom'
import { availText, bytes, dur, hm, isoLong, isoMD, localTime, now, nowDate, pad, pctText, placeOf, rate, regionName, weekDay } from './fmt'
import type { StatusPayload, StatusServer } from './types'
import { createServersView, type ServerListOptions, type ServersView } from '../../servers'

const on = () => document.documentElement.dataset.theme === 'stranding'
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const TAU = Math.PI * 2
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

// ================================================================ over the land: dust, handprints

interface Mote {
  x: number
  y: number
  vy: number
  r: number
  ph: number
}
interface Print {
  x: number
  y: number
  rot: number
  sc: number
  born: number
  left: boolean
}

function drawHand(g: CanvasRenderingContext2D, sc: number, alpha: number) {
  // a wet rim of light, so the black reads on dark ground too
  g.shadowColor = `rgba(215, 205, 185, ${0.45 * alpha})`
  g.shadowBlur = 7
  g.fillStyle = `rgba(3, 3, 4, ${0.9 * alpha})`
  g.beginPath()
  g.ellipse(0, 0, 11 * sc, 13 * sc, 0, 0, TAU)
  g.fill()
  const fingers: [number, number, number, number][] = [
    [-8, -10, -0.26, 15],
    [-3, -12, -0.08, 19],
    [2.5, -12, 0.07, 20],
    [7.5, -10, 0.24, 16],
  ]
  for (const [fx, fy, a, len] of fingers) {
    g.save()
    g.translate(fx * sc, fy * sc)
    g.rotate(a)
    g.beginPath()
    g.roundRect(-2.7 * sc, -len * sc, 5.4 * sc, len * sc + 4 * sc, 2.7 * sc)
    g.fill()
    g.restore()
  }
  g.save()
  g.translate(10 * sc, 3 * sc)
  g.rotate(0.95)
  g.beginPath()
  g.roundRect(-3 * sc, -15 * sc, 6 * sc, 17 * sc, 3 * sc)
  g.fill()
  g.restore()
  g.shadowBlur = 0
  // the shine of tar, and what runs from it
  g.strokeStyle = `rgba(255, 255, 255, ${0.22 * alpha})`
  g.lineWidth = 1
  g.beginPath()
  g.ellipse(-2 * sc, -1 * sc, 7 * sc, 8 * sc, 0, Math.PI * 1.1, Math.PI * 1.55)
  g.stroke()
  g.strokeStyle = `rgba(3, 3, 4, ${0.6 * alpha})`
  for (const dx of [-5, 1, 6]) {
    g.beginPath()
    g.moveTo(dx * sc, 11 * sc)
    g.lineTo(dx * sc, (16 + Math.abs(dx)) * sc)
    g.stroke()
  }
}

function overlay(c: HTMLCanvasElement) {
  const g = c.getContext('2d')
  // one soft blue glow, drawn once and stamped for every mote
  const glow = document.createElement('canvas')
  glow.width = glow.height = 32
  const gg = glow.getContext('2d')
  if (gg) {
    const rg = gg.createRadialGradient(16, 16, 0, 16, 16, 16)
    rg.addColorStop(0, 'rgba(225, 238, 255, 1)')
    rg.addColorStop(0.18, 'rgba(160, 200, 255, .9)')
    rg.addColorStop(0.45, 'rgba(90, 150, 255, .28)')
    rg.addColorStop(1, 'rgba(90, 150, 255, 0)')
    gg.fillStyle = rg
    gg.fillRect(0, 0, 32, 32)
  }
  let motes: Mote[] = []
  const prints: Print[] = []
  const walk = { x: 0, y: 0, dir: 0, next: 0, left: false, steps: 0 }
  const size = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const w = window.innerWidth
    const ht = window.innerHeight
    c.width = Math.round(w * dpr)
    c.height = Math.round(ht * dpr)
    g?.setTransform(dpr, 0, 0, dpr, 0, 0)
    motes = Array.from({ length: Math.round((w * ht) / 22000) }, () => ({
      x: Math.random() * w,
      y: Math.random() * ht,
      vy: 6 + Math.random() * 16,
      r: 0.5 + Math.random() * 1.6,
      ph: Math.random() * TAU,
    }))
  }
  const restartWalk = (w: number, ht: number) => {
    walk.x = Math.random() < 0.5 ? -30 : w + 30
    walk.y = ht * (0.45 + Math.random() * 0.45)
    walk.dir = walk.x < 0 ? -0.15 + Math.random() * 0.3 : Math.PI - 0.15 + Math.random() * 0.3
    walk.steps = 0
  }
  size()
  let cleared = false
  return {
    size,
    draw(t: number, dt: number, dark: number, scroll: number, enabled = true) {
      if (!g) return
      const w = window.innerWidth
      const ht = window.innerHeight
      if (!enabled) {
        if (!cleared) {
          g.clearRect(0, 0, w, ht)
          prints.length = 0
          cleared = true
        }
        return
      }
      cleared = false
      g.clearRect(0, 0, w, ht)
      // chiral dust, rising; there is less of it while a server is down
      g.save()
      for (const m of motes) {
        m.y -= m.vy * dt
        m.x += Math.sin(t * 0.6 + m.ph) * 6 * dt
        if (m.y < -10) {
          m.y = ht + 10
          m.x = Math.random() * w
        }
        g.globalAlpha = Math.max(0, (0.35 + 0.35 * Math.sin(t * 1.7 + m.ph)) * (1 - dark * 0.7))
        const sz = m.r * 9
        if (glow) g.drawImage(glow, m.x - sz / 2, m.y - sz / 2, sz, sz)
      }
      g.restore()
      // handprints, while a server is down
      if (dark > 0.3 && t > walk.next) {
        if (!walk.steps || walk.x < -60 || walk.x > w + 60 || walk.y < ht * 0.3 || walk.y > ht + 40) restartWalk(w, ht)
        walk.x += Math.cos(walk.dir) * 110
        walk.y += Math.sin(walk.dir) * 110
        walk.dir += (Math.random() - 0.5) * 0.35
        walk.left = !walk.left
        walk.steps++
        const side = walk.left ? -1 : 1
        prints.push({
          x: walk.x + Math.cos(walk.dir + Math.PI / 2) * 40 * side,
          y: walk.y + Math.sin(walk.dir + Math.PI / 2) * 40 * side,
          rot: walk.dir + Math.PI / 2 + (Math.random() - 0.5) * 0.4,
          sc: 1.7 + Math.random() * 0.6,
          born: t,
          left: walk.left,
        })
        if (prints.length > 30) prints.shift()
        walk.next = t + 0.55 + Math.random() * 0.4 - dark * 0.15
      }
      for (let i = prints.length - 1; i >= 0; i--) {
        const p = prints[i]
        const age = t - p.born
        const a = age < 0.5 ? age / 0.5 : age < 5 ? 1 : 1 - (age - 5) / 2.5
        if (a <= 0) {
          prints.splice(i, 1)
          continue
        }
        g.save()
        g.translate(p.x, p.y)
        g.rotate(p.rot)
        if (p.left) g.scale(-1, 1)
        drawHand(g, p.sc, a)
        g.restore()
      }
    },
  }
}

// ================================================================ the world: land and overlay, one loop

let mood = 0 // 0 calm .. 1 a storm (servers down)
// each visit picks one picture at random, the valley or Timefall; while a server is down it is Timefall
const fair = Math.random() < 0.5
export type Weather = 'auto' | 'clear' | 'rain'
let selectedWeather: Weather = 'auto'
const weather = () => (selectedWeather === 'rain' || (selectedWeather === 'auto' && (mood > 0 || !fair)) ? 1 : 0)
let repaint: ((snap?: boolean) => void) | null = null // draws the still again when the weather turns and nothing moves
let firstStatusSeen = false
let introEnabled = false
export function setIntro(enabled: boolean) {
  introEnabled = enabled
  if (!enabled) app?.querySelector('.sd-intro')?.remove()
}
let sceneryCfg: SceneryConfig & { ambientFx?: boolean } = { preset: 'meridian', rainEffect: true, ambientFx: true }
let applyLandCfg: ((cfg: SceneryConfig) => void) | null = null
export interface VisibleChapters {
  map: boolean
  weather: boolean
  servers: boolean
}

let defaultServerView: 'cards' | 'list' = 'cards'
let serverListOptions: ServerListOptions = { groupInAll: false, sort: 'name' }
let visibleChapters: VisibleChapters = { map: true, weather: true, servers: true }
let footerExtra = ''

export function setWeather(value: Weather, immediate = false) {
  selectedWeather = value
  repaint?.(immediate)
}

export function setScenery(cfg: SceneryConfig & { ambientFx?: boolean }) {
  sceneryCfg = { ...sceneryCfg, ...cfg }
  applyLandCfg?.(sceneryCfg)
  repaint?.()
}

export function setDefaultServerView(mode: 'cards' | 'list') {
  defaultServerView = mode
  serversView?.setDefaultView(mode)
}

export function setServerListOptions(opts: ServerListOptions) {
  serverListOptions = { ...serverListOptions, ...opts }
  serversView?.setListOptions(serverListOptions)
}

function applyChapterVisibility(root: HTMLElement | null) {
  if (!root) return
  const map: [string, boolean, string][] = [
    ['sdMapCh', visibleChapters.map, 'See the map'],
    ['sdWeatherCh', visibleChapters.weather, 'The weather'],
    ['sdServersCh', visibleChapters.servers, 'Servers'],
  ]
  let firstId = ''
  let firstLabel = ''
  let firstSec: HTMLElement | null = null
  let lastSec: HTMLElement | null = null
  for (const [id, show, label] of map) {
    const sec = root.querySelector(`#${id}`) as HTMLElement | null
    const navBtn = root.querySelector(`.sd-chap-nav button[data-to="${id}"]`) as HTMLElement | null
    if (sec) {
      sec.hidden = !show
      sec.classList.remove('sd-first-ch', 'sd-last-ch')
      if (show) {
        if (!firstSec) firstSec = sec
        lastSec = sec
      }
    }
    if (navBtn) navBtn.hidden = !show
    if (show && !firstId) {
      firstId = id
      firstLabel = label
    }
  }
  if (firstSec) firstSec.classList.add('sd-first-ch')
  if (lastSec) lastSec.classList.add('sd-last-ch')
  const begin = root.querySelector('button.sd-begin') as HTMLElement | null
  if (begin) {
    begin.hidden = !firstId
    if (firstId) {
      begin.dataset.to = firstId
      const span = begin.querySelector('span')
      if (span) span.textContent = t(firstLabel)
    }
  }
}

export function setVisibleChapters(cfg: Partial<VisibleChapters>) {
  visibleChapters = {
    map: cfg.map !== false,
    weather: cfg.weather !== false,
    servers: cfg.servers !== false,
  }
  applyChapterVisibility(app)
}

function renderFooter(el: HTMLElement | null) {
  if (!el) return
  clear(el)
  const foot = document.querySelector('footer.foot')
  if (foot) el.append(...Array.from(foot.cloneNode(true).childNodes))
  if (footerExtra) {
    if (el.childNodes.length) el.append(' · ')
    el.append(h('span.sd-foot-extra', footerExtra))
  }
}

export function setFooterExtra(text: string) {
  footerExtra = text.trim()
  renderFooter(app?.querySelector('#sdFoot') as HTMLElement | null)
}

function world() {
  let host: HTMLElement | null = null
  let land: Land | null = null
  let fx: ReturnType<typeof overlay> | null = null
  let raf = 0
  let last = 0
  let dark = 0
  let wx = weather()
  let fxAcc = 0
  const t0 = performance.now()
  const frame = (ms: number) => {
    raf = requestAnimationFrame(frame)
    const t = (ms - t0) / 1000
    const dt = Math.min(0.05, last ? (ms - last) / 1000 : 0.016)
    last = ms
    dark += (mood - dark) * Math.min(1, dt * 0.6)
    wx += (weather() - wx) * Math.min(1, dt * 0.5)
    land?.draw(t, dt, wx)
    fxAcc += dt
    if (fxAcc >= 1 / 30) {
      fx?.draw(t, Math.min(0.1, fxAcc), dark, window.scrollY, sceneryCfg.ambientFx !== false)
      fxAcc = 0
    }
  }
  const once = () => {
    dark = mood
    wx = weather()
    land?.draw(30, 0, wx)
    // with nothing moving, a short trail of handprints is left where it passed
    if (sceneryCfg.ambientFx === false) {
      fx?.draw(20, 0, dark, window.scrollY, false)
    } else {
      for (let k = 0; k < 9; k++) fx?.draw(20 + k * 0.7, k ? 0.7 : 0, dark, window.scrollY, true)
    }
  }
  repaint = (snap = false) => {
    if (snap) {
      dark = mood
      wx = weather()
      land?.draw(30, 0, wx)
    }
    if (!raf && host) once()
  }
  applyLandCfg = (cfg) => {
    land?.configure(cfg)
  }
  const stop = () => {
    if (raf) cancelAnimationFrame(raf)
    raf = 0
    last = 0
  }
  const sync = () => {
    if (!on()) {
      stop()
      host?.remove()
      host = null
      land = null
      fx = null
      return
    }
    if (!host) {
      host = h('div.sd-world', { 'aria-hidden': 'true' })
      const oc = h('canvas.sd-fx') as HTMLCanvasElement
      land = landImage(sceneryCfg)
      host.append(land.el, oc)
      document.body.prepend(host)
      fx = overlay(oc)
    }
    if (document.hidden || still()) {
      stop()
      once()
    } else if (!raf) raf = requestAnimationFrame(frame)
  }
  let rt = 0
  window.addEventListener('resize', () => {
    clearTimeout(rt)
    rt = window.setTimeout(() => {
      land?.resize()
      fx?.size()
      if (still()) once()
    }, 120)
  })
  document.addEventListener('visibilitychange', sync)
  window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', sync)
  new MutationObserver(sync).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  sync()
}

// ================================================================ the page

const CHAPTERS: [string, string, string][] = [
  // id, numeral, title
  ['sdTitle', '', 'Title'],
  ['sdMapCh', 'I', 'The map'],
  ['sdWeatherCh', 'II', 'The weather'],
  ['sdServersCh', 'III', 'Servers'],
]

export interface StrandingFlags {
  events: boolean
  emptyMessage?: string
}
type Level = (sv: StatusServer) => string

let app: HTMLElement | null = null
let toolsHome: { parent: Node; next: Node | null } | null = null
let last: { p: StatusPayload | null; level: Level; flags: StrandingFlags } | null = null
let chapterObserver: IntersectionObserver | null = null
let openHistory: (id: number) => void = () => {}
let serversView: ServersView | null = null

const words = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']
const count = (n: number) => (currentLang() === 'en' && n < words.length ? words[n] : String(n))
const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1)

function chapterHead(num: string, title: string, sub: string) {
  return h('header.sd-ch-h', h('span.sd-num', { 'aria-hidden': 'true' }, num), h('div', h('h2', title), h('p', sub)))
}

function build(): HTMLElement {
  const chTitle = (title: string) => t(title)
  const where = h('span.sd-where', t('Title'))
  const nav = h(
    'nav.sd-chap-nav',
    { 'aria-label': t('Chapters') },
    CHAPTERS.map(([id, num, title]) =>
      h('button', { type: 'button', 'data-to': id, title: chTitle(title) }, h('i', { 'aria-hidden': 'true' }), h('span', num ? `${num} · ${chTitle(title)}` : chTitle(title))),
    ),
  )
  const el = h(
    'div#sdApp.sd-app',
    h('footer.sd-hud', h('div.sd-hud-l', h('i.sd-diamond', { 'aria-hidden': 'true' }), where, h('span.sd-clock#sdClock')), h('div.sd-hud-r.sd-tools#sdTools')),
    nav,
    h(
      'div.sd-chapters',
      // the title
      h(
        'section.sd-ch.sd-title#sdTitle',
        { 'aria-labelledby': 'sdName' },
        h('p.sd-eyebrow#sdDate'),
        h('h1.sd-name#sdName'),
        h('i.sd-rule', { 'aria-hidden': 'true' }),
        h('p.sd-verdict#sdVerdict', { 'aria-live': 'polite' }, t('Reading the network…')),
        h('p.sd-maint#sdMaint', { hidden: true }),
        h('dl.sd-figs#sdFigs'),
        h('button.sd-begin', { type: 'button', 'data-to': 'sdMapCh' }, h('span', t('See the map')), h('i', { 'aria-hidden': 'true' })),
      ),
      h(
        'section.sd-ch#sdMapCh',
        { 'aria-label': t('The map') },
        chapterHead('I', t('The map'), t('Where every server stands, joined to the panel. A country with several opens up to show each; choose a server for its details.')),
        h('div.sd-map-mobile', h('div.sd-map-info', h('span.sd-map-summary'), h('span.sd-map-online')), h('div.sd-zones')),
        h(
          'div.sd-mapwrap',
          h(
            'div.sd-map',
            h('canvas#sdMapCanvas', { 'aria-hidden': 'true' }),
            s('svg', { class: 'sd-links', 'aria-hidden': 'true', preserveAspectRatio: 'none' }),
            h('div.sd-pins#sdPins'),
            h('button.sd-map-back', { type: 'button', hidden: true, onclick: () => zoomOut() }, h('i', { 'aria-hidden': 'true' }), h('span')),
          ),
          h('div.sd-locations'),
          h('p.sd-nowhere#sdNowhere', { hidden: true }),
        ),
      ),
      h(
        'section.sd-ch#sdWeatherCh',
        { 'aria-label': t('The weather') },
        chapterHead('II', t('The weather'), t('How much data is moving through all servers, over the last half hour.')),
        h('dl.sd-readouts#sdReadouts'),
        h(
          'div.sd-ridge',
          h('canvas#sdRidge', { role: 'img', 'aria-label': t('Throughput of all servers over the last 30 minutes') }),
          h('div.sd-ridge-tip#sdRidgeTip', { hidden: true }),
          h('p.sd-ridge-note#sdRidgeNote', t('Reading the weather…')),
        ),
      ),
      h(
        'section.sd-ch#sdServersCh',
        { 'aria-label': t('Servers') },
        chapterHead('III', t('Servers'), t('Live status, resource load, and throughput across every node. Select a server for full history.')),
        (serversView = createServersView(openHistory, defaultServerView, serverListOptions)).el,
      ),
      h('footer.sd-foot#sdFoot'),
    ),
  )
  // chapters: buttons scroll; the bar and the marks follow the reading
  el.addEventListener('click', (e) => {
    const b = (e.target as Element).closest('[data-to]') as HTMLElement | null
    if (!b || !b.dataset.to) return
    scrollToChapter(b.dataset.to, true)
  })
  const seen = chapterObserver = new IntersectionObserver(
    (ents) => {
      for (const en of ents) {
        if (!en.isIntersecting) continue
        const id = (en.target as HTMLElement).id
        const ch = CHAPTERS.find((c) => c[0] === id)
        if (!ch) continue
        setText(where, ch[1] ? `${ch[1]} · ${t(ch[2])}` : t(ch[2]))
        nav.querySelectorAll('button').forEach((x) => x.toggleAttribute('aria-current', x.dataset.to === id))
      }
    },
    { rootMargin: '-45% 0px -50% 0px' },
  )
  CHAPTERS.forEach(([id]) => {
    const sec = el.querySelector(`#${id}`)
    if (sec) seen.observe(sec)
  })
  // the panel's credits, as they are
  renderFooter(el.querySelector('#sdFoot') as HTMLElement | null)
  applyChapterVisibility(el)
  const ridgeCanvas = el.querySelector('#sdRidge') as HTMLCanvasElement | null
  if (ridgeCanvas) {
    const pick = (ev: PointerEvent) => {
      if (hist.length < 2) return
      const rect = ridgeCanvas.getBoundingClientRect()
      if (!rect.width) return
      const ratio = clamp((ev.clientX - rect.left) / rect.width, 0, 1)
      const t1 = hist[hist.length - 1][0]
      const t0 = Math.min(hist[0][0], t1 - 60)
      const targetT = t0 + ratio * (t1 - t0)
      let best = 0
      let bestDist = Infinity
      for (let i = 0; i < hist.length; i++) {
        const d = Math.abs(hist[i][0] - targetT)
        if (d < bestDist) {
          bestDist = d
          best = i
        }
      }
      if (ridgeHoverIdx !== best) {
        ridgeHoverIdx = best
        drawRidge()
      }
    }
    ridgeCanvas.addEventListener('pointermove', pick)
    ridgeCanvas.addEventListener('pointerdown', pick)
    ridgeCanvas.addEventListener('pointerleave', () => {
      if (ridgeHoverIdx !== null) {
        ridgeHoverIdx = null
        drawRidge()
      }
    })
  }
  return el
}

function mount() {
  if (app) return
  app = build()
  document.body.append(app)
  // the panel's own buttons (live, look, sign in, the user) move into the bar and go back after
  const tools = document.querySelector('.top .tools')
  if (tools && tools.parentNode) {
    toolsHome = { parent: tools.parentNode, next: tools.nextSibling }
    app.querySelector('#sdTools')?.append(tools)
  }
  ro = new ResizeObserver(() => {
    if (last && !zoomRaf && mapNear) {
      view = currentMapView()
      drawMap()
      placeNodes()
    }
    if (last?.p && visibleChapters.weather) drawRidge()
  })
  ro.observe(app.querySelector('.sd-map')!)
  ro.observe(app.querySelector('.sd-ridge')!)
  clockTimer = window.setInterval(tick, 1000)
  tick()
  mapObserver = new IntersectionObserver(entries => {
    mapNear = entries.some(e => e.isIntersecting)
    if (!mapNear || !last?.p) return
    void loadMask()
    if (mobileMap.matches) void loadCoast()
    renderMap(last.p, last.level)
  }, { rootMargin: '350px 0px' })
  mapObserver.observe(app.querySelector('#sdMapCh')!)
}

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !app || document.documentElement.classList.contains('drawer-open') || document.querySelector('dialog[open]')) return
  if (openId != null) closeDossier()
  else if (zoomCc || zone) zoomOut()
})
document.addEventListener(
  'pointerdown',
  (e) => {
    if (openId == null || !dos) return
    const t = e.target as Element | null
    if (t?.closest('.sd-dossier, .sd-pin, .sd-nowhere button, .drawer, .sd-hud, .timefall-dialog')) return
    closeDossier()
  },
  true,
)
// the panel stays on screen while the map does; once the map has scrolled away, it closes
window.addEventListener(
  'scroll',
  () => {
    if (openId == null) return
    const r = app?.querySelector('.sd-map')?.getBoundingClientRect()
    if (r && (r.bottom < window.innerHeight * 0.15 || r.top > window.innerHeight * 0.85)) closeDossier()
  },
  { passive: true },
)

function unmount() {
  if (!app) return
  openId = null
  dos = null
  serversView?.dispose()
  serversView = null
  const tools = app.querySelector('.tools')
  if (tools && toolsHome) toolsHome.parent.insertBefore(tools, toolsHome.next)
  toolsHome = null
  mapObserver?.disconnect()
  mapNear = false
  zone = ''
  ro?.disconnect()
  chapterObserver?.disconnect()
  cancelAnimationFrame(zoomRaf)
  zoomRaf = 0
  pendingMap = null
  clearInterval(clockTimer)
  app.remove()
  app = null
  nodes.clear()
  view = { ...WORLD }
  strands.clear()
  lastSpot.clear()
  zoomCc = null
}

let ro: ResizeObserver | null = null
let clockTimer = 0
function tick() {
  const date = nowDate()
  setText(app?.querySelector('#sdClock') || null, `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`)
  setText(app?.querySelector('#sdDate') || null, `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${weekDay(date.getDay())}`)
}

function scrollToChapter(id: string, smooth = true) {
  const target = document.getElementById(id)
  if (!target) return
  const behavior: ScrollBehavior = smooth && !still() ? 'smooth' : 'auto'
  if (id === 'sdTitle') {
    window.scrollTo({ top: 0, behavior })
    return
  }
  const pad = parseFloat(getComputedStyle(target).paddingTop) || 0
  const inset = Math.max(0, Math.min(86, pad - 44))
  const top = Math.max(0, target.getBoundingClientRect().top + window.scrollY + inset)
  window.scrollTo({ top, behavior })
}

// the views the panel's router shows: the chapters stand for the overview, the servers and the events
function followView() {
  if (!app) return
  const v = document.body.dataset.view || 'overview'
  const to = v === 'servers' ? 'sdMapCh' : v === 'events' ? 'sdServersCh' : ''
  if (to) scrollToChapter(to, false)
}

export function startStranding(onHistory: (id: number) => void) {
  openHistory = onHistory
  world()
  const sync = () => {
    if (on()) {
      mount()
      if (last) update(last.p, last.level, last.flags)
    } else unmount()
  }
  new MutationObserver(sync).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  new MutationObserver(followView).observe(document.body, { attributes: true, attributeFilter: ['data-view'] })
  sync()
}

// strandingUpdate takes the status as the panel sends it; it is called on every update and live tick
export function strandingUpdate(p: StatusPayload | null, level: Level, flags: StrandingFlags) {
  last = { p, level, flags }
  const down = p ? p.servers.filter((x) => !x.online).length : 0
  const was = mood
  mood = down ? clamp(0.6 + down * 0.15, 0, 1) : 0
  if (p && !firstStatusSeen) {
    firstStatusSeen = true
    repaint?.(true)
  } else if (mood !== was) {
    repaint?.()
  }
  if (!on() || !app) return
  update(p, level, flags)
}

export function refreshStrandingLang() {
  if (!on() || !app) return
  unmount()
  mount()
  if (last) update(last.p, last.level, last.flags)
}

function update(p: StatusPayload | null, level: Level, flags: StrandingFlags) {
  if (!app) return
  app.classList.toggle('sd-private', !p)
  const connecting = !p && flags.emptyMessage === 'Reading the network…'
  const intro = app.querySelector('.sd-intro')
  if (connecting && introEnabled && !firstStatusSeen && !intro && !still()) {
    app.querySelector('.sd-rule')?.append(networkIntro())
  } else if (!connecting && intro && !intro.classList.contains('done')) {
    intro.classList.add('done')
    // Let a fast response finish the short visual flourish over the live page.
    const rest = Math.max(0, 720 - (performance.now() - Number(intro.getAttribute('data-start'))))
    intro.animate([{ opacity: 1 }, { opacity: 0 }], { delay: rest, duration: 250, fill: 'both' })
    window.setTimeout(() => intro.remove(), rest + 270)
  }
  renderTitle(p, level, flags.emptyMessage)
  if (!p) return
  if (mapNear && visibleChapters.map) renderMap(p, level)
  if (visibleChapters.weather || visibleChapters.map) record(p)
  if (visibleChapters.weather) {
    renderReadouts(p)
    drawRidge()
  }
  if (visibleChapters.servers) serversView?.update(p, level)
}

// ---------------------------------------------------------------- the title

function renderTitle(p: StatusPayload | null, level: Level, emptyMessage = 'Reading the network…') {
  if (!app) return
  const name = (p?.title || document.title.split('·')[0] || t('Status')).trim()
  setText(app.querySelector('#sdName'), name)
  const vd = app.querySelector('#sdVerdict') as HTMLElement
  const figs = app.querySelector('#sdFigs') as HTMLElement
  const mt = app.querySelector('#sdMaint') as HTMLElement
  if (!p) {
    vd.dataset.level = ''
    setText(vd, t(emptyMessage === 'Reading the network…' ? 'Connecting to nodes' : emptyMessage))
    clear(figs)
    mt.hidden = true
    return
  }
  const down = p.servers.filter((x) => !x.online)
  const warn = p.servers.filter((x) => x.online && level(x) === 'warn')
  const n = p.servers.length
  let text = ''
  if (!n) text = t('No servers yet')
  else if (down.length === 1) text = t('{name} is offline', { name: down[0].name })
  else if (down.length > 1) text = t('{n} servers are offline', { n: cap(count(down.length)) })
  else if (warn.length === 1) text = t('{name} needs a look', { name: warn[0].name })
  else if (warn.length > 1) text = t('{n} servers need a look', { n: cap(count(warn.length)) })
  else text = n === 1 ? t('The server is connected') : t('All {n} servers are connected', { n: count(n) })
  vd.dataset.level = down.length ? 'crit' : warn.length ? 'warn' : 'good'
  setText(vd, text)
  mt.hidden = !p.maintenance
  setText(mt, p.maintenance || '')
  const up = p.servers.reduce((a, x) => a + (x.speed?.up || 0), 0)
  const dn = p.servers.reduce((a, x) => a + (x.speed?.down || 0), 0)
  const availability = p.servers.flatMap(x => x.availability?.d30 == null ? [] : [x.availability.d30])
  const d30 = availability.length ? availability.reduce((a, x) => a + x, 0) / availability.length : null
  const onlineRate = n ? (p.totals.online / n) * 100 : null
  const fig = (k: string, v: string, lv = '') => h('div', { 'data-level': lv }, h('dt', k), h('dd', v))
  clear(figs).append(
    fig(t('Connected'), `${p.totals.online} / ${p.totals.servers}`, down.length ? 'crit' : ''),
    d30 != null
      ? fig(t('Available, 30 days'), availText(d30))
      : fig(t('Online rate'), availText(onlineRate)),
    fig(t('Moving now'), rate(up + dn)),
    fig(t('Reported traffic'), bytes(p.totals.traffic)),
  )
}

// ---------------------------------------------------------------- I. the map

// the world flat (equirectangular), its land as dots from the globe's own mask; it zooms into a country
let mapObserver: IntersectionObserver | null = null
let mapNear = false
let zone = ''
const WORLD: View = { lon0: -180, lon1: 180, lat0: -58, lat1: 80 }
let view: View = { ...WORLD }
// the map's width over its height (its degrees are square on the screen)
const mapAspect = () => {
  const m = app?.querySelector('.sd-map') as HTMLElement | null
  return m && m.clientHeight ? m.clientWidth / m.clientHeight : 360 / 138
}
// Phones start at the full world. Region and country views fit the current fleet.
function homeView(): View {
  const a = mapAspect()
  if (mobileMap.matches) {
    if (zone) {
      const pts = mapServers.filter(s => s.loc && zoneOf(s) === zone).map(s => s.loc!)
      if (pts.length) return fitView(pts, 42, a)
    }
    return { ...WORLD, globe: 1 }
  }
  if (a > 2.2) return { ...WORLD }
  const pts = mapServers.filter((x) => x.loc).map((x) => x.loc!)
  if (mapHub) pts.push([mapHub.lat, mapHub.lon])
  if (!pts.length) return { ...WORLD }
  return fitView(pts, 60, a)
}
function fitView(pts: [number, number][], minLon: number, a: number): View {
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
  latSpan = Math.min(latSpan, 150)
  const lat1 = clamp(cLat + latSpan / 2, -60 + latSpan, 85)
  return { lon0: cLon - lonSpan / 2, lon1: cLon + lonSpan / 2, lat0: lat1 - latSpan, lat1 }
}
let zoomCc: string | null = null
function currentMapView(): View {
  const pts = zoomCc ? mapServers.filter(s => (s.cc || '?') === zoomCc && s.loc).map(s => s.loc!) : []
  return pts.length ? fitView(pts, 14, mapAspect()) : homeView()
}
mobileMap.addEventListener('change', () => {
  cancelAnimationFrame(zoomRaf)
  zoomRaf = 0
  app?.querySelector('.sd-map')?.classList.remove('moving')
  pendingMap = null
  zone = ''
  zoomCc = null
  closeDossier()
  if (last?.p && mapNear) {
    if (mobileMap.matches) void loadCoast()
    view = homeView()
    renderMap(last.p, last.level)
    drawMap()
  }
})
const mapX = (lon: number) => (lon - view.lon0) / (view.lon1 - view.lon0)
const mapY = (lat: number) => (view.lat1 - lat) / (view.lat1 - view.lat0)

interface Mask {
  res: number
  h: number
  edges: Int32Array[]
}
let mask: Mask | null = null
let maskAsked = false
// [lon, lat, lon, lat ...] per line, with its bounds (lon0, lat0, lon1, lat1)
let coast: { pts: Float32Array; box: [number, number, number, number] }[] | null = null
let coastAsked = false

async function loadMask() {
  if (mask || maskAsked) return
  maskAsked = true
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}terrain/land.json`)
    if (!r.ok) return
    const d = (await r.json()) as { kind?: string; res: number; h: number; rows: number[][] }
    if (d.kind !== 'mask' || !Array.isArray(d.rows)) return
    mask = {
      res: d.res,
      h: d.h,
      edges: d.rows.map((runs) => {
        const e = new Int32Array(runs.length)
        let c = 0
        runs.forEach((n, i) => {
          c += n
          e[i] = c
        })
        return e
      }),
    }
    drawMap()
  } catch {
    /* the map is drawn without land */
  }
}

// the coastlines, for a closer look: each line a start and then steps, in hundredths of a degree
async function loadCoast() {
  if (coast || coastAsked) return
  coastAsked = true
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}terrain/coast.json`)
    if (!r.ok) return
    const d = (await r.json()) as { kind?: string; q: number; lines: number[][] }
    if (d.kind !== 'coast' || !Array.isArray(d.lines)) return
    coast = d.lines.map((l) => {
      const out = new Float32Array(l.length)
      const box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity]
      let x = 0
      let y = 0
      for (let i = 0; i + 1 < l.length; i += 2) {
        x += l[i]
        y += l[i + 1]
        out[i] = x / d.q
        out[i + 1] = y / d.q
        box[0] = Math.min(box[0], out[i])
        box[1] = Math.min(box[1], out[i + 1])
        box[2] = Math.max(box[2], out[i])
        box[3] = Math.max(box[3], out[i + 1])
      }
      return { pts: out, box }
    })
    drawMap()
  } catch {
    /* the dots alone */
  }
}

// a column is land when an odd number of its row's edges lie at or before it
function isLand(lat: number, lon: number) {
  if (!mask) return false
  const row = Math.floor((90 - lat) / mask.res)
  if (row < 0 || row >= mask.h) return false
  const col = Math.floor((((lon + 180) % 360) + 360) % 360 / mask.res)
  const e = mask.edges[row]
  let lo = 0
  let hi = e.length
  while (lo < hi) {
    const m = (lo + hi) >> 1
    if (e[m] <= col) lo = m + 1
    else hi = m
  }
  return lo % 2 === 1
}

function drawMap() {
  const c = app?.querySelector('#sdMapCanvas') as HTMLCanvasElement | null
  if (!c) return
  const w = c.clientWidth
  const ht = c.clientHeight
  if (!w || !ht) return
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(ht * dpr)) {
    c.width = Math.round(w * dpr)
    c.height = Math.round(ht * dpr)
  }
  const g = c.getContext('2d')
  if (!g) return
  g.setTransform(dpr, 0, 0, dpr, 0, 0)
  g.clearRect(0, 0, w, ht)
  if (mobileMap.matches) {
    paintMobileMap(g, w, ht, view, isLand, coast)
    return
  }
  const span = view.lon1 - view.lon0
  // lines of latitude and longitude: every 30 degrees on the world, closer when zoomed in
  const grid = span > 150 ? 30 : span > 60 ? 10 : 5
  g.lineWidth = 1
  for (let lon = Math.ceil(view.lon0 / grid) * grid; lon <= view.lon1; lon += grid) {
    g.strokeStyle = lon === 0 ? 'rgba(140, 180, 245, .16)' : 'rgba(140, 180, 245, .07)'
    const x = Math.round(mapX(lon) * w) + 0.5
    g.beginPath()
    g.moveTo(x, 0)
    g.lineTo(x, ht)
    g.stroke()
  }
  for (let lat = Math.ceil(view.lat0 / grid) * grid; lat <= view.lat1; lat += grid) {
    g.strokeStyle = lat === 0 ? 'rgba(140, 180, 245, .16)' : 'rgba(140, 180, 245, .07)'
    const y = Math.round(mapY(lat) * ht) + 0.5
    g.beginPath()
    g.moveTo(0, y)
    g.lineTo(w, y)
    g.stroke()
  }
  if (!mask) return
  // land as dots a few pixels apart, at any zoom (never finer than the mask)
  const deg = Math.max(mask.res, (span / w) * 5.2)
  const r = clamp((deg / span) * w * 0.3, 0.6, 1.7)
  g.fillStyle = span > 150 ? 'rgba(160, 196, 250, .52)' : 'rgba(160, 196, 250, .36)'
  g.beginPath()
  for (let lat = view.lat1 - deg / 2; lat > view.lat0; lat -= deg) {
    const y = mapY(lat) * ht
    for (let lon = Math.floor(view.lon0 / deg) * deg + deg / 2; lon < view.lon1; lon += deg) {
      if (!isLand(lat, lon)) continue
      const x = mapX(lon) * w
      g.moveTo(x + r, y)
      g.arc(x, y, r, 0, TAU)
    }
  }
  g.fill()
  // closer in, the coast as a line
  if (span < 110 && coast) {
    g.strokeStyle = `rgba(170, 205, 255, ${span < 40 ? 0.5 : 0.32})`
    g.lineWidth = 1
    g.lineJoin = 'round'
    g.beginPath()
    for (const { pts: l, box } of coast) {
      // only the lines that reach into the view
      if (box[2] < view.lon0 || box[0] > view.lon1 || box[3] < view.lat0 || box[1] > view.lat1) continue
      let drawn = false
      for (let i = 0; i + 1 < l.length; i += 2) {
        const x = mapX(l[i]) * w
        const y = mapY(l[i + 1]) * ht
        const far = x < -w || x > 2 * w || y < -ht || y > 2 * ht
        if (!drawn || far) g.moveTo(x, y)
        else g.lineTo(x, y)
        drawn = !far
      }
    }
    g.stroke()
  }
}

// what stands on the map: a country's servers as one point on the world, each server once zoomed in
interface MapNode {
  key: string
  el: HTMLButtonElement
  ids: number[]
  lat: number
  lon: number
  dx: number
  dy: number
  level: string
}
const nodes = new Map<string, MapNode>()
let mapServers: StatusServer[] = []
let mapLevel: Level = () => 'good'
let mapHub: { lat: number; lon: number } | null = null

const stateText = (sv: StatusServer, lv: string) =>
  !sv.online
    ? sv.since
      ? t('Offline for {dur}', { dur: dur(now() - sv.since) })
      : t('Offline')
    : lv === 'warn'
      ? t('Needs a look')
      : t('Connected')
const levelOf = (sv: StatusServer) => (!sv.online ? 'crit' : mapLevel(sv))
const worst = (lv: string[]) => (lv.includes('crit') ? 'crit' : lv.includes('warn') ? 'warn' : 'good')
const countryName = (cc: string) => regionName(cc) || cc.toUpperCase()

function renderMap(p: StatusPayload, level: Level) {
  // while the map moves, an update would snap it or swap its points mid-way: it waits for the end
  if (zoomRaf) {
    pendingMap = [p, level]
    return
  }
  mapServers = p.servers
  mapLevel = level
  mapHub = p.hub?.loc ? { lat: p.hub.loc[0], lon: p.hub.loc[1] } : null
  if (zoomCc && !p.servers.some(s => (s.cc || '?') === zoomCc && s.loc)) zoomCc = null
  if (zone && !p.servers.some(s => s.loc && zoneOf(s) === zone)) zone = ''
  const next = currentMapView()
  if (next.globe !== view.globe || next.lon0 !== view.lon0 || next.lon1 !== view.lon1 || next.lat0 !== view.lat0 || next.lat1 !== view.lat1) {
    view = next
    drawMap()
  }
  buildNodes()
  // the servers that have no place on the map
  const nowhere = app?.querySelector('#sdNowhere') as HTMLElement | null
  if (nowhere) {
    const list = p.servers.filter((x) => !x.loc)
    clear(nowhere)
    nowhere.hidden = !list.length
    if (list.length) {
      nowhere.append(h('small', t('Without a place on the map')))
      for (const sv of list) {
        const b = h('button', { type: 'button', 'data-level': levelOf(sv) }, sv.name) as HTMLButtonElement
        b.addEventListener('click', () => openDossier(sv.id, b))
        nowhere.append(b)
      }
    }
  }
  if (openId != null) fillDossier()
}

// what a point is sending and receiving right now, added up over its connected servers
function pinRate(label: HTMLElement, svs: StatusServer[]) {
  const box = label.querySelector('.sd-pin-rate') as HTMLElement | null
  if (!box) return
  const on = svs.filter((x) => x.online)
  box.hidden = !on.length
  if (!on.length) return
  setText(box.querySelector('.up'), `↑ ${rate(on.reduce((a, x) => a + (x.speed?.up || 0), 0))}`)
  setText(box.querySelector('.down'), `↓ ${rate(on.reduce((a, x) => a + (x.speed?.down || 0), 0))}`)
}

function buildNodes() {
  const layer = app?.querySelector('#sdPins') as HTMLElement | null
  if (!layer) return
  const want: Omit<MapNode, 'el'>[] = []
  const phone = mobileMap.matches
  const located = mapServers.filter(s => s.loc && (!phone || (zoomCc ? (s.cc || '?') === zoomCc : !zone || zoneOf(s) === zone)))
  if (phone && app) updateMobilePanel(app, mapServers, zone, zoomCc, selectZone, zoomTo, openDossier)
  if (!zoomCc) {
    const byCc = mapGroups(located)
    for (const [cc, list] of byCc) {
      if (!phone && list.length === 1) want.push({ key: `s${list[0].id}`, ids: [list[0].id], lat: list[0].loc![0], lon: list[0].loc![1], dx: 0, dy: 0, level: levelOf(list[0]) })
      else
        want.push({
          key: `c${cc}`,
          ids: list.map((x) => x.id),
          lat: list.reduce((a, x) => a + x.loc![0], 0) / list.length,
          lon: list.reduce((a, x) => a + x.loc![1], 0) / list.length,
          dx: 0,
          dy: 0,
          level: worst(list.map(levelOf)),
        })
    }
  } else {
    // zoomed in: every server at its own place; those in the same town sit in a small ring
    const towns = new Map<string, StatusServer[]>()
    for (const sv of located) {
      const k = `${Math.round(sv.loc![0] / 0.2)}:${Math.round(sv.loc![1] / 0.2)}`
      towns.set(k, [...(towns.get(k) || []), sv])
    }
    for (const list of towns.values()) {
      list.forEach((sv, k) => {
        const a = list.length > 1 ? (k / list.length) * TAU - Math.PI / 2 : 0
        const rr = list.length > 1 ? 18 : 0
        want.push({ key: `s${sv.id}`, ids: [sv.id], lat: sv.loc![0], lon: sv.loc![1], dx: Math.cos(a) * rr, dy: Math.sin(a) * rr, level: levelOf(sv) })
      })
    }
  }
  const keep = new Set(want.map((x) => x.key))
  for (const [k, n] of nodes) {
    if (!keep.has(k)) {
      n.el.remove()
      nodes.delete(k)
    }
  }
  for (const w of want) {
    let n = nodes.get(w.key)
    if (!n) {
      const cluster = w.key.startsWith('c')
      const el = h(
        cluster ? 'button.sd-pin.sd-cluster' : 'button.sd-pin',
        { type: 'button' },
        h('span.sd-pin-target', { 'aria-hidden': 'true' }),
        h('i.sd-pin-ring', { 'aria-hidden': 'true' }),
        h('i.sd-pin-core', { 'aria-hidden': 'true' }),
        cluster ? h('b.sd-count', { 'aria-hidden': 'true' }) : null,
        h('i.sd-pin-lead', { 'aria-hidden': 'true', hidden: true }),
        h('span.sd-pin-l', h('b'), h('small'), h('span.sd-pin-rate', h('i.up'), h('i.down'))),
      ) as HTMLButtonElement
      n = { ...w, el }
      const node = n
      el.addEventListener('click', (e) => {
        e.stopPropagation()
        if (node.key.startsWith('c')) zoomTo(node.key.slice(1))
        else openDossier(node.ids[0], el)
      })
      nodes.set(w.key, n)
      layer.append(el)
    }
    Object.assign(n, w)
    const svs = n.ids.map((id) => mapServers.find((x) => x.id === id)!).filter(Boolean)
    const label = n.el.querySelector('.sd-pin-l') as HTMLElement
    n.el.dataset.level = n.level
    if (n.key.startsWith('c')) {
      const cc = n.key.slice(1)
      setText(n.el.querySelector('.sd-count'), String(svs.length))
      setText(label.children[0], countryName(cc))
      if (phone) label.setAttribute('data-count', String(svs.length))
      setText(label.children[1], t('{total} · {on} connected', { total: tCount(svs.length, '{n} server', '{n} servers'), on: svs.filter((x) => x.online).length }))
      pinRate(label, svs)
      n.el.setAttribute('aria-label', t('{country}: {servers}. Zoom in to see each.', { country: countryName(cc), servers: tCount(svs.length, '{n} server', '{n} servers') }))
      n.el.removeAttribute('aria-pressed')
    } else {
      const sv = svs[0]
      setText(label.children[0], sv.name)
      setText(label.children[1], [placeOf(sv.city, sv.cc), sv.approx ? t('about here') : ''].filter(Boolean).join(' · '))
      pinRate(label, svs)
      n.el.classList.toggle('approx', !!sv.approx)
      n.el.setAttribute('aria-label', t('{name}, {place}: {state}. Show its details.', { name: sv.name, place: placeOf(sv.city, sv.cc) || t('unknown place'), state: stateText(sv, n.level) }))
      n.el.toggleAttribute('aria-pressed', openId === sv.id)
    }
  }
  // where the panel is
  let hub = layer.querySelector('.sd-hub') as HTMLElement | null
  if (mapHub && !hub) {
    hub = h('span.sd-hub', { 'aria-hidden': 'true' }, h('i'), h('small', t('Panel')))
    layer.append(hub)
  } else if (!mapHub) hub?.remove()
  const back = app?.querySelector('.sd-map-back') as HTMLElement | null
  if (back) {
    back.hidden = phone || !zoomCc
    setText(back.querySelector('span'), zoomCc ? t('{country} · back to the world', { country: countryName(zoomCc) }) : '')
  }
  placeNodes()
}

// positions follow the view, every frame of a zoom
function placeNodes() {
  const map = app?.querySelector('.sd-map') as HTMLElement | null
  if (!map) return
  const W = map.clientWidth
  const H = map.clientHeight
  const phone = mobileMap.matches
  const { point } = projector(view, W, H)
  const pt = (n: { lat: number; lon: number; dx?: number; dy?: number }) => {
    const p = point(n.lat, n.lon)
    return { x: p.x + (n.dx || 0), y: p.y + (n.dy || 0) }
  }
  // points of neighbouring countries would sit on each other: each is moved apart just enough
  const at = new Map<MapNode, { x: number; y: number }>()
  for (const n of nodes.values()) at.set(n, pt(n))
  spread(at)
  for (const [n, p] of at) {
    if (phone && !zoomRaf) {
      p.x = clamp(p.x, 11, W - 11)
      p.y = clamp(p.y, 13, H - 13)
      const origin = point(n.lat, n.lon)
      const delta = Math.hypot(p.x - origin.x, p.y - origin.y)
      let anchor = n.el.querySelector<HTMLElement>('.sd-anchor')
      if (delta > 9) {
        if (!anchor) { anchor = h('i.sd-anchor'); n.el.prepend(anchor) }
        anchor.style.width = delta + 'px'
        anchor.style.transform = 'rotate(' + Math.atan2(origin.y - p.y, origin.x - p.x) + 'rad)'
      } else anchor?.remove()
    }
    n.el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`
    n.el.style.visibility = p.x < -30 || p.x > W + 30 || p.y < -30 || p.y > H + 30 ? 'hidden' : ''
  }
  const hub = map.querySelector('.sd-hub') as HTMLElement | null
  const hp = mapHub && !(phone && (zoomCc || zone)) ? pt(mapHub) : null
  if (hub) hub.hidden = !hp
  if (hub && hp) hub.style.transform = `translate(${hp.x.toFixed(1)}px, ${hp.y.toFixed(1)}px)`
  if (!phone || !zoomRaf) placeLabels(at, W, H, hp)
  // the strands: from the panel to every point, lit while the far end is connected
  const svg = map.querySelector('svg.sd-links') as SVGSVGElement | null
  if (!svg) return
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`)
  const arc = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    const mx = (a.x + b.x) / 2
    const my = (a.y + b.y) / 2 - Math.hypot(b.x - a.x, b.y - a.y) * 0.18
    return `M${a.x.toFixed(1)},${a.y.toFixed(1)} Q${mx.toFixed(1)},${my.toFixed(1)} ${b.x.toFixed(1)},${b.y.toFixed(1)}`
  }
  const list = [...nodes.values()]
  const links = new Map<string, [{ x: number; y: number }, { x: number; y: number }, string]>()
  // zoomed into a country: only its own strands, not those passing through the frame to elsewhere
  const shown = zoomCc && !phone ? list.filter((n) => mapServers.find((x) => x.id === n.ids[0])?.cc === zoomCc) : list
  if (hp) for (const n of shown) links.set(n.key, [hp, at.get(n)!, n.level])
  else {
    // no panel on the map: the points joined by their shortest strands
    const ps = list.map((n) => at.get(n)!)
    const inTree = new Set<number>(ps.length ? [0] : [])
    const nearest = ps.map(() => ({ distance: Infinity, index: 0 }))
    let added = 0
    while (inTree.size < ps.length) {
      let best: [number, number, number] = [-1, -1, Infinity]
      for (let j = 0; j < ps.length; j++) {
        if (inTree.has(j)) continue
        const d = Math.hypot(ps[added].x - ps[j].x, ps[added].y - ps[j].y)
        if (d < nearest[j].distance) nearest[j] = { distance: d, index: added }
        if (nearest[j].distance < best[2]) best = [nearest[j].index, j, nearest[j].distance]
      }
      added = best[1]
      inTree.add(added)
      links.set(`${list[best[0]].key}~${list[best[1]].key}`, [ps[best[0]], ps[best[1]], worst([list[best[0]].level, list[best[1]].level])])
    }
  }
  for (const [k, st] of strands) {
    if (links.has(k) && st.base.parentNode === svg) continue
    st.base.remove()
    st.pulse?.remove()
    strands.delete(k)
  }
  for (const [k, [a, b, lv]] of links) {
    let st = strands.get(k)
    if (st && st.lv !== lv) {
      st.base.setAttribute('class', `sd-link ${lv}`)
      if (lv === 'crit') {
        st.pulse?.remove()
        st.pulse = null
      } else if (!st.pulse) st.base.after((st.pulse = pulse()))
      st.lv = lv
    }
    if (!st) {
      const base = s('path', { class: `sd-link ${lv}` })
      const p = lv === 'crit' ? null : pulse()
      svg.append(base)
      if (p) svg.append(p)
      st = { base, pulse: p, lv }
      strands.set(k, st)
    }
    const d = arc(a, b)
    st.base.setAttribute('d', d)
    st.pulse?.setAttribute('d', d)
  }
}
const pinR = (n: MapNode) => mobileMap.matches ? (zoomCc ? 15 : 7) : (n.key.startsWith('c') ? 21 : 14)

// points closer than their rings allow are pushed apart, a little each round, the bigger ones less
function spread(at: Map<MapNode, { x: number; y: number }>) {
  const list = [...at.entries()]
  for (let round = 0; round < 24; round++) {
    let moved = false
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const [na, a] = list[i]
        const [nb, b] = list[j]
        const need = pinR(na) + pinR(nb) + 6
        let dx = b.x - a.x
        let dy = b.y - a.y
        let d = Math.hypot(dx, dy)
        if (d >= need) continue
        if (d < 0.01) {
          // the same spot: apart along a slant, the same way each time
          dx = Math.cos(j * 2.4)
          dy = Math.sin(j * 2.4)
          d = 1
        }
        const push = (need - d) / 2 + 0.5
        const ux = dx / d
        const uy = dy / d
        a.x -= ux * push
        a.y -= uy * push
        b.x += ux * push
        b.y += uy * push
        moved = true
      }
    if (!moved) break
  }
}

interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}
const lastSpot = new Map<string, [[number, number], number]>()
const hits = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1

// every point's words where they cover nothing: the first free place of eight around it (the busiest
// points choose first); where none is free, the name alone; where even that is not, nothing until the
// point is pointed at or chosen
function placeLabels(at: Map<MapNode, { x: number; y: number }>, W: number, H: number, hp: { x: number; y: number } | null) {
  const taken: Box[] = []
  for (const [n, p] of at) {
    const r = mobileMap.matches ? 12 : pinR(n)
    taken.push({ x0: p.x - r, y0: p.y - r, x1: p.x + r, y1: p.y + r })
  }
  if (hp) taken.push({ x0: hp.x - 6, y0: hp.y - 7, x1: hp.x + 48, y1: hp.y + 7 })
  // sizes first, all at once (reading after each move would lay the page out again every time)
  const size = new Map<MapNode, { full: [number, number]; name: [number, number] }>()
  for (const n of at.keys()) n.el.classList.remove('tight', 'quiet')
  for (const n of at.keys()) {
    const l = n.el.querySelector('.sd-pin-l') as HTMLElement
    const b = l.firstElementChild as HTMLElement
    size.set(n, { full: [l.offsetWidth, l.offsetHeight], name: [b.offsetWidth, b.offsetHeight] })
  }
  // the chosen point first, then the most servers; by key after that, so updates never reshuffle them
  const weight = (n: MapNode) => (n.el.hasAttribute('aria-pressed') ? 1e6 : 0) + n.ids.length
  const order = [...at.keys()].sort((a, b) => weight(b) - weight(a) || a.key.localeCompare(b.key))
  const phone = mobileMap.matches
  const projection = phone ? projector(view, W, H) : null
  for (const n of order) {
    const p = at.get(n)!
    const r = pinR(n)
    const l = n.el.querySelector('.sd-pin-l') as HTMLElement
    const sz = size.get(n)!
    if (!sz.full[0]) continue
    if (projection) {
      // Prefer the clear bands around the continents. Reserve the entire touch area,
      // and leave overflow names accessible from the region table below the map.
      const [w, h] = sz.full
      const lead = n.el.querySelector('.sd-pin-lead') as HTMLElement
      let best: { box: Box; x: number; y: number; cost: number } | undefined
      const consider = (x: number, y: number) => {
        const box = { x0: x - w / 2 - 6, x1: x + w / 2 + 6, y0: y - 21, y1: y + 21 }
        if (box.x0 < 0 || box.x1 > W || box.y0 < 0 || box.y1 > H || taken.some(b => hits(b, box))) return
        let cost = Math.hypot(x - p.x, y - p.y)
        if (cost > W * .38) return
        const row = projection.row(y)
        if (row && !zoomCc) {
          for (const xx of [x - w / 3, x, x + w / 3]) {
            if (isLand(row.lat, (xx - row.x0) / row.step)) cost += 19
          }
        }
        if (view.globe && y === 24) cost -= 36
        if (!best || cost < best.cost) best = { x, y, cost, box }
      }
      if (view.globe) for (const off of [0, -25, 25, -50, 50]) consider(p.x + off, 24)
      for (const d of [46, 65, 86, 108, 128]) {
        for (let i = 0; i < 12; i++) {
          const angle = i * TAU / 12
          consider(p.x + Math.cos(angle) * (d + w / 3), p.y + Math.sin(angle) * d)
        }
      }
      n.el.classList.toggle('quiet', !best)
      lead.hidden = !best
      if (!best) {
        l.style.left = (p.x > W / 2 ? -w - 14 : 14) + 'px'
        l.style.top = '-7px'
        continue
      }
      taken.push(best.box)
      const dx = best.x - p.x, dy = best.y - p.y
      const gap = Math.min((w / 2 + 5) / Math.max(.001, Math.abs(dx)), (h / 2 + 5) / Math.max(.001, Math.abs(dy)))
      l.style.left = (dx - w / 2) + 'px'
      l.style.top = (dy - h / 2) + 'px'
      lead.style.left = lead.style.top = '0'
      lead.style.width = Math.max(0, Math.hypot(dx, dy) * (1 - gap)) + 'px'
      lead.style.transform = 'rotate(' + Math.atan2(dy, dx) + 'rad)'
      continue
    }
    // around the point in eight directions, right next to it and then further out (joined by a line):
    // [left, top, side, how far] for a label w wide and h high, relative to the point
    const dirs: [number, number][] = [
      [1, 0],
      [-1, 0],
      [0.71, 0.71],
      [0.71, -0.71],
      [-0.71, 0.71],
      [-0.71, -0.71],
      [0, 1],
      [0, -1],
    ]
    if (p.x > W * 0.72) [dirs[0], dirs[1]] = [dirs[1], dirs[0]]
    const spot = (w: number, h: number, [ux, uy]: [number, number], d: number): [number, number, string, number, number, number] => {
      const ax = ux * d
      const ay = uy * d
      const x = ux > 0.3 ? ax : ux < -0.3 ? ax - w : ax - w / 2
      const y = uy > 0.3 ? ay : uy < -0.3 ? ay - h : ay - 7
      return [x, y, ux > 0.3 ? 'right' : ux < -0.3 ? 'left' : 'mid', d, ux, uy]
    }
    // where its words were last time comes first, so they stay put while that place is free
    const was = lastSpot.get(n.key)
    const fit = (w: number, h: number, d: number) => {
      const tries = was && was[1] === d ? [was[0], ...dirs.filter((x) => x !== was[0])] : dirs
      for (const dir of tries) {
        const sp = spot(w, h, dir, d)
        // room around words, more across (side by side, two names would read as one)
        const box = { x0: p.x + sp[0] - 10, y0: p.y + sp[1] - 4, x1: p.x + sp[0] + w + 10, y1: p.y + sp[1] + h + 4 }
        if (box.x0 < 0 || box.y0 < 0 || box.x1 > W || box.y1 > H) continue
        if (taken.some((t) => hits(t, box))) continue
        taken.push(box)
        lastSpot.set(n.key, [dir, d])
        return sp
      }
      return null
    }
    const rings = [r + 3, r + 26, r + 52].sort((x, y) => (y === was?.[1] ? 1 : 0) - (x === was?.[1] ? 1 : 0))
    let place: [number, number, string, number, number, number] | null = null
    for (const d of rings) if (!place) place = fit(sz.full[0], sz.full[1], d)
    if (!place)
      for (const d of rings)
        if (!place) {
          place = fit(sz.name[0], sz.name[1], d)
          if (place) n.el.classList.add('tight')
        }
    if (!place) {
      n.el.classList.add('quiet')
      // shown on pointing, to the side away from the nearer edge
      place = spot(sz.full[0], sz.full[1], p.x > W * 0.72 ? [-1, 0] : [1, 0], r + 3)
    }
    // further out, a line from the point's ring to its words
    const lead = n.el.querySelector('.sd-pin-lead') as HTMLElement | null
    if (lead) {
      const far = place[3] > r + 3
      lead.hidden = !far
      if (far) {
        lead.style.left = `${(place[4] * r).toFixed(1)}px`
        lead.style.top = `${(place[5] * r).toFixed(1)}px`
        lead.style.width = `${(place[3] - r - 2).toFixed(1)}px`
        lead.style.transform = `rotate(${Math.atan2(place[5], place[4]).toFixed(3)}rad)`
      }
    }
    l.style.left = `${place[0].toFixed(1)}px`
    l.style.top = `${place[1].toFixed(1)}px`
    n.el.dataset.side = place[2]
  }
}

const strands = new Map<string, { base: SVGElement; pulse: SVGElement | null; lv: string }>()
let strandN = 0
// the light running along a strand; each starts at its own point of the run
const pulse = () => s('path', { class: 'sd-link-pulse', pathLength: '100', style: `animation-delay:-${((strandN++ * 1.13) % 3.2).toFixed(2)}s` })

let zoomRaf = 0
let pendingMap: [StatusPayload, Level] | null = null
function animateView(to: View, done?: () => void) {
  cancelAnimationFrame(zoomRaf)
  zoomRaf = 0
  const from = { ...view }
  const t0 = performance.now()
  const ms = still() ? 0 : 750
  const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2)
  const map = app?.querySelector('.sd-map')
  map?.classList.add('moving')
  const tick = () => {
    const k = ms ? Math.min(1, (performance.now() - t0) / ms) : 1
    const e = ease(k)
    const span = from.lon1 - from.lon0
    const ratio = (to.lon1 - to.lon0) / span
    // Interpolate the field of view geometrically for an even perceived zoom speed.
    const f = mobileMap.matches && Math.abs(ratio - 1) > .001 ? (Math.pow(ratio, e) - 1) / (ratio - 1) : e
    view = {
      globe: (from.globe || 0) * (1 - e) + (to.globe || 0) * e,
      lon0: from.lon0 + (to.lon0 - from.lon0) * f, lon1: from.lon1 + (to.lon1 - from.lon1) * f,
      lat0: from.lat0 + (to.lat0 - from.lat0) * f, lat1: from.lat1 + (to.lat1 - from.lat1) * f,
    }
    drawMap()
    placeNodes()
    if (k < 1) {
      zoomRaf = requestAnimationFrame(tick)
      return
    }
    zoomRaf = 0
    view = to
    map?.classList.remove('moving')
    done?.()
    if (pendingMap) {
      const [p, lv] = pendingMap
      pendingMap = null
      renderMap(p, lv)
    }
  }
  tick()
}

function selectZone(name: string) {
  closeDossier()
  zone = name
  zoomCc = null
  if (name) void loadCoast()
  animateView(homeView(), buildNodes)
}

function zoomTo(cc: string) {
  const list = mapServers.filter((x) => (x.cc || '?') === cc && x.loc)
  if (!list.length) return
  closeDossier()
  void loadCoast()
  zoomCc = cc
  if (mobileMap.matches) {
    zone = zoneOf(list[0])
    const rect = app?.querySelector('.sd-map')?.getBoundingClientRect()
    if (rect && rect.top < 16) scrollToChapter('sdMapCh')
    animateView(currentMapView(), buildNodes)
    return
  }
  buildNodes()
  animateView(fitView(list.map((x) => x.loc!), 14, mapAspect()))
  ;(app?.querySelector('.sd-map-back') as HTMLElement | null)?.focus({ preventScroll: true })
}

function zoomOut(quiet = false) {
  if (mobileMap.matches) return selectZone('')
  if (!zoomCc) return
  const cc = zoomCc
  zoomCc = null
  closeDossier()
  animateView(homeView(), () => {
    buildNodes()
    if (!quiet) nodes.get(`c${cc}`)?.el.focus({ preventScroll: true })
  })
}

// ---------------------------------------------------------------- a server, opened

let openId: number | null = null
let openFrom: HTMLElement | null = null
interface Dossier {
  root: HTMLElement
  state: HTMLElement
  index: HTMLElement
  name: HTMLElement
  place: HTMLElement
  up: HTMLElement
  down: HTMLElement
  spark: HTMLCanvasElement
  holds: { bar: HTMLElement; val: HTMLElement }[]
  sys: HTMLElement
  bw: HTMLElement
  bwBar: HTMLElement
  bwSub: HTMLElement
  a24: HTMLElement
  a30: HTMLElement
  marks: HTMLElement
  facts: HTMLElement
}
let dos: Dossier | null = null

function buildDossier(): Dossier {
  const up = h('b')
  const down = h('b')
  const spark = h('canvas.sd-dos-spark', { 'aria-hidden': 'true' }) as HTMLCanvasElement
  const holds = [t('CPU'), t('Memory'), t('Disk')].map((label) => ({ label, bar: h('i'), val: h('b') }))
  const bw = h('b')
  const bwBar = h('i')
  const bwSub = h('small')
  const a24 = h('b')
  const a30 = h('b')
  const marks = h('span.sd-marks')
  const facts = h('dl.sd-dos-facts')
  const state = h('span.sd-dos-state')
  const index = h('span.sd-dos-index')
  const name = h('h3#sdDosName')
  const place = h('p.sd-dos-place')
  const btn = (cls: string, label: string, on: () => void, kids?: Node | string) => {
    const b = h(`button.${cls}`, { type: 'button', 'aria-label': label, title: label }, kids || '') as HTMLButtonElement
    b.addEventListener('click', on)
    return b
  }
  const root = h(
    'section.sd-dossier',
    { role: 'dialog', 'aria-labelledby': 'sdDosName', hidden: true },
    h(
      'header.sd-dos-top',
      state,
      index,
      h(
        'span.sd-dos-nav',
        btn('sd-dos-prev', t('Previous server'), () => step(-1), '‹'),
        btn('sd-dos-next', t('Next server'), () => step(1), '›'),
        btn('sd-dos-close', t('Close'), () => closeDossier(), '×'),
      ),
    ),
    h('div.sd-dos-head', name, place),
    h('div.sd-dos-sec', h('h4', t('Moving now')), h('div.sd-dos-rates', h('span', h('small', t('Sending')), up), h('span', h('small', t('Receiving')), down)), spark),
    h(
      'div.sd-dos-sec',
      h('h4', t('Load')),
      h(
        'div.sd-dos-holds',
        holds.map((x) => h('div', h('span', h('small', x.label), x.val), h('span.sd-dos-bar', x.bar))),
      ),
      h('p.sd-dos-sys', ''),
    ),
    h('div.sd-dos-sec', h('h4', t('Bandwidth this month')), h('div.sd-dos-bw', bw, h('span.sd-dos-bar', bwBar), bwSub)),
    h('div.sd-dos-sec', h('h4', t('Available')), h('div.sd-dos-rates', h('span', h('small', t('Last 24 h')), a24), h('span', h('small', t('Last 30 days')), a30)), marks),
    facts,
    h('footer.sd-dos-foot', btn('sd-dos-more', t('Open the full history of this server'), () => {
      if (openId != null) openHistory(openId)
    }, t('Full history'))),
  )
  const sys = root.querySelector('.sd-dos-sys') as HTMLElement
  return { root, state, index, name, place, up, down, spark, holds: holds.map((x) => ({ bar: x.bar, val: x.val })), sys, bw, bwBar, bwSub, a24, a30, marks, facts }
}

function openDossier(id: number, from: HTMLElement) {
  const wrap = app?.querySelector('.sd-mapwrap') as HTMLElement | null
  if (!wrap) return
  if (!dos) {
    dos = buildDossier()
    wrap.append(dos.root)
  }
  const was = openId
  // opened again while it was closing: it opens anew
  const closing = dos.root.classList.contains('out')
  dos.root.classList.remove('out')
  openId = id
  openFrom = from
  if (dos.root.hidden || closing) {
    dos.root.hidden = false
    dos.root.classList.remove('in')
    void dos.root.offsetWidth
    dos.root.classList.add('in')
  } else if (was !== id) {
    dos.root.classList.remove('swap')
    void dos.root.offsetWidth
    dos.root.classList.add('swap')
  }
  fillDossier() // once it is shown, so the curve has its size
  for (const n of nodes.values()) if (!n.key.startsWith('c')) n.el.toggleAttribute('aria-pressed', n.ids[0] === id)
  ;(dos.root.querySelector('.sd-dos-close') as HTMLElement | null)?.focus({ preventScroll: true })
}

function closeDossier() {
  if (!dos || dos.root.hidden || dos.root.classList.contains('out')) return
  const root = dos.root
  openId = null
  for (const n of nodes.values()) n.el.removeAttribute('aria-pressed')
  const from = openFrom
  openFrom = null
  from?.focus({ preventScroll: true })
  if (still()) {
    root.hidden = true
    return
  }
  root.classList.remove('in', 'swap')
  void root.offsetWidth
  root.classList.add('out')
  const end = (e?: AnimationEvent) => {
    if (e && (e.target !== root || !e.animationName.startsWith('sd-close'))) return
    root.removeEventListener('animationend', end)
    clearTimeout(late)
    if (!root.classList.contains('out')) return
    root.classList.remove('out')
    root.hidden = true
  }
  const late = window.setTimeout(end, 700)
  root.addEventListener('animationend', end)
}

function step(d: number) {
  if (openId == null || !mapServers.length) return
  const i = mapServers.findIndex((x) => x.id === openId)
  const next = mapServers[(i + d + mapServers.length) % mapServers.length]
  const from = nodes.get(`s${next.id}`)?.el || nodes.get(`c${next.cc}`)?.el || (app?.querySelector('.sd-map') as HTMLElement)
  openDossier(next.id, from)
}

function fillDossier() {
  if (!dos || openId == null) return
  const i = mapServers.findIndex((x) => x.id === openId)
  const sv = mapServers[i]
  if (!sv) {
    closeDossier()
    return
  }
  const lv = levelOf(sv)
  dos.root.dataset.level = lv
  setText(dos.state, stateText(sv, lv))
  setText(dos.index, t('{i} of {n}', { i: i + 1, n: mapServers.length }))
  setText(dos.name, sv.name)
  const local = sv.tz ? localTime(sv.tz, nowDate()) : null
  setText(dos.place, [placeOf(sv.city, sv.cc) || t('No location'), local ? t('{time} there', { time: local }) : ''].filter(Boolean).join(' · '))
  setText(dos.up, sv.online ? rate(sv.speed?.up || 0) : '—')
  setText(dos.down, sv.online ? rate(sv.speed?.down || 0) : '—')
  drawSpark(dos.spark, perServer.get(sv.id) || [])
  const vals = [sv.sys?.cpu, sv.sys?.mem, sv.sys?.disk]
  vals.forEach((v, k) => {
    const pct = v == null || !sv.online ? 0 : clamp(v, 0, 100)
    dos!.holds[k].bar.style.width = `${pct}%`
    dos!.holds[k].bar.dataset.level = pct >= 90 ? 'crit' : pct >= 75 ? 'warn' : ''
    setText(dos!.holds[k].val, v == null || !sv.online ? '—' : pctText(v, 0))
  })
  const sysBits = [
    sv.sys?.load ? t('load {v}', { v: sv.sys.load.map((x) => x.toFixed(2)).join(' · ') }) : '',
    sv.sys?.cores ? tCount(sv.sys.cores, '{n} core', '{n} cores') : '',
    sv.sys?.uptime && sv.online ? t('up {dur}', { dur: dur(sv.sys.uptime) }) : '',
  ]
  setText(dos.sys, sv.online ? sysBits.filter(Boolean).join('   ') : t('No reading while it is offline'))
  const b = sv.bandwidth
  if (b && b.limit > 0) {
    const pct = clamp((b.used / b.limit) * 100, 0, 100)
    setText(dos.bw, t('{used} of {total}', { used: bytes(b.used), total: bytes(b.limit) }))
    dos.bwBar.style.width = `${pct}%`
    dos.bwBar.dataset.level = pct >= 90 ? 'crit' : pct >= 75 ? 'warn' : ''
    const days = b.next_reset ? Math.max(0, Math.round((b.next_reset - now()) / 86400)) : null
    setText(dos.bwSub, t('{pct} used', { pct: pctText(pct, 0) }) + (days != null ? ` · ${t('starts over in {n}', { n: tCount(days, '{n} day', '{n} days') })}` : ''))
  } else {
    const cy = sv.cycle
    setText(dos.bw, cy ? t('{bytes} carried', { bytes: bytes(cy.up + cy.down) }) : t('Not measured'))
    dos.bwBar.style.width = '0%'
    setText(dos.bwSub, cy ? `↑ ${bytes(cy.up)}  ↓ ${bytes(cy.down)}` : '')
  }
  const av = sv.availability
  setText(dos.a24, availText(av?.h24))
  setText(dos.a30, availText(av?.d30))
  clear(dos.marks)
  const dayLabels = last?.p?.days || []
  for (let k = 0; k < (av?.days.length || 0); k++) {
    const v = av?.days[k]
    const label = dayLabels[k] ? isoMD(dayLabels[k]) : ''
    dos.marks.append(
      h('i', {
        'data-level': dayLevel(av?.down?.[k]),
        title: [label, v == null ? t('no data') : `${t('up {pct}', { pct: pctText(v, 2) })} · ${downText(av?.down?.[k])}`].filter(Boolean).join(' · '),
      }),
    )
  }
  clear(dos.facts)
  const fact = (k: string, v: string) => dos!.facts.append(h('div', h('dt', k), h('dd', v)))
  if (sv.host?.os) fact(t('Operating system'), sv.host.os)
  if (sv.addrs?.length) fact(t('Address'), sv.addrs.join(', '))
  if (sv.expires) fact(t('Paid until'), isoLong(sv.expires))
  if (sv.loc)
    fact(
      t('Position'),
      `${Math.abs(sv.loc[0]).toFixed(1)}° ${sv.loc[0] >= 0 ? 'N' : 'S'}  ${Math.abs(sv.loc[1]).toFixed(1)}° ${sv.loc[1] >= 0 ? 'E' : 'W'}${sv.approx ? t(' (approximate)') : ''}`,
    )
  dos.facts.hidden = !dos.facts.children.length
}

function drawSpark(c: HTMLCanvasElement, pts: [number, number, number][]) {
  const w = c.clientWidth
  const ht = c.clientHeight
  if (!w || !ht) return
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  c.width = Math.round(w * dpr)
  c.height = Math.round(ht * dpr)
  const g = c.getContext('2d')
  if (!g) return
  g.setTransform(dpr, 0, 0, dpr, 0, 0)
  g.clearRect(0, 0, w, ht)
  if (pts.length < 2) return
  const t0 = pts[0][0]
  const t1 = pts[pts.length - 1][0]
  const max = Math.max(1, ...pts.map((x) => Math.max(x[1], x[2]))) * 1.12
  const X = (t: number) => ((t - t0) / Math.max(1, t1 - t0)) * w
  const Y = (v: number) => ht - 2 - (v / max) * (ht - 6)
  const line = (k: 1 | 2, col: string, fill: string | null) => {
    g.beginPath()
    pts.forEach((x, i) => (i ? g.lineTo(X(x[0]), Y(x[k])) : g.moveTo(X(x[0]), Y(x[k]))))
    if (fill) {
      g.lineTo(w, ht)
      g.lineTo(0, ht)
      g.closePath()
      g.fillStyle = fill
      g.fill()
      g.beginPath()
      pts.forEach((x, i) => (i ? g.lineTo(X(x[0]), Y(x[k])) : g.moveTo(X(x[0]), Y(x[k]))))
    }
    g.strokeStyle = col
    g.lineWidth = 1.3
    g.stroke()
  }
  line(2, '#7fb0ff', 'rgba(60, 120, 230, .18)')
  line(1, 'rgba(220, 230, 245, .55)', null)
}

// ---------------------------------------------------------------- II. the weather

const hist: [number, number, number][] = [] // [time, up, down] for all servers together
const perServer = new Map<number, [number, number, number][]>() // the same for each server

export function getServerLiveSeries(id: number): [number, number, number][] {
  return perServer.get(id) || []
}

export function loadHistory(seriesByServer: Record<number, [number, number, number][]>) {
  const sum = new Map<number, [number, number]>()
  for (const [sid, series] of Object.entries(seriesByServer)) {
    const lastPoint = series.at(-1)
    if (!lastPoint) continue
    const recent = perServer.get(Number(sid)) || []
    perServer.set(Number(sid), [...series, ...recent.filter(point => point[0] > lastPoint[0])])
    const buckets = new Map<number, [number, number]>()
    for (const [t, up, dn] of series) buckets.set(Math.round(t / 10) * 10, [up, dn])
    for (const [t, [up, dn]] of buckets) {
      const v = sum.get(t) || [0, 0]
      sum.set(t, [v[0] + up, v[1] + dn])
    }
  }
  const pts = [...sum.entries()].sort((a, b) => a[0] - b[0]).map(([t, [u, dn]]) => [t, u, dn] as [number, number, number])
  const lastPoint = pts.at(-1)
  if (lastPoint) {
    hist.splice(0, hist.length, ...pts, ...hist.filter(x => x[0] > lastPoint[0]))
    drawRidge()
  }
}

function record(p: StatusPayload) {
  const t = now()
  if (hist.length && t - hist[hist.length - 1][0] < 4) return
  hist.push([t, p.servers.reduce((a, x) => a + (x.speed?.up || 0), 0), p.servers.reduce((a, x) => a + (x.speed?.down || 0), 0)])
  while (hist.length && hist[0][0] < t - 1800) hist.shift()
  for (const sv of p.servers) {
    const list = perServer.get(sv.id) || []
    list.push([t, sv.online ? sv.speed?.up || 0 : 0, sv.online ? sv.speed?.down || 0 : 0])
    while (list.length && list[0][0] < t - 1800) list.shift()
    perServer.set(sv.id, list)
  }
}

function renderReadouts(p: StatusPayload) {
  const box = app?.querySelector('#sdReadouts') as HTMLElement | null
  if (!box) return
  const up = p.servers.reduce((a, x) => a + (x.speed?.up || 0), 0)
  const dn = p.servers.reduce((a, x) => a + (x.speed?.down || 0), 0)
  const peak = hist.reduce((a, x) => Math.max(a, x[1] + x[2]), up + dn)
  const fig = (k: string, v: string) => h('div', h('dt', k), h('dd', v))
  clear(box).append(fig(t('Sending now'), rate(up)), fig(t('Receiving now'), rate(dn)), fig(t('Peak, 30 minutes'), rate(peak)), fig(t('Reported traffic'), bytes(p.totals.traffic)))
}

let ridgeHoverIdx: number | null = null

function hms(ts: number): string {
  const d = new Date(ts * 1000)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

function drawRidge() {
  const c = app?.querySelector('#sdRidge') as HTMLCanvasElement | null
  if (!c) return
  const box = c.parentElement as HTMLElement
  const w = box.clientWidth
  const ht = box.clientHeight
  if (!w || !ht) return
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  c.width = Math.round(w * dpr)
  c.height = Math.round(ht * dpr)
  const g = c.getContext('2d')
  if (!g) return
  g.setTransform(dpr, 0, 0, dpr, 0, 0)
  g.clearRect(0, 0, w, ht)
  const note = app?.querySelector('#sdRidgeNote') as HTMLElement | null
  const tip = app?.querySelector('#sdRidgeTip') as HTMLElement | null
  if (note) note.hidden = hist.length > 1
  if (hist.length < 2) {
    if (tip) tip.hidden = true
    return
  }
  const t1 = hist[hist.length - 1][0]
  const t0 = Math.min(hist[0][0], t1 - 60)
  const max = Math.max(1, ...hist.map((x) => Math.max(x[1], x[2]))) * 1.15
  const X = (t: number) => ((t - t0) / (t1 - t0)) * w
  const Y = (v: number) => ht - 26 - (v / max) * (ht - 50)
  // the far ridge: data sent; the near one: data received
  const ridge = (k: 1 | 2, fillTop: string, fillLow: string, line: string, glow: boolean) => {
    g.beginPath()
    g.moveTo(0, ht)
    hist.forEach((x, i) => {
      const px = X(x[0])
      const py = Y(x[k])
      if (i === 0) g.lineTo(px, py)
      else {
        const prev = hist[i - 1]
        const cx = (X(prev[0]) + px) / 2
        g.bezierCurveTo(cx, Y(prev[k]), cx, py, px, py)
      }
    })
    g.lineTo(w, ht)
    g.closePath()
    const gr = g.createLinearGradient(0, 0, 0, ht)
    gr.addColorStop(0, fillTop)
    gr.addColorStop(1, fillLow)
    g.fillStyle = gr
    g.fill()
    g.beginPath()
    hist.forEach((x, i) => {
      const px = X(x[0])
      const py = Y(x[k])
      if (i === 0) g.moveTo(px, py)
      else {
        const prev = hist[i - 1]
        const cx = (X(prev[0]) + px) / 2
        g.bezierCurveTo(cx, Y(prev[k]), cx, py, px, py)
      }
    })
    g.save()
    if (glow) {
      g.shadowColor = 'rgba(90, 150, 255, .85)'
      g.shadowBlur = 10
    }
    g.strokeStyle = line
    g.lineWidth = glow ? 1.6 : 1
    g.stroke()
    g.restore()
  }
  ridge(1, 'rgba(150, 162, 160, .30)', 'rgba(60, 68, 66, .10)', 'rgba(205, 214, 212, .55)', false)
  ridge(2, 'rgba(60, 120, 230, .34)', 'rgba(8, 14, 26, .85)', '#8fbaff', true)

  // Interactive hover vertical crosshair & luminous sample markers
  const pt = ridgeHoverIdx != null ? hist[Math.min(ridgeHoverIdx, hist.length - 1)] : null
  if (pt) {
    const px = X(pt[0])
    const yUp = Y(pt[1])
    const yDn = Y(pt[2])
    const lineGrad = g.createLinearGradient(0, 0, 0, ht - 20)
    lineGrad.addColorStop(0, 'rgba(143, 184, 255, 0)')
    lineGrad.addColorStop(0.18, 'rgba(143, 184, 255, .55)')
    lineGrad.addColorStop(0.85, 'rgba(143, 184, 255, .45)')
    lineGrad.addColorStop(1, 'rgba(143, 184, 255, 0)')
    g.save()
    g.strokeStyle = lineGrad
    g.lineWidth = 1
    g.beginPath()
    g.moveTo(px, 4)
    g.lineTo(px, ht - 20)
    g.stroke()

    const dot = (y: number, fill: string, glowColor: string) => {
      g.save()
      g.shadowColor = glowColor
      g.shadowBlur = 10
      g.fillStyle = fill
      g.beginPath()
      g.arc(px, y, 3.6, 0, TAU)
      g.fill()
      g.strokeStyle = 'rgba(6, 12, 22, .9)'
      g.lineWidth = 1.2
      g.stroke()
      g.restore()
    }
    dot(yUp, 'rgba(220, 230, 228, .95)', 'rgba(210, 220, 220, .75)')
    dot(yDn, '#b5d2ff', 'rgba(70, 130, 245, .95)')
    g.restore()

    if (tip) {
      tip.hidden = false
      clear(tip).append(
        h('div.sd-rt-time', hms(pt[0])),
        h('div.sd-rt-row.tot', h('span', t('Moving now')), h('b', rate(pt[1] + pt[2]))),
        h('div.sd-rt-row.up', h('span', `↑ ${t('Sending')}`), h('b', rate(pt[1]))),
        h('div.sd-rt-row.dn', h('span', `↓ ${t('Receiving')}`), h('b', rate(pt[2]))),
      )
      const tipW = tip.offsetWidth || 168
      const placeLeft = px > w - tipW - 22
      const left = clamp(placeLeft ? px - tipW - 14 : px + 14, 6, Math.max(6, w - tipW - 6))
      const top = clamp(Math.min(yUp, yDn) - 24, 10, Math.max(10, ht - 110))
      tip.style.left = `${left}px`
      tip.style.top = `${top}px`
    }
  } else if (tip) {
    tip.hidden = true
  }

  // the time along the bottom, and the top of the scale
  g.fillStyle = 'rgba(236, 232, 223, .55)'
  g.font = '500 10px "Avenir Next", "Helvetica Neue", system-ui, sans-serif'
  g.textBaseline = 'bottom'
  g.fillText(hm(t0), 2, ht - 4)
  const r = hm(t1)
  g.fillText(r, w - g.measureText(r).width - 2, ht - 4)
  g.textBaseline = 'top'
  g.fillText(rate(max / 1.15), 2, 4)
}
