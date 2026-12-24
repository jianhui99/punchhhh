import { Color, Group, MathUtils, Mesh, MeshPhysicalMaterial, Vector3 } from 'three'
import { Arm, type Style } from './arm.ts'
import type { Hand } from './game.ts'
import { blend, capsule, ellipsoid, sculpt, smax, type Sdf } from './sdf.ts'
import { Spring } from './spring.ts'
import type { Weapon } from './weapons.ts'

/** The view looks slightly down, just enough for the player to see their own shoulders. */
export const LOOK_DOWN = 0.12

/** Resting torso angle: left shoulder leads. */
const STANCE = -0.2
/** Far enough back that only the shoulders reach into the picture, never the chest or the missing neck. */
const WAIST = new Vector3(0, -0.76, -0.28)
/** Shoulder joint relative to the waist, for the right side. */
const JOINT = new Vector3(0.225, 0.465, -0.04)

// Torso, with the origin midway between the shoulder joints. Only the part the camera can see.
const torsoSdf: Sdf = blend(
  ellipsoid([0, -0.16, -0.035], [0.205, 0.14, 0.125]),
  [capsule([-0.12, -0.035, 0], [-0.215, 0, 0], 0.06, 0.066), 0.07],
  [capsule([0.12, -0.035, 0], [0.215, 0, 0], 0.06, 0.066), 0.07],
  [ellipsoid([-0.09, -0.12, -0.11], [0.095, 0.075, 0.055]), 0.035],
  [ellipsoid([0.09, -0.12, -0.11], [0.095, 0.075, 0.055]), 0.035],
  [ellipsoid([0, -0.34, -0.02], [0.175, 0.16, 0.12]), 0.08],
)
const vestSdf: Sdf = (x, y, z) => {
  const armhole = 0.108 - Math.hypot(Math.abs(x) - 0.235, (y + 0.01) * 0.8)
  const neckline = 0.085 - Math.hypot(x, (y - 0.03) * 0.6)
  return smax(smax(torsoSdf(x, y, z) - 0.01, armhole, 0.01), neckline, 0.01)
}

/**
 * The player's body, seen from their own eyes. Both arms hang off one torso and only one punch is
 * thrown at a time: the torso turns, one fist goes out and the other is pulled home by the same motion.
 */
export class Boxer {
  group = new Group()
  arms: Record<Hand, Arm>
  torso = new Group()
  private twist = new Spring(170, 20)
  private lean = new Spring(300, 30)
  private active: Hand | null = null
  private twistFrom = STANCE
  private time = 0
  private joint = new Vector3()

  constructor() {
    const skin = new MeshPhysicalMaterial({ color: '#c97a4e', roughness: 0.48, clearcoat: 0.25, clearcoatRoughness: 0.4 })
    const vest = new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.6, clearcoat: 0.15 })
    const yellow = new Color('#f0a81c')
    const black = new Color('#14171a')
    const stripes = (x: number, _y: number, _z: number, out: Color) => {
      const side = Math.abs(x)
      out.copy(yellow).lerp(black, MathUtils.smoothstep(side, 0.142, 0.149))
    }
    const parts = [
      new Mesh(sculpt(torsoSdf, [-0.31, -0.54, -0.2], [0.31, 0.1, 0.14], 0.012), skin),
      new Mesh(sculpt(vestSdf, [-0.26, -0.55, -0.21], [0.26, 0.1, 0.15], 0.0085, stripes), vest),
    ]
    for (const m of parts) {
      m.position.set(0, JOINT.y, JOINT.z)
      m.castShadow = m.receiveShadow = true
      m.frustumCulled = false
      this.torso.add(m)
    }
    this.torso.rotation.order = 'YXZ'
    this.arms = { L: new Arm('L', skin), R: new Arm('R', skin) }
    this.twist.x = this.twist.target = STANCE
    this.group.rotation.x = LOOK_DOWN
    this.group.add(this.torso, this.arms.L.group, this.arms.R.group)
  }

  equip(weapon: Weapon) {
    this.arms.L.equip(weapon)
    this.arms.R.equip(weapon)
  }

  /** Breaks off whatever the body is doing and lets both arms come home. */
  rest() {
    this.active = null
    this.arms.L.rest()
    this.arms.R.rest()
  }

  get striking() {
    return this.active !== null
  }

  /** The hand that is mid-punch, or null. */
  get hand() {
    return this.active
  }

  /** Torso rotation away from the stance. Positive when the right shoulder is forward. */
  get turn() {
    return this.twist.x - STANCE
  }

  /** How far the whole body should lean toward the target, in metres. */
  get lunge() {
    if (this.active) {
      const { move, charge } = this.arms[this.active]
      return move.lunge * (1 + charge * 0.25)
    }
    return -0.05 * Math.max(this.arms.L.wound, this.arms.R.wound)
  }

  /** World position of a glove. */
  fist(hand: Hand, out: Vector3) {
    return this.group.localToWorld(out.copy(this.arms[hand].fist))
  }

  /** `speed` above 1 shortens the strike. */
  punch(hand: Hand, style: Style, charge: number, speed = 1) {
    this.active = hand
    this.twistFrom = this.twist.x
    this.arms[hand].punch(style, charge, speed)
    this.arms[hand === 'L' ? 'R' : 'L'].mark()
  }

  /** `target` and `dir` are in this group's space. Returns true on the frame the glove lands. */
  update(dt: number, target: Vector3, dir: Vector3): boolean {
    this.time += dt
    const { L, R } = this.arms
    const striker = this.active
    let landed = false

    if (striker) {
      const side = striker === 'L' ? -1 : 1
      const arm = this.arms[striker]
      const progress = arm.advance(dt, target, dir)
      this.arms[striker === 'L' ? 'R' : 'L'].retreat(dt, progress)
      if (progress === 0) {
        // Same hand again: unwind before turning back into the punch.
        this.twist.x += (side * 0.1 - this.twist.x) * (1 - Math.exp(-dt * 35))
        this.twistFrom = this.twist.x
      } else {
        // Power comes from the ground up, so the torso turns ahead of the fist.
        this.twist.x = MathUtils.lerp(this.twistFrom, side * arm.move.turn, 1 - (1 - progress) ** 2)
      }
      this.twist.v = 0
      this.lean.target = -0.12 * (1 + arm.charge * 0.4)
      if (progress === 1) {
        landed = true
        this.active = null
        this.twist.v = side * 1.5
      }
    } else {
      const wind = (arm: Arm) => (arm.held ? 0.25 + arm.charge * 0.4 : 0)
      this.twist.target = STANCE + wind(L) - wind(R)
      this.twist.step(dt)
      this.lean.target = L.held || R.held ? 0.05 : 0
      L.settle(dt, MathUtils.clamp(this.turn / 0.8, 0, 1))
      R.settle(dt, MathUtils.clamp(-this.turn / 0.8, 0, 1))
    }
    this.lean.step(dt)

    this.torso.position.copy(WAIST)
    this.torso.position.y += Math.sin(this.time * 3.4) * 0.006
    this.torso.rotation.set(this.lean.x, this.twist.x, this.turn * 0.06)
    this.torso.updateMatrix()
    for (const hand of ['L', 'R'] as const) {
      this.joint.copy(JOINT)
      if (hand === 'L') this.joint.x *= -1
      this.arms[hand].pose(this.joint.applyMatrix4(this.torso.matrix), striker === hand)
    }
    return landed
  }
}
