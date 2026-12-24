import {
  AdditiveBlending, Color, CylinderGeometry, DodecahedronGeometry, DynamicDrawUsage, ExtrudeGeometry, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial,
  MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry, Quaternion, ShaderMaterial, Shape, Vector2, Vector3, type BufferGeometry, type Camera, type Material, type Scene,
} from 'three'
import { aimAlong } from './arm.ts'
import type { Void } from './stage.ts'
import { sculptFist, sculptGlove, type Weapon } from './weapons.ts'

const UP = new Vector3(0, 1, 0)

interface Particle { p: Vector3; v: Vector3; life: number; max: number; size: number; spin: number }

/** Fixed pool of instanced particles; new bursts overwrite the oldest. */
class Pool {
  mesh: InstancedMesh
  private items: Particle[]
  private next = 0
  private stretch: number
  private gravity: number
  private drag: number
  private floor: number
  private m = new Matrix4()
  private q = new Quaternion()
  private s = new Vector3()
  private d = new Vector3()

  constructor(g: BufferGeometry, mat: Material, count: number, stretch: number, gravity: number, drag: number, floor = -Infinity) {
    this.floor = floor
    this.stretch = stretch
    this.gravity = gravity
    this.drag = drag
    this.mesh = new InstancedMesh(g, mat, count)
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    this.mesh.frustumCulled = false
    this.items = Array.from({ length: count }, () => ({ p: new Vector3(), v: new Vector3(), life: 0, max: 1, size: 0, spin: 0 }))
  }

  emit(p: Vector3, v: Vector3, size: number, life: number) {
    const i = this.items[this.next]
    this.next = (this.next + 1) % this.items.length
    i.p.copy(p)
    i.v.copy(v)
    i.size = size
    i.life = i.max = life
    i.spin = (Math.random() - 0.5) * 22
  }

  update(dt: number, camera: Camera) {
    this.items.forEach((i, n) => {
      i.life = Math.max(0, i.life - dt)
      if (i.life > 0) {
        i.v.y -= this.gravity * dt
        i.v.multiplyScalar(Math.exp(-this.drag * dt))
        i.p.addScaledVector(i.v, dt)
        if (i.p.y < this.floor && i.v.y < 0) {
          i.p.y = this.floor
          i.v.set(i.v.x * 0.6, i.v.y * -0.35, i.v.z * 0.6)
        }
      }
      const size = i.size * Math.min(1, (i.life / i.max) * 2.5)
      if (this.stretch) {
        const speed = i.v.length()
        this.q.setFromUnitVectors(UP, this.d.copy(i.v).divideScalar(speed || 1))
        this.s.set(size, size * (1 + speed * this.stretch), size)
      } else {
        this.q.copy(camera.quaternion).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), i.spin * i.life))
        this.s.setScalar(size)
      }
      this.mesh.setMatrixAt(n, this.m.compose(i.p, this.q, this.s))
    })
    this.mesh.instanceMatrix.needsUpdate = true
  }
}

function starGeometry() {
  const s = new Shape()
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.45 : 1
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2
    if (i) s.lineTo(Math.cos(a) * r, Math.sin(a) * r)
    else s.moveTo(Math.cos(a) * r, Math.sin(a) * r)
  }
  return new ExtrudeGeometry(s, { depth: 0.3, bevelEnabled: false })
}

/** Hard-edged comic burst with an expanding ring, drawn on a camera-facing quad. */
const burstMaterial = () =>
  new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: { uT: { value: 1 }, uSeed: { value: 0 }, uHot: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vP;
      void main() { vP = position.xy * 2.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uT, uSeed, uHot;
      varying vec2 vP;
      float hash(float n) { return fract(sin(n * 91.7 + uSeed) * 4373.5); }
      void main() {
        float r = length(vP), a = atan(vP.y, vP.x) / 6.28318 + 0.5;
        float n = 15.0, k = a * n, cell = floor(k), f = abs(fract(k) - 0.5) * 2.0;
        float tip = mix(0.5, 0.98, hash(cell));
        float grow = 1.0 - pow(1.0 - min(uT * 2.2, 1.0), 3.0);
        float edge = mix(tip, 0.26, pow(f, 0.55)) * (0.55 + 0.45 * grow);
        float fade = 1.0 - smoothstep(0.25, 1.0, uT);
        float hole = smoothstep(0.0, 0.9, uT) * 0.95;
        float star = step(r, edge) * step(hole * edge, r);
        float core = step(r, edge * 0.68) * step(hole * edge, r);
        float ringR = mix(0.25, 0.97, 1.0 - pow(1.0 - uT, 2.5));
        float ring = smoothstep(0.045 * (1.0 - uT) + 0.004, 0.0, abs(r - ringR));
        vec3 amber = mix(vec3(1.0, 0.52, 0.09), vec3(1.0, 0.2, 0.06), uHot);
        vec3 c = amber * star * 1.6 + vec3(1.0, 0.86, 0.6) * core * 1.5 + vec3(1.0, 0.82, 0.6) * ring * 1.1;
        gl_FragColor = vec4(c * fade, 1.0);
      }`,
  })

/** Three parallel claw marks that sweep across a camera-facing quad. */
const cutMaterial = () =>
  new ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending,
    uniforms: { uT: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec2 vP;
      void main() { vP = position.xy * 2.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uT;
      varying vec2 vP;
      void main() {
        float taper = max(1.0 - vP.x * vP.x, 0.0);
        float drawn = step(vP.x, smoothstep(0.0, 0.3, uT) * 2.4 - 1.2);
        float core = 0.0, glow = 0.0;
        for (int i = -1; i <= 1; i++) {
          float y = abs(vP.y - float(i) * 0.3 - 0.24 * taper + 0.14);
          float w = max(0.075 * taper * (1.0 - smoothstep(0.35, 1.0, uT)), 1e-4);
          core += 1.0 - smoothstep(w * 0.45, w, y);
          glow += exp(-y * 20.0) * taper;
        }
        float fade = 1.0 - smoothstep(0.45, 1.0, uT);
        gl_FragColor = vec4((vec3(0.85, 1.0, 0.95) * core * 2.0 + vec3(0.08, 0.8, 0.55) * glow * 0.6) * drawn * fade, 1.0);
      }`,
  })

interface Flare { mesh: Mesh; mat: ShaderMaterial; t: number; life: number; flat: boolean; roll: number }

/** Quads that flare up one after another. The oldest is reused first. */
class Flares {
  items: Flare[]
  private next = 0

  constructor(scene: Scene, count: number, material: () => ShaderMaterial) {
    this.items = Array.from({ length: count }, () => {
      const mat = material()
      const mesh = new Mesh(new PlaneGeometry(1, 1), mat)
      mesh.visible = false
      scene.add(mesh)
      return { mesh, mat, t: 1, life: 1, flat: false, roll: 0 }
    })
  }

  light(p: Vector3, size: number, life: number, flat = false, roll = 0) {
    const f = this.items[this.next]
    this.next = (this.next + 1) % this.items.length
    Object.assign(f, { t: 0, life, flat, roll })
    f.mesh.position.copy(p)
    f.mesh.scale.setScalar(size)
    return f.mat.uniforms
  }

  update(realDt: number, camera: Camera) {
    for (const f of this.items) {
      f.t = Math.min(1, f.t + realDt / f.life)
      f.mesh.visible = f.t < 1
      if (f.flat) f.mesh.rotation.set(-Math.PI / 2, 0, 0)
      else f.mesh.quaternion.copy(camera.quaternion)
      f.mesh.rotateZ(f.roll)
      f.mat.uniforms.uT.value = f.t
    }
  }
}

export class Fx {
  private sweat: Pool
  private stars: Pool
  private embers: Pool
  private shards: Pool
  private gold: Pool
  private bursts: Flares
  private cuts: Flares

  constructor(scene: Scene) {
    const water = new MeshPhysicalMaterial({ color: '#dff4ff', roughness: 0.05, clearcoat: 1, transparent: true, opacity: 0.75, emissive: '#5f8f9a', emissiveIntensity: 0.5 })
    this.sweat = new Pool(new IcosahedronGeometry(1, 2), water, 220, 0.5, 7, 1.1)
    this.stars = new Pool(starGeometry(), new MeshBasicMaterial({ color: new Color('#ffb52e').multiplyScalar(2.2) }), 48, 0, 3, 3.2)
    this.embers = new Pool(new IcosahedronGeometry(1, 0), new MeshBasicMaterial({ color: new Color('#ff8a1e').multiplyScalar(3) }), 140, 1.2, 0, 0)
    this.shards = new Pool(new DodecahedronGeometry(1, 0), new MeshStandardMaterial({ color: '#8d9484', roughness: 0.9, flatShading: true }), 110, 0, 9, 0.25, 0.03)
    const coin = new MeshStandardMaterial({ color: '#ffc13b', metalness: 0.7, roughness: 0.25, emissive: '#a85f00', emissiveIntensity: 0.7 })
    this.gold = new Pool(new CylinderGeometry(1, 1, 0.2, 20).rotateX(Math.PI / 2 - 0.5), coin, 160, 0, 7, 0.3, 0.04)
    scene.add(this.sweat.mesh, this.stars.mesh, this.embers.mesh, this.shards.mesh, this.gold.mesh)
    this.bursts = new Flares(scene, 6, burstMaterial)
    this.cuts = new Flares(scene, 14, cutMaterial)
  }

  /** `light` hits come many times a second, so they throw less and only sometimes flash. */
  hit(p: Vector3, dir: Vector3, power: number, light = false) {
    const v = new Vector3()
    for (let i = 0; i < (light ? 7 : 20 + power * 16); i++) {
      v.randomDirection().multiplyScalar(1.1 + Math.random() * 2.2).addScaledVector(dir, 0.6)
      v.x += dir.x * 2.4
      v.y += 0.9
      v.z = Math.abs(v.z) * 0.55
      this.sweat.emit(p, v.multiplyScalar(1 + power * 0.4), 0.004 + Math.random() ** 2 * 0.011, 0.45 + Math.random() * 0.5)
    }
    for (let i = 0; i < (light ? 1 : 3 + power * 4); i++) {
      v.randomDirection().setZ(0.25).normalize().multiplyScalar(2.2 + Math.random() * 2)
      this.stars.emit(p, v, 0.016 + Math.random() * 0.018, 0.4 + Math.random() * 0.3)
    }
    // Set back into the head so it flares around the silhouette and leaves the squashed face visible.
    if (!light || Math.random() < 0.2) this.burst(v.copy(p).addScaledVector(dir, 0.16), 1.05 + power * 0.35, 0.24, Math.min(1, power), false)
  }

  /** Sparks that stream into `p`, for winding up. */
  gather(p: Vector3, count: number) {
    const from = new Vector3()
    for (; count > 0; count--) {
      from.randomDirection().multiplyScalar(0.3 + Math.random() * 0.35)
      const inward = from.clone().multiplyScalar(-1 / 0.26)
      this.embers.emit(from.add(p), inward, 0.003 + Math.random() * 0.005, 0.26)
    }
  }

  /** Hot sparks flying off metal. */
  spark(p: Vector3, count: number) {
    const v = new Vector3()
    for (; count > 0; count--) {
      v.randomDirection().multiplyScalar(1.5 + Math.random() * 3)
      v.z = Math.abs(v.z) * 0.6
      this.embers.emit(p, v, 0.0025 + Math.random() * 0.004, 0.14 + Math.random() * 0.2)
    }
  }

  /** Claw marks across `p`. `angle` turns the stroke, 0 runs left to right. */
  cut(p: Vector3, angle: number, size: number) {
    this.cuts.light(p, size, 0.3, false, angle)
  }

  /** Gold coins bursting out of `p`. */
  coins(p: Vector3, count: number) {
    const v = new Vector3()
    for (; count > 0; count--) {
      v.randomDirection().multiplyScalar(1 + Math.random() * 2.6)
      v.y = Math.abs(v.y) + 1.2
      v.z = Math.abs(v.z) * 0.8
      this.gold.emit(p, v, 0.018 + Math.random() * 0.014, 1.2 + Math.random() * 0.8)
    }
  }

  /** Gold coins falling from the ceiling around `p`. */
  rain(p: Vector3, count: number) {
    const from = new Vector3()
    const v = new Vector3()
    for (; count > 0; count--) {
      from.set(p.x + (Math.random() - 0.5) * 3.4, 3.2 + Math.random(), p.z + (Math.random() - 0.5) * 1.8)
      this.gold.emit(from, v.set(0, -1.5, 0), 0.02 + Math.random() * 0.014, 1.6)
    }
  }

  /** Heavy ground impact: floor ring and rubble. With `wall` the back wall bursts as well. */
  blast(p: Vector3, wall: boolean) {
    if (wall) this.burst(new Vector3(p.x, p.y, p.z - 0.7), 5.5, 0.75, 1, false)
    this.burst(new Vector3(p.x, 0.03, p.z), 7, 0.95, 1, true)
    const v = new Vector3()
    const from = new Vector3()
    for (let i = 0; i < 105; i++) {
      if (i % 3 && !wall) continue
      if (i % 3) {
        from.set((Math.random() - 0.5) * 8, 0.6 + Math.random() * 3.8, -8.2)
        v.set((Math.random() - 0.5) * 4, Math.random() * 3, 4 + Math.random() * 7)
      } else {
        const a = Math.random() * Math.PI * 2
        from.set(p.x + Math.cos(a) * 0.8, 0.1, p.z + Math.sin(a) * 0.8)
        v.set(Math.cos(a) * 2, 3 + Math.random() * 4, Math.sin(a) * 2)
      }
      this.shards.emit(from, v, 0.02 + Math.random() ** 2 * 0.1, 1.4 + Math.random() * 1.4)
    }
    for (let i = 0; i < 40; i++) {
      v.randomDirection().multiplyScalar(3 + Math.random() * 4)
      this.stars.emit(p, v, 0.02 + Math.random() * 0.03, 0.5 + Math.random() * 0.5)
    }
  }

  private burst(p: Vector3, size: number, life: number, hot: number, flat: boolean) {
    const u = this.bursts.light(p, size, life, flat)
    u.uSeed.value = Math.random() * 100
    u.uHot.value = hot
  }

  /** Particles obey game time; the burst runs on real time so it reads through the hit-stop. */
  update(dt: number, realDt: number, camera: Camera) {
    this.sweat.update(dt, camera)
    this.stars.update(dt, camera)
    this.shards.update(dt, camera)
    this.embers.update(realDt, camera)
    this.gold.update(dt, camera)
    this.bursts.update(realDt, camera)
    this.cuts.update(realDt, camera)
  }
}

const GHOST_TIME = 0.13

/** After-images of the gloves for flurries: additive rim-lit shells that shoot out and fade. */
export class Ghosts {
  mesh: InstancedMesh
  private items = Array.from({ length: 30 }, () => ({ from: new Vector3(), to: new Vector3(0, 0, -1), t: 1 }))
  private shapes = { glove: sculptGlove(-1, 0.011), fist: sculptFist(-1, 0.008) }
  private next = 0
  private m = new Matrix4()
  private q = new Quaternion()
  private p = new Vector3()
  private s = new Vector3()
  private c = new Color()

  constructor() {
    const mat = new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending,
      vertexShader: /* glsl */ `
        varying vec3 vN, vV, vTint;
        void main() {
          vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          vN = normalMatrix * mat3(instanceMatrix) * normal; vV = -mv.xyz; vTint = instanceColor;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vN, vV, vTint;
        void main() {
          float rim = pow(1.0 - min(abs(dot(normalize(vN), normalize(vV))), 1.0), 1.6);
          gl_FragColor = vec4(vTint * (0.12 + rim * 1.5), 1.0);
        }`,
    })
    this.mesh = new InstancedMesh(this.shapes.fist, mat, this.items.length)
    this.items.forEach((_, i) => this.mesh.setColorAt(i, this.c.setScalar(0)))
    this.mesh.frustumCulled = false
    this.mesh.visible = false
  }

  equip(weapon: Weapon) {
    this.mesh.geometry = weapon === 'gloves' ? this.shapes.glove : this.shapes.fist
  }

  /** Sends one ghost at a world position. The mesh must be a child of the player's body. */
  emit(target: Vector3) {
    const g = this.items[this.next]
    this.next = (this.next + 1) % this.items.length
    g.t = 0
    g.from.set((Math.random() - 0.5) * 1.1, -0.42 + Math.random() * 0.5, -0.5 - Math.random() * 0.2)
    this.mesh.parent!.worldToLocal(g.to.copy(target))
    g.to.x += (Math.random() - 0.5) * 0.5
    g.to.y += (Math.random() - 0.5) * 0.5
  }

  update(realDt: number) {
    let alive = false
    this.items.forEach((g, i) => {
      g.t = Math.min(1, g.t + realDt / GHOST_TIME)
      if (g.t < 1) alive = true
      aimAlong(this.q, this.p.subVectors(g.to, g.from))
      this.p.lerpVectors(g.from, g.to, g.t ** 1.4)
      this.mesh.setMatrixAt(i, this.m.compose(this.p, this.q, this.s.setScalar(g.t < 1 ? 1 : 0)))
      this.mesh.setColorAt(i, this.c.setRGB(1, 0.32 + g.t * 0.3, 0.08).multiplyScalar(Math.sin(g.t * Math.PI) * 1.3))
    })
    this.mesh.visible = alive
    this.mesh.instanceMatrix.needsUpdate = true
    this.mesh.instanceColor!.needsUpdate = true
  }
}

/** Full-screen focus lines drawn behind everything, for scenes set outside the gym. */
export class Backdrop {
  mesh: Mesh<PlaneGeometry, ShaderMaterial>

  constructor() {
    this.mesh = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
      depthWrite: false,
      uniforms: { uBack: { value: new Color() }, uLine: { value: new Color() }, uMoon: { value: new Color(0, 0, 0) }, uStep: { value: 0 }, uAspect: { value: 1 } },
      vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = vec4(position.xy, 0.99999, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform vec3 uBack, uLine, uMoon;
        uniform float uStep, uAspect;
        varying vec2 vP;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        // Only the tips of the lines change from drawing to drawing. Redrawing whole lines would strobe.
        float lines(vec2 p, float count, float seed) {
          float k = (atan(p.y, p.x) / 6.28318 + 0.5) * count;
          float cell = floor(k);
          float from = mix(0.45, 1.3, hash(vec2(cell, seed))) + 0.1 * hash(vec2(cell, seed + uStep));
          float width = smoothstep(from, from + 1.5, length(p)) * 0.95;
          return step(abs(fract(k) - 0.5) * 2.0, width) * step(0.4, hash(vec2(cell, seed + 5.0)));
        }
        void main() {
          vec2 p = (vP - vec2(0.0, 0.12)) * vec2(uAspect, 1.0);
          float ink = max(lines(p, 64.0, 3.0), lines(p, 150.0, 31.0));
          vec3 c = mix(uBack, uLine, ink);
          if (uMoon.r > 0.0) {
            float off = length(p - vec2(0.0, 0.3)) - 0.52;
            c = mix(c + uMoon * 0.22 * exp(-max(off, 0.0) * 5.0), uMoon, 1.0 - smoothstep(0.0, 0.008, off));
          }
          gl_FragColor = vec4(c, 1.0);
        }`,
    }))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = -1
    this.mesh.visible = false
  }

  /** `step` redraws the line tips. Advance it a few times a second for a hand-drawn boil. */
  show(v: Void | null, step: number, aspect: number) {
    this.mesh.visible = v !== null
    if (!v) return
    const u = this.mesh.material.uniforms
    u.uBack.value.copy(v.back)
    u.uLine.value.copy(v.line)
    if (v.moon) u.uMoon.value.copy(v.moon)
    else u.uMoon.value.setScalar(0)
    u.uStep.value = step
    u.uAspect.value = aspect
  }
}

/** Lens pass: shock-ring refraction, radial blur, chromatic split, vignette and grain. */
export const LensShader = {
  uniforms: {
    tDiffuse: { value: null },
    uCenter: { value: new Vector2(0.5, 0.5) },
    uImpact: { value: 0 },
    uRing: { value: 1 },
    uRage: { value: 0 },
    uFreeze: { value: 0 },
    uInk: { value: 0 },
    uSlice: { value: 0 },
    uBlast: { value: 1 },
    uBlastGain: { value: 1 },
    uAspect: { value: 1 },
    uTime: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uCenter;
    uniform float uImpact, uRing, uRage, uAspect, uTime, uFreeze, uInk, uSlice, uBlast, uBlastGain;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 toCenter = (vUv - uCenter) * vec2(uAspect, 1.0);
      float r = length(toCenter);
      float wave = (r - 0.14 - uRing * 0.8) / 0.05;
      float ring = exp(-wave * wave) * (1.0 - uRing) * smoothstep(0.06, 0.16, r);
      vec2 uv = vUv - toCenter / max(r, 1e-3) / vec2(uAspect, 1.0) * ring * 0.035;

      // A cut through the picture itself: both halves slide apart along the blade.
      float blade = dot((vUv - 0.5) * vec2(uAspect, 1.0), vec2(0.33, 0.944));
      uv += uSlice * sign(blade) * vec2(0.055, -0.034);

      vec2 away = uv - uCenter;
      vec2 blur = away * uImpact * 0.06 * smoothstep(0.12, 0.7, r);
      vec2 split = (uv - 0.5) * (0.0016 + uImpact * 0.013) * smoothstep(0.1, 0.7, length(uv - 0.5));
      float jitter = hash(gl_FragCoord.xy + uTime);
      vec3 c = vec3(0.0);
      for (int i = 0; i < 8; i++) {
        vec2 p = uv - blur * (float(i) + jitter) / 8.0;
        c += vec3(texture2D(tDiffuse, p + split).r, texture2D(tDiffuse, p).g, texture2D(tDiffuse, p - split).b);
      }
      c /= 8.0;

      // Stopped time drains the colour and leaves a cold print.
      float luma = dot(c, vec3(0.299, 0.587, 0.114));
      c = mix(c, luma * vec3(0.62, 0.92, 0.95), uFreeze * 0.88);

      // Ink print: black shadows, crimson mids, paper highlights, with halftone dots on the way down.
      if (uInk > 0.0) {
        float tone = pow(clamp(dot(c, vec3(0.299, 0.587, 0.114)) * 1.6, 0.0, 1.0), 0.45);
        vec2 cell = fract(mat2(0.7071, -0.7071, 0.7071, 0.7071) * vUv * vec2(uAspect, 1.0) * 130.0) - 0.5;
        float dots = step(length(cell), smoothstep(0.2, 0.42, tone) * 0.75);
        vec3 print = mix(vec3(0.004), vec3(0.72, 0.012, 0.018), dots);
        print = mix(print, vec3(1.05, 0.95, 0.8), step(0.62, tone));
        c = mix(c, print, uInk);
      }

      c = mix(c, vec3(1.4, 1.3, 1.1), uSlice * (1.0 - smoothstep(0.002, 0.005, abs(blade))));

      // The ultimate fills the screen once with a comic fireball, then hollows out from the centre.
      if (uBlast < 1.0) {
        float k = (atan(toCenter.y, toCenter.x) / 6.28318 + 0.5) * 44.0;
        float cell = floor(k);
        float spike = mix(hash(vec2(cell, 3.0)), hash(vec2(mod(cell + 1.0, 44.0), 3.0)), smoothstep(0.0, 1.0, fract(k)));
        float edge = (1.0 - pow(1.0 - uBlast, 4.0)) * 2.4 * (0.6 + 0.6 * spike);
        float fire = 1.0 - smoothstep(edge - 0.3, edge, r);
        float hollow = smoothstep(uBlast * 2.8 - 1.0, uBlast * 2.8 - 0.3, r + spike * 0.25);
        vec3 hot = mix(vec3(1.0, 0.2, 0.04), vec3(1.0, 0.88, 0.62), clamp((edge - r) * 1.3, 0.0, 1.0));
        c = mix(c, hot * 1.7, fire * hollow * (1.0 - uBlast * uBlast) * uBlastGain);
      }

      vec2 q = (vUv - 0.5) * vec2(1.0, 0.9);
      float vig = smoothstep(0.28, 0.82, length(q));
      c *= 1.0 - vig * 0.62;
      c += vec3(0.3, 0.03, 0.01) * vig * uRage * (0.55 + 0.12 * sin(uTime * 5.0));
      c += (hash(gl_FragCoord.xy + fract(uTime) * 91.0) - 0.5) * 0.012;
      gl_FragColor = vec4(max(c, 0.0), 1.0);
    }`,
}
