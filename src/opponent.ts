import {
  CapsuleGeometry, CatmullRomCurve3, Color, CylinderGeometry, Group, MathUtils, Mesh, MeshPhysicalMaterial,
  SphereGeometry, TorusGeometry, TubeGeometry, Vector3, Vector4, type BufferGeometry,
} from 'three'
import type { Hand } from './game.ts'
import { blend, capsule, ellipsoid, sculpt, smax, surfaceZ, type Sdf } from './sdf.ts'
import { Spring } from './spring.ts'

const SKIN = new Color('#e8935f')
const FLUSH = new Color('#e0452f')

// Flesh deformation shared by every opponent material. One slot per hand, in world space,
// so separate parts (eyes, hair, skin) all cave in together around the glove.
const deform = {
  uHitPos: { value: [new Vector4(0, -9, 0, 1), new Vector4(0, -9, 0, 1)] }, // xyz centre, w radius
  uHitDir: { value: [new Vector4(), new Vector4()] }, // xyz direction, w depth
  uRipple: { value: [new Vector4(), new Vector4()] }, // x phase, y height
}

const DEFORM_GLSL = /* glsl */ `
uniform vec4 uHitPos[2];
uniform vec4 uHitDir[2];
uniform vec4 uRipple[2];
vec3 punch(vec3 p) {
  vec3 o = p;
  for (int i = 0; i < 2; i++) {
    vec3 d = o - uHitPos[i].xyz;
    vec3 dir = uHitDir[i].xyz;
    float depth = uHitDir[i].w;
    float r = uHitPos[i].w;
    float q = dot(d, d) / (r * r);
    vec3 side = d - dir * dot(d, dir);
    p += dir * depth * exp(-q);
    p += side / r * depth * 1.5 * q * exp(-q * 0.9);
    float dist = length(d);
    p -= dir * sin(dist * 34.0 - uRipple[i].x) * uRipple[i].y * exp(-dist * 4.0) * smoothstep(0.0, 0.1, dist);
  }
  return p;
}
`

function flesh<T extends MeshPhysicalMaterial>(m: T): T {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, deform)
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${DEFORM_GLSL}`)
      .replace('#include <defaultnormal_vertex>', /* glsl */ `#include <defaultnormal_vertex>
        vec3 restPos = (modelMatrix * vec4(position, 1.0)).xyz;
        vec3 hitPos = punch(restPos);
        {
          vec3 n = normalize(inverseTransformDirection(transformedNormal, viewMatrix));
          vec3 t = normalize(cross(n, abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
          vec3 b = cross(n, t);
          vec3 bent = cross(punch(restPos + t * 0.006) - hitPos, punch(restPos + b * 0.006) - hitPos);
          transformedNormal = mat3(viewMatrix) * normalize(bent);
        }`)
      .replace('#include <project_vertex>', /* glsl */ `
        vec4 mvPosition = viewMatrix * vec4(hitPos, 1.0);
        gl_Position = projectionMatrix * mvPosition;`)
      .replace('#include <worldpos_vertex>', 'vec4 worldPosition = vec4(hitPos, 1.0);')
  }
  return m
}

const vinyl = (color: Color | string, roughness = 0.42, clearcoat = 0.5) =>
  flesh(new MeshPhysicalMaterial({ color, roughness, clearcoat, clearcoatRoughness: 0.25 }))

const mesh = (g: BufferGeometry, m: MeshPhysicalMaterial, shadow = true) => {
  const o = new Mesh(g, m)
  o.castShadow = o.receiveShadow = shadow
  o.frustumCulled = false
  return o
}

const headSdf: Sdf = blend(
  ellipsoid([0, 0.05, -0.01], [0.235, 0.26, 0.24]),
  [ellipsoid([0, -0.13, 0.03], [0.205, 0.15, 0.19]), 0.1],
  [ellipsoid([0, -0.215, 0.13], [0.1, 0.065, 0.07]), 0.07],
  [ellipsoid([-0.125, -0.075, 0.145], [0.085, 0.075, 0.08]), 0.05],
  [ellipsoid([0.125, -0.075, 0.145], [0.085, 0.075, 0.08]), 0.05],
  [capsule([-0.12, 0.115, 0.185], [0.12, 0.115, 0.185], 0.032), 0.06],
  [ellipsoid([-0.245, 0.0, -0.02], [0.035, 0.075, 0.055]), 0.03],
  [ellipsoid([0.245, 0.0, -0.02], [0.035, 0.075, 0.055]), 0.03],
  [ellipsoid([0, -0.035, 0.265], [0.056, 0.05, 0.055]), 0.03],
  [capsule([0, -0.2, -0.02], [0, -0.36, -0.03], 0.1, 0.11), 0.05],
)

const hairSdf: Sdf = (x, y, z) => {
  const strands = 0.0035 * Math.sin(x * 105)
  const cap = Math.max(ellipsoid([0, 0.09, -0.03], [0.253, 0.25, 0.25])(x, y, z), 0.12 - y - z * -0.55 - Math.abs(x) * 0.25)
  return smax(cap, z - 0.16, 0.05) + strands
}
const quiffSdf: Sdf = (x, y, z) =>
  blend(
    ellipsoid([0, 0.07, 0.16], [0.17, 0.105, 0.15]),
    [ellipsoid([0, 0.1, 0.0], [0.185, 0.11, 0.17]), 0.08],
    [ellipsoid([0, 0.13, 0.2], [0.13, 0.075, 0.1]), 0.05],
  )(x, y, z) + 0.0045 * Math.sin(x * 105 + z * 6)

const torsoSdf: Sdf = blend(
  ellipsoid([0, 0.4, 0], [0.235, 0.21, 0.16]),
  [ellipsoid([0, 0.13, 0.045], [0.22, 0.2, 0.19]), 0.1],
  [ellipsoid([-0.24, 0.49, -0.01], [0.085, 0.08, 0.08]), 0.08],
  [ellipsoid([0.24, 0.49, -0.01], [0.085, 0.08, 0.08]), 0.08],
  [capsule([0, 0.5, -0.02], [0, 0.66, -0.02], 0.1, 0.09), 0.08],
)
const vestSdf: Sdf = (x, y, z) => {
  const ax = Math.abs(x)
  const armhole = 0.13 - Math.hypot(ax - 0.29, (y - 0.47) * 0.75)
  const neckline = 0.12 - Math.hypot(x, (y - 0.6) * 0.62)
  const ribs = 0.0012 * Math.sin(x * 260)
  return smax(smax(smax(torsoSdf(x, y, z) - 0.011 - ribs, armhole, 0.012), neckline, 0.012), 0.09 - y, 0.01)
}
const shortsSdf: Sdf = (x, y, z) => {
  const legs = Math.min(
    capsule([-0.12, 0.02, 0.02], [-0.155, -0.26, 0.02], 0.13, 0.15)(x, y, z),
    capsule([0.12, 0.02, 0.02], [0.155, -0.26, 0.02], 0.13, 0.15)(x, y, z),
  )
  const hips = ellipsoid([0, 0.05, 0.035], [0.238, 0.16, 0.205])(x, y, z)
  const folds = 0.004 * Math.sin(Math.atan2(z, Math.abs(x) - 0.14) * 9) * MathUtils.smoothstep(-y, -0.05, 0.2)
  return smax(blend(() => legs, [() => hips, 0.05])(x, y, z) + folds, -0.27 - y, 0.015)
}
const shoeSdf: Sdf = blend(
  ellipsoid([0, 0.045, 0.06], [0.075, 0.055, 0.13]),
  [capsule([0, 0.06, -0.02], [0, 0.17, -0.03], 0.062, 0.058), 0.04],
)

/** `reach` is how far back he flies in metres; past 2.5 he bounces off the ropes. */
const STATUE = flesh(new MeshPhysicalMaterial({ color: '#ffb52e', metalness: 0.9, roughness: 0.2, clearcoat: 1, emissive: '#5a2f00', emissiveIntensity: 0.5 }))

export interface Launch { height: number; spins: number; reach: number }

const ROPES = 2.5
const FLY_OUT = 0.55
const FLY_BACK = 0.62

interface Arm { shoulder: Group; elbow: Group; swing: Spring; lift: Spring; side: number }

export class Opponent {
  root = new Group()
  /** 0 to 1: eyes wide, brows up, smirk gone. */
  fear = 0
  /** 0 to 1: head tipped back to stare at the ceiling. */
  lookUp = 0
  /** Height scale as an offset from 1. Pressing drives it, releasing lets it spring back. */
  private flat = new Spring(150, 6.5)
  private pressed = false
  onRopes = () => {}
  onLand = () => {}
  private flight: (Launch & { t: number; turned: boolean }) | null = null
  private home: Vector3
  private body = new Group()
  private neck = new Group()
  private head = new Group()
  private quiff = new Group()
  private eyes: { ball: Group; upper: Mesh; lower: Mesh; brow: Group; side: number; squeeze: number; pop: Spring }[] = []
  private smirk = new Group()
  private mouth = new Group()
  private arms: Arm[] = []
  private skin = vinyl('#ffffff', 0.4, 0.55)

  private yaw = new Spring(150, 11)
  private pitch = new Spring(170, 12)
  private roll = new Spring(130, 9)
  private leanX = new Spring(70, 7)
  private leanZ = new Spring(80, 8)
  private twist = new Spring(80, 8)
  private squash = new Spring(520, 13)
  private hair = new Spring(190, 6)
  private hairSide = new Spring(170, 6)
  private slots = [0, 1].map(() => ({ local: new Vector3(), depth: new Spring(460, 8.5), dir: new Vector3(), age: 9, radius: 0.13, ripple: 0 }))

  private pain = 0
  private flush = 0
  private time = 0
  private nextBlink = 2
  private blink = 0
  /** 0 to 1: rings like a struck bell, then fades. */
  buzz = 0
  /** Seconds since his quiff was cut off. */
  private shaved = Infinity

  constructor(home: Vector3) {
    this.home = home.clone()
    this.root.position.copy(home)
    this.skin.vertexColors = true
    this.buildBody()
    this.buildHead()
    this.root.add(this.body)
  }

  private buildHead() {
    const paint = (x: number, y: number, z: number, out: Color) => {
      const nose = Math.exp(-(x * x + (y + 0.035) ** 2 + (z - 0.3) ** 2) / 0.003)
      const cheek = Math.exp(-((Math.abs(x) - 0.14) ** 2 + (y + 0.07) ** 2 + (z - 0.2) ** 2) / 0.004)
      const ear = MathUtils.smoothstep(Math.abs(x), 0.235, 0.275)
      const stubble = MathUtils.smoothstep(-y, 0.1, 0.2) * MathUtils.smoothstep(z, 0.02, 0.14)
      out.copy(SKIN).lerp(FLUSH, Math.min(0.6, nose * 0.5 + cheek * 0.3 + ear * 0.35))
      out.lerp(new Color('#a06a55'), stubble * 0.35)
    }
    this.head.add(mesh(sculpt(headSdf, [-0.33, -0.42, -0.31], [0.33, 0.36, 0.37], 0.0105, paint), this.skin))

    const hairMat = vinyl('#16202b', 0.28, 1)
    this.head.add(mesh(sculpt(hairSdf, [-0.3, -0.2, -0.33], [0.3, 0.38, 0.25], 0.011), hairMat))
    this.quiff.position.set(0, 0.2, 0.02)
    this.quiff.add(mesh(sculpt(quiffSdf, [-0.23, -0.08, -0.2], [0.23, 0.25, 0.35], 0.01), hairMat))
    this.head.add(this.quiff)

    const white = vinyl('#fff8ea', 0.18, 1)
    const black = vinyl('#120c0a', 0.12, 1)
    const iris = vinyl('#7a4a1e', 0.2, 1)
    const lidSkin = vinyl(SKIN.clone().lerp(FLUSH, 0.16), 0.42, 0.5)
    const R = 0.063
    for (const side of [-1, 1]) {
      const socket = new Group()
      socket.position.set(side * 0.086, 0.045, 0.19)
      const ball = new Group()
      ball.add(mesh(new SphereGeometry(R, 40, 28), white, false))
      const cap = (r: number, theta: number, m: MeshPhysicalMaterial) => {
        const c = mesh(new SphereGeometry(r, 32, 12, 0, Math.PI * 2, 0, theta), m, false)
        c.rotation.x = Math.PI / 2
        ball.add(c)
      }
      cap(R + 0.001, 0.46, iris)
      cap(R + 0.002, 0.27, black)
      const glint = mesh(new SphereGeometry(0.008, 12, 8), white, false)
      glint.position.set(0.014, 0.02, R - 0.001)
      ball.add(glint)
      const lid = new SphereGeometry(R + 0.006, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2)
      const upper = mesh(lid, lidSkin)
      const lower = mesh(lid, lidSkin)
      const brow = new Group()
      const browMesh = mesh(new CapsuleGeometry(0.02, 0.085, 8, 16), hairMat)
      browMesh.rotation.z = Math.PI / 2
      browMesh.scale.set(1, 1, 0.8)
      brow.add(browMesh)
      brow.position.set(side * 0.004, 0.085, 0.052)
      socket.add(ball, upper, lower, brow)
      this.head.add(socket)
      this.eyes.push({ ball, upper, lower, brow, side, squeeze: 0, pop: new Spring(380, 13) })
    }

    // Smirk follows the sculpted lips, with one gold tooth showing at the raised corner.
    const onFace = (x: number, y: number, lift = 0.002) => new Vector3(x, y, surfaceZ(headSdf, x, y) + lift)
    const lips = vinyl('#7d2a22', 0.35, 0.8)
    const curve = [[-0.075, -0.142], [-0.03, -0.15], [0.02, -0.146], [0.065, -0.128], [0.1, -0.098]]
    this.smirk.add(mesh(new TubeGeometry(new CatmullRomCurve3(curve.map(([x, y]) => onFace(x, y))), 40, 0.0085, 10), lips, false))
    const dimple = [[0.1, -0.082], [0.113, -0.098], [0.108, -0.118]].map(([x, y]) => onFace(x, y, 0))
    this.smirk.add(mesh(new TubeGeometry(new CatmullRomCurve3(dimple), 16, 0.006, 8), lips, false))
    const gold = flesh(new MeshPhysicalMaterial({ color: '#ffc13b', metalness: 0.7, roughness: 0.18, emissive: '#7a4a00' }))
    const tooth = mesh(new SphereGeometry(0.0125, 16, 12), gold, false)
    tooth.scale.set(0.9, 1.15, 0.6)
    tooth.position.copy(onFace(0.052, -0.143, 0.002))
    this.smirk.add(tooth)
    this.head.add(this.smirk)

    const cavity = mesh(new SphereGeometry(0.07, 32, 24), vinyl('#4a0d12', 0.6, 0.2), false)
    cavity.scale.set(0.95, 0.85, 0.3)
    const tongue = mesh(new SphereGeometry(0.042, 24, 16), vinyl('#e8586a', 0.3, 1), false)
    tongue.scale.set(1, 0.6, 0.5)
    tongue.position.set(0, -0.03, 0.012)
    const teeth = mesh(new CapsuleGeometry(0.013, 0.06, 8, 16), white, false)
    teeth.rotation.z = Math.PI / 2
    teeth.position.set(0, 0.036, 0.013)
    const goldTooth = mesh(new SphereGeometry(0.0135, 16, 12), gold, false)
    goldTooth.position.set(0.026, 0.034, 0.016)
    const rim = mesh(new TorusGeometry(0.066, 0.009, 12, 40), lips, false)
    rim.scale.set(1, 0.9, 1)
    this.mouth.add(cavity, tongue, teeth, goldTooth, rim)
    this.mouth.position.copy(onFace(0, -0.145, 0.004))
    this.head.add(this.mouth)

    this.head.position.y = 0.33
    this.neck.position.set(0, 0.6, -0.02)
    this.neck.add(this.head)
    this.body.add(this.neck)
  }

  private buildBody() {
    this.body.position.y = 0.66
    const bodyPaint = (_x: number, _y: number, _z: number, out: Color) => { out.copy(SKIN) }
    this.body.add(mesh(sculpt(torsoSdf, [-0.36, -0.1, -0.25], [0.36, 0.72, 0.28], 0.015, bodyPaint), this.skin))
    this.body.add(mesh(sculpt(vestSdf, [-0.3, -0.12, -0.26], [0.3, 0.64, 0.29], 0.0095), vinyl('#f3ead6', 0.75, 0.05)))

    const gold = flesh(new MeshPhysicalMaterial({ color: '#ffb92e', metalness: 1, roughness: 0.2 }))
    const links = new Group()
    const link = new TorusGeometry(0.0125, 0.0048, 8, 16)
    for (let i = 0; i < 34; i++) {
      const a = (i / 34) * Math.PI * 2
      const x = Math.sin(a) * 0.125
      const y = 0.52 - Math.max(0, Math.cos(a)) * 0.14
      const l = mesh(link, gold, false)
      l.position.set(x, y, Math.cos(a) > -0.2 ? surfaceZ(vestOrSkin, x, y) + 0.004 : -0.1)
      l.rotation.set(0.3, i % 2 ? 0.9 : -0.3, a)
      links.add(l)
    }
    this.body.add(links)

    const satin = vinyl('#0f9d72', 0.34, 0.35)
    this.body.add(mesh(sculpt(shortsSdf, [-0.34, -0.31, -0.24], [0.34, 0.24, 0.28], 0.014), satin))
    const belt = mesh(new CylinderGeometry(1, 1, 0.075, 64, 1, true), vinyl('#ffb92e', 0.5, 0.4))
    belt.scale.set(0.243, 1, 0.221)
    belt.position.set(0, 0.105, 0.036)
    this.body.add(belt)

    const shoe = sculpt(shoeSdf, [-0.1, -0.03, -0.11], [0.1, 0.25, 0.21], 0.012)
    const shoeMat = vinyl('#d8301f', 0.35, 0.8)
    const plain = vinyl(SKIN)
    for (const side of [-1, 1]) {
      const leg = mesh(new CapsuleGeometry(0.07, 0.4, 8, 24), plain)
      leg.position.set(side * 0.16, 0.32, 0.01)
      const s = mesh(shoe, shoeMat)
      s.position.set(side * 0.17, 0.01, 0.02)
      s.rotation.y = side * 0.35
      this.root.add(leg, s)

      const shoulder = new Group()
      shoulder.position.set(side * 0.275, 0.49, -0.01)
      const elbow = new Group()
      elbow.position.y = -0.25
      const upper = mesh(sculpt(capsule([0, 0, 0], [0, -0.25, 0], 0.072, 0.054), [-0.09, -0.32, -0.09], [0.09, 0.09, 0.09], 0.014), plain)
      const fore = mesh(sculpt(blend(
        capsule([0, 0, 0], [0, -0.19, 0], 0.056, 0.042),
        [ellipsoid([0, -0.255, 0.005], [0.058, 0.066, 0.052]), 0.03],
        [capsule([side * -0.035, -0.225, 0.04], [side * -0.03, -0.275, 0.055], 0.02), 0.012],
      ), [-0.09, -0.34, -0.09], [0.09, 0.08, 0.1], 0.0105), plain)
      const band = mesh(new CylinderGeometry(0.05, 0.053, 0.05, 32), satin)
      band.position.y = -0.165
      elbow.add(fore, band)
      shoulder.add(upper, elbow)
      this.body.add(shoulder)
      this.arms.push({ shoulder, elbow, side, swing: new Spring(75, 5.5), lift: new Spring(60, 5) })
    }
  }

  get airborne() {
    return this.flight !== null
  }

  /** 0 to 1 on the way back from a launch, 1 when he is standing. */
  get incoming() {
    return this.flight ? Math.max(0, (this.flight.t - FLY_OUT) / FLY_BACK) : 1
  }

  /** Height of the body's centre above where it normally stands. */
  get altitude() {
    return this.flight ? this.root.position.y + Math.cos(this.root.rotation.x) - 1 : 0
  }

  launch(l: Launch) {
    this.flight = { ...l, t: 0, turned: false }
    this.flail(6)
  }

  /** Something heavy is `height` metres above the canvas. Squashes him if he does not fit under it. */
  press(height: number) {
    const scale = Math.min(1, height / 2.1)
    this.pressed = scale < 1
    this.flat.x = scale - 1
    this.flat.v = 0
    if (this.pressed) this.pain = 1
  }

  /** Lets him pop back to full height. */
  release() {
    if (!this.pressed) return
    this.pressed = false
    this.flat.v = 5
    this.pain = 1
    this.flail(4)
  }

  /** Drops every trace of the last hits at once, so a close-up finds him facing the camera. */
  compose() {
    for (const s of [this.yaw, this.pitch, this.roll, this.leanX, this.leanZ, this.twist, this.squash]) s.x = s.v = 0
    for (const { depth } of this.slots) depth.x = depth.v = 0
    for (const eye of this.eyes) eye.squeeze = eye.pop.x = eye.pop.v = 0
    this.pain = this.blink = 0
  }

  /** Holds him `height` metres above the canvas. */
  float(height: number) {
    this.root.position.y = this.home.y + height
  }

  /** Lays him on his back: 0 is standing, 1 is flat on the canvas. */
  lie(k: number) {
    this.root.rotation.x = (-k * Math.PI) / 2
    this.root.position.y = this.home.y + k * 0.2
  }

  /** Turns him into a solid gold statue, or back. */
  gild(on: boolean) {
    this.root.traverse((o) => {
      if (!(o instanceof Mesh)) return
      o.userData.plain ??= o.material
      o.material = on ? STATUE : o.userData.plain
    })
  }

  /** Cuts off the quiff. It slides away and grows back a few seconds later. */
  shave() {
    this.shaved = 0
  }

  /** Ends every staged state a skill may have left him in. */
  recover() {
    this.fear = this.lookUp = 0
    this.release()
    this.gild(false)
    if (this.flight) return
    this.root.position.copy(this.home)
    this.root.rotation.set(0, 0, 0)
  }

  /** Back to how he looked before the first punch. */
  reset() {
    this.flight = null
    this.pressed = false
    this.recover()
    this.compose()
    this.flush = this.buzz = 0
    this.shaved = Infinity
    for (const s of [this.flat, this.hair, this.hairSide, ...this.arms.flatMap((a) => [a.swing, a.lift])]) s.x = s.v = 0
  }

  private flail(v: number) {
    for (const arm of this.arms) {
      arm.lift.v = v
      arm.swing.v = v
    }
    this.hair.v = v
  }

  /** Tumbles backwards about his own centre, then comes back and lands on his feet. */
  private fly(dt: number) {
    const f = this.flight
    if (!f) return
    f.t += dt
    this.pain = Math.max(this.pain, 0.8)
    const out = f.t < FLY_OUT
    const k = Math.min(1, out ? f.t / FLY_OUT : (f.t - FLY_OUT) / FLY_BACK)
    if (!out && !f.turned) {
      f.turned = true
      if (f.reach > ROPES) {
        this.onRopes()
        this.squash.v = 5
        this.pitch.v = 9
        this.flail(-5)
      }
    }
    const lean = Math.min(0.35, f.reach * 0.2)
    const back = f.reach * (out ? 1 - (1 - k) ** 2 : (1 - k) ** 1.4)
    const rise = f.height * 4 * k * (1 - k) * (out ? 1 : 0.5)
    const tilt = out ? -(f.spins * Math.PI * 2 + lean) * k : -lean * (1 - k)
    this.root.rotation.x = tilt
    this.root.position.set(this.home.x, this.home.y + 1 + rise - Math.cos(tilt), this.home.z - back - Math.sin(tilt))
    if (out || k < 1) return
    this.flight = null
    this.root.position.copy(this.home)
    this.root.rotation.x = 0
    this.squash.v = -4
    this.pitch.v = 4
    this.leanZ.v = 1.5
    this.flail(-3)
    this.onLand()
  }

  /** World position of a head-local point, following the head as it reels. */
  aim(local: Vector3, out: Vector3) {
    return this.head.localToWorld(out.copy(local))
  }

  /** `power` runs 0 to 1 for quick punches and up to 2 for a fully charged one. */
  hit(hand: Hand, local: Vector3, dir: Vector3, power: number) {
    const s = hand === 'L' ? -1 : 1
    const force = 1 + power * 0.55
    const slot = this.slots[hand === 'L' ? 0 : 1]
    slot.local.copy(local)
    slot.dir.copy(dir)
    slot.age = 0
    // Depth and pose jump straight to the peak so the hit-stop frame shows full impact.
    // Depth stays below the radius, otherwise the surface would fold over itself.
    slot.depth.x = 0.105 + 0.03 * power
    slot.radius = 0.13 + 0.02 * power
    slot.ripple = 0.011 * (1 + power * 0.5)
    slot.depth.v = 0

    const kick = (spring: Spring, jump: number, velocity: number) => {
      spring.x = MathUtils.clamp(spring.x + jump * force, -1, 1)
      spring.v = velocity * force
    }
    kick(this.yaw, -s * 0.13, -s * 8.5)
    // Blows from below snap the head back, blows from above make it nod.
    kick(this.pitch, -0.07 - dir.y * 0.12, -3.6 - dir.y * 7)
    kick(this.roll, s * 0.09, s * 5)
    kick(this.leanX, -s * 0.012, -s * 1.1)
    kick(this.leanZ, -0.015, -1.5)
    kick(this.twist, -s * 0.03, -s * 2.4)
    kick(this.squash, 0.09, 1.2)
    kick(this.hair, 0.12, 5)
    kick(this.hairSide, s * 0.1, s * 5)
    for (const arm of this.arms) {
      kick(arm.lift, 0.05, 3.4 + (arm.side === s ? 2.2 : 0))
      kick(arm.swing, 0.05, 3.2)
    }
    for (const eye of this.eyes) {
      if (eye.side === s) eye.squeeze = 1
      else {
        eye.pop.x = 0.32 + 0.2 * power
        eye.pop.v = 0
      }
    }
    this.pain = 1 + power * 0.35
    this.flush = Math.min(1, this.flush + 0.035 * force)
  }

  update(dt: number, camera: Vector3) {
    this.time += dt
    this.fly(dt)
    if (!this.pressed) this.flat.step(dt)
    const tall = Math.max(0.07, 1 + this.flat.x)
    const wide = Math.min(1.75, 1 / Math.sqrt(tall))
    this.root.scale.set(wide, tall, wide)
    const { time: t, fear } = this
    this.pain = Math.max(0, this.pain - dt * 2.1)
    this.flush = Math.max(0, this.flush - dt * 0.025)
    const pain = MathUtils.smoothstep(this.pain, 0, 0.55)
    const calm = 1 - pain

    this.neck.rotation.set(
      limit(this.pitch.step(dt), 0.42) + calm * (Math.sin(t * 1.7) * 0.025 - 0.05) - this.lookUp * 0.42,
      limit(this.yaw.step(dt), 0.8) + calm * Math.sin(t * 0.7) * 0.1,
      limit(this.roll.step(dt), 0.42) + calm * Math.sin(t * 1.15) * 0.06,
    )
    const q = this.squash.step(dt)
    this.head.scale.set(1 + q * 0.5, 1 + q * 0.35, 1 - q)
    const leanX = limit(this.leanX.step(dt), 0.28)
    const leanZ = limit(this.leanZ.step(dt), 0.28)
    this.body.rotation.set(leanZ * 0.9, limit(this.twist.step(dt), 0.5), -leanX * 0.9)
    this.buzz *= Math.exp(-dt * 2.8)
    this.body.position.set(leanX * 0.5 + Math.sin(t * 95) * 0.035 * this.buzz, 0.66 + Math.sin(t * 3.4) * 0.006, leanZ * 0.5)
    this.body.scale.setScalar(1 + Math.sin(t * 1.7) * 0.006)
    this.quiff.rotation.set(-this.hair.step(dt) * 0.55 + Math.sin(t * 3.4) * 0.015, 0, this.hairSide.step(dt) * 0.5)
    this.shaved += dt
    const sliding = this.shaved < 0.7
    const cut = sliding ? this.shaved : 0
    this.quiff.position.set(cut * 0.8, 0.2 + cut * 0.25 - cut * cut * 3, 0.02)
    this.quiff.rotation.z -= cut * 5
    this.quiff.scale.setScalar(sliding ? 1 : Math.max(0.001, MathUtils.smoothstep(this.shaved, 6, 6.5)))

    for (const arm of this.arms) {
      const lift = Math.max(-0.25, arm.lift.step(dt))
      arm.swing.step(dt)
      // Rest pose is hands on hips. Hits throw the arms out and straighten the elbows.
      arm.shoulder.rotation.set(-arm.swing.x * 0.9 + 0.12, 0, arm.side * (0.72 + lift * 1.5))
      arm.elbow.rotation.set(-0.35, 0, -arm.side * Math.max(0.15, 1.75 - Math.abs(lift) * 3.2))
    }

    this.nextBlink -= dt
    if (this.nextBlink < 0) {
      this.blink = 1
      this.nextBlink = 1.5 + Math.random() * 3
    }
    this.blink = Math.max(0, this.blink - dt * 7)
    const spin = pain * 0.5
    for (const eye of this.eyes) {
      eye.squeeze = Math.max(0, eye.squeeze - dt * 2.6)
      const pop = eye.pop.step(dt)
      const shut = Math.max(MathUtils.smoothstep(eye.squeeze, 0, 0.45), Math.sin(this.blink * Math.PI))
      // 0 is wide open, 1 is shut. The smug rest pose is half-lidded.
      const wide = Math.max(fear, MathUtils.clamp(pop * 3.5, 0, 1))
      const close = MathUtils.lerp(MathUtils.lerp(0.76, 0.08, wide), 1, shut)
      eye.upper.rotation.set(-1.15 + close * 1.2, 0, eye.side * 0.12 * calm)
      eye.lower.rotation.set(Math.PI + 0.95 - Math.max(shut, 0.12 * calm) * 0.95, 0, 0)
      eye.ball.scale.setScalar(1 + Math.max(0, pop) * 0.75 + fear * 0.12)
      eye.ball.position.z = Math.max(0, pop) * 0.06
      eye.ball.rotation.set(
        Math.sin(t * 17) * spin + calm * (0.1 - (camera.y - 1.6) * 0.3) - this.lookUp * 0.35,
        Math.cos(t * 17) * spin - eye.side * 0.07 * calm - limit(this.yaw.x, 0.8) * 0.5,
        0,
      )
      const cocky = eye.side > 0 ? 0.022 + Math.sin(t * 2.1) * 0.006 : 0
      eye.brow.position.y = 0.083 + calm * cocky + wide * 0.03 - shut * 0.028
      eye.brow.rotation.z = eye.side * (calm * (eye.side > 0 ? 0.2 : 0.22) - shut * 0.5 - wide * 0.35)
    }

    const open = Math.max(fear * 0.45, MathUtils.smoothstep(this.pain, 0.12, 0.6))
    this.mouth.visible = open > 0.02
    this.mouth.scale.set(0.55 + open * 0.55, Math.max(0.02, open) * (1.05 + Math.sin(t * 24) * 0.06), 1)
    this.smirk.visible = open < 0.35

    this.skin.color.setRGB(1, 1 - this.flush * 0.32, 1 - this.flush * 0.38)

    this.root.updateMatrixWorld(true)
    this.slots.forEach((slot, i) => {
      slot.age += dt
      slot.depth.step(dt)
      const p = this.head.localToWorld(slot.local.clone())
      deform.uHitPos.value[i].set(p.x, p.y, p.z, slot.radius)
      deform.uHitDir.value[i].set(slot.dir.x, slot.dir.y, slot.dir.z, slot.depth.x)
      deform.uRipple.value[i].set(slot.age * 48, slot.ripple * Math.exp(-slot.age * 5) * MathUtils.smoothstep(slot.age, 0, 0.05), 0, 0)
    })
  }
}

/** Soft joint limit: near-linear for one hit, saturating when a flurry stacks up. */
const limit = (x: number, max: number) => max * Math.tanh(x / max)

function vestOrSkin(x: number, y: number, z: number) {
  return Math.min(torsoSdf(x, y, z), vestSdf(x, y, z))
}
