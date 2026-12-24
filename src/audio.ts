import type { Weapon } from './weapons.ts'

// Real recordings, see sounds/CREDITS.md. Each hit layers the weapon's own sound over a heavy body thud,
// picked at random and slightly re-pitched so repeated punches never sound identical.

const KINDS = [
  'slap', 'body', 'swing', 'charge', 'rumble', 'full', 'drum', 'gong', 'bell', 'tick', 'boom',
  'leather', 'metal', 'anvil', 'snap', 'blade', 'spring', 'coin', 'latch',
] as const
type Kind = (typeof KINDS)[number]
/** One-shot sounds a skill can ask for. `rise` is a thud played backwards: the breath before time stops. */
export type Cue = Exclude<Kind, 'charge' | 'rumble' | 'full' | 'boom'> | 'rise'

/** What each weapon sounds like: layers of a hit as [sound, gain, rate], and the sound of putting it on. */
const VOICES: Record<Weapon, { hit: [Kind, number, number][]; ready: Kind }> = {
  fist: { hit: [['slap', 0.85, 1.04]], ready: 'slap' },
  gloves: { hit: [['leather', 1, 0.95], ['slap', 0.22, 0.7]], ready: 'leather' },
  knuckles: { hit: [['metal', 0.6, 1], ['slap', 0.55, 0.95]], ready: 'metal' },
  mma: { hit: [['snap', 0.8, 1.05], ['slap', 0.35, 1.3]], ready: 'snap' },
  claws: { hit: [['blade', 0.7, 1.05], ['slap', 0.3, 1.15]], ready: 'latch' },
}

const bank = Object.fromEntries(KINDS.map((k) => [k, []])) as unknown as Record<Kind, AudioBuffer[]>
const lastPick: Partial<Record<Kind, AudioBuffer>> = {}
let ctx: AudioContext | undefined
let out: AudioNode

const files = import.meta.glob<string>('./sounds/*.wav', { eager: true, query: '?url', import: 'default' })
// Decoding needs no user gesture, so sounds are ready before the first punch.
const decoder = new OfflineAudioContext(1, 1, 44100)
for (const [path, url] of Object.entries(files)) {
  const kind = path.split('/').pop()!.split('-')[0] as Kind
  fetch(url)
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return r.arrayBuffer()
    })
    .then((data) => decoder.decodeAudioData(data))
    .then((buffer) => bank[kind].push(buffer))
    .catch((e) => console.error(`Sound failed to load: ${path}`, e))
}

/** Browsers only allow sound after a user gesture, so this runs on key press. */
export function unlockAudio() {
  if (!ctx) {
    ctx = new AudioContext({ latencyHint: 'interactive' })
    // Soft clipping instead of a compressor: overlapping hits stay bounded without losing their attack.
    const clip = ctx.createWaveShaper()
    clip.curve = Float32Array.from({ length: 2049 }, (_, i) => Math.tanh((i / 1024 - 1) * 4) * 0.95)
    const master = ctx.createGain()
    master.gain.value = 0.25
    master.connect(clip).connect(ctx.destination)
    out = master
  }
  if (ctx.state === 'suspended') void ctx.resume()
}

function play(kind: Kind, gain: number, rate: number, pan: number, reversed = false) {
  if (!ctx || !bank[kind].length) return
  const fresh = bank[kind].filter((b) => b !== lastPick[kind])
  const choices = fresh.length ? fresh : bank[kind]
  const source = ctx.createBufferSource()
  const buffer = (lastPick[kind] = choices[Math.floor(Math.random() * choices.length)])
  source.buffer = reversed ? reverse(ctx, buffer) : buffer
  source.playbackRate.value = rate * (0.95 + Math.random() * 0.1)
  const level = ctx.createGain()
  level.gain.value = gain
  const panner = ctx.createStereoPanner()
  panner.pan.value = pan
  source.connect(level).connect(panner).connect(out)
  source.start()
}

function reverse(c: AudioContext, b: AudioBuffer) {
  const r = c.createBuffer(1, b.length, b.sampleRate)
  r.copyToChannel(b.getChannelData(0).slice().reverse(), 0)
  return r
}

/** `power` runs 0 to 1 for quick punches and up to 2 for a fully charged one. */
export function playHit(pan: number, power: number, volume = 1, weapon: Weapon = 'fist') {
  const heavy = Math.max(0, power - 1)
  for (const [kind, gain, rate] of VOICES[weapon].hit) play(kind, gain * volume, rate - heavy * 0.14, pan)
  play('body', (0.4 + power * 0.3) * volume, 1 - heavy * 0.12, pan * 0.4)
  if (heavy > 0.2) play('body', heavy * 0.9, 0.62, 0)
}

export function playSwing(pan: number, charge = 0) {
  play('swing', 0.2 + charge * 0.35, 1.05 - charge * 0.35, pan)
}

export const playReady = (weapon: Weapon) => play(VOICES[weapon].ready, 0.7, 1, 0)

export function playCue(cue: Cue, gain = 1, rate = 1) {
  if (cue === 'rise') play('body', gain, rate * 0.42, 0, true)
  else play(cue, gain, rate, 0)
}

export function playBoom() {
  play('boom', 1.8, 1.1, 0)
  play('body', 1.3, 0.55, 0)
  play('slap', 0.9, 0.7, 0)
}

let tension: { gain: GainNode; loops: AudioBufferSourceNode[] } | undefined
let tensionLevel = 0

/** Charging sound: an energy hum over a low rumble that climbs with `level`, 0 to 1, and snaps shut at 0. */
export function setTension(level: number) {
  if (!ctx || level === tensionLevel) return
  if (level >= 1 && tensionLevel < 1) play('full', 0.55, 1, 0)
  tensionLevel = level
  if (!tension) {
    if (!bank.charge.length || !bank.rumble.length) return
    const gain = ctx.createGain()
    gain.gain.value = 0
    gain.connect(out)
    // The loops keep running silently between charges, so the next one starts without a click.
    const loops = [bank.charge[0], bank.rumble[0]].map((buffer) => {
      const source = ctx!.createBufferSource()
      source.buffer = buffer
      source.loop = true
      source.connect(gain)
      source.start()
      return source
    })
    tension = { gain, loops }
  }
  const t = ctx.currentTime
  tension.gain.gain.setTargetAtTime(level ? 0.12 + level * 0.6 : 0, t, level ? 0.04 : 0.025)
  // Pitch only follows while charging. Dropping it on release would sound like a tape stopping.
  if (level) for (const s of tension.loops) s.playbackRate.setTargetAtTime(0.7 + level * 0.9, t, 0.05)
}
