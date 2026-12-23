import { cityFile } from '../../dhaka/load.js'

type Bank = { sound: AudioBuffer; map: Record<string, [number, number]> }
let bank_: Promise<Bank> | null = null

export function loadCitySound(): Promise<Bank> {
  const get = async (n: string) => {
    const r = await fetch(cityFile(n))
    if (!r.ok) throw new Error(`${n} ${r.status}`)
    return r
  }
  return (bank_ ??= Promise.all([get('sfx.mp3').then((r) => r.arrayBuffer()), get('sfx.json').then((r) => r.json())])
    .then(async ([bytes, map]) => ({ sound: await new OfflineAudioContext(1, 1, 44100).decodeAudioData(bytes), map }))
    .catch((e) => {
      bank_ = null
      throw e
    }))
}

/** A few seconds of the Dhaka street (our own synthesised sounds): traffic, bells, horns, a bus going past. */
export async function citySound({ sound: bank, map }: Bank, seconds: number, rain: number): Promise<AudioBuffer> {
  const c = new OfflineAudioContext(2, Math.ceil(seconds * 48000), 48000)
  const out = c.createGain()
  const level = c.createDynamicsCompressor()
  level.threshold.value = -20
  level.ratio.value = 5
  out.connect(level).connect(c.destination)
  out.gain.setValueAtTime(0, 0)
  out.gain.linearRampToValueAtTime(1.5, 0.5)
  out.gain.setValueAtTime(1.5, Math.max(0.5, seconds - 1.2))
  out.gain.linearRampToValueAtTime(0, seconds)
  const play = (k: string, at: number, gain: number, from = 0, to = from, long = 0, rate = 1) => {
    if (at >= seconds) return
    const s = c.createBufferSource()
    const g = c.createGain()
    const p = c.createStereoPanner()
    const [o, d] = map[k]
    s.buffer = bank
    s.playbackRate.value = rate
    const len = long || d / rate
    p.pan.setValueAtTime(from, at)
    p.pan.linearRampToValueAtTime(to, at + len)
    if (long) {
      s.loop = true
      s.loopStart = o
      s.loopEnd = o + d
      // swells and fades like something driving past
      g.gain.setValueAtTime(0, at)
      g.gain.linearRampToValueAtTime(gain, at + long / 2)
      g.gain.linearRampToValueAtTime(0, at + long)
    } else g.gain.value = gain
    s.connect(g).connect(p).connect(out)
    if (long) {
      s.start(at, o)
      s.stop(at + long)
    } else s.start(at, o, d)
  }
  const bed = (k: string, gain: number) => {
    const s = c.createBufferSource()
    const g = c.createGain()
    s.buffer = bank
    s.loop = true
    s.loopStart = map[k][0]
    s.loopEnd = map[k][0] + map[k][1]
    g.gain.value = gain
    s.connect(g).connect(out)
    s.start(0, map[k][0])
  }
  bed('L_city', 0.5)
  bed('L_crowd', 0.12)
  if (rain > 0.02) bed('L_rain', 0.12 + rain * 0.3)
  play('B_1', 0.4, 0.5, -0.4, 0.1)
  const horns = ['H_cng1', 'B_2', 'H_car2', 'H_bike1', 'B_3', 'H_bus2', 'H_cng2', 'B_1']
  for (let t = 2.4, i = 0; t < seconds - 1; t += 2.1 + ((i * 7) % 5) * 0.35, i++) {
    const k = horns[i % horns.length]
    const side = i % 2 ? 0.6 : -0.6
    play(k, t, k[0] === 'B' ? 0.4 : 0.17, side, side * 0.3)
  }
  for (let t = 0.8, i = 0; t < seconds; t += 5.5, i++) play(['L_bus', 'L_cng', 'L_bike'][i % 3], t, 0.32, i % 2 ? 0.9 : -0.9, i % 2 ? -0.9 : 0.9, 4.6)
  return c.startRendering()
}
