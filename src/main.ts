import { ACESFilmicToneMapping, HalfFloatType, Matrix4, PCFShadowMap, PerspectiveCamera, PointLight, Scene, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget } from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import type { Style } from './arm.ts'
import { playHit, playSwing, unlockAudio } from './audio.ts'
import { Boxer, LOOK_DOWN } from './boxer.ts'
import { Fx, LensShader } from './fx.ts'
import { chargeOf, RAGE_MAX, Score, type Hand } from './game.ts'
import { buildGym, FONT } from './gym.ts'
import { Opponent } from './opponent.ts'
import { Spring } from './spring.ts'

/** The knobs that decide how a punch feels. Times in seconds. Bonuses scale with power, which reaches 2 on a full charge. */
const FEEL = {
  hitStop: 0.055,
  hitStopBonus: 0.04,
  shake: 0.42,
  shakeBonus: 0.22,
  zoom: 3.2, // degrees of fov
  contact: 0.025, // shortest time a fist stays on the face before the next punch leaves
}

const HANDS: Hand[] = ['L', 'R']
const KEYS: Record<string, Hand> = { KeyJ: 'L', KeyK: 'R' }
const $ = (id: string) => document.getElementById(id)!

interface Spot { style: Style; at: Vector3; dir: Vector3 }

/** Where punches land on the head, for the right hand. The left hand mirrors x. */
const CHEEK: Spot = { style: 'straight', at: new Vector3(0.125, -0.065, 0.215), dir: new Vector3(-0.42, 0.02, -1) }
const NOSE: Spot = { style: 'straight', at: new Vector3(0.05, -0.03, 0.27), dir: new Vector3(-0.18, 0.05, -1) }
const TEMPLE: Spot = { style: 'hook', at: new Vector3(0.17, -0.03, 0.15), dir: new Vector3(-0.85, 0, -1) }
const CHIN: Spot = { style: 'uppercut', at: new Vector3(0.06, -0.19, 0.18), dir: new Vector3(-0.15, 0.9, -0.85) }
const QUICK = [CHEEK, NOSE, CHEEK, NOSE, TEMPLE]
const HEAVY = [CHEEK, TEMPLE, CHIN]

async function start() {
  await document.fonts.load(`40px ${FONT}`, '拳馆跌打解压夜场').catch(() => {})

  const renderer = new WebGLRenderer({ canvas: $('view') as HTMLCanvasElement, powerPreference: 'high-performance' })
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap

  const scene = new Scene()
  const gym = buildGym(scene, renderer)
  const camera = new PerspectiveCamera(62, 1, 0.05, 60)
  const cameraFill = new PointLight('#ffdcb8', 0.16, 3, 1.6)
  cameraFill.position.set(0, 0.35, 0.1)
  camera.add(cameraFill)
  scene.add(camera)

  const opponent = new Opponent()
  opponent.root.position.set(0, 0, -1.62)
  scene.add(opponent.root)
  const boxer = new Boxer()
  const { arms } = boxer
  camera.add(boxer.group)
  const fx = new Fx(scene)

  const composer = new EffectComposer(renderer, new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 }))
  const bloom = new UnrealBloomPass(new Vector2(1, 1), 0.3, 0.6, 1)
  const lens = new ShaderPass(LensShader)
  composer.addPass(new RenderPass(scene, camera))
  composer.addPass(bloom)
  composer.addPass(lens)
  composer.addPass(new OutputPass())

  let baseFov = 62
  const resize = () => {
    const w = innerWidth, h = innerHeight
    // ponytail: fixed cap, add dynamic resolution if slower GPUs drop below 60fps
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5))
    renderer.setSize(w, h, false)
    composer.setPixelRatio(renderer.getPixelRatio())
    composer.setSize(w, h)
    camera.aspect = w / h
    baseFov = w < h ? 78 : 62
    lens.uniforms.uAspect.value = camera.aspect
  }
  resize()
  addEventListener('resize', resize)

  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  const score = new Score()
  const hud = createHud()

  /** When each key went down, or null while it is up. */
  const pressedAt: Record<Hand, number | null> = { L: null, R: null }
  /** Punches waiting for the body to finish the current one. */
  const queue: { hand: Hand; charge: number }[] = []
  const toBody = new Matrix4()
  const world = { L: new Vector3(), R: new Vector3() }
  const local = { L: new Vector3(), R: new Vector3() }
  const dirs = { L: new Vector3(0, 0, -1), R: new Vector3(0, 0, -1) }
  const target = new Vector3()
  const targetDir = new Vector3()
  const screen = new Vector3()

  const kickYaw = new Spring(190, 17)
  const kickPitch = new Spring(190, 17)
  const kickRoll = new Spring(150, 13)
  const kickZ = new Spring(170, 16)
  const zoom = new Spring(210, 17)
  const lunge = new Spring(900, 55)
  const sway = new Spring(130, 18)
  let time = 0
  let hitStop = 0
  let trauma = 0
  let impact = 0
  let ring = 1
  let nextPunchAt = 0

  function press(hand: Hand) {
    if (pressedAt[hand] !== null) return
    pressedAt[hand] = time
    arms[hand].held = true
    hud.press(hand, true)
  }

  /** Lets go of the key. Throws the punch unless the press was cancelled, e.g. by losing focus. */
  function release(hand: Hand, cancelled = false) {
    const since = pressedAt[hand]
    if (since === null) return
    pressedAt[hand] = null
    arms[hand].held = false
    hud.press(hand, false)
    if (!cancelled) throwPunch(hand, chargeOf(time - since))
  }

  function throwPunch(hand: Hand, charge: number) {
    // Two punches can wait. More than that would keep landing after the player has stopped.
    if (queue.length < 2) queue.push({ hand, charge })
    startNext()
  }

  function startNext() {
    if (boxer.striking || time < nextPunchAt) return
    const next = queue.shift()
    if (!next) return
    const { hand, charge } = next
    const s = hand === 'L' ? -1 : 1
    const pool = charge > 0.25 ? HEAVY : QUICK
    const spot = pool[Math.floor(Math.random() * pool.length)]
    boxer.punch(hand, spot.style, charge, queue.length > 0)
    local[hand].copy(spot.at).setX(spot.at.x * s)
    dirs[hand].copy(spot.dir).setX(spot.dir.x * s).normalize()
    playSwing(s * 0.5, charge)
  }

  function land(hand: Hand) {
    const s = hand === 'L' ? -1 : 1
    const soft = calm.matches ? 0.2 : 1
    const { charge } = arms[hand]
    const power = score.hit(hand, time, charge)
    const p = opponent.aim(local[hand], world[hand])

    nextPunchAt = time + FEEL.contact
    hitStop = Math.max(hitStop, FEEL.hitStop + FEEL.hitStopBonus * power)
    // The strongest recent hit wins. Adding them up would turn a flurry into constant noise.
    trauma = Math.max(trauma, (FEEL.shake + FEEL.shakeBonus * power) * soft)
    kickYaw.v -= s * 0.9 * soft
    kickRoll.v += s * (0.9 + power * 0.6) * soft
    kickPitch.v += (0.4 + dirs[hand].y * 1.6) * soft
    kickZ.v -= (1.0 + power * 0.5) * soft
    zoom.x = -FEEL.zoom * (1 + power * 0.6) * soft
    impact = (0.75 + power * 0.45) * soft
    ring = 0

    opponent.hit(hand, local[hand], dirs[hand], power)
    fx.hit(target.copy(p).addScaledVector(dirs[hand], -0.02), dirs[hand], power)
    gym.jolt(0.25 + power * 0.35)
    playHit(s * 0.35, power)

    screen.copy(p).project(camera)
    lens.uniforms.uCenter.value.set(screen.x * 0.5 + 0.5, screen.y * 0.5 + 0.5)
    hud.hit(score, screen.x, screen.y, s, charge)
  }

  function frame(realDt: number) {
    time += realDt
    // One global time scale. Input, camera shake and HUD stay on real time.
    const scaled = () => (hitStop > 0 ? realDt * 0.03 : realDt)
    let dt = scaled()
    hitStop = Math.max(0, hitStop - realDt)

    for (const hand of HANDS) {
      const since = pressedAt[hand]
      if (since === null) continue
      // The combo survives a long charge.
      score.sustain(time)
      const charge = chargeOf(time - since)
      if (boxer.hand !== hand) arms[hand].charge = charge
      hud.charge(hand, charge)
    }

    startNext()
    const hand = boxer.hand
    if (hand) {
      toBody.copy(boxer.group.matrixWorld).invert()
      opponent.aim(local[hand], world[hand])
      target.copy(world[hand]).addScaledVector(dirs[hand], -0.035).applyMatrix4(toBody)
      targetDir.copy(dirs[hand]).transformDirection(toBody)
    }
    // A punch in flight ignores the hit-stop of the one before it, so fast alternation never clogs.
    if (boxer.update(hand ? realDt : dt, target, targetDir) && hand) {
      land(hand)
      dt = scaled()
    }

    opponent.update(dt, camera.position)
    fx.update(dt, realDt, camera)
    gym.update(dt)
    if (score.expire(time)) hud.drop()

    trauma = Math.max(0, trauma - realDt * 2.6)
    impact *= Math.exp(-realDt * 9)
    ring = Math.min(1, ring + realDt / 0.38)
    const shake = trauma * trauma
    const n = (f: number, o: number) => Math.sin(time * f + o) * 0.6 + Math.sin(time * f * 1.73 + o * 2.1) * 0.4
    const breathe = calm.matches ? 0 : 1
    // The whole upper body turns and leans with the arms: fast going in, relaxed coming back.
    const body = calm.matches ? 0.4 : 1
    sway.target = boxer.turn * body
    const twist = sway.step(realDt)
    lunge.k = boxer.striking ? 900 : 130
    lunge.c = boxer.striking ? 55 : 21
    lunge.target = boxer.lunge
    const strain = Math.max(arms.L.held ? arms.L.charge : 0, arms.R.held ? arms.R.charge : 0)
    zoom.target = strain * 3 * body
    camera.position.set(
      n(61, 1) * shake * 0.02 + Math.sin(time * 1.7) * 0.012 * breathe - twist * 0.035,
      1.6 + n(67, 2) * shake * 0.022 + Math.sin(time * 3.4) * 0.007 * breathe - strain * 0.03 * body,
      kickZ.step(realDt) * 0.55 - lunge.step(realDt) * body,
    )
    camera.rotation.set(
      -LOOK_DOWN + kickPitch.step(realDt) * 0.35 + n(71, 3) * shake * 0.016,
      kickYaw.step(realDt) * 0.4 + twist * 0.04 + n(59, 4) * shake * 0.016,
      kickRoll.step(realDt) * 0.45 + twist * 0.03 + n(53, 5) * shake * 0.03,
    )
    camera.fov = baseFov + zoom.step(realDt)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()

    const u = lens.uniforms
    u.uImpact.value = impact
    u.uRing.value = calm.matches ? 1 : ring
    u.uRage.value += (score.rage / RAGE_MAX - u.uRage.value) * (1 - Math.exp(-realDt * 6))
    u.uTime.value = time
    composer.render()
  }

  addEventListener('keydown', (e) => {
    const hand = KEYS[e.code]
    if (!hand || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return
    unlockAudio()
    press(hand)
  })
  addEventListener('keyup', (e) => {
    if (KEYS[e.code]) release(KEYS[e.code])
    // macOS swallows the keyup of other keys while Command is held, which would leave an arm stuck charging.
    if (e.key === 'Meta') HANDS.forEach((h) => release(h, true))
  })
  addEventListener('blur', () => HANDS.forEach((h) => release(h, true)))

  let last = performance.now()
  const loop = (now: number) => {
    frame(Math.min(0.05, Math.max(0.0005, (now - last) / 1000)))
    last = now
    requestAnimationFrame(loop)
  }
  frame(0.001)
  requestAnimationFrame(loop)
}

function createHud() {
  const title = $('title')
  const tail = $('tail')
  const info = $('combo-info')
  const rage = $('rage')
  const quick = ['砰', '啪', '咚', '嘭', '哐']
  const heavy = ['轰', '爆', '重击']
  const words = Array.from({ length: 4 }, () => $('words').appendChild(document.createElement('span')))
  let next = 0
  let lastWord = ''

  const replay = (el: Element, name: string) => {
    el.classList.remove(name)
    void (el as HTMLElement).offsetWidth
    el.classList.add(name)
  }
  const spell = (h: number) => {
    tail.textContent = 'H'.repeat(h - 1)
    title.style.setProperty('--n', String(4 + h))
  }

  return {
    press(hand: Hand, down: boolean) {
      $(`key-${hand}`).classList.toggle('down', down)
      this.charge(hand, 0)
    },
    charge(hand: Hand, charge: number) {
      const key = $(`key-${hand}`)
      key.style.setProperty('--charge', String(charge))
      key.classList.toggle('max', charge >= 1)
    },
    drop() {
      spell(4)
      info.hidden = true
    },
    hit(score: Score, x: number, y: number, side: number, charge: number) {
      $('hint').classList.add('done')
      spell(Math.min(score.combo, 36))
      replay($('last'), 'pop')
      info.hidden = false
      $('combo-count').textContent = `连击 ${score.combo}`
      const bonus = Math.round(Math.min(score.streak / 12, 1) * 100)
      const isHeavy = charge > 0.25
      $('combo-bonus').textContent = isHeavy ? '重拳' : bonus ? `交替加成 +${bonus}%` : ''

      const value = Math.floor(score.rage)
      rage.style.setProperty('--fill', String(score.rage / RAGE_MAX))
      rage.setAttribute('aria-valuenow', String(value))
      rage.classList.toggle('full', value >= RAGE_MAX)
      $('rage-value').textContent = value >= RAGE_MAX ? '已满' : String(value)

      const w = words[next]
      next = (next + 1) % words.length
      const choices = (isHeavy ? heavy : quick).filter((c) => c !== lastWord)
      w.textContent = lastWord = choices[Math.floor(Math.random() * choices.length)]
      const reach = 0.17 + Math.random() * 0.05
      w.style.left = `${Math.min(92, Math.max(8, (x * 0.5 + 0.5) * 100 + (side * reach * 100 * innerHeight) / innerWidth * 1.7))}%`
      w.style.top = `${(0.5 - y * 0.5) * 100 - 12 - Math.random() * 9}%`
      w.style.setProperty('--size', String(1 + charge * 0.5))
      w.style.setProperty('--tilt', `${side * (8 + Math.random() * 12)}deg`)
      replay(w, 'go')
    },
  }
}

start().catch((e) => {
  console.error('Failed to start', e)
  $('fatal').textContent = '游戏无法启动。请用最新版 Chrome、Edge 或 Safari 打开，并确认已开启硬件加速。'
  $('fatal').hidden = false
})
