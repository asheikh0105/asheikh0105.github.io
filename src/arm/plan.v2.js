import * as THREE from 'three'
import { EXT_MAX, L1, L2, L3, TOOL, SHOULDER_Y, isCollisionFree } from './kinematics.v2.js'

// Picking a pose while staying off the bubbles. Many joint arrangements reach
// almost the same point, so re-choosing every frame makes the arm flip between
// them. Instead one goal pose is chosen when the cursor (or layout) changes,
// kept unless something is clearly better, and approached without backtracking.
const PHI = Array.from({ length: 41 }, (_, i) => -1.6 + 0.08 * i)
const EXTS = [0, EXT_MAX / 2, EXT_MAX]
const KEEP_MARGIN = 0.45 // a new pose must beat the current one by this much
const FOLDED = { q1: 1.9, q2: -2.4, q3: 0, ext: 0 }
const SMALL_MOVE = 0.7 // rad
const MAX_SPEED = 5 // rad/s for any one joint, so a change of pose reads as a move, not a snap

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a))
const jointDistance = (a, b) => Math.abs(a.q1 - b.q1) + Math.abs(a.q2 - b.q2) + 0.5 * Math.abs(a.q3 - b.q3)

/**
 * Goal pose for a cursor point (base frame). `previous` is the current goal,
 * `clear(config)` says whether a pose is off the bubbles, `from` is the pose the
 * arm is in now. Null if nothing is clear.
 */
export function chooseGoal(cursor, previous, clear, offset, from) {
  const yaw = Math.atan2(-cursor.z, cursor.x)
  const r = Math.hypot(cursor.x, cursor.z)
  const h = cursor.y - SHOULDER_Y
  const dist = Math.hypot(r, h) || 1e-6
  const far = THREE.MathUtils.clamp(dist - offset, 1.5, L1 + L2 + L3 + TOOL + EXT_MAX - 0.1)

  // Lower is better: stop short of the cursor, aim the gripper away from it,
  // or swing the joints a long way, and the score goes up.
  const score = (config) => {
    const a = config.q1 + config.q2 + config.q3
    const tool = L3 + TOOL + config.ext
    const wx = L1 * Math.cos(config.q1) + L2 * Math.cos(config.q1 + config.q2)
    const wy = L1 * Math.sin(config.q1) + L2 * Math.sin(config.q1 + config.q2)
    const short = Math.hypot(wx + tool * Math.cos(a) - (far * r) / dist, wy + tool * Math.sin(a) - (far * h) / dist)
    const aim = Math.abs(wrap(Math.atan2(h - wy, r - wx) - a))
    return short + 1.2 * aim + (previous ? 0.3 * jointDistance(config, previous) : 0)
  }

  const candidates = []
  for (let d = far; d > 0.9; d -= 0.16) {
    const tx = (d * r) / dist
    const ty = (d * h) / dist
    for (const phi of PHI) {
      for (const ext of EXTS) {
        const wx = tx - (L3 + TOOL + ext) * Math.cos(phi)
        const wy = ty - (L3 + TOOL + ext) * Math.sin(phi)
        const cos = (wx * wx + wy * wy - L1 * L1 - L2 * L2) / (2 * L1 * L2)
        if (cos < -1 || cos > 1) continue
        const q2 = -Math.acos(cos) // always elbow-up
        const q1 = Math.atan2(wy, wx) - Math.atan2(L2 * Math.sin(q2), L1 + L2 * Math.cos(q2))
        const config = { yaw, q1, q2, q3: phi - q1 - q2, ext }
        candidates.push({ config, score: score(config) })
      }
    }
  }
  candidates.sort((a, b) => a.score - b.score)
  // The arm must be able to get there, straight or by way of the tuck; otherwise
  // it would tuck and retry for ever.
  const free = (config) => isCollisionFree(config) && clear(config)
  const reachable = (config) => !from || pathClear(from, config, clear) || pathClear({ ...FOLDED, yaw: config.yaw }, config, clear)
  const best = candidates.find((c) => free(c.config) && reachable(c.config))

  if (previous) {
    const kept = { ...previous, yaw }
    if (free(kept) && reachable(kept) && (!best || score(kept) <= best.score + KEEP_MARGIN)) return kept
  }
  return best?.config ?? null
}

const blend = (a, b, t) => ({
  yaw: a.yaw + wrap(b.yaw - a.yaw) * t,
  q1: a.q1 + (b.q1 - a.q1) * t,
  q2: a.q2 + (b.q2 - a.q2) * t,
  q3: a.q3 + (b.q3 - a.q3) * t,
  ext: a.ext + (b.ext - a.ext) * t,
})

/** Whether moving straight from `a` to `b` in joint space stays off the bubbles. */
export function pathClear(a, b, clear) {
  // A small adjustment between two clear poses is never worth tucking in for.
  if (jointDistance(a, b) < SMALL_MOVE && Math.abs(wrap(b.yaw - a.yaw)) < SMALL_MOVE) return true
  for (let i = 1; i <= 12; i += 1) if (!clear(blend(a, b, i / 12))) return false
  return true
}

/**
 * One frame of motion toward state.goal, updating `c` in place. If the straight
 * way is blocked it folds in first, and only unfolds once the way is open. No
 * step is ever rejected and retried, so there is nothing to stutter between.
 */
export function follow(c, state, clear, dt) {
  const { goal } = state
  if (state.folding && pathClear(c, goal, clear)) state.folding = false
  const to = state.folding ? { ...FOLDED, yaw: goal.yaw } : goal
  const move = Math.max(Math.abs(wrap(to.yaw - c.yaw)), Math.abs(to.q1 - c.q1), Math.abs(to.q2 - c.q2), Math.abs(to.q3 - c.q3))
  Object.assign(c, blend(c, to, Math.min(1 - Math.exp(-7 * dt), (MAX_SPEED * dt) / (move || 1))))
  if (state.folding && jointDistance(c, to) < 0.05 && Math.abs(wrap(to.yaw - c.yaw)) < 0.05) state.folding = false
}
