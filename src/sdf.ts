import { BufferAttribute, BufferGeometry, Color } from 'three'

// Sculpts smooth meshes from signed distance functions, so the characters can be modelled
// in code with blended volumes instead of visibly intersecting primitives.

export type Sdf = (x: number, y: number, z: number) => number
type V3 = [number, number, number]

export const ellipsoid = (c: V3, r: V3): Sdf => (x, y, z) => {
  const px = (x - c[0]) / r[0], py = (y - c[1]) / r[1], pz = (z - c[2]) / r[2]
  const k0 = Math.hypot(px, py, pz)
  const k1 = Math.hypot(px / r[0], py / r[1], pz / r[2])
  return k1 < 1e-6 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1
}

/** Capsule from a to b, with radius ra at a and rb at b. */
export const capsule = (a: V3, b: V3, ra: number, rb = ra): Sdf => {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2]
  const len2 = bx * bx + by * by + bz * bz
  return (x, y, z) => {
    const px = x - a[0], py = y - a[1], pz = z - a[2]
    const h = Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / len2))
    return Math.hypot(px - bx * h, py - by * h, pz - bz * h) - (ra + (rb - ra) * h)
  }
}

export const smin = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k
  return Math.min(a, b) - h * h * k * 0.25
}
export const smax = (a: number, b: number, k: number) => -smin(-a, -b, k)

/** Smooth union, folding shapes in order with their own blend radius. */
export const blend = (first: Sdf, ...rest: [Sdf, number][]): Sdf => (x, y, z) => {
  let d = first(x, y, z)
  for (const [f, k] of rest) d = smin(d, f(x, y, z), k)
  return d
}

/** Naive surface nets, then vertices are projected onto the true surface for clean normals. */
export function sculpt(f: Sdf, min: V3, max: V3, cell: number, paint?: (x: number, y: number, z: number, out: Color) => void) {
  const nx = Math.ceil((max[0] - min[0]) / cell) + 1
  const ny = Math.ceil((max[1] - min[1]) / cell) + 1
  const nz = Math.ceil((max[2] - min[2]) / cell) + 1
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k)
  const val = new Float32Array(nx * ny * nz)
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) val[at(i, j, k)] = f(min[0] + i * cell, min[1] + j * cell, min[2] + k * cell)

  const stride = [1, nx, nx * ny]
  const cellVertex = new Int32Array(val.length).fill(-1)
  const pos: number[] = []
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const o = at(i, j, k)
        let sx = 0, sy = 0, sz = 0, n = 0
        for (let c = 0; c < 8; c++)
          for (let axis = 0; axis < 3; axis++) {
            if (c & (1 << axis)) continue
            const cx = c & 1, cy = (c >> 1) & 1, cz = (c >> 2) & 1
            const p = o + cx + cy * stride[1] + cz * stride[2]
            const a = val[p], b = val[p + stride[axis]]
            if (a < 0 === b < 0) continue
            const t = a / (a - b)
            sx += cx + (axis === 0 ? t : 0)
            sy += cy + (axis === 1 ? t : 0)
            sz += cz + (axis === 2 ? t : 0)
            n++
          }
        if (!n) continue
        cellVertex[o] = pos.length / 3
        pos.push(min[0] + (i + sx / n) * cell, min[1] + (j + sy / n) * cell, min[2] + (k + sz / n) * cell)
      }

  const index: number[] = []
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const o = at(i, j, k)
        for (let axis = 0; axis < 3; axis++) {
          const inside = val[o] < 0
          if (inside === val[o + stride[axis]] < 0) continue
          const u = stride[(axis + 1) % 3], v = stride[(axis + 2) % 3]
          const a = cellVertex[o - u - v], b = cellVertex[o - v], c = cellVertex[o], d = cellVertex[o - u]
          if (inside) index.push(a, b, c, a, c, d)
          else index.push(a, c, b, a, d, c)
        }
      }

  const position = new Float32Array(pos)
  const normal = new Float32Array(pos.length)
  const color = paint && new Float32Array(pos.length)
  const tint = new Color()
  const e = cell * 0.25
  for (let i = 0; i < position.length; i += 3) {
    let gx = 0, gy = 0, gz = 0
    for (let it = 0; it < 3; it++) {
      const [x, y, z] = [position[i], position[i + 1], position[i + 2]]
      gx = f(x + e, y, z) - f(x - e, y, z)
      gy = f(x, y + e, z) - f(x, y - e, z)
      gz = f(x, y, z + e) - f(x, y, z - e)
      const g = Math.hypot(gx, gy, gz) || 1
      gx /= g; gy /= g; gz /= g
      if (it === 2) break
      // Clamped so vertices near creases cannot jump across the surface.
      const d = Math.max(-cell, Math.min(cell, f(x, y, z) / Math.max(g / (2 * e), 0.5)))
      position[i] -= gx * d
      position[i + 1] -= gy * d
      position[i + 2] -= gz * d
    }
    normal.set([gx, gy, gz], i)
    if (paint && color) {
      paint(position[i], position[i + 1], position[i + 2], tint)
      color.set([tint.r, tint.g, tint.b], i)
    }
  }

  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(position, 3))
  g.setAttribute('normal', new BufferAttribute(normal, 3))
  if (color) g.setAttribute('color', new BufferAttribute(color, 3))
  g.setIndex(index)
  return g
}

/** Walks from the front toward -z and returns the z of the surface at (x, y). */
export function surfaceZ(f: Sdf, x: number, y: number, from = 0.6) {
  let z = from
  for (let i = 0; i < 60; i++) {
    const d = f(x, y, z)
    if (d < 0.0005) break
    z -= d * 0.8
  }
  return z
}
