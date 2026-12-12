import { s } from './dom'

// The curves grow directly from the title rule. Nothing covers or delays the status.
export function networkIntro() {
  const svg = s('svg', { class: 'sd-intro', 'data-start': performance.now(), viewBox: '-200 -28 400 56', preserveAspectRatio: 'none', 'aria-hidden': 'true' })
  const dot = (x: number, y: number, r: number) => s('rect', {
    x: -r, y: -r, width: 2 * r, height: 2 * r,
    transform: `translate(${x} ${y}) rotate(45)`,
  })
  for (const side of [-1, 1]) {
    const half = s('g', { transform: `scale(${side} 1)` })
    for (let i = 0; i < 6; i++) {
      const width = [159, 176, 145, 191, 151, 164][i]
      const height = [19, -18, -7, 11, 15, -13][i]
      const at = (u: number) => Math.sin(3.7 * u + (i - 2.5) * .35) * height * u ** .54
      let d = 'M0 0'
      for (let j = 1; j <= 40; j++) d += `L${width * j / 40} ${at(j / 40).toFixed(2)}`
      const attrs = { d, pathLength: 100, fill: 'none', style: `animation-delay:${i * 45}ms` }
      const end = dot(width, at(1), i % 3 === 0 ? 3.1 : 1.5)
      end.style.animationDelay = `${420 + i * 45}ms`
      half.append(s('path', attrs), s('path', { ...attrs, class: 'sd-signal' }), end)
    }
    svg.append(half)
  }
  svg.append(dot(0, 0, 3.5))
  return svg
}
