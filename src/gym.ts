import {
  AdditiveBlending, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CapsuleGeometry, CatmullRomCurve3, Color,
  ConeGeometry, CylinderGeometry, DoubleSide, FogExp2, Group, HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  PlaneGeometry, PMREMGenerator, PointLight, Points, PointsMaterial, RepeatWrapping, Scene, ShaderMaterial, SphereGeometry,
  SpotLight, SRGBColorSpace, TorusGeometry, TubeGeometry, Vector3, type Material, type WebGLRenderer,
} from 'three'
import { Spring } from './spring.ts'

// A tenement boxing gym under Hong Kong style neon signs.

export const FONT = '"ZCOOL QingKe HuangYou"'
const RED = '#ff3a26'
const JADE = '#2dffb0'
const AMBER = '#ffb52e'

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d')!)
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  t.anisotropy = 8
  return t
}

function grime(g: CanvasRenderingContext2D, w: number, h: number, n: number, tone: string, alpha: number) {
  for (let i = 0; i < n; i++) {
    const x = Math.random() * w, y = Math.random() * h, r = 10 + Math.random() ** 3 * 160
    const s = g.createRadialGradient(x, y, 0, x, y, r)
    s.addColorStop(0, tone)
    s.addColorStop(1, 'transparent')
    g.globalAlpha = Math.random() * alpha
    g.fillStyle = s
    g.fillRect(x - r, y - r, r * 2, r * 2)
  }
  g.globalAlpha = 1
}

/** Unlit HDR colour, bright enough for the bloom pass to pick up. */
const glow = (color: string, power: number) => new MeshBasicMaterial({ color: new Color(color).multiplyScalar(power) })

function neonSign(chars: string[], color: string, size: number) {
  const px = 256
  const w = px + 80, h = px * chars.length + 80
  const map = canvasTexture(w, h, (g) => {
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.font = `${px * 0.92}px ${FONT}`
    g.lineJoin = 'round'
    const stroke = (width: number, style: string, blur: number) => {
      g.lineWidth = width
      g.strokeStyle = style
      g.shadowColor = color
      g.shadowBlur = blur
      g.beginPath()
      g.roundRect(20, 20, w - 40, h - 40, 26)
      g.stroke()
      chars.forEach((c, i) => g.strokeText(c, w / 2, 40 + px * (i + 0.53)))
    }
    stroke(9, color, 34)
    stroke(3, '#ffffff', 6)
  })
  const sign = new Group()
  const W = size * (w / px), H = size * (h / px)
  const box = new Mesh(new BoxGeometry(W, H, 0.16), new MeshStandardMaterial({ color: '#13201d', roughness: 0.5, metalness: 0.6 }))
  const face = new Mesh(
    new PlaneGeometry(W, H),
    new MeshBasicMaterial({ map, transparent: true, blending: AdditiveBlending, depthWrite: false, color: new Color(1.7, 1.7, 1.7) }),
  )
  face.position.z = 0.09
  sign.add(box, face)
  return sign
}

function lightCone(color: string, height: number, radius: number, strength: number) {
  const m = new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
    uniforms: { uColor: { value: new Color(color) }, uStrength: { value: strength } },
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalMatrix * normal; vV = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uStrength;
      varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main() {
        float edge = pow(abs(dot(normalize(vN), normalize(vV))), 2.2);
        // MSAA can extrapolate uv below zero at the rim, and pow() of that is NaN.
        gl_FragColor = vec4(uColor, edge * pow(max(vUv.y, 0.0), 1.8) * uStrength);
      }`,
  })
  return new Mesh(new ConeGeometry(radius, height, 48, 1, true), m)
}

export interface Gym {
  update(dt: number): void
  /** Shakes the ropes, bags and lamps. */
  jolt(strength: number): void
  /** Someone was thrown into the back ropes. */
  ropeHit(): void
  /** Cracks the wall and canvas and knocks the neon out for a moment. */
  shatter(): void
}

export function buildGym(scene: Scene, renderer: WebGLRenderer): Gym {
  const fog = '#0c1f1c'
  scene.background = new Color(fog)
  scene.fog = new FogExp2(fog, 0.062)

  const add = <T extends Mesh>(m: T, x: number, y: number, z: number, shadow = false) => {
    m.position.set(x, y, z)
    m.castShadow = shadow
    m.receiveShadow = true
    scene.add(m)
    return m
  }

  // Reflections come from a tiny room of coloured light panels.
  const env = new Scene()
  const panel = (color: string, power: number, w: number, h: number, p: [number, number, number]) => {
    const m = new Mesh(new PlaneGeometry(w, h), glow(color, power))
    ;(m.material as Material).side = DoubleSide
    m.position.set(...p)
    m.lookAt(0, 0, 0)
    env.add(m)
  }
  env.add(new Mesh(new SphereGeometry(12, 16, 12), new MeshBasicMaterial({ color: '#10231f', side: BackSide })))
  panel('#fff0d8', 9, 4, 2.4, [0, 5, 2])
  panel(JADE, 5, 0.9, 6, [-5, 1, -2])
  panel(RED, 6, 0.9, 6, [5, 1, -2])
  panel(AMBER, 3, 5, 0.5, [0, 2.5, -5])
  panel('#ffd9b0', 0.8, 5, 3, [0, 1, 6])
  const pmrem = new PMREMGenerator(renderer)
  scene.environment = pmrem.fromScene(env, 0.02).texture
  scene.environmentIntensity = 0.32
  pmrem.dispose()

  // Lights
  scene.add(new HemisphereLight('#9fd8c8', '#3a2018', 0.28))
  const spot = (color: string, power: number, from: [number, number, number], to: [number, number, number], angle: number) => {
    const l = new SpotLight(color, power, 0, angle, 0.7, 1.6)
    l.position.set(...from)
    l.target.position.set(...to)
    scene.add(l, l.target)
    return l
  }
  const key = spot('#ffe6c2', 15, [-0.9, 4.4, 1.0], [0, 1.1, -1.8], 0.5)
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  key.shadow.camera.near = 1.5
  key.shadow.camera.far = 9
  key.shadow.bias = -0.0004
  key.shadow.normalBias = 0.02
  key.shadow.radius = 5
  spot(JADE, 15, [-2.7, 2.5, -3.9], [0, 1.45, -1.75], 0.5)
  spot(RED, 22, [2.7, 2.3, -3.9], [0, 1.4, -1.75], 0.5)
  const washes: { light: PointLight; power: number }[] = []
  for (const [c, x, y, z, p] of [[RED, 3.9, 2.6, -6.9, 9], [JADE, -4, 2.6, -6.9, 7], [AMBER, 0, 2, -6.6, 4]] as const) {
    const l = new PointLight(c, p, 0, 1.7)
    l.position.set(x, y, z)
    scene.add(l)
    washes.push({ light: l, power: p })
  }

  // Ring canvas
  const canvas = canvasTexture(1024, 1024, (g) => {
    g.fillStyle = '#c9c2ae'
    g.fillRect(0, 0, 1024, 1024)
    grime(g, 1024, 1024, 90, '#6d5c48', 0.28)
    g.strokeStyle = g.fillStyle = '#a5281c'
    g.lineWidth = 16
    g.beginPath()
    g.arc(512, 540, 190, 0, Math.PI * 2)
    g.stroke()
    g.font = `270px ${FONT}`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText('拳', 512, 555)
    grime(g, 1024, 1024, 60, '#c9c2ae', 0.3)
  })
  const floor = add(new Mesh(new PlaneGeometry(6.6, 6.6), new MeshStandardMaterial({ map: canvas, roughness: 0.85 })), 0, 0, -1.5)
  floor.rotation.x = -Math.PI / 2
  add(new Mesh(new BoxGeometry(6.7, 1, 6.7), new MeshStandardMaterial({ color: '#123c33', roughness: 0.7 })), 0, -0.51, -1.5)

  // Room shell: cream plaster above a green painted dado.
  const wallMap = canvasTexture(2048, 1024, (g) => {
    g.fillStyle = '#8d9a84'
    g.fillRect(0, 0, 2048, 1024)
    grime(g, 2048, 1024, 160, '#2f3a30', 0.4)
    grime(g, 2048, 1024, 50, '#d8d2b4', 0.25)
    g.fillStyle = '#1d6b55'
    g.fillRect(0, 590, 2048, 434)
    g.fillStyle = '#8e2418'
    g.fillRect(0, 580, 2048, 12)
    g.globalCompositeOperation = 'multiply'
    grime(g, 2048, 1024, 90, '#3a4a40', 0.5)
    for (let i = 0; i < 90; i++) {
      g.globalAlpha = Math.random() * 0.07
      g.fillStyle = '#2a2a20'
      g.fillRect(Math.random() * 2048, Math.random() * 600, 2 + Math.random() * 7, 100 + Math.random() * 420)
    }
    g.globalAlpha = 1
  })
  wallMap.wrapS = RepeatWrapping
  const wall = new MeshStandardMaterial({ map: wallMap, roughness: 0.75 })
  add(new Mesh(new PlaneGeometry(20, 8), wall), 0, 3, -8.6)
  for (const s of [-1, 1]) add(new Mesh(new PlaneGeometry(20, 8), wall), s * 8.4, 3, -2).rotation.y = -s * Math.PI / 2
  const ground = add(new Mesh(new PlaneGeometry(24, 20), new MeshStandardMaterial({ color: '#2a3330', roughness: 0.32, metalness: 0.2 })), 0, -1, -2)
  ground.rotation.x = -Math.PI / 2

  // Neon: a halo behind the opponent, signs on both sides.
  const halo = new Group()
  const tubes = [glow(RED, 3.4), glow(AMBER, 2.4)]
  halo.add(new Mesh(new TorusGeometry(2.05, 0.035, 12, 120), tubes[0]), new Mesh(new TorusGeometry(1.86, 0.02, 12, 120), tubes[1]))
  const tubeColors = tubes.map((m) => m.color.clone())
  halo.position.set(0, 2.15, -8.3)
  scene.add(halo)
  const signs: [string, string, number, number, number, number][] = [
    ['拳馆', RED, 1.15, 4.35, 2.55, -7.7],
    ['跌打', JADE, 1.15, -4.35, 2.55, -7.7],
    ['解压', AMBER, 0.72, 6.6, 2.7, -6.2],
    ['夜场', RED, 0.72, -6.6, 2.7, -6.2],
  ]
  const flicker: MeshBasicMaterial[] = []
  for (const [text, color, size, x, y, z] of signs) {
    const s = neonSign([...text], color, size)
    s.position.set(x, y, z)
    s.rotation.y = -Math.sign(x) * (Math.abs(x) > 5 ? 0.55 : 0.2)
    scene.add(s)
    flicker.push((s.children[1] as Mesh).material as MeshBasicMaterial)
  }

  // Ropes and corner posts
  const swaying: { obj: Group; phase: number; amount: number; axis: 'x' | 'z' }[] = []
  const post = new MeshStandardMaterial({ color: '#2b2f33', roughness: 0.35, metalness: 0.8 })
  const ropeColors = ['#f0e8d8', '#c8251a', '#f0e8d8', '#c8251a']
  const ropes: Mesh[] = []
  const backRopes: { position: BufferAttribute; z: Float32Array }[] = []
  ropeColors.forEach((c, i) => {
    const y = 0.42 + i * 0.36
    const m = new MeshStandardMaterial({ color: c, roughness: 0.45 })
    const line = (a: Vector3, b: Vector3) => {
      const mid = a.clone().lerp(b, 0.5).add(new Vector3(0, -0.035, 0))
      const r = new Mesh(new TubeGeometry(new CatmullRomCurve3([a, mid, b]), 32, 0.021, 10), m)
      r.castShadow = true
      scene.add(r)
      ropes.push(r)
      return r
    }
    const back = line(new Vector3(-3, y, -4.5), new Vector3(3, y, -4.5)).geometry.getAttribute('position') as BufferAttribute
    backRopes.push({ position: back, z: Float32Array.from({ length: back.count }, (_, v) => back.getZ(v)) })
    line(new Vector3(-3, y, -4.5), new Vector3(-3, y, 1.6))
    line(new Vector3(3, y, -4.5), new Vector3(3, y, 1.6))
  })
  for (const s of [-1, 1]) {
    add(new Mesh(new CylinderGeometry(0.06, 0.06, 1.75, 20), post), s * 3.08, 0.87, -4.58, true)
    const pad = add(new Mesh(new CapsuleGeometry(0.13, 1.0, 8, 24), new MeshStandardMaterial({ color: s > 0 ? '#c8251a' : '#0f7a5a', roughness: 0.4 })), s * 2.95, 0.96, -4.45, true)
    pad.rotation.y = s * 0.7
  }

  // Heavy bags
  const bagLeather = new MeshStandardMaterial({ color: '#4d1712', roughness: 0.42 })
  const tape = new MeshStandardMaterial({ color: '#d9cba8', roughness: 0.8 })
  ;[[-2.75, -6.4], [2.9, -6.7], [-5.6, -5.2], [5.5, -5.0]].forEach(([x, z], i) => {
    const bag = new Group()
    bag.position.set(x, 4.6, z)
    const body = new Mesh(new CapsuleGeometry(0.27, 0.95, 10, 28), bagLeather)
    body.position.y = -3.35
    const band = new Mesh(new CylinderGeometry(0.276, 0.276, 0.13, 28), tape)
    band.position.y = -3.2
    const chain = new Mesh(new CylinderGeometry(0.012, 0.012, 2.6, 6), post)
    chain.position.y = -1.3
    bag.add(body, band, chain)
    scene.add(bag)
    swaying.push({ obj: bag, phase: i * 1.7, amount: 0.012, axis: 'z' })
  })

  // Hanging lamps with visible beams
  const shade = new MeshStandardMaterial({ color: '#0f5a45', roughness: 0.35, metalness: 0.4, side: DoubleSide })
  ;[[-1.75, -3.6], [1.75, -3.6]].forEach(([x, z], i) => {
    const lamp = new Group()
    lamp.position.set(x, 5.2, z)
    const cone = new Mesh(new ConeGeometry(0.42, 0.3, 40, 1, true), shade)
    cone.position.y = -1.75
    const bulb = new Mesh(new SphereGeometry(0.1, 20, 14), glow('#ffe2b0', 6))
    bulb.position.y = -1.86
    const cord = new Mesh(new CylinderGeometry(0.01, 0.01, 1.6, 6), post)
    cord.position.y = -0.8
    const beam = lightCone('#ffd9a0', 3.5, 1.15, 0.16)
    beam.position.y = -3.6
    lamp.add(cone, bulb, cord, beam)
    scene.add(lamp)
    swaying.push({ obj: lamp, phase: i * 2.1, amount: 0.015, axis: 'x' })
  })

  // Dust in the light
  const N = 260
  const dust = new Float32Array(N * 3)
  for (let i = 0; i < N; i++) dust.set([(Math.random() - 0.5) * 7, Math.random() * 3.6, -0.6 - Math.random() * 5], i * 3)
  const dustGeo = new BufferGeometry().setAttribute('position', new BufferAttribute(dust, 3))
  const speck = canvasTexture(32, 32, (g) => {
    const r = g.createRadialGradient(16, 16, 0, 16, 16, 16)
    r.addColorStop(0, '#fff')
    r.addColorStop(1, 'transparent')
    g.fillStyle = r
    g.fillRect(0, 0, 32, 32)
  })
  const motes = new Points(dustGeo, new PointsMaterial({
    color: '#ffdcae', map: speck, size: 0.016, transparent: true, opacity: 0.4, depthWrite: false, blending: AdditiveBlending,
  }))
  scene.add(motes)

  // Damage decals, hidden until something breaks.
  const crackMap = canvasTexture(1024, 1024, (g) => {
    g.lineCap = g.lineJoin = 'round'
    const crack = (x: number, y: number, angle: number, length: number, width: number) => {
      const path = new Path2D()
      path.moveTo(x, y)
      while (length > 0) {
        const step = 18 + Math.random() * 40
        angle += (Math.random() - 0.5) * 0.9
        x += Math.cos(angle) * step
        y += Math.sin(angle) * step
        length -= step
        path.lineTo(x, y)
        if (width > 3 && Math.random() < 0.3) crack(x, y, angle + (Math.random() < 0.5 ? -0.8 : 0.8), length * 0.5, width * 0.55)
      }
      g.strokeStyle = '#070908'
      g.lineWidth = width
      g.stroke(path)
      g.strokeStyle = AMBER
      g.lineWidth = width * 0.26
      g.stroke(path)
    }
    for (let i = 0; i < 13; i++) crack(512, 512, (i / 13) * Math.PI * 2 + Math.random() * 0.3, 280 + Math.random() * 160, 13)
  })
  const crackMat = new MeshBasicMaterial({ map: crackMap, transparent: true, depthWrite: false, opacity: 0 })
  const cracks = [new Mesh(new PlaneGeometry(8, 8), crackMat), new Mesh(new PlaneGeometry(4.4, 4.4), crackMat)]
  cracks[0].position.set(0, 2.2, -8.55)
  cracks[1].position.set(0, 0.006, -1.8)
  cracks[1].rotation.x = -Math.PI / 2
  for (const c of cracks) c.visible = false
  scene.add(...cracks)

  const flex = new Spring(240, 8)
  let damage = 0
  let blackout = 0
  let t = 0
  let energy = 0
  return {
    jolt(strength) {
      energy = Math.min(1, energy + strength)
    },
    ropeHit() {
      flex.v = -7
      energy = 1
    },
    shatter() {
      damage = blackout = energy = 1
    },
    update(dt) {
      t += dt
      flex.step(dt)
      if (Math.abs(flex.x) + Math.abs(flex.v) > 0.002) {
        for (const { position, z } of backRopes) {
          for (let v = 0; v < position.count; v++) position.setZ(v, z[v] + flex.x * (1 - (position.getX(v) / 3) ** 2))
          position.needsUpdate = true
        }
      }
      // Cracks glow while hot, cool down, then the gym quietly repairs itself.
      damage = Math.max(0, damage - dt / 6)
      crackMat.opacity = Math.min(1, damage * 3)
      crackMat.color.setScalar(1 + Math.max(0, damage - 0.6) * 7)
      for (const c of cracks) c.visible = damage > 0
      blackout = Math.max(0, blackout - dt / 2)
      // The tubes stutter back slowly, a couple of times a second, to stay clear of strobing.
      const lit = Math.abs(Math.sin(Math.floor(t * 5) * 12.9)) >= blackout ? 1 : 0.06
      tubes.forEach((m, i) => m.color.copy(tubeColors[i]).multiplyScalar(lit))
      for (const w of washes) w.light.intensity = w.power * (1 - blackout * 0.75)
      energy *= Math.exp(-dt * 1.6)
      for (const s of swaying) s.obj.rotation[s.axis] = Math.sin(t * 1.5 + s.phase) * (s.amount + energy * 0.07)
      ropes.forEach((r, i) => { r.position.y = Math.sin(t * 46 + i) * energy * energy * 0.018 })
      motes.rotation.y = Math.sin(t * 0.05) * 0.2
      motes.position.y = Math.sin(t * 0.2) * 0.1
      // One tired sign buzzes now and then.
      const dip = Math.sin(t * 0.9) > 0.93 && Math.sin(t * 61) > 0 ? 0.7 : 1.7
      flicker.forEach((m, i) => m.color.setScalar((i === 3 ? dip : 1.7) * lit))
    },
  }
}
