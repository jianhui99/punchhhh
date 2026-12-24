export type Hand = 'L' | 'R'

export const RAGE_MAX = 100
export const RAGE_PER_HIT = 5
export const COMBO_WINDOW = 1.4

/** Rage and combo rules. Pure logic: no rendering, time is passed in as seconds. */
export class Score {
  rage = 0
  combo = 0
  /** Consecutive left-right alternations. Mashing one hand keeps the combo but earns no bonus. */
  streak = 0
  private lastHand: Hand | null = null
  private lastTime = -Infinity

  /** Registers a landed punch and returns its power, from 0 (plain) to 1 (full streak). */
  hit(hand: Hand, now: number): number {
    this.expire(now)
    this.combo++
    this.streak = this.lastHand && this.lastHand !== hand ? this.streak + 1 : 0
    this.lastHand = hand
    this.lastTime = now
    const power = Math.min(this.streak / 12, 1)
    this.rage = Math.min(RAGE_MAX, this.rage + RAGE_PER_HIT * (1 + power))
    return power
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
