import {
  AdditiveBlending, Color, DynamicDrawUsage, ExtrudeGeometry, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial,
  MeshPhysicalMaterial, PlaneGeometry, Quaternion, ShaderMaterial, Shape, Vector2, Vector3, type BufferGeometry, type Camera, type Material, type Scene,
} from 'three'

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
  private m = new Matrix4()
  private q = new Quaternion()
  private s = new Vector3()
  private d = new Vector3()

  constructor(g: BufferGeometry, mat: Material, count: number, stretch: number, gravity: number, drag: number) {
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

export class Fx {
  private sweat: Pool
  private stars: Pool
  private bursts: { mesh: Mesh; mat: ShaderMaterial; t: number }[] = []
  private next = 0

  constructor(scene: Scene) {
    const water = new MeshPhysicalMaterial({ color: '#dff4ff', roughness: 0.05, clearcoat: 1, transparent: true, opacity: 0.75, emissive: '#5f8f9a', emissiveIntensity: 0.5 })
    this.sweat = new Pool(new IcosahedronGeometry(1, 2), water, 220, 0.5, 7, 1.1)
    this.stars = new Pool(starGeometry(), new MeshBasicMaterial({ color: new Color('#ffb52e').multiplyScalar(2.2) }), 48, 0, 3, 3.2)
    scene.add(this.sweat.mesh, this.stars.mesh)
    for (let i = 0; i < 4; i++) {
      const mat = burstMaterial()
      const mesh = new Mesh(new PlaneGeometry(1, 1), mat)
      mesh.visible = false
      scene.add(mesh)
      this.bursts.push({ mesh, mat, t: 1 })
    }
  }

  hit(p: Vector3, dir: Vector3, power: number) {
    const v = new Vector3()
    for (let i = 0; i < 20 + power * 16; i++) {
      v.randomDirection().multiplyScalar(1.1 + Math.random() * 2.2).addScaledVector(dir, 0.6)
      v.x += dir.x * 2.4
      v.y += 0.9
      v.z = Math.abs(v.z) * 0.55
      this.sweat.emit(p, v.multiplyScalar(1 + power * 0.4), 0.004 + Math.random() ** 2 * 0.011, 0.45 + Math.random() * 0.5)
    }
    for (let i = 0; i < 3 + power * 4; i++) {
      v.randomDirection().setZ(0.25).normalize().multiplyScalar(2.2 + Math.random() * 2)
      this.stars.emit(p, v, 0.016 + Math.random() * 0.018, 0.4 + Math.random() * 0.3)
    }
    const b = this.bursts[this.next]
    this.next = (this.next + 1) % this.bursts.length
    b.t = 0
    // Set back into the head so it flares around the silhouette and leaves the squashed face visible.
    b.mesh.position.copy(p).addScaledVector(dir, 0.16)
    b.mesh.scale.setScalar(1.05 + power * 0.35)
    b.mat.uniforms.uSeed.value = Math.random() * 100
    b.mat.uniforms.uHot.value = Math.min(1, power)
  }

  /** Particles obey game time; the burst runs on real time so it reads through the hit-stop. */
  update(dt: number, realDt: number, camera: Camera) {
    this.sweat.update(dt, camera)
    this.stars.update(dt, camera)
    for (const b of this.bursts) {
      b.t = Math.min(1, b.t + realDt / 0.24)
      b.mesh.visible = b.t < 1
      b.mesh.quaternion.copy(camera.quaternion)
      b.mat.uniforms.uT.value = b.t
    }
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
    uAspect: { value: 1 },
    uTime: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uCenter;
    uniform float uImpact, uRing, uRage, uAspect, uTime;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 toCenter = (vUv - uCenter) * vec2(uAspect, 1.0);
      float r = length(toCenter);
      float wave = (r - 0.14 - uRing * 0.8) / 0.05;
      float ring = exp(-wave * wave) * (1.0 - uRing) * smoothstep(0.06, 0.16, r);
      vec2 uv = vUv - toCenter / max(r, 1e-3) / vec2(uAspect, 1.0) * ring * 0.035;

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

      vec2 q = (vUv - 0.5) * vec2(1.0, 0.9);
      float vig = smoothstep(0.28, 0.82, length(q));
      c *= 1.0 - vig * 0.62;
      c += vec3(0.3, 0.03, 0.01) * vig * uRage * (0.55 + 0.12 * sin(uTime * 5.0));
      c += (hash(gl_FragCoord.xy + fract(uTime) * 91.0) - 0.5) * 0.012;
      gl_FragColor = vec4(max(c, 0.0), 1.0);
    }`,
}
