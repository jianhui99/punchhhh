import assert from 'node:assert/strict'
import { test } from 'node:test'
import { COMBO_WINDOW, RAGE_MAX, RAGE_PER_HIT, Score } from './game.ts'

test('a plain hit earns base rage', () => {
  const s = new Score()
  assert.equal(s.hit('L', 0), 0)
  assert.equal(s.rage, RAGE_PER_HIT)
  assert.equal(s.combo, 1)
})

test('alternating hands beats mashing one hand', () => {
  const alt = new Score()
  const mash = new Score()
  for (let i = 0; i < 8; i++) {
    alt.hit(i % 2 ? 'R' : 'L', i * 0.1)
    mash.hit('L', i * 0.1)
  }
  assert.equal(alt.combo, mash.combo)
  assert.equal(mash.streak, 0)
  assert.ok(alt.rage > mash.rage)
})

test('rage never exceeds the cap and power never exceeds 1', () => {
  const s = new Score()
  for (let i = 0; i < 200; i++) assert.ok(s.hit(i % 2 ? 'R' : 'L', i * 0.1) <= 1)
  assert.equal(s.rage, RAGE_MAX)
})

test('combo expires after the window but rage is kept', () => {
  const s = new Score()
  s.hit('L', 0)
  assert.equal(s.expire(COMBO_WINDOW), false)
  assert.equal(s.expire(COMBO_WINDOW + 0.01), true)
  assert.equal(s.expire(COMBO_WINDOW + 0.02), false)
  assert.equal(s.combo, 0)
  assert.equal(s.rage, RAGE_PER_HIT)
  assert.equal(s.hit('R', 10), 0)
  assert.equal(s.combo, 1)
})
