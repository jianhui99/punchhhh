import { CylinderGeometry, Group, MathUtils, Matrix4, Mesh, MeshPhysicalMaterial, Quaternion, TorusGeometry, Vector3 } from 'three'
import type { Hand } from './game.ts'
import { blend, capsule, ellipsoid, sculpt, type Sdf } from './sdf.ts'
import { Spring } from './spring.ts'

/** Shoulder to elbow, and elbow to knuckles. The wrist stays locked straight, as in a real punch. */
const UPPER = 0.31
const LOWER = 0.47
const STRIKE_TIME = 0.075
const CHAMBER_TIME = 0.055

export type Style = 'straight' | 'hook' | 'uppercut'

interface Move {
  /** How far the path bows away from a straight line. */
  bow: Vector3
  /** Which way the elbow points at full reach. */
  pole: Vector3
  /** Forearm rotation at impact, in radians. */
  roll: number
  /** How far the torso turns behind the punch, in radians. */
  turn: number
  /** How far the body leans in, in metres. */
  lunge: number
}

// All poses are written for the right arm; the left arm mirrors x and roll.
const MOVES: Record<Style, Move> = {
  straight: { bow: new Vector3(0.04, 0.03, 0), pole: new Vector3(0.75, -0.65, 0), roll: 0.15, turn: 0.8, lunge: 0.12 },
  hook: { bow: new Vector3(0.46, 0.05, 0.08), pole: new Vector3(1, 0.05, 0.1), roll: -0.5, turn: 1, lunge: 0.3 },
  uppercut: { bow: new Vector3(0.08, -0.4, 0.04), pole: new Vector3(0.35, -1, 0), roll: -2.3, turn: 0.75, lunge: 0.24 },
}
const GUARD = { hand: new Vector3(0.255, -0.225, -0.79), pole: new Vector3(0.6, -1, 0), roll: -1 }
const COCKED = { hand: new Vector3(0.34, -0.24, -0.5), pole: new Vector3(0.9, -0.4, 0.4) }
/** Added to the guard while the other fist is out: the glove tucks in beside the chin. */
const TUCK = new Vector3(-0.02, 0.03, 0.09)

/** Glove in its own space: knuckles face -z, wrist runs toward +z, thumb on the inner side. */
const gloveSdf = (inner: number): Sdf =>
  blend(
    ellipsoid([0, 0.004, -0.01], [0.088, 0.078, 0.092]),
    [ellipsoid([0, -0.022, 0.0], [0.08, 0.062, 0.088]), 0.05],
    [ellipsoid([0, 0.0, 0.095], [0.066, 0.056, 0.085]), 0.08],
    [capsule([inner * 0.062, 0.004, 0.09], [inner * 0.088, 0.008, 0.02], 0.03, 0.032), 0.012],
    [capsule([inner * 0.088, 0.008, 0.02], [inner * 0.07, 0.006, -0.045], 0.032, 0.027), 0.012],
  )

const forearmSdf = (outer: number): Sdf =>
  blend(
    capsule([0, 0, 0.2], [0, 0, LOWER], 0.043, 0.048),
    [ellipsoid([outer * 0.013, 0.004, 0.36], [0.062, 0.056, 0.1]), 0.06],
    [ellipsoid([-outer * 0.012, -0.012, 0.34], [0.048, 0.05, 0.09]), 0.05],
    [ellipsoid([0, -0.012, LOWER], [0.05, 0.052, 0.05]), 0.03],
  )

/** Runs from the shoulder at the origin to the elbow at -z. */
const upperSdf: Sdf = blend(
  capsule([0, 0, 0], [0, 0, -UPPER], 0.068, 0.05),
  [ellipsoid([0, 0.004, -0.01], [0.095, 0.092, 0.11]), 0.06],
  [ellipsoid([0, 0.026, -0.17], [0.06, 0.056, 0.095]), 0.05],
  [ellipsoid([0, -0.026, -0.16], [0.058, 0.054, 0.11]), 0.05],
)

const UP = new Vector3(0, 1, 0)
const Z = new Vector3(0, 0, 1)
const basis = new Matrix4()
const ax = new Vector3()
const ay = new Vector3()
const az = new Vector3()

/** Orients an object so its -z axis points along `forward`. */
function aimAlong(q: Quaternion, forward: Vector3) {
  az.copy(forward).normalize().negate()
  ax.crossVectors(UP, az).normalize()
  ay.crossVectors(az, ax)
  return q.setFromRotationMatrix(basis.makeBasis(ax, ay, az))
}

/**
 * One arm of the player's body. It never decides anything alone: Boxer tells it when to strike or
 * retreat and where its shoulder is. The elbow is solved from shoulder and glove, so bones never stretch.
 */
export class Arm {
  group = new Group()
  /** Key is down: the arm is cocked and gathering power. */
  held = false
  /** 0 to 1. */
  charge = 0

  private side: number
  private lower = new Group()
  private glove = new Group()
  private upper: Mesh
  private leather = new MeshPhysicalMaterial({
    color: '#c8160f', roughness: 0.36, clearcoat: 1, clearcoatRoughness: 0.16, emissive: '#ff3408', emissiveIntensity: 0,
  })

  private pos = [new Spring(260, 24), new Spring(260, 24), new Spring(260, 24)]
  private reach = new Spring(210, 23)
  private load = new Spring(320, 27)
  private squash = new Spring(700, 20)

  move = MOVES.straight
  /** Remaining pull-back before a repeated punch from the same hand, 1 to 0. */
  private chamber = 0
  private strike = 0
  private strikeTime = STRIKE_TIME
  private from = new Vector3()
  private reachFrom = 0
  private loadFrom = 0
  private time = 0
  private twistRoll = new Quaternion()
  private hand = new Vector3()
  private shoulder = new Vector3()
  private elbow = new Vector3()
  private pole = new Vector3()
  private line = new Vector3()
  private scratch = new Vector3()

  constructor(hand: Hand, skin: MeshPhysicalMaterial) {
    const side = (this.side = hand === 'L' ? -1 : 1)
    const cream = new MeshPhysicalMaterial({ color: '#f5ead2', roughness: 0.55, clearcoat: 0.4 })
    const gold = new MeshPhysicalMaterial({ color: '#ffb92e', roughness: 0.4, clearcoat: 0.8 })
    const add = (parent: Group, m: Mesh, z = 0) => {
      m.position.z = z
      m.castShadow = m.receiveShadow = true
      m.frustumCulled = false
      parent.add(m)
      return m
    }
    add(this.glove, new Mesh(sculpt(gloveSdf(-side), [-0.15, -0.12, -0.13], [0.15, 0.11, 0.21], 0.0075), this.leather))
    add(this.glove, new Mesh(new CylinderGeometry(0.062, 0.068, 0.1, 48).rotateX(-Math.PI / 2), cream), 0.2)
    add(this.glove, new Mesh(new CylinderGeometry(0.0665, 0.068, 0.034, 48).rotateX(-Math.PI / 2), gold), 0.205)
    for (const z of [0.151, 0.25]) add(this.glove, new Mesh(new TorusGeometry(z < 0.2 ? 0.061 : 0.066, 0.0075, 12, 48), this.leather), z)
    this.lower.add(this.glove)
    add(this.lower, new Mesh(sculpt(forearmSdf(side), [-0.1, -0.1, 0.13], [0.1, 0.1, 0.57], 0.0095), skin))
    this.upper = add(this.group, new Mesh(sculpt(upperSdf, [-0.13, -0.13, -0.39], [0.13, 0.13, 0.14], 0.012), skin))
    this.group.add(this.lower)

    this.mirror(GUARD.hand, this.hand)
    this.pos.forEach((s, i) => { s.x = s.target = this.hand.getComponent(i) })
  }

  /** How far the arm is wound up, 0 to 1. */
  get wound() {
    return this.load.x
  }

  punch(style: Style, charge: number, hurried: boolean) {
    this.move = MOVES[style]
    this.charge = charge
    this.strike = 0
    this.strikeTime = (STRIKE_TIME + charge * 0.025) * (hurried ? 0.8 : 1)
    // An arm that is still out has to come back first, or repeated jabs would just twitch at full reach.
    this.chamber = this.reach.x > 0.35 ? 1 : 0
    this.mark()
  }

  /** Remembers the current pose as the start of the next driven movement. */
  mark() {
    this.pos.forEach((s, i) => this.from.setComponent(i, s.x))
    this.reachFrom = this.reach.x
    this.loadFrom = this.load.x
  }

  /** Moves the strike forward. Returns its progress: 0 while pulling back, 1 on the frame the glove lands. */
  advance(dt: number, target: Vector3, dir: Vector3): number {
    this.time += dt
    if (this.chamber > 0) {
      this.chamber = Math.max(0, this.chamber - dt / CHAMBER_TIME)
      this.glide(this.goal(0), MathUtils.smoothstep(1 - this.chamber, 0, 1) * 0.65)
      if (this.chamber === 0) this.mark()
      return 0
    }
    this.strike = Math.min(1, this.strike + dt / this.strikeTime)
    const e = this.strike ** (1.6 + this.charge * 0.7)
    const mid = this.scratch.copy(this.from).lerp(target, 0.5).add(this.mirror(this.move.bow, this.line))
    this.pos.forEach((s, i) => {
      s.x = (1 - e) ** 2 * this.from.getComponent(i) + 2 * (1 - e) * e * mid.getComponent(i) + e * e * target.getComponent(i)
      // Drives on through the target for a moment before the arm is pulled home.
      s.v = this.strike === 1 ? dir.getComponent(i) * (3 + this.charge * 2.5) : 0
    })
    this.reach.x = MathUtils.lerp(this.reachFrom, 1, e)
    this.load.x = this.loadFrom * (1 - e)
    this.reach.v = this.load.v = 0
    if (this.strike === 1) {
      this.squash.x = 1 + this.charge * 0.4
      this.squash.v = 0
    }
    return this.strike
  }

  /** Comes home in step with the other arm's strike, so only one fist is ever out. */
  retreat(dt: number, progress: number) {
    this.time += dt
    if (!this.held) this.charge = 0
    this.squash.step(dt)
    this.glide(this.goal(1), MathUtils.smoothstep(progress, 0, 0.9))
  }

  /** Relaxes toward guard, or toward the wound-up pose while the key is held. */
  settle(dt: number, tuck: number) {
    this.time += dt
    if (!this.held) this.charge = 0
    this.load.target = this.windUp
    const goal = this.goal(tuck)
    this.pos.forEach((s, i) => {
      s.target = goal.getComponent(i)
      s.step(dt)
    })
    this.reach.step(dt)
    this.load.step(dt)
    this.squash.step(dt)
  }

  private get windUp() {
    return this.held ? 0.5 + this.charge * 0.5 : 0
  }

  private goal(tuck: number) {
    const g = this.scratch.copy(GUARD.hand)
    // Orthodox stance: the left hand leads, the right stays closer to the chin.
    g.z += this.side * 0.03
    g.addScaledVector(TUCK, tuck).lerp(COCKED.hand, this.windUp)
    return this.mirror(g, g)
  }

  /** Blends from the marked pose toward a resting goal. */
  private glide(goal: Vector3, k: number) {
    this.pos.forEach((s, i) => {
      s.x = MathUtils.lerp(this.from.getComponent(i), goal.getComponent(i), k)
      s.v = 0
    })
    this.reach.x = this.reachFrom * (1 - k)
    this.load.x = MathUtils.lerp(this.loadFrom, this.windUp, k)
    this.reach.v = this.load.v = 0
  }

  /** Places every part of the arm. `shoulder` comes from the torso, in the same space as the group. */
  pose(shoulder: Vector3, striking: boolean) {
    const { side } = this
    const reach = MathUtils.clamp(this.reach.x, 0, 1)
    const load = MathUtils.clamp(this.load.x, 0, 1)
    const idle = (1 - reach) * (1 - load * 0.7)
    const beat = this.time * 3.4 + (side > 0 ? 0.9 : 0)
    const shiver = striking ? 0 : this.charge ** 2 * 0.004

    const hand = this.hand.set(this.pos[0].x, this.pos[1].x, this.pos[2].x)
    hand.x += Math.cos(beat * 0.5) * 0.006 * idle + Math.sin(this.time * 83) * shiver
    hand.y += Math.sin(beat) * 0.009 * idle + Math.sin(this.time * 97) * shiver

    this.shoulder.copy(shoulder)
    this.pole.copy(GUARD.pole).lerp(COCKED.pole, load).lerp(this.move.pole, reach)
    this.mirror(this.pole, this.pole)
    this.solveElbow()

    // The fist turns over late, just before impact.
    const roll = MathUtils.lerp(GUARD.roll, this.move.roll, MathUtils.smoothstep(reach, 0.3, 1))
    aimAlong(this.lower.quaternion, this.line.subVectors(hand, this.elbow))
    this.lower.quaternion.multiply(this.twistRoll.setFromAxisAngle(Z, side * roll))
    this.lower.position.copy(hand)
    aimAlong(this.upper.quaternion, this.line.subVectors(this.elbow, this.shoulder))
    this.upper.position.copy(this.shoulder)

    const q = this.squash.x
    // A slight swell at full reach counters perspective and keeps the impact readable.
    this.glove.scale.set(1 + q * 0.14, 1 + q * 0.14, 1 - q * 0.18).multiplyScalar(1 + reach * 0.15)
    const pulse = this.charge >= 1 && this.held ? 0.25 * Math.sin(this.time * 22) : 0
    this.leather.emissiveIntensity = this.charge * (0.75 + pulse)
  }

  /** Two-bone IK. If the target is out of range the shoulder is dragged along, never the bones stretched. */
  private solveElbow() {
    const { shoulder, hand, pole } = this
    const toHand = this.line.subVectors(hand, shoulder)
    const span = toHand.length()
    const max = (UPPER + LOWER) * 0.995
    const d = MathUtils.clamp(span, LOWER - UPPER + 0.01, max)
    toHand.divideScalar(span || 1)
    if (span > max) shoulder.copy(hand).addScaledVector(toHand, -max)
    const along = (d * d + UPPER * UPPER - LOWER * LOWER) / (2 * d)
    const out = Math.sqrt(Math.max(0, UPPER * UPPER - along * along))
    pole.addScaledVector(toHand, -pole.dot(toHand)).normalize()
    this.elbow.copy(shoulder).addScaledVector(toHand, along).addScaledVector(pole, out)
  }

  private mirror(v: Vector3, out: Vector3) {
    return out.set(v.x * this.side, v.y, v.z)
  }
}
