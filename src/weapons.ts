import { CylinderGeometry, ExtrudeGeometry, Group, Mesh, MeshPhysicalMaterial, Shape, TorusGeometry, type BufferGeometry, type Material } from 'three'
import { blend, capsule, ellipsoid, sculpt, type Sdf } from './sdf.ts'

// Everything is modelled in the hand's own space: knuckles face -z, the wrist runs toward +z and the
// thumb sits on the `inner` side, which is -1 or 1.

export type Weapon = 'fist' | 'gloves' | 'knuckles' | 'mma' | 'claws'

/** `reach` is how far the weapon sticks out past the knuckles, in metres. */
export const WEAPONS: Record<Weapon, { name: string; note: string; reach: number }> = {
  fist: { name: '拳头', note: '赤手空拳，拳拳到肉', reach: 0 },
  gloves: { name: '拳套', note: '厚皮软垫，声音闷沉', reach: 0 },
  knuckles: { name: '手指虎', note: '黄铜打造，火花四溅', reach: 0.02 },
  mma: { name: '搏击手套', note: '露指护垫，清脆利落', reach: 0 },
  claws: { name: '爪刀', note: '三刃钢爪，一抓三道', reach: 0.13 },
}

const gloveSdf = (inner: number): Sdf =>
  blend(
    ellipsoid([0, 0.004, -0.01], [0.088, 0.078, 0.092]),
    [ellipsoid([0, -0.022, 0.0], [0.08, 0.062, 0.088]), 0.05],
    [ellipsoid([0, 0.0, 0.095], [0.066, 0.056, 0.085]), 0.08],
    [capsule([inner * 0.062, 0.004, 0.09], [inner * 0.088, 0.008, 0.02], 0.03, 0.032), 0.012],
    [capsule([inner * 0.088, 0.008, 0.02], [inner * 0.07, 0.006, -0.045], 0.032, 0.027), 0.012],
  )

/** Sideways position of each finger, from index to little finger. */
const fingers = (inner: number) => [0, 1, 2, 3].map((i) => inner * (0.046 - 0.03 * i))

const fistSdf = (inner: number): Sdf =>
  blend(
    ellipsoid([0, -0.002, 0.03], [0.058, 0.04, 0.062]),
    [capsule([0, 0, 0.05], [0, 0, 0.12], 0.044, 0.043), 0.05],
    ...fingers(inner).map((x, i): [Sdf, number] => {
      const r = [0.0175, 0.0185, 0.0175, 0.0155][i]
      const z = [-0.002, -0.007, -0.002, 0.006][i]
      return [blend(
        capsule([x * 0.9, 0.022, -0.02], [x, 0.014, z - 0.07], r + 0.001, r),
        [capsule([x, 0.014, z - 0.07], [x, -0.028, z - 0.066], r), 0.004],
        [capsule([x, -0.028, z - 0.066], [x * 0.95, -0.036, -0.022], r), 0.004],
      ), 0.007]
    }),
    [ellipsoid([inner * 0.042, -0.014, 0.03], [0.028, 0.03, 0.045]), 0.02],
    [capsule([inner * 0.062, -0.02, 0.01], [inner * 0.056, -0.034, -0.04], 0.019, 0.0175), 0.01],
    [capsule([inner * 0.056, -0.034, -0.04], [inner * 0.012, -0.04, -0.082], 0.0175, 0.0155), 0.006],
  )

export const sculptGlove = (inner: number, cell: number) => sculpt(gloveSdf(inner), [-0.15, -0.12, -0.13], [0.15, 0.11, 0.21], cell)
export const sculptFist = (inner: number, cell: number) => sculpt(fistSdf(inner), [-0.1, -0.08, -0.12], [0.1, 0.07, 0.19], cell)

const cream = new MeshPhysicalMaterial({ color: '#f5ead2', roughness: 0.55, clearcoat: 0.4 })
const gold = new MeshPhysicalMaterial({ color: '#ffb92e', roughness: 0.4, clearcoat: 0.8 })
const brass = new MeshPhysicalMaterial({ color: '#ffbe3d', metalness: 0.85, roughness: 0.22, clearcoat: 0.6 })
const black = new MeshPhysicalMaterial({ color: '#181b1f', roughness: 0.5, clearcoat: 0.45 })
const red = new MeshPhysicalMaterial({ color: '#d3261a', roughness: 0.45, clearcoat: 0.6 })
export const steel = new MeshPhysicalMaterial({ color: '#e9f2f4', metalness: 0.75, roughness: 0.2, clearcoat: 0.7 })
const iron = new MeshPhysicalMaterial({ color: '#39434a', metalness: 0.6, roughness: 0.4, clearcoat: 0.3 })

/** `hand` grows with the fist, `cuff` keeps its size around the wrist. */
export interface Kit { hand: Group; cuff: Group }

export function part(parent: Group, g: BufferGeometry, m: Material, z = 0) {
  const mesh = new Mesh(g, m)
  mesh.position.z = z
  mesh.castShadow = mesh.receiveShadow = true
  mesh.frustumCulled = false
  parent.add(mesh)
  return mesh
}

const band = (r0: number, r1: number, length: number) => new CylinderGeometry(r0, r1, length, 48).rotateX(-Math.PI / 2)
const bare = new Map<number, BufferGeometry>()

/** Builds one weapon for one hand. `skin` and `leather` belong to the arm, which makes them glow. */
export function forge(weapon: Weapon, inner: number, skin: Material, leather: Material): Kit {
  const hand = new Group()
  const cuff = new Group()
  if (weapon === 'gloves') {
    part(hand, sculptGlove(inner, 0.0075), leather)
    part(cuff, band(0.062, 0.068, 0.1), cream, 0.2)
    part(cuff, band(0.0665, 0.068, 0.034), gold, 0.205)
    for (const z of [0.151, 0.25]) part(cuff, new TorusGeometry(z < 0.2 ? 0.061 : 0.066, 0.0075, 12, 48), leather, z)
    return { hand, cuff }
  }

  if (!bare.has(inner)) bare.set(inner, sculptFist(inner, 0.0048))
  part(hand, bare.get(inner)!, skin)

  if (weapon === 'knuckles') {
    const studs = fingers(inner).map((x): [Sdf, number] => [capsule([x, 0.006, -0.1], [x, 0.008, -0.12], 0.0125, 0.0075), 0.006])
    part(hand, sculpt(blend(capsule([-0.052, 0.006, -0.094], [0.052, 0.006, -0.094], 0.0125), ...studs), [-0.08, -0.02, -0.14], [0.08, 0.034, -0.07], 0.0036), brass)
    for (const x of fingers(inner)) part(hand, new TorusGeometry(0.0215, 0.0055, 10, 28).translate(x, 0.012, -0.052), brass)
  }

  if (weapon === 'mma') {
    const pad = blend(
      capsule([-0.038, 0.024, -0.042], [0.038, 0.024, -0.042], 0.03),
      [capsule([-0.036, 0.028, 0.022], [0.036, 0.028, 0.022], 0.025), 0.04],
      [capsule([-0.04, 0.004, -0.068], [0.04, 0.004, -0.068], 0.028), 0.03],
    )
    part(hand, sculpt(pad, [-0.085, -0.04, -0.115], [0.085, 0.075, 0.065], 0.0055), black)
    part(hand, sculpt(capsule([-0.03, 0.044, -0.026], [0.03, 0.044, -0.026], 0.014), [-0.055, 0.02, -0.05], [0.055, 0.07, 0], 0.004), red)
    part(cuff, band(0.049, 0.052, 0.09), black, 0.125)
    part(cuff, band(0.0535, 0.054, 0.03), red, 0.13)
  }

  if (weapon === 'claws') {
    const blade = new Shape()
    blade.moveTo(0, -0.011)
    blade.quadraticCurveTo(0.14, 0.012, 0.235, -0.04)
    blade.quadraticCurveTo(0.14, 0.04, 0, 0.013)
    for (const x of [-0.034, 0, 0.034]) {
      const g = new ExtrudeGeometry(blade, { depth: 0.003, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 2, curveSegments: 20 })
      part(hand, g.rotateY(Math.PI / 2 - x * 2).translate(x, 0.04, -0.02), steel)
    }
    const plate = blend(capsule([-0.038, 0.036, -0.028], [0.038, 0.036, -0.028], 0.015), [capsule([-0.032, 0.036, 0.035], [0.032, 0.036, 0.035], 0.016), 0.06])
    part(hand, sculpt(plate, [-0.07, 0.01, -0.055], [0.07, 0.065, 0.065], 0.0048), iron)
    part(cuff, band(0.0495, 0.052, 0.05), iron, 0.12)
  }
  return { hand, cuff }
}
