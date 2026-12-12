// The floating tooltip and the linked crosshairs belong to one pointer at a time.
const TOUCH_TIP_MS = 1000
let activeChart: { id: number; leave: () => void; timer?: number } | null = null

export function clearChartPointer() {
  const chart = activeChart
  if (!chart) return
  activeChart = null
  window.clearTimeout(chart.timer)
  chart.leave()
}

// Scroll does not bubble from the drawer. Capture it before a chart can redraw a stale tip.
window.addEventListener('scroll', clearChartPointer, { capture: true, passive: true })
window.addEventListener('blur', clearChartPointer)
document.addEventListener('visibilitychange', clearChartPointer)
window.addEventListener('pointerdown', clearChartPointer, true)
window.addEventListener('pointercancel', clearChartPointer, true)
window.addEventListener('pointerup', (e) => {
  if (!activeChart || activeChart.timer != null || e.pointerType === 'mouse' || e.pointerId !== activeChart.id) return
  activeChart.timer = window.setTimeout(clearChartPointer, TOUCH_TIP_MS)
}, true)

export function bindChartPointer(el: HTMLCanvasElement | SVGElement, move: (ev: PointerEvent) => void, leave: () => void) {
  const track = (ev: Event) => {
    const e = ev as PointerEvent
    // A cancelled gesture must not restart from a trailing touch move.
    if (e.type === 'pointermove' && e.pointerType !== 'mouse' &&
        (activeChart?.id !== e.pointerId || activeChart.leave !== leave || activeChart.timer != null)) return
    if (activeChart?.leave !== leave || activeChart.id !== e.pointerId || activeChart.timer != null) {
      clearChartPointer()
      activeChart = { id: e.pointerId, leave }
    }
    move(e)
  }
  const reset = () => {
    if (activeChart?.leave === leave) clearChartPointer()
  }
  // Touch release also fires lostpointercapture and pointerleave. Only a normal
  // release gets the reading delay. Scroll, cancellation and teardown bypass it.
  const exit = (event: Event) => {
    if ((event as PointerEvent).pointerId === activeChart?.id && activeChart.timer == null) reset()
  }
  el.addEventListener('pointerdown', track)
  el.addEventListener('pointermove', track)
  el.addEventListener('pointerleave', exit)
  el.addEventListener('lostpointercapture', exit)
  return reset
}
