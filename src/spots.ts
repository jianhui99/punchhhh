import { Vector3 } from 'three'
import type { Style } from './arm.ts'

/** Where a punch lands on the head, written for the right hand. The left hand mirrors x. */
export interface Spot { style: Style; at: Vector3; dir: Vector3 }

export const CHEEK: Spot = { style: 'straight', at: new Vector3(0.125, -0.065, 0.215), dir: new Vector3(-0.42, 0.02, -1) }
export const NOSE: Spot = { style: 'straight', at: new Vector3(0.05, -0.03, 0.27), dir: new Vector3(-0.18, 0.05, -1) }
export const TEMPLE: Spot = { style: 'hook', at: new Vector3(0.17, -0.03, 0.15), dir: new Vector3(-0.85, 0, -1) }
export const JAW: Spot = { style: 'shovel', at: new Vector3(0.13, -0.14, 0.17), dir: new Vector3(-0.7, 0.5, -1) }
export const BROW: Spot = { style: 'overhand', at: new Vector3(0.09, 0.1, 0.21), dir: new Vector3(-0.3, -0.6, -1) }
export const CHIN: Spot = { style: 'uppercut', at: new Vector3(0.06, -0.19, 0.18), dir: new Vector3(-0.15, 0.9, -0.85) }
/** Straight down from above. */
export const CROWN: Spot = { style: 'overhand', at: new Vector3(0.03, 0.15, 0.17), dir: new Vector3(-0.05, -1, -0.6) }

export const QUICK = [CHEEK, NOSE, TEMPLE, JAW, BROW]
export const HEAVY = [CHEEK, TEMPLE, CHIN, BROW]

let last: Spot | undefined

/** Picks a spot other than the last one and shifts it a little, because nobody throws the same punch twice. */
export function pick(list: Spot[]): Spot {
  const fresh = list.filter((s) => s !== last)
  last = fresh[Math.floor(Math.random() * fresh.length)]
  const off = (by: number) => (Math.random() - 0.5) * 2 * by
  return {
    style: last.style,
    at: last.at.clone().add(new Vector3(off(0.035), off(0.03), 0)),
    dir: last.dir.clone().add(new Vector3(off(0.25), off(0.2), 0)),
  }
}
