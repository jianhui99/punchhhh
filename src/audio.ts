// Real recordings, see sounds/CREDITS.md. Each hit layers a leather slap over a heavy body thud,
// picked at random and slightly re-pitched so repeated punches never sound identical.

type Kind = 'slap' | 'body' | 'swing'

const bank: Record<Kind, AudioBuffer[]> = { slap: [], body: [], swing: [] }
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

function play(kind: Kind, gain: number, rate: number, pan: number) {
  if (!ctx || !bank[kind].length) return
  const fresh = bank[kind].filter((b) => b !== lastPick[kind])
  const choices = fresh.length ? fresh : bank[kind]
  const source = ctx.createBufferSource()
  source.buffer = lastPick[kind] = choices[Math.floor(Math.random() * choices.length)]
  source.playbackRate.value = rate * (0.95 + Math.random() * 0.1)
  const level = ctx.createGain()
  level.gain.value = gain
  const panner = ctx.createStereoPanner()
  panner.pan.value = pan
  source.connect(level).connect(panner).connect(out)
  source.start()
}

/** `power` runs 0 to 1 for quick punches and up to 2 for a fully charged one. */
export function playHit(pan: number, power: number) {
  const heavy = Math.max(0, power - 1)
  play('slap', 0.85, 1.04 - heavy * 0.14, pan)
  play('body', 0.4 + power * 0.3, 1 - heavy * 0.12, pan * 0.4)
  if (heavy > 0.2) play('body', heavy * 0.9, 0.62, 0)
}

export function playSwing(pan: number, charge = 0) {
  play('swing', 0.2 + charge * 0.35, 1.05 - charge * 0.35, pan)
}
