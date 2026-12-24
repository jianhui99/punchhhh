import { Color, Vector3 } from 'three'
import type { Cue } from './audio.ts'
import type { Boxer } from './boxer.ts'
import type { Fx, Ghosts } from './fx.ts'
import type { Hand, Skill } from './game.ts'
import type { Opponent } from './opponent.ts'
import { NOSE, pick, QUICK, type Spot } from './spots.ts'

// Each skill is a generator that runs like a stage script: it yields once per frame and receives
// the real time that passed, so a sequence reads top to bottom instead of as a state machine.
// This file holds the stage and the moves that several skills share. The skills are in skills.ts.

export type Script = Generator<undefined, void, number>

/** Backdrop that replaces the gym: focus lines of `line` over `back`, with a full moon if given. */
export interface Void { back: Color; line: Color; moon?: Color }

// Linear colours. In ink mode the middle grey prints as solid crimson and black stays black.
export const EMBER: Void = { back: new Color(0.05, 0.006, 0.004), line: new Color(0.75, 0.13, 0.02) }
export const PRINT: Void = { back: new Color(0.134, 0.134, 0.134), line: new Color(0, 0, 0) }
export const STORM: Void = { back: new Color(0.42, 0.05, 0.012), line: new Color(0.95, 0.5, 0.1) }
export const DARK: Void = { back: new Color(0, 0, 0), line: new Color(0.045, 0.05, 0.05) }
export const PAPER: Void = { back: new Color(0.95, 0.9, 0.8), line: new Color(0, 0, 0) }
export const NIGHT: Void = { back: new Color(0.006, 0.04, 0.036), line: new Color(0.06, 0.6, 0.4) }
export const GOLD: Void = { back: new Color(0.42, 0.21, 0.02), line: new Color(1, 0.75, 0.2) }
export const MOON: Void = { back: new Color(0.008, 0.014, 0.045), line: new Color(0.04, 0.07, 0.18), moon: new Color(1, 0.9, 0.66) }

/** Everything the camera and lens can be told to do. Angles in radians, distances in metres. */
export interface View {
  /** 0 to 1 while the camera pushes in on the opponent's eyes, null for the normal view. */
  closeup: number | null
  /** Drains the colour, for stopped time. */
  freeze: number
  /** 1 turns the picture into a three-colour ink print. */
  ink: number
  /** 1 cuts the picture in two and slides the halves apart. */
  slice: number
  /** Swings the player around the opponent. */
  yaw: number
  /** Turns only the player's head. */
  turn: number
  roll: number
  /** Tilts the head up. */
  look: number
  /** Raises the player off the floor. */
  lift: number
  /** Moves the player toward the opponent. */
  push: number
  void: Void | null
}

export const plainView = (): View => ({
  closeup: null, freeze: 0, ink: 0, slice: 0, yaw: 0, turn: 0, roll: 0, look: 0, lift: 0, push: 0, void: null,
})

export type Title = 'clock' | 'slash' | 'glyph'

export interface Stage {
  boxer: Boxer
  opponent: Opponent
  fx: Fx
  ghosts: Ghosts
  /** Time scales: `world` for the opponent and gym, `body` for the player. */
  pace: { world: number; body: number }
  view: View
  spend(skill: Skill): void
  callout(skill: Skill): void
  strike(hand: Hand, spot: Spot, charge: number, options?: { speed?: number; light?: boolean }): void
  /** A hit that lands at once, without the player's arm being seen. */
  graze(hand: Hand, spot: Spot): void
  /** The ground impact of something heavy, where his head is. */
  smash(): void
  /** Breaks the room. */
  explode(): void
  /** Breaks the room and fills the screen with fire. For ultimates only. */
  shatterAll(): void
  sound(cue: Cue, gain?: number, rate?: number): void
  /** Letterbox on, HUD off. */
  cinema(on: boolean): void
  /** Shows an on-screen title, or hides it with null. `side` is -1 to 1. */
  title(id: Title, text: string | null, side?: number): void
  /** The rubber stamp that ends an ultimate. */
  stamp(text: string, note: string): void
  /** True while the key of the third skill is held down. */
  charging(): boolean
}

export const smooth = (k: number) => k * k * (3 - 2 * k)
export const easeOut = (k: number) => 1 - (1 - k) ** 3
export const other = (hand: Hand): Hand => (hand === 'L' ? 'R' : 'L')

const point = new Vector3()

/** World position of his face. Valid until the next call. */
export const faceOf = (s: Stage) => s.opponent.aim(point.set(0, -0.05, 0.2), point)

export function* wait(seconds: number, each?: (progress: number) => void): Script {
  for (let t = 0; t < seconds; ) {
    t += yield
    each?.(Math.min(1, t / seconds))
  }
}

type Shot = Partial<Pick<View, 'yaw' | 'turn' | 'roll' | 'look' | 'lift' | 'push'>>

/** Returns a function that blends the camera from where it is now to `to`. */
export function pan(view: View, to: Shot) {
  const from = { ...view }
  return (k: number) => {
    for (const key of Object.keys(to) as (keyof Shot)[]) view[key] = from[key] + (to[key]! - from[key]) * k
  }
}

/** Pays for a skill and announces it. */
export function begin(s: Stage, skill: Skill) {
  s.spend(skill)
  s.callout(skill)
}

/** Strikes and waits for the fist to land. */
export function* land(s: Stage, hand: Hand, spot: Spot, charge: number): Script {
  s.strike(hand, spot, charge)
  while (s.boxer.striking) yield
}

/** Winds up while sparks stream into the fist. Runs at least `seconds`, longer while `more` holds. */
export function* windUp(s: Stage, hands: Hand[], seconds: number, each?: (progress: number, t: number) => void, more = () => false): Script {
  for (const h of hands) s.boxer.arms[h].held = true
  for (let t = 0; t < seconds || more(); ) {
    const dt = yield
    t += dt
    const k = Math.min(1, t / seconds)
    for (const h of hands) {
      s.boxer.arms[h].charge = k
      s.fx.gather(s.boxer.fist(h, point), Math.floor(dt * 130 + Math.random()))
    }
    each?.(k, t)
  }
  for (const h of hands) s.boxer.arms[h].held = false
}

/** Punches as fast as the body can move, wrapped in a storm of after-images. */
export function* barrage(s: Stage, seconds: number, each?: (progress: number) => void): Script {
  let hand: Hand = 'R'
  for (let t = 0; t < seconds; ) {
    if (!s.boxer.striking) {
      hand = other(hand)
      s.strike(hand, pick(QUICK), 0, { speed: 1.7, light: true })
    }
    const dt = yield
    t += dt
    each?.(Math.min(1, t / seconds))
    for (let n = Math.floor(dt * 75 + Math.random()); n > 0; n--) s.ghosts.emit(faceOf(s))
  }
  while (s.boxer.striking) yield
}

export function* airborne(s: Stage): Script {
  while (s.opponent.airborne) yield
}

/** Sends him flying in slow motion, then lets time run again. */
export function* sendOff(s: Stage, height: number, spins: number, slow = 0.45): Script {
  s.opponent.launch({ height, spins, reach: 2.55 })
  s.pace.world = 0.35
  yield* wait(slow)
  s.pace.world = 1
  yield* airborne(s)
}

/** Steps back to look at what is left of him, then he pops up again. */
export function* popUp(s: Stage): Script {
  const { opponent, view } = s
  s.boxer.arms.L.raise = s.boxer.arms.R.raise = 0
  opponent.fear = opponent.lookUp = 0
  const back = pan(view, { lift: 0, push: 0, look: -0.45, yaw: 0, roll: 0 })
  yield* wait(0.4, (k) => back(smooth(k)))
  yield* wait(0.35)
  opponent.release()
  s.sound('spring', 0.9)
  const up = pan(view, { look: 0 })
  yield* wait(0.55, (k) => up(smooth(k)))
}

/** Opens an ultimate: time stops under a title, then his eyes fill the screen. */
export function* opening(s: Stage, title: string, cue: Cue): Script {
  const { opponent, pace, view } = s
  s.spend('ultimate')
  s.cinema(true)
  pace.world = 0
  view.freeze = 1
  s.sound('rise')
  s.sound(cue, 1.6)
  s.title('clock', title)
  yield* wait(0.55)
  opponent.compose()
  opponent.fear = 1
  view.freeze = 0
  view.closeup = 0
  s.title('clock', null)
  s.title('slash', '')
  s.sound('drum', 1.2, 1.5)
  yield* wait(0.85, (k) => { view.closeup = k })
  s.title('slash', null)
  view.closeup = null
}

/** The name of the ultimate over a new backdrop while both fists catch fire. */
export function* ignite(s: Stage, backdrop: Void, each?: (progress: number) => void): Script {
  s.view.void = backdrop
  s.boxer.arms.L.aura = s.boxer.arms.R.aura = 1
  s.callout('ultimate')
  yield* windUp(s, ['L', 'R'], 1.2, each)
}

export interface Beat { glyph: string; hand: Hand; spot: Spot; yaw: number; roll: number }

/** Single blows from changing sides, one character each, printed in ink. */
export function* beats(s: Stage, list: Beat[], each?: (index: number) => void): Script {
  const { view } = s
  view.void = PRINT
  view.ink = 1
  for (const [i, { glyph, hand, spot, yaw, roll }] of list.entries()) {
    view.yaw = yaw
    view.roll = roll
    s.title('glyph', null)
    yield* land(s, hand, spot, 0.7)
    s.title('glyph', glyph, Math.sign(yaw))
    s.sound('drum', 1.8, 1.25)
    each?.(i)
    yield* wait(0.34)
  }
  s.title('glyph', null)
  view.ink = view.yaw = view.roll = 0
}

/** Everything goes dark and quiet before the last blow. */
export function* hush(s: Stage, title: string, seconds: number, each?: (progress: number) => void): Script {
  s.view.void = DARK
  s.pace.world = 0
  s.opponent.fear = 1
  s.title('clock', title)
  s.sound('tick', 1.8)
  yield* windUp(s, ['R'], seconds, each)
}

export interface Ending {
  title: string
  stamp: string
  note: string
  spot?: Spot
  /** Runs on the frame the room goes up. */
  boom?: () => void
}

/** The last blow held as ink on paper, then the room goes up and he goes with it. */
export function* finale(s: Stage, { title, stamp, note, spot = NOSE, boom }: Ending): Script {
  const { boxer, opponent, pace, view } = s
  yield* land(s, 'R', spot, 1)
  view.void = PAPER
  view.ink = 1
  pace.body = 0
  s.title('clock', title)
  s.sound('gong', 1.6)
  yield* wait(0.65)
  s.title('clock', null)
  view.void = null
  view.ink = 0
  const { L, R } = boxer.arms
  L.aura = R.aura = 0
  s.shatterAll()
  boom?.()
  const size = R.size
  pace.body = 0.6
  opponent.launch({ height: 1.7, spins: 2, reach: 2.55 })
  pace.world = 0.35
  yield* wait(0.7, (k) => { R.size = 1 + (size - 1) * (1 - easeOut(k)) })
  pace.world = pace.body = 1
  opponent.fear = 0
  s.stamp(stamp, note)
  s.sound('bell', 1.4)
  yield* airborne(s)
  yield* wait(0.45)
}
