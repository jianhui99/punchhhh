export type Hand = 'L' | 'R'

export const RAGE_MAX = 100
export const RAGE_PER_HIT = 5
export const COMBO_WINDOW = 1.4
/** A press shorter than TAP_TIME is a quick punch. Past it, charge fills over CHARGE_TIME. */
const TAP_TIME = 0.2
const CHARGE_TIME = 0.8

/** Skill slots. What each one does depends on the weapon, see skills.ts. */
export type Skill = 'one' | 'two' | 'three' | 'ultimate'

export const SKILLS: Record<Skill, { cost: number; label: string; codes: string[] }> = {
  one: { cost: 25, label: '1', codes: ['Digit1', 'Numpad1'] },
  two: { cost: 40, label: '2', codes: ['Digit2', 'Numpad2'] },
  three: { cost: 60, label: '3', codes: ['Digit3', 'Numpad3'] },
  ultimate: { cost: 100, label: '空格', codes: ['Space'] },
}

/** Charge from 0 to 1 for a key held for `held` seconds. */
export const chargeOf = (held: number) => Math.min(1, Math.max(0, (held - TAP_TIME) / CHARGE_TIME))

/** Rage and combo rules. Pure logic: no rendering, time is passed in as seconds. */
export class Score {
  rage = 0
  combo = 0
  /** Consecutive left-right alternations. Mashing one hand keeps the combo but earns no bonus. */
  streak = 0
  private lastHand: Hand | null = null
  private lastTime = -Infinity

  /** Registers a landed punch and returns its power: 0 to 1 from the streak, rising to 2 with full charge. */
  hit(hand: Hand, now: number, charge = 0, earnsRage = true): number {
    this.expire(now)
    this.combo++
    this.streak = this.lastHand && this.lastHand !== hand ? this.streak + 1 : 0
    this.lastHand = hand
    this.lastTime = now
    const bonus = Math.min(this.streak / 12, 1)
    const power = bonus + (2 - bonus) * charge
    // Skill hits earn nothing, otherwise a flurry would pay for itself.
    if (earnsRage) this.rage = Math.min(RAGE_MAX, this.rage + RAGE_PER_HIT * (1 + power))
    return power
  }

  reset() {
    this.rage = this.combo = this.streak = 0
    this.lastHand = null
  }

  /** Pays for a skill. Returns false and takes nothing if there is not enough rage. */
  spend(cost: number): boolean {
    if (this.rage < cost) return false
    this.rage -= cost
    return true
  }

  /** Keeps the combo alive while a punch is being charged or a skill plays out. */
  sustain(now: number) {
    if (this.combo) this.lastTime = now
  }

  /** Drops the combo once the window has passed. Returns true on the call that drops it. */
  expire(now: number): boolean {
    if (this.combo === 0 || now - this.lastTime <= COMBO_WINDOW) return false
    this.combo = 0
    this.streak = 0
    this.lastHand = null
    return true
  }
}
