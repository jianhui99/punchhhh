import { SKILLS, type Hand, type Skill } from './game.ts'
import { CHEEK, CHIN, CROWN, JAW, NOSE, pick, QUICK, TEMPLE } from './spots.ts'
import {
  airborne, barrage, beats, begin, DARK, easeOut, EMBER, faceOf, finale, GOLD, hush, ignite, land, MOON, NIGHT, opening, other, pan, PAPER, popUp, sendOff, smooth, STORM, wait, windUp,
  type Script, type Stage,
} from './stage.ts'
import type { Weapon } from './weapons.ts'

export interface Art { name: string; play(s: Stage): Script }

/** Bare fists: brute force, and nobody stays late. */
const fist: Record<Skill, Art> = {
  one: {
    name: '泰山压顶',
    /** Leaps up and pounds him into the canvas from above. */
    *play(s) {
      const { boxer, opponent, pace, view } = s
      begin(s, 'one')
      boxer.arms.R.raise = 1
      pace.world = 0.35
      s.sound('swing', 0.7, 0.5)
      // Dips, leaps and hangs in the air with the fist drawn back.
      yield* windUp(s, ['R'], 0.95, (k) => {
        const up = easeOut(Math.min(1, Math.max(0, (k - 0.2) / 0.5)))
        view.lift = k < 0.2 ? -0.22 * Math.sin((k / 0.2) * Math.PI) : 1.35 * up
        view.push = 0.15 * up
        view.look = -0.55 * up
        opponent.fear = opponent.lookUp = up
      })
      // The punch leaves partway down, so that the body and the fist arrive together.
      pace.world = 1
      const fall = pan(view, { lift: 0.6, push: 0.55, look: -0.65 })
      yield* wait(0.06, (k) => fall((k * 0.4) ** 2))
      s.strike('R', CROWN, 1)
      yield* wait(0.09, (k) => fall((0.4 + k * 0.6) ** 2))
      while (boxer.striking) yield
      // Drives him down with the arm locked.
      pace.body = 0.03
      yield* wait(0.1)
      const drive = pan(view, { lift: -0.7, look: -0.95 })
      yield* wait(0.12, (k) => {
        drive(k * k)
        opponent.press(1.9 - 1.7 * k * k)
      })
      s.smash()
      yield* wait(0.4)
      pace.body = 1
      yield* popUp(s)
    },
  },

  two: {
    name: '百裂拳',
    *play(s) {
      begin(s, 'two')
      yield* barrage(s, 2)
      yield* windUp(s, ['R'], 0.16)
      yield* land(s, 'R', CHEEK, 1)
      s.opponent.launch({ height: 0.15, spins: 0, reach: 0.9 })
      s.pace.world = 0.3
      yield* wait(0.3)
      s.pace.world = 1
      yield* airborne(s)
    },
  },

  three: {
    name: '巨拳',
    /** The longer the key is held, the bigger the fist. */
    *play(s) {
      const { boxer: { arms: { R } }, opponent, pace } = s
      pace.world = 0.6
      yield* windUp(s, ['R'], 0.8, (k, t) => {
        R.size = 1 + 3 * (1 - Math.exp(-2 * t))
        opponent.fear = k
      }, s.charging)
      begin(s, 'three')
      yield* land(s, 'R', NOSE, 1)
      s.explode()
      // Holds the huge fist in his face for a beat before he flies off.
      pace.world = pace.body = 0.04
      yield* wait(0.16)
      pace.body = 1
      const size = R.size
      opponent.launch({ height: 0.45, spins: 0, reach: 2.55 })
      pace.world = 0.35
      yield* wait(0.45, (k) => { R.size = 1 + (size - 1) * (1 - easeOut(k)) })
      pace.world = 1
      opponent.fear = 0
      yield* airborne(s)
    },
  },

  ultimate: {
    name: '准时下班拳',
    /** Three seconds to closing time. */
    *play(s) {
      yield* opening(s, '17:59:57', 'tick')
      yield* ignite(s, EMBER)
      yield* beats(s, [
        { glyph: '准', hand: 'R', spot: CHEEK, yaw: 0.75, roll: 0.12 },
        { glyph: '时', hand: 'L', spot: CHEEK, yaw: -0.75, roll: -0.12 },
        { glyph: '下', hand: 'R', spot: TEMPLE, yaw: 0.35, roll: -0.18 },
        { glyph: '班', hand: 'L', spot: NOSE, yaw: -0.3, roll: 0.16 },
      ])
      // A storm of fists while the player circles him.
      s.view.void = STORM
      s.pace.world = 0.15
      yield* barrage(s, 1.3, (k) => { s.view.yaw = -0.7 + 1.4 * k })
      s.view.yaw = 0
      yield* hush(s, '17:59:59', 0.9)
      yield* finale(s, { title: '18:00:00', stamp: '已下班', note: '18:00 打卡成功' })
    },
  },
}

const COIL = 1.15

/** Shoots a glove out on its spring and reels it back in. */
function* shoot(s: Stage, hand: Hand, charge: number): Script {
  const arm = s.boxer.arms[hand]
  s.sound('spring', 0.7, 1 + Math.random() * 0.3)
  s.strike(hand, pick(QUICK), charge)
  while (s.boxer.striking) arm.coil = Math.min(COIL, arm.coil + (yield) * 16)
  const out = arm.coil
  yield* wait(0.13, (k) => { arm.coil = out * (1 - k) ** 2 })
}

/** Boxing gloves: ring craft and slapstick. */
const gloves: Record<Skill, Art> = {
  one: {
    name: '组合拳',
    *play(s) {
      begin(s, 'one')
      s.pace.world = 0.5
      yield* land(s, 'L', NOSE, 0.15)
      yield* wait(0.08)
      yield* land(s, 'R', CHEEK, 0.35)
      yield* wait(0.1)
      yield* land(s, 'L', TEMPLE, 0.55)
      yield* windUp(s, ['R'], 0.24)
      yield* land(s, 'R', CHIN, 1)
      s.sound('bell')
      yield* sendOff(s, 0.9, 1)
    },
  },

  two: {
    name: '弹簧拳',
    /** Steps out of range and fires both gloves on springs. */
    *play(s) {
      begin(s, 'two')
      const back = pan(s.view, { push: -1 })
      yield* wait(0.3, (k) => back(smooth(k)))
      let hand: Hand = 'L'
      for (let i = 0; i < 6; i++) {
        yield* shoot(s, hand, 0.3)
        hand = other(hand)
      }
      yield* windUp(s, ['R'], 0.3)
      yield* shoot(s, 'R', 1)
      s.opponent.launch({ height: 0.3, spins: 0, reach: 2.55 })
      const home = pan(s.view, { push: 0 })
      yield* wait(0.4, (k) => home(smooth(k)))
      yield* airborne(s)
    },
  },

  three: {
    name: '围绳乒乓',
    /** Every punch throws him into the ropes, and the ropes throw him into the next punch. */
    *play(s) {
      begin(s, 'three')
      yield* windUp(s, ['R'], 0.3)
      let hand: Hand = 'R'
      for (let i = 0; i < 4; i++) {
        yield* land(s, hand, i % 2 ? NOSE : CHEEK, 0.6)
        s.opponent.launch({ height: 0.12, spins: 0, reach: 2.55 })
        s.pace.world = 1.15 + i * 0.3
        hand = other(hand)
        while (s.opponent.incoming < 0.72) yield
      }
      yield* land(s, 'R', CHIN, 1)
      s.explode()
      yield* sendOff(s, 1.3, 1)
    },
  },

  ultimate: {
    name: '冠军之夜',
    /** Three rounds for the belt. */
    *play(s) {
      const { boxer: { arms: { R } }, pace, view } = s
      yield* opening(s, '第一回合', 'bell')
      yield* ignite(s, EMBER)
      view.void = STORM
      pace.world = 0.25
      yield* barrage(s, 1.1)

      view.void = DARK
      pace.world = 0
      s.sound('bell', 1.6)
      s.title('clock', '第二回合')
      yield* wait(0.55)
      s.title('clock', null)
      yield* beats(s, [
        { glyph: '冠', hand: 'L', spot: TEMPLE, yaw: 0.8, roll: 0.14 },
        { glyph: '军', hand: 'R', spot: TEMPLE, yaw: -0.8, roll: -0.14 },
      ])

      s.sound('bell', 1.6)
      yield* hush(s, '第三回合', 1.1, (k) => { R.size = 1 + 1.6 * easeOut(k) })
      yield* finale(s, { title: 'K.O.', stamp: '冠军', note: '金腰带到手', spot: CHIN })
    },
  },
}

/** Knuckle dusters: brass, sparks and money. */
const knuckles: Record<Skill, Art> = {
  one: {
    name: '敲钟拳',
    /** Rings his head like a bell. */
    *play(s) {
      const { boxer: { arms: { R } }, opponent } = s
      begin(s, 'one')
      R.raise = 1
      for (let i = 0; i < 3; i++) {
        yield* windUp(s, ['R'], 0.26)
        yield* land(s, 'R', CROWN, 0.4 + i * 0.3)
        opponent.buzz = 0.6 + i * 0.2
        s.sound('gong', 1.4, 1.15 - i * 0.18)
        yield* wait(0.3)
      }
      R.raise = 0
      yield* wait(0.9)
    },
  },

  two: {
    name: '打铁',
    /** Hammers him flat like a horseshoe, a little further with every blow. */
    *play(s) {
      const { boxer: { arms }, opponent, view } = s
      begin(s, 'two')
      arms.L.raise = arms.R.raise = 1
      let hand: Hand = 'R'
      const heights = [1.65, 1.3, 0.95, 0.6, 0.28]
      for (const [i, height] of heights.entries()) {
        const lean = pan(view, { lift: -0.09 * i, look: -0.13 * i, push: 0.06 * i })
        yield* windUp(s, [hand], 0.17, (k) => lean(smooth(k)))
        yield* land(s, hand, CROWN, 0.55)
        opponent.press(height)
        s.sound('anvil', 0.9, 0.9 + i * 0.08)
        s.fx.spark(faceOf(s), 40)
        hand = other(hand)
        yield* wait(0.12)
      }
      s.smash()
      yield* wait(0.3)
      yield* popUp(s)
    },
  },

  three: {
    name: '点石成金',
    /** One punch turns him to gold, the next one cashes him in. */
    *play(s) {
      const { opponent, pace, view } = s
      yield* windUp(s, ['R'], 0.8, undefined, s.charging)
      begin(s, 'three')
      yield* land(s, 'R', NOSE, 1)
      opponent.gild(true)
      pace.world = 0
      s.sound('anvil', 1.2, 0.8)
      s.sound('coin', 1.2)
      // A walk around the statue.
      const left = pan(view, { yaw: 0.55 })
      yield* wait(0.45, (k) => left(smooth(k)))
      const right = pan(view, { yaw: -0.55 })
      yield* wait(0.75, (k) => right(smooth(k)))
      const front = pan(view, { yaw: 0 })
      yield* windUp(s, ['L'], 0.4, (k) => front(smooth(k)))
      yield* land(s, 'L', CHEEK, 1)
      opponent.gild(false)
      s.fx.coins(faceOf(s), 110)
      s.sound('coin', 1.6, 0.9)
      s.explode()
      yield* sendOff(s, 0.7, 1)
    },
  },

  ultimate: {
    name: '发薪日',
    *play(s) {
      const { fx, opponent } = s
      yield* opening(s, '每月 15 日', 'coin')
      s.pace.world = 0.5
      yield* ignite(s, GOLD, () => { if (Math.random() < 0.6) fx.rain(opponent.root.position, 2) })
      s.pace.world = 0.12
      const sums = ['+1,000', '+10,000', '+100,000']
      yield* beats(s, [
        { glyph: '发', hand: 'R', spot: CHEEK, yaw: 0.7, roll: 0.12 },
        { glyph: '薪', hand: 'L', spot: TEMPLE, yaw: -0.7, roll: -0.12 },
        { glyph: '日', hand: 'R', spot: JAW, yaw: 0.3, roll: -0.16 },
      ], (i) => {
        s.title('clock', sums[i])
        s.sound('coin', 1.4)
        fx.coins(faceOf(s), 20)
      })
      s.view.void = GOLD
      s.pace.world = 0.4
      yield* barrage(s, 1.2, () => { if (Math.random() < 0.5) fx.rain(opponent.root.position, 2) })
      opponent.gild(true)
      s.sound('anvil', 1.2, 0.8)
      yield* hush(s, '余额 0.00', 1)
      yield* finale(s, {
        title: '+999,999', stamp: '发财了', note: '工资已到账',
        boom() {
          opponent.gild(false)
          fx.coins(faceOf(s), 140)
          s.sound('coin', 1.8, 0.8)
        },
      })
    },
  },
}

/** MMA gloves: footwork, ground game and speed. */
const mma: Record<Skill, Art> = {
  one: {
    name: '左右横跳',
    *play(s) {
      begin(s, 'one')
      s.pace.world = 0.5
      let hand: Hand = 'L'
      for (const yaw of [0.85, -0.85, 0.85, -0.85]) {
        const dash = pan(s.view, { yaw, roll: yaw * 0.16 })
        s.sound('swing', 0.7, 1.3)
        yield* wait(0.15, (k) => dash(smooth(k)))
        yield* land(s, hand, TEMPLE, 0.35)
        hand = other(hand)
        yield* wait(0.05)
      }
      const front = pan(s.view, { yaw: 0, roll: 0 })
      yield* windUp(s, ['R'], 0.25, (k) => front(smooth(k)))
      yield* land(s, 'R', NOSE, 1)
      yield* sendOff(s, 0.35, 1, 0.3)
    },
  },

  two: {
    name: '地面砸击',
    /** Takes him down and rains punches from the mount. */
    *play(s) {
      const { boxer: { arms }, opponent, view } = s
      begin(s, 'two')
      yield* land(s, 'R', TEMPLE, 0.7)
      const mount = pan(view, { push: 2.25, lift: -0.62, look: -0.55 })
      let down = false
      yield* wait(0.42, (k) => {
        opponent.lie(Math.min(1, k * 1.5) ** 2)
        mount(smooth(k))
        if (k < 0.67 || down) return
        down = true
        opponent.onLand()
      })
      yield* barrage(s, 1.7)
      arms.R.raise = 1
      yield* windUp(s, ['R'], 0.35)
      yield* land(s, 'R', NOSE, 1)
      s.smash()
      yield* wait(0.5)
      arms.R.raise = 0
      const back = pan(view, { push: 0, lift: 0, look: -0.25 })
      yield* wait(0.5, (k) => back(smooth(k)))
      s.sound('spring', 0.9)
      const up = pan(view, { look: 0 })
      yield* wait(0.35, (k) => {
        opponent.lie(1 - smooth(k))
        up(k)
      })
    },
  },

  three: {
    name: '空中连击',
    /** Knocks him up, follows him into the air and spikes him back down. */
    *play(s) {
      const { boxer: { arms: { R } }, opponent, pace, view } = s
      const height = 1.5
      begin(s, 'three')
      yield* windUp(s, ['R'], 0.22)
      yield* land(s, 'R', CHIN, 0.8)
      const rise = pan(view, { lift: height })
      yield* wait(0.45, (k) => {
        rise(easeOut(k))
        opponent.float(height * easeOut(k))
      })
      pace.world = 0.6
      yield* barrage(s, 1.3, (k) => {
        view.yaw = Math.sin(k * Math.PI * 2) * 0.45
        opponent.float(height + Math.sin(k * Math.PI * 4) * 0.05)
      })
      view.yaw = 0
      R.raise = 1
      opponent.fear = 1
      yield* windUp(s, ['R'], 0.35)
      yield* land(s, 'R', CROWN, 1)
      pace.body = 0.03
      yield* wait(0.1)
      const fall = pan(view, { lift: -0.3, push: 0.2, look: -0.7 })
      yield* wait(0.17, (k) => {
        fall(k * k)
        opponent.float(height * (1 - k * k))
      })
      opponent.press(0.22)
      s.smash()
      yield* wait(0.4)
      pace.body = pace.world = 1
      yield* popUp(s)
    },
  },

  ultimate: {
    name: '八方影拳',
    /** Strikes from all eight sides at once. */
    *play(s) {
      const { pace, view } = s
      yield* opening(s, '无处可逃', 'drum')
      yield* ignite(s, NIGHT)
      let hand: Hand = 'R'
      for (let i = 0; i < 8; i++) {
        view.yaw = (i * Math.PI) / 4
        view.roll = i % 2 ? -0.12 : 0.12
        yield* land(s, hand, i % 2 ? TEMPLE : CHEEK, 0.5)
        s.sound('drum', 1.1, 1.2 + i * 0.08)
        hand = other(hand)
        yield* wait(0.12)
      }
      view.roll = 0
      pace.world = 0.12
      yield* barrage(s, 1.5, (k) => { view.yaw = smooth(k) * Math.PI * 2 })
      view.yaw = 0
      yield* hush(s, '最后一拳', 0.9)
      yield* finale(s, { title: '拍垫！', stamp: '认输', note: '拍垫三下，裁判叫停' })
    },
  },
}

/** Spins him like a top and leaves him dizzy. */
function* spin(s: Stage, turns: number, seconds: number): Script {
  yield* wait(seconds, (k) => { s.opponent.root.rotation.y = turns * Math.PI * 2 * easeOut(k) })
  s.opponent.root.rotation.y = 0
  s.opponent.buzz = 0.25
}

/** Claws: cat reflexes and a barber's precision. */
const claws: Record<Skill, Art> = {
  one: {
    name: '三连爪',
    *play(s) {
      const { boxer: { arms }, fx, pace } = s
      begin(s, 'one')
      pace.world = 0.35
      for (const [hand, spot, angle] of [['R', CROWN, -2.2], ['L', TEMPLE, 0.3], ['R', JAW, 2.3]] as const) {
        arms[hand].raise = spot === CROWN ? 1 : 0
        yield* windUp(s, [hand], 0.16)
        yield* land(s, hand, spot, 0.7)
        fx.cut(faceOf(s), angle, 2.4)
        yield* wait(0.16)
      }
      arms.R.raise = 0
      pace.world = 1
      yield* spin(s, 3, 1)
      yield* wait(0.3)
    },
  },

  two: {
    name: '猫抓板',
    *play(s) {
      begin(s, 'two')
      yield* barrage(s, 2)
      yield* windUp(s, ['L', 'R'], 0.2)
      yield* land(s, 'L', TEMPLE, 0.8)
      yield* land(s, 'R', TEMPLE, 1)
      s.fx.cut(faceOf(s), 0.8, 2.6)
      s.fx.cut(faceOf(s), 2.35, 2.6)
      yield* sendOff(s, 0.25, 0, 0.3)
    },
  },

  three: {
    name: '一闪',
    /** Dashes past him. Nothing happens until the blades click shut. */
    *play(s) {
      const { fx, opponent, pace, view } = s
      view.void = DARK
      pace.world = 0
      yield* windUp(s, ['L', 'R'], 0.8, undefined, s.charging)
      begin(s, 'three')
      s.sound('blade', 1.2, 0.8)
      fx.cut(faceOf(s), 0.15, 3.4)
      const dash = pan(view, { push: 0.8 })
      yield* wait(0.12, (k) => dash(k * k))
      // Now standing behind him, looking away.
      view.push = 0
      view.yaw = view.turn = Math.PI
      yield* wait(0.65)
      s.sound('latch', 1.6)
      yield* wait(0.3)
      view.yaw = view.turn = 0
      opponent.fear = 1
      for (let i = 0; i < 9; i++) {
        s.graze(i % 2 ? 'L' : 'R', pick(QUICK))
        fx.cut(faceOf(s), Math.random() * Math.PI, 1.6 + Math.random())
        yield* wait(0.065)
      }
      view.void = null
      opponent.fear = 0
      s.explode()
      yield* sendOff(s, 0.8, 1)
    },
  },

  ultimate: {
    name: '月下理发',
    /** The deadliest haircut in the world. */
    *play(s) {
      const { boxer: { arms }, fx, opponent, pace, view } = s
      yield* opening(s, '月黑风高', 'latch')
      const leap = pan(view, { lift: 0.9, look: -0.3 })
      yield* ignite(s, MOON, (k) => leap(easeOut(k)))
      const drop = pan(view, { lift: 0, look: 0 })
      arms.R.raise = 1
      yield* wait(0.1, (k) => drop(k * k))
      yield* land(s, 'R', CROWN, 0.8)
      arms.R.raise = 0
      yield* beats(s, [
        { glyph: '月', hand: 'L', spot: TEMPLE, yaw: 0.7, roll: 0.14 },
        { glyph: '下', hand: 'R', spot: TEMPLE, yaw: -0.7, roll: -0.14 },
      ], (i) => fx.cut(faceOf(s), i ? 2.35 : 0.8, 2.8))
      view.void = MOON
      pace.world = 0.12
      yield* barrage(s, 1.4, (k) => { view.yaw = Math.sin(k * Math.PI * 2) * 0.6 })

      // Turns away, and only then the last cut goes through him, the moon and the picture.
      pace.world = 0
      view.yaw = view.turn = Math.PI
      yield* wait(0.75)
      s.sound('latch', 1.6)
      yield* wait(0.35)
      view.yaw = view.turn = 0
      view.void = PAPER
      view.ink = 1
      s.graze('R', TEMPLE)
      s.sound('blade', 1.6, 0.7)
      s.sound('gong', 1.4)
      yield* wait(0.75, (k) => { view.slice = easeOut(Math.min(1, k * 5)) })
      view.slice = view.ink = 0
      view.void = null
      arms.L.aura = arms.R.aura = 0
      s.shatterAll()

      // The smoke clears. He looks fine, until the hair slides off.
      pace.world = 1
      opponent.fear = 1
      const near = pan(view, { push: 0.3 })
      yield* wait(0.8, (k) => near(smooth(k)))
      opponent.shave()
      s.sound('spring', 0.6, 1.4)
      yield* wait(0.75)
      s.stamp('理完了', '下一位')
      s.sound('bell', 1.4)
      const home = pan(view, { push: 0 })
      yield* wait(1.1, (k) => home(smooth(k)))
    },
  },
}

export const ARTS: Record<Weapon, Record<Skill, Art>> = { fist, gloves, knuckles, mma, claws }

export const SKILL_KEYS: Record<string, Skill> = Object.fromEntries(
  Object.entries(SKILLS).flatMap(([id, { codes }]) => codes.map((code) => [code, id as Skill])),
)
