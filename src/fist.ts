import { CylinderGeometry, Group, MathUtils, Mesh, MeshPhysicalMaterial, Quaternion, Euler, TorusGeometry, Vector3 } from 'three'
import type { Hand } from './game.ts'
import { blend, capsule, ellipsoid, sculpt, type Sdf } from './sdf.ts'
import { Spring } from './spring.ts'

const STRIKE_TIME = 0.075

/** Glove in its own space: knuckles face -z, wrist runs toward +z, thumb on the inner side. */
const gloveSdf = (inner: number): Sdf => {
  const mass = blend(
    ellipsoid([0, 0.004, -0.01], [0.088, 0.078, 0.092]),
    [ellipsoid([0, -0.022, 0.0], [0.08, 0.062, 0.088]), 0.05],
    [ellipsoid([0, 0.0, 0.095], [0.066, 0.056, 0.085]), 0.08],
  )
  const thumb = blend(
    capsule([inner * 0.062, 0.004, 0.09], [inner * 0.088, 0.008, 0.02], 0.03, 0.032),
    [capsule([inner * 0.088, 0.008, 0.02], [inner * 0.07, 0.006, -0.045], 0.032, 0.027), 0.02],
  )
  return blend(mass, [thumb, 0.012])
}

export class Fist {
  group = new Group()
  private glove = new Group()
  private side: number
  private rest: Vector3
  private restRot: Quaternion
  private hitRot: Quaternion
  private pos = [new Spring(260, 24), new Spring(260, 24), new Spring(260, 24)]
  private reach = new Spring(240, 24)
  private squash = new Spring(700, 20)
  private from = new Vector3()
  private to = new Vector3()
  private strike = -1
  private arc = 0
  private time = 0
  private queued = false

  constructor(hand: Hand) {
    const side = (this.side = hand === 'L' ? -1 : 1)
    this.rest = new Vector3(side * 0.25, -0.255, -0.68)
    this.restRot = new Quaternion().setFromEuler(new Euler(0.42, side * 0.3, side * -0.28))
    this.hitRot = new Quaternion().setFromEuler(new Euler(0.3, side * 0.22, side * 0.6))

    const leather = new MeshPhysicalMaterial({ color: '#c8160f', roughness: 0.36, clearcoat: 1, clearcoatRoughness: 0.16 })
    const cream = new MeshPhysicalMaterial({ color: '#f5ead2', roughness: 0.55, clearcoat: 0.4 })
    const gold = new MeshPhysicalMaterial({ color: '#ffb92e', roughness: 0.4, clearcoat: 0.8 })
    const skin = new MeshPhysicalMaterial({ color: '#c97a4e', roughness: 0.5, clearcoat: 0.25 })
    const add = (m: Mesh, z: number) => {
      m.position.z = z
      m.castShadow = m.receiveShadow = true
      this.glove.add(m)
    }
    add(new Mesh(sculpt(gloveSdf(-side), [-0.15, -0.12, -0.13], [0.15, 0.11, 0.21], 0.0075), leather), 0)
    const cuff = new CylinderGeometry(0.062, 0.068, 0.1, 48).rotateX(-Math.PI / 2)
    add(new Mesh(cuff, cream), 0.2)
    add(new Mesh(new CylinderGeometry(0.0665, 0.068, 0.034, 48).rotateX(-Math.PI / 2), gold), 0.205)
    for (const z of [0.151, 0.25]) add(new Mesh(new TorusGeometry(z < 0.2 ? 0.061 : 0.066, 0.0075, 12, 48), leather), z)
    add(new Mesh(new CylinderGeometry(0.048, 0.072, 1.9, 32).rotateX(-Math.PI / 2), skin), 1.18)

    this.group.add(this.glove)
    this.pos.forEach((s, i) => { s.x = s.target = this.rest.getComponent(i) })
  }

  get striking() {
    return this.strike >= 0
  }

  /** Starts a punch at once, even mid-recovery. A press during the strike itself is queued. */
  punch(): boolean {
    if (this.striking) {
      this.queued = true
      return false
    }
    this.strike = 0
    this.arc = 0.05 + Math.random() * 0.05
    this.pos.forEach((s, i) => this.from.setComponent(i, s.x))
    return true
  }

  takeQueued() {
    const q = this.queued
    this.queued = false
    return q
  }

  /** `target` is in camera space and may move. Returns true on the frame the glove lands. */
  update(dt: number, target: Vector3, dir: Vector3): boolean {
    this.time += dt
    let landed = false
    if (this.striking) {
      this.strike = Math.min(1, this.strike + dt / STRIKE_TIME)
      const e = this.strike ** 1.7
      this.to.copy(target)
      const p = this.group.position.lerpVectors(this.from, this.to, e)
      const bow = Math.sin(e * Math.PI) * this.arc
      p.x += this.side * bow
      p.y += bow * 0.4
      this.pos.forEach((s, i) => { s.x = p.getComponent(i) })
      this.reach.x = e
      this.reach.v = 0
      if (this.strike === 1) {
        landed = true
        this.strike = -1
        // Carries on into the target for a moment before the spring pulls it home.
        this.pos.forEach((s, i) => { s.v = dir.getComponent(i) * 3.2 })
        this.squash.x = 1
        this.squash.v = 0
      }
    } else {
      this.pos.forEach((s, i) => this.group.position.setComponent(i, s.step(dt)))
      this.reach.step(dt)
    }
    const idle = 1 - MathUtils.clamp(this.reach.x, 0, 1)
    const beat = this.time * 3.4 + (this.side > 0 ? 0.9 : 0)
    this.glove.position.set(Math.cos(beat * 0.5) * 0.006 * idle, Math.sin(beat) * 0.009 * idle, 0)
    this.group.quaternion.slerpQuaternions(this.restRot, this.hitRot, MathUtils.clamp(this.reach.x, 0, 1.1))
    const q = this.squash.step(dt)
    // Gloves swell as they reach out, which counters perspective and keeps the impact readable.
    const swell = 1 + MathUtils.clamp(this.reach.x, 0, 1) * 0.28
    this.glove.scale.set(1 + q * 0.14, 1 + q * 0.14, 1 - q * 0.2).multiplyScalar(swell)
    return landed
  }
}
