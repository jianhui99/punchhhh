// All sounds are synthesised. A punch is three layers: sub thump, leather slap, bright crack.

let ctx: AudioContext | undefined
let out: AudioNode
let noise: AudioBuffer

/** Browsers only allow sound after a user gesture, so this runs on the first key press. */
export function unlockAudio() {
  if (!ctx) {
    ctx = new AudioContext({ latencyHint: 'interactive' })
    out = connect(ctx)
  }
  if (ctx.state === 'suspended') void ctx.resume()
}

const saturation = (drive: number, level: number) =>
  Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * drive) * level)

function connect(c: BaseAudioContext) {
  noise = c.createBuffer(1, c.sampleRate, c.sampleRate)
  const d = noise.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  // Soft clipping instead of a compressor: overlapping hits stay bounded without losing their attack.
  const master = c.createGain()
  master.gain.value = 0.25
  const clip = c.createWaveShaper()
  clip.curve = saturation(4, 0.9)
  master.connect(clip).connect(c.destination)
  return master
}

function envelope(c: BaseAudioContext, to: AudioNode, t: number, peak: number, attack: number, decay: number, pan = 0) {
  const g = c.createGain()
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(peak, t + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay)
  const p = c.createStereoPanner()
  p.pan.value = pan
  g.connect(p).connect(to)
  return g
}

function burst(c: BaseAudioContext, to: AudioNode, t: number, type: BiquadFilterType, from: number, end: number, q: number, length: number) {
  const s = c.createBufferSource()
  s.buffer = noise
  const f = c.createBiquadFilter()
  f.type = type
  f.Q.value = q
  f.frequency.setValueAtTime(from, t)
  f.frequency.exponentialRampToValueAtTime(end, t + length)
  s.connect(f).connect(to)
  s.start(t, Math.random() * 0.5)
  s.stop(t + length + 0.05)
}

function impact(c: BaseAudioContext, to: AudioNode, t: number, pan: number, power: number) {
  const pitch = (0.92 + Math.random() * 0.16) * (1 + power * 0.12)
  const sub = c.createOscillator()
  sub.frequency.setValueAtTime(250 * pitch, t)
  sub.frequency.exponentialRampToValueAtTime(52, t + 0.14)
  // Saturation adds harmonics, so the thump survives laptop speakers that cannot play 50Hz.
  const drive = c.createWaveShaper()
  drive.curve = saturation(3, 1)
  sub.connect(drive).connect(envelope(c, to, t, 0.95, 0.001, 0.5 + power * 0.3, pan * 0.3))
  sub.start(t)
  sub.stop(t + 0.9)
  burst(c, envelope(c, to, t, 1.5, 0.001, 0.22, pan), t, 'lowpass', 1800 * pitch, 260, 0.8, 0.2)
  burst(c, envelope(c, to, t, 1.1 + power * 0.5, 0.0008, 0.09, pan), t, 'bandpass', 3400 * pitch, 1700, 1.1, 0.09)
}

export function playHit(pan: number, power: number) {
  if (ctx) impact(ctx, out, ctx.currentTime, pan, power)
}

export function playSwing(pan: number) {
  if (!ctx) return
  const t = ctx.currentTime
  burst(ctx, envelope(ctx, out, t, 0.3, 0.03, 0.16, pan), t, 'bandpass', 500, 1500, 1.4, 0.18)
}
