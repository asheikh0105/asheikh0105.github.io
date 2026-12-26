import * as THREE from 'three'
import { L3, TOOL, armBodies } from './kinematics.v2.js'

// Keeps the drawn arm off the page's solid elements (anything with data-solid:
// bubble pictures, captions, the Dance button). Works in canvas pixels: the
// arm's links are sampled as spheres, projected, and tested against the boxes.
const CLEARANCE = 4 // px of daylight kept around every element

export function solidRects(canvas, size) {
  const c = canvas.getBoundingClientRect()
  if (!c.width) return []
  const kx = size.width / c.width
  const ky = size.height / c.height
  const rects = Array.from(document.querySelectorAll('[data-solid]'), (el) => {
    const r = el.getBoundingClientRect()
    return { group: el.closest('[data-group]')?.dataset.group, x1: (r.left - c.left) * kx, x2: (r.right - c.left) * kx, y1: (r.top - c.top) * ky, y2: (r.bottom - c.top) * ky }
  })
  return groupRects(rects, size)
}

/**
 * Elements sharing a data-group become one solid field, so there is no gap
 * between them for the arm to hunt in. A field that would swallow the arm's
 * base (the two bottom buttons flanking it on phones) is left as separate parts.
 */
export function groupRects(rects, size) {
  const groups = new Map()
  const out = []
  for (const r of rects) {
    if (!r.group) out.push(r)
    else groups.set(r.group, [...(groups.get(r.group) ?? []), r])
  }
  for (const parts of groups.values()) {
    const field = {
      field: true,
      x1: Math.min(...parts.map((r) => r.x1)),
      x2: Math.max(...parts.map((r) => r.x2)),
      y1: Math.min(...parts.map((r) => r.y1)),
      y2: Math.max(...parts.map((r) => r.y2)),
    }
    const overBase = field.x1 < size.width / 2 && field.x2 > size.width / 2 && field.y2 > size.height * 0.7
    out.push(...(overBase ? parts : [field]))
  }
  return out
}

/**
 * A cursor inside a field is treated as sitting on the field's inner edge (the
 * side facing the arm), so the arm's target moves smoothly along that edge.
 */
export function outOfFields(x, y, rects, size) {
  const f = rects.find((r) => r.field && x > r.x1 && x < r.x2 && y > r.y1 && y < r.y2)
  if (!f) return [x, y]
  if (f.x2 <= size.width / 2) return [f.x2, y]
  if (f.x1 >= size.width / 2) return [f.x1, y]
  return [x, f.y2] // a field across the top: its underside
}

const point = new THREE.Vector3()

/** Total depth (px) by which the drawn arm intrudes on the boxes; 0 = clear. */
export function intrusion(config, { rects, camera, size, base, extVisual }, any = false) {
  if (rects.length === 0) return 0
  const { link1, link2, link3, rod } = armBodies(config)
  const wrist = link3.a
  const a = config.q1 + config.q2 + config.q3
  const reach = L3 + TOOL + config.ext * extVisual + 0.19 // gripper fingers (end sphere reaches their tips)
  const tip = [wrist[0] + reach * Math.cos(a), wrist[1] + reach * Math.sin(a)]
  // [start, end, radius, first sample]: the shoulder itself never moves, so skip it.
  const parts = [
    [link1.a, link1.b, 0.4, 0.35],
    [link2.a, link2.b, 0.34, 0],
    [wrist, rod.a, 0.27, 0],
    [rod.a, tip, 0.18, 0],
    [link1.b, link1.b, 0.45, 0], // elbow actuators
    [wrist, wrist, 0.4, 0], // wrist actuators
  ]
  const cos = Math.cos(config.yaw)
  const sin = Math.sin(config.yaw)
  const focal = size.height / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
  let total = 0
  for (const [p, q, radius, from] of parts) {
    const steps = p === q ? 0 : 8
    for (let i = 0; i <= steps; i += 1) {
      const t = steps ? from + ((1 - from) * i) / steps : 0
      const x = p[0] + (q[0] - p[0]) * t
      const y = p[1] + (q[1] - p[1]) * t
      point.set(base.x + x * cos, base.y + y, base.z - x * sin)
      const r = (radius * focal) / (camera.position.z - point.z) + CLEARANCE
      point.project(camera)
      const sx = ((point.x + 1) / 2) * size.width
      const sy = ((1 - point.y) / 2) * size.height
      for (const b of rects) {
        const dx = Math.max(b.x1 - sx, 0, sx - b.x2)
        const dy = Math.max(b.y1 - sy, 0, sy - b.y2)
        const d = Math.hypot(dx, dy)
        if (d < r) {
          total += r - d
          if (any) return total // a yes/no answer is enough
        }
      }
    }
  }
  return total
}
