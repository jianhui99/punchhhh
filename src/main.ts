import { ACESFilmicToneMapping, Color, HalfFloatType, Matrix4, PCFShadowMap, PerspectiveCamera, PointLight, Scene, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget } from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { playBoom, playCue, playHit, playReady, playSwing, setTension, unlockAudio } from './audio.ts'
import { Boxer, LOOK_DOWN } from './boxer.ts'
import { Backdrop, Fx, Ghosts, LensShader } from './fx.ts'
import { chargeOf, RAGE_MAX, Score, SKILLS, type Hand, type Skill } from './game.ts'
import { buildGym, FONT } from './gym.ts'
import { Opponent } from './opponent.ts'
import { ARTS, SKILL_KEYS } from './skills.ts'
import { HEAVY, pick, QUICK, type Spot } from './spots.ts'
import { Spring } from './spring.ts'
import { plainView, type Script, type Stage, type Title } from './stage.ts'
import { WEAPONS, type Weapon } from './weapons.ts'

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
/** Where the opponent stands. */
const SPOT = new Vector3(0, 0, -1.62)
const UP = new Vector3(0, 1, 0)
const RIGHT = new Vector3(1, 0, 0)
const KEYS: Record<string, Hand> = { KeyJ: 'L', KeyK: 'R' }
const $ = (id: string) => document.getElementById(id)!

async function start() {
  await Promise.all([
    document.fonts.load(`40px ${FONT}`, '拳馆跌打解压夜场装备库第一二三回合每月日无处可逃黑风高最后余额拍垫'),
    document.fonts.load('40px "Ma Shan Zheng"', '奥义准时下班拳已冠军之夜发薪日财了八方影认输月理发完'),
  ]).catch(() => {})

  const renderer = new WebGLRenderer({ canvas: $('view') as HTMLCanvasElement, powerPreference: 'high-performance' })
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap

  const scene = new Scene()
  const gym = buildGym(scene, renderer)
  /** Everything in the gym except its lights, so scenes can be staged in an empty void. */
  const props = scene.children.filter((o) => !('isLight' in o) && o.type !== 'Object3D')
  const backdrop = new Backdrop()
  scene.add(backdrop.mesh)
  const camera = new PerspectiveCamera(62, 1, 0.05, 60)
  const cameraFill = new PointLight('#ffdcb8', 0.16, 3, 1.6)
  cameraFill.position.set(0, 0.35, 0.1)
  camera.add(cameraFill)
  // Yaw first, so circling the opponent keeps the horizon level.
  camera.rotation.order = 'YXZ'
  scene.add(camera)

  const opponent = new Opponent(SPOT)
  scene.add(opponent.root)
  const boxer = new Boxer()
  const { arms } = boxer
  camera.add(boxer.group)
  const fx = new Fx(scene)
  const ghosts = new Ghosts()
  boxer.group.add(ghosts.mesh)
  opponent.onRopes = () => {
    gym.ropeHit()
    playHit(0, 0.6, 0.6)
  }
  opponent.onLand = () => {
    trauma = Math.max(trauma, 0.45)
    playHit(0, 0.2, 0.5)
  }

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
    // The tall view reaches further down, where the body would show that it has no neck.
    boxer.torso.visible = w > h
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
  let blast = 1
  /** The skill being performed. It owns the player until it ends. */
  let script: Script | null = null
  let blastHeld = false
  /** The current punch belongs to a rapid flurry, so its feedback is toned down. */
  let light = false
  let weapon: Weapon = 'fist'
  const pace = { world: 1, body: 1 }
  const view = plainView()
  let staged = false
  const track = new Spring(90, 17)
  const face = new Vector3()

  function press(hand: Hand) {
    if (script || pressedAt[hand] !== null) return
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
    if (script || boxer.striking || time < nextPunchAt) return
    const next = queue.shift()
    if (!next) return
    strike(next.hand, pick(next.charge > 0.25 ? HEAVY : QUICK), next.charge, { speed: queue.length ? 1.25 : 1 })
  }

  function equip(next: Weapon) {
    weapon = next
    boxer.equip(next)
    ghosts.equip(next)
    hud.arts(next)
  }

  /** Wipes the slate: no rage, no combo, and an opponent who looks as good as new. */
  function reset() {
    if (script) endSkill()
    letGo()
    boxer.rest()
    queue.length = 0
    hitStop = 0
    score.reset()
    opponent.reset()
    hud.rage(0)
    hud.drop()
  }

  /** Works out where a punch lands and from which side it comes. */
  function aimAt(hand: Hand, spot: Spot) {
    const s = hand === 'L' ? -1 : 1
    // Seen from another side, the punch comes from there too. If he lies on his back, it comes from above.
    local[hand].copy(spot.at).setX(spot.at.x * s).applyAxisAngle(UP, view.yaw)
    dirs[hand].copy(spot.dir).setX(spot.dir.x * s).normalize().applyAxisAngle(RIGHT, opponent.root.rotation.x).applyAxisAngle(UP, view.yaw)
  }

  function strike(hand: Hand, spot: Spot, charge: number, options: { speed?: number; light?: boolean } = {}) {
    light = options.light ?? false
    boxer.punch(hand, spot.style, charge, options.speed)
    aimAt(hand, spot)
    playSwing(hand === 'L' ? -0.5 : 0.5, charge)
  }

  const stage: Stage = {
    boxer, opponent, fx, ghosts, pace, view, strike,
    charging: () => blastHeld,
    sound: playCue,
    cinema: (on) => document.body.classList.toggle('cinema', on),
    title: hud.title,
    stamp: hud.stamp,
    spend(skill) {
      // From here on the skill is paid for, so losing focus must not cancel it any more.
      blastHeld = false
      score.spend(SKILLS[skill].cost)
      hud.rage(score.rage)
    },
    callout: (skill) => hud.callout(ARTS[weapon][skill].name, skill === 'ultimate'),
    graze(hand, spot) {
      light = true
      aimAt(hand, spot)
      land(hand)
    },
    smash() {
      zoom.x = -6 * quake(1.6)
      hitStop = 0.1
      fx.blast(opponent.aim(face.set(0, 0, 0), face).setY(0.2), false)
    },
    explode() {
      quake(1.5)
      fx.blast(opponent.aim(face.set(0, -0.1, 0), face), true)
      gym.shatter()
    },
    shatterAll() {
      stage.explode()
      quake(2.2)
      blast = 0
    },
  }

  /** The hardest shake there is, for blows that hit the whole room. */
  function quake(blur: number) {
    const soft = calm.matches ? 0.25 : 1
    trauma = soft
    impact = blur * soft
    ring = 0
    lens.uniforms.uCenter.value.set(0.5, 0.5)
    gym.jolt(1)
    playBoom()
    return soft
  }

  function startSkill(skill: Skill) {
    if (script) return
    if (score.rage < SKILLS[skill].cost) {
      hud.deny(skill)
      return
    }
    HANDS.forEach((h) => release(h, true))
    queue.length = 0
    blastHeld = skill === 'three'
    script = ARTS[weapon][skill].play(stage)
    $('locker').hidePopover()
    hud.busy(true)
  }

  /** Puts everything a skill may have changed back to normal, also when it is cut short. */
  function endSkill() {
    script = null
    blastHeld = false
    pace.world = pace.body = 1
    Object.assign(view, plainView())
    opponent.recover()
    boxer.rest()
    stage.cinema(false)
    for (const t of ['clock', 'slash', 'glyph', 'finish'] as const) hud.title(t, null)
    hud.busy(false)
  }

  function land(hand: Hand) {
    const s = hand === 'L' ? -1 : 1
    const soft = (calm.matches ? 0.2 : 1) * (light ? 0.4 : 1)
    const { charge } = arms[hand]
    const power = score.hit(hand, time, charge, !script)
    const p = opponent.aim(local[hand], world[hand])

    nextPunchAt = time + FEEL.contact
    if (!light) hitStop = Math.max(hitStop, FEEL.hitStop + FEEL.hitStopBonus * power)
    // The strongest recent hit wins. Adding them up would turn a flurry into constant noise.
    trauma = Math.max(trauma, (FEEL.shake + FEEL.shakeBonus * power) * soft)
    kickYaw.v -= s * 0.9 * soft
    kickRoll.v += s * (0.9 + power * 0.6) * soft
    kickPitch.v += (0.4 + dirs[hand].y * 1.6) * soft
    kickZ.v -= (1.0 + power * 0.5) * soft
    zoom.x = -FEEL.zoom * (1 + power * 0.6) * soft
    impact = (0.75 + power * 0.45) * soft
    if (!light) ring = 0

    opponent.hit(hand, local[hand], dirs[hand], power)
    fx.hit(target.copy(p).addScaledVector(dirs[hand], -0.02), dirs[hand], power, light)
    gym.jolt(0.25 + power * 0.35)
    playHit(s * 0.35, light ? 0 : power, light ? 0.55 : 1, weapon)
    if (weapon === 'knuckles') fx.spark(p, light ? 6 : 14 + power * 10)
    if (weapon === 'claws') fx.cut(p, s * (0.4 + Math.random() * 0.7), light ? 0.8 : 1 + power * 0.35)

    screen.copy(p).project(camera)
    lens.uniforms.uCenter.value.set(screen.x * 0.5 + 0.5, screen.y * 0.5 + 0.5)
    hud.hit(score, screen.x, screen.y, s, charge, !light || score.combo % 5 === 0)
    // Skill hits earn no rage, so the streak bonus does not apply.
    if (script) $('combo-bonus').textContent = ''
  }

  function frame(realDt: number) {
    time += realDt
    if (script) {
      // The combo survives a long skill.
      score.sustain(time)
      if (script.next(realDt).done) endSkill()
    }
    // One global time scale for hit-stop and slow motion. Input, camera shake and HUD stay on real time.
    const scaled = () => realDt * (hitStop > 0 ? Math.min(0.03, pace.world) : pace.world)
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
      target.copy(world[hand]).addScaledVector(dirs[hand], -0.035 - arms[hand].bulk).applyMatrix4(toBody)
      targetDir.copy(dirs[hand]).transformDirection(toBody)
    }
    // A punch in flight ignores the hit-stop of the one before it, so fast alternation never clogs.
    // The player also keeps moving while a skill slows or stops the world around them.
    const bodyDt = realDt * (hand || hitStop === 0 ? 1 : 0.03) * pace.body
    if (boxer.update(bodyDt, target, targetDir) && hand) {
      land(hand)
      dt = scaled()
    }

    opponent.update(dt, camera.position)
    fx.update(dt, realDt, camera)
    ghosts.update(realDt)
    gym.update(dt)
    if (view.void || staged) {
      staged = view.void !== null
      for (const o of props) o.visible = !staged
      // Eight drawings a second, like animation shot on threes. Held still for reduced motion.
      backdrop.show(view.void, calm.matches ? 0 : Math.floor(time * 8) % 64, camera.aspect)
    }
    if (score.expire(time)) hud.drop()

    trauma = Math.max(0, trauma - realDt * 2.6)
    impact *= Math.exp(-realDt * 9)
    ring = Math.min(1, ring + realDt / 0.38)
    blast = Math.min(1, blast + realDt / 1.1)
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
    setTension(strain)
    camera.position.set(
      n(61, 1) * shake * 0.02 + Math.sin(time * 1.7) * 0.012 * breathe - twist * 0.035,
      1.6 + view.lift + n(67, 2) * shake * 0.022 + Math.sin(time * 3.4) * 0.007 * breathe - strain * 0.03 * body,
      kickZ.step(realDt) * 0.55 - lunge.step(realDt) * body - view.push,
    )
    camera.rotation.set(
      -LOOK_DOWN + kickPitch.step(realDt) * 0.35 + n(71, 3) * shake * 0.016,
      kickYaw.step(realDt) * 0.4 + twist * 0.04 + n(59, 4) * shake * 0.016,
      kickRoll.step(realDt) * 0.45 + twist * 0.03 + n(53, 5) * shake * 0.03,
    )
    // Follows him up when he is sent flying.
    track.target = Math.min(0.42, Math.max(0, opponent.altitude) * 0.3) * body
    camera.rotation.x += track.step(realDt) + view.look
    camera.position.sub(SPOT).applyAxisAngle(UP, view.yaw).add(SPOT)
    camera.rotation.y += view.yaw + view.turn
    camera.rotation.z += view.roll * body
    camera.fov = baseFov + zoom.step(realDt)
    boxer.group.visible = view.closeup === null
    if (view.closeup !== null) {
      opponent.aim(face.set(0, 0.045, 0.24), face)
      camera.position.set(face.x + 0.1, face.y - 0.03, face.z + 0.72 - view.closeup * 0.12 * body)
      camera.lookAt(face)
      camera.rotateZ(0.12)
      camera.fov = baseFov * 0.4
    }
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()

    const u = lens.uniforms
    u.uImpact.value = impact
    u.uRing.value = calm.matches ? 1 : ring
    u.uRage.value += (score.rage / RAGE_MAX - u.uRage.value) * (1 - Math.exp(-realDt * 6))
    u.uFreeze.value += (view.freeze - u.uFreeze.value) * (1 - Math.exp(-realDt * 16))
    u.uInk.value = view.ink
    u.uSlice.value = view.slice
    u.uBlast.value = blast
    u.uBlastGain.value = calm.matches ? 0.3 : 1
    u.uTime.value = time
    composer.render()
  }

  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const hand = KEYS[e.code]
    const skill = SKILL_KEYS[e.code]
    const action = { KeyE: toggleLocker, KeyR: reset, Escape: () => $('locker').hidePopover() }[e.code]
    if (!hand && !skill && !action) return
    // Space would otherwise scroll the page.
    e.preventDefault()
    if (e.repeat) return
    unlockAudio()
    if (hand) press(hand)
    else if (skill) startSkill(skill)
    else action!()
  })
  addEventListener('keyup', (e) => {
    if (KEYS[e.code]) release(KEYS[e.code])
    if (SKILL_KEYS[e.code] === 'three') blastHeld = false
    // Space would press whichever button was clicked last.
    if (e.code === 'Space') e.preventDefault()
    // macOS swallows the keyup of other keys while Command is held, which would leave an arm stuck charging.
    if (e.key === 'Meta') letGo()
  })
  addEventListener('blur', letGo)

  /** Focus was lost: drop anything that was still being charged, without paying for it. */
  function letGo() {
    HANDS.forEach((h) => release(h, true))
    if (blastHeld) endSkill()
    // A hidden tab stops drawing frames, so the hum has to be silenced here.
    setTension(0)
  }

  // The locker stays open while the player tries things out, so it is not a modal dialog.
  function toggleLocker() {
    if (script) return
    $('locker').togglePopover()
    // Has no effect while the locker is hidden.
    $('locker').querySelector<HTMLInputElement>('input:checked')!.focus()
  }
  $('locker').addEventListener('toggle', (e) => $('open-locker').setAttribute('aria-expanded', String((e as ToggleEvent).newState === 'open')))
  $('open-locker').addEventListener('click', toggleLocker)
  $('reset').addEventListener('click', reset)
  hud.rack((next) => {
    unlockAudio()
    equip(next)
    playReady(next)
  })
  equip(weapon)

  let last = performance.now()
  const loop = (now: number) => {
    frame(Math.min(0.05, Math.max(0.0005, (now - last) / 1000)))
    last = now
    requestAnimationFrame(loop)
  }
  // Draws the skill props once before the first visible frame, so their first use does not stall on shader compilation.
  opponent.gild(true)
  fx.cut(SPOT, 0, 0.01)
  arms.L.aura = arms.R.aura = 1
  view.void = { back: new Color(), line: new Color() }
  frame(0.001)
  endSkill()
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

  // Each skill sits on the tube at the point where the rage reaches its cost.
  const slots = Object.entries(SKILLS).map(([id, { cost, label }]) => {
    const el = document.createElement('li')
    el.style.setProperty('--at', String(cost / RAGE_MAX))
    const text = document.createElement('span')
    const key = document.createElement('kbd')
    key.textContent = label
    el.append(text, key)
    $('skills').append(el)
    return { id: id as Skill, cost, el, text }
  })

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
    rage(amount: number) {
      const value = Math.floor(amount)
      const full = value >= RAGE_MAX
      rage.style.setProperty('--fill', String(amount / RAGE_MAX))
      rage.classList.toggle('full', full)
      $('rage-meter').setAttribute('aria-valuenow', String(value))
      $('rage-value').textContent = full ? '已满' : String(value)
      for (const s of slots) s.el.classList.toggle('ready', amount >= s.cost)
    },
    deny(skill: Skill) {
      replay(slots.find((s) => s.id === skill)!.el, 'deny')
    },
    busy(on: boolean) {
      $('skills').classList.toggle('busy', on)
    },
    title(id: Title | 'finish', text: string | null, side = 0) {
      const el = $(id)
      if (text === null) {
        el.classList.remove('on')
        return
      }
      el.textContent = text
      el.style.setProperty('--side', String(side))
      replay(el, 'on')
    },
    stamp(text: string, note: string) {
      const el = $('finish')
      el.textContent = text
      el.dataset.note = note
      el.style.setProperty('--n', String(text.length))
      replay(el, 'on')
    },
    /** Shows what the skills are called with this weapon. */
    arts(weapon: Weapon) {
      for (const s of slots) s.text.textContent = ARTS[weapon][s.id].name
    },
    /** Fills the locker with one radio button per weapon. */
    rack(onPick: (weapon: Weapon) => void) {
      for (const [id, { name, note }] of Object.entries(WEAPONS)) {
        const item = document.createElement('label')
        const input = document.createElement('input')
        Object.assign(input, { type: 'radio', name: 'weapon', value: id, checked: id === 'fist' })
        input.addEventListener('change', () => onPick(id as Weapon))
        const title = document.createElement('strong')
        title.textContent = name
        const detail = document.createElement('small')
        detail.textContent = note
        item.append(input, title, detail)
        $('rack').append(item)
      }
    },
    callout(name: string, ultimate: boolean) {
      $('cutin-name').textContent = name
      $('cutin').classList.toggle('ultimate', ultimate)
      replay($('cutin'), 'go')
    },
    drop() {
      spell(4)
      info.hidden = true
    },
    hit(score: Score, x: number, y: number, side: number, charge: number, showWord: boolean) {
      $('hint').classList.add('done')
      spell(Math.min(score.combo, 36))
      replay($('last'), 'pop')
      info.hidden = false
      $('combo-count').textContent = `连击 ${score.combo}`
      const bonus = Math.round(Math.min(score.streak / 12, 1) * 100)
      const isHeavy = charge > 0.25
      $('combo-bonus').textContent = isHeavy ? '重拳' : bonus ? `交替加成 +${bonus}%` : ''

      this.rage(score.rage)
      if (!showWord) return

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
