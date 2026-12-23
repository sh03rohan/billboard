import { cityFile } from './load.js'
// Street sound: every engine, horn, bell, footstep and voice is placed where its source is on screen.
export function createSound(hi) {
  let ctx, buf, map, master, raw, tag, want = false, on = false, pool = [], beds = {}, last = 0
  const N = hi ? 14 : 9, LOOP = { bus: 'bus', dd: 'bus', truck: 'bus', leguna: 'bus', sedan: 'car', suv: 'car', micro: 'car', cng: 'cng', bike: 'bike', easy: 'motor', rick: 'chain' }
  const GAIN = { bus: 1.0, dd: 1.0, truck: 1.1, leguna: 0.75, sedan: 0.4, suv: 0.45, micro: 0.5, cng: 0.75, bike: 0.7, easy: 0.35, rick: 0.4 }
  const HORN = { bus: ['H_bus1', 'H_bus2', 'H_bus3'], dd: ['H_bus1', 'H_bus2'], truck: ['H_truck1', 'H_truck2'], leguna: ['H_car3', 'H_car2'], sedan: ['H_car1', 'H_car2'], suv: ['H_car3', 'H_car1'], micro: ['H_car1', 'H_car3'], cng: ['H_cng1', 'H_cng2'], bike: ['H_bike1', 'H_bike2'], easy: ['H_easy'], rick: ['B_1', 'B_2', 'B_3'] }
  const pick = (a) => a[Math.floor(Math.random() * a.length)]
  const panner = (x, y, z, ref = 7, roll = 1.15) => { const p = ctx.createPanner(); p.panningModel = hi ? 'HRTF' : 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = ref; p.rolloffFactor = roll; put(p, x, y, z); return p }
  const put = (p, x, y, z) => { if (p.positionX) { const t = ctx.currentTime; if (!p._set) { p._set = 1; p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z } else { p.positionX.setTargetAtTime(x, t, 0.03); p.positionY.setTargetAtTime(y, t, 0.03); p.positionZ.setTargetAtTime(z, t, 0.03) } } else p.setPosition(x, y, z) }
  const loop = (k, dest, rate = 1) => { const [o, d] = map[k], s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.loopStart = o; s.loopEnd = o + d; s.playbackRate.value = rate; s.connect(dest); s.start(0, o + Math.random() * d); return s }
  const S = {
    hush: false, // while a share video is being made
    log: [], spectrum() { const f = new Float32Array(1024); S.an.getFloatFrequencyData(f); let lo = 0, hi_ = 0; f.forEach((d, i) => { const p = 10 ** (d / 10), q = (i * ctx.sampleRate) / 2048; if (q < 300) lo += p; else if (q < 8000) hi_ += p }); return +(hi_ / (lo + hi_)).toFixed(2) }, level() { const a = new Float32Array(2048); S.an.getFloatTimeDomainData(a); let m = 0, q = 0; for (const v of a) { m = Math.max(m, Math.abs(v)); q += v * v } return [+Math.sqrt(q / 2048).toFixed(3), +m.toFixed(3), ctx.state] }, get on() { return on }, get active() { return pool.length },
    // fetched and decoded ahead of time, so the tap itself can start the sound at once
    preload() { return (raw ??= (async () => { const [a, m] = await Promise.all([fetch(cityFile('sfx.mp3')).then((r) => { if (!r.ok) throw new Error('sfx ' + r.status); return r.arrayBuffer() }), fetch(cityFile('sfx.json')).then((r) => r.json())]); map = m; buf = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(a) })().catch((e) => { raw = null; throw e })) },
    // must run inside the tap: phones only unlock audio during the gesture
    unlock() {
      if (!ctx) {
        try { if (navigator.audioSession) navigator.audioSession.type = 'playback' } catch { /* older browsers */ }
        ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }); master = ctx.createGain(); master.gain.value = 0
        // small speakers cannot play deep engine notes: add harmonics, lift the mids, then level it
        const sh = ctx.createWaveShaper(), n = 1024, cv = new Float32Array(n); for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; cv[i] = Math.tanh(2.2 * x + 0.35 * x * x) / Math.tanh(2.55) } sh.curve = cv; const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 45; const md = ctx.createBiquadFilter(); md.type = 'peaking'; md.frequency.value = 900; md.Q.value = 0.5; md.gain.value = 6
        const c = ctx.createDynamicsCompressor(); c.threshold.value = -22; c.ratio.value = 6; c.attack.value = 0.004; c.release.value = 0.2; const out = ctx.createGain(); out.gain.value = 0.62; const lim = ctx.createDynamicsCompressor(); lim.threshold.value = -3; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.08
        master.connect(sh); sh.connect(hp); hp.connect(md); md.connect(c); c.connect(out); out.connect(lim); const cl = ctx.createWaveShaper(), cc = new Float32Array(2049); for (let i = 0; i < 2049; i++) cc[i] = Math.tanh(((i / 1024) - 1) * 1.15) * 0.98; cl.curve = cc; lim.connect(cl); cl.connect(ctx.destination); S.an = ctx.createAnalyser(); S.an.fftSize = 2048; cl.connect(S.an)
        // a silent media element keeps sound on when an iPhone's ring switch is off
        const w = new DataView(new ArrayBuffer(44 + 8000)); 'RIFF'.split('').forEach((q, i) => w.setUint8(i, q.charCodeAt(0))); w.setUint32(4, 8036, true); 'WAVEfmt '.split('').forEach((q, i) => w.setUint8(8 + i, q.charCodeAt(0))); w.setUint32(16, 16, true); w.setUint16(20, 1, true); w.setUint16(22, 1, true); w.setUint32(24, 8000, true); w.setUint32(28, 8000, true); w.setUint16(32, 1, true); w.setUint16(34, 8, true); 'data'.split('').forEach((q, i) => w.setUint8(36 + i, q.charCodeAt(0))); w.setUint32(40, 8000, true); for (let i = 0; i < 8000; i++) w.setUint8(44 + i, 128)
        tag = new Audio(URL.createObjectURL(new Blob([w.buffer], { type: 'audio/wav' }))); tag.loop = true; tag.setAttribute('playsinline', '')
      }
      const b = ctx.createBufferSource(); b.buffer = ctx.createBuffer(1, 1, 22050); b.connect(ctx.destination); b.start(0); tag.play().catch(() => {}); return ctx.resume().catch(() => {})
    },
    poke() { if (want && ctx && ctx.state !== 'running') S.unlock() },
    async start() {
      want = true; const u = S.unlock(); await S.preload(); await Promise.race([u, new Promise((r) => setTimeout(r, 1500))]); if (!want) return
      if (!beds.L_city) for (const [k, g] of [['L_city', 0.30], ['L_crowd', 0.0], ['L_rain', 0.0]]) { const n = ctx.createGain(); n.gain.value = g; n.connect(master); loop(k, n); beds[k] = n }
      on = true; const t = ctx.currentTime; master.gain.cancelScheduledValues(t); master.gain.setValueAtTime(0.0001, t); master.gain.linearRampToValueAtTime(1, t + 0.4)
      // an immediate rickshaw bell and horn at your ear confirm that sound is on
      for (const [k, d, g] of [['B_1', 0.1, 0.4]]) { const s = ctx.createBufferSource(), q = ctx.createGain(); s.buffer = buf; q.gain.value = g; s.connect(q); q.connect(master); s.start(t + d, map[k][0], map[k][1]) }
    },
    stop() { want = false; on = false; if (!ctx) return; const t = ctx.currentTime; master.gain.cancelScheduledValues(t); master.gain.setValueAtTime(master.gain.value, t); master.gain.linearRampToValueAtTime(0, t + 0.2); tag.pause(); setTimeout(() => !on && ctx.suspend(), 400) },
    hidden(h) { if (ctx && on) h ? (ctx.suspend(), tag.pause()) : S.unlock() },
    // one-shot at a place; `follow` keeps it attached to a moving source
    play(k, x, y, z, gain = 1, rate = 1, follow = null, ref = 7) {
      if (!on || S.hush || !beds.L_rain) return; const [o, d] = map[k], s = ctx.createBufferSource(), g = ctx.createGain(), p = panner(x, y, z, ref); s.buffer = buf; s.playbackRate.value = rate; g.gain.value = gain; s.connect(g); g.connect(p); p.connect(master); s.start(0, o, d)
      S.log.push([k, +ctx.currentTime.toFixed(2)]); if (S.log.length > 400) S.log.shift(); if (follow) { const id = setInterval(() => put(p, follow.x, 1.2, follow.z), 60); s.onended = () => { clearInterval(id); p.disconnect() } } else s.onended = () => p.disconnect()
    },
    horn(v) { const k = pick(HORN[v.kind]), bell = v.kind === 'rick'; S.play(k, v.x, bell ? 1 : 1.2, v.z, bell ? 0.8 : v.kind === 'bus' || v.kind === 'dd' || v.kind === 'truck' ? 0.62 : 0.5, v.pitch, v, bell ? 6 : 8) },
    frame(cam, dir, vehicles, dt, rain, crowd) {
      if (!on || !ctx) return; const L = ctx.listener, t = ctx.currentTime
      if (L.positionX) { for (const [a, v] of [[L.positionX, cam.x], [L.positionY, cam.y], [L.positionZ, cam.z], [L.forwardX, dir.x], [L.forwardY, dir.y], [L.forwardZ, dir.z]]) { if (Number.isFinite(v)) a.setTargetAtTime(v, t, 0.03) } } else { L.setPosition(cam.x, cam.y, cam.z); L.setOrientation(dir.x, dir.y, dir.z, 0, 1, 0) }
      last += dt; beds.L_rain.gain.setTargetAtTime(rain > 0.01 ? 0.12 + rain * 0.4 : 0, ctx.currentTime, 0.6); beds.L_crowd.gain.setTargetAtTime(crowd, ctx.currentTime, 0.4)
      if (last > 0.3) { // the nearest vehicles own an engine voice
        last = 0; const near = vehicles.map((v) => [v, (v.x - cam.x) ** 2 + (v.z - cam.z) ** 2 + cam.y ** 2 * 0.5]).sort((a, b) => a[1] - b[1]).slice(0, N).map((e) => e[0])
        pool = pool.filter((e) => { if (near.includes(e.v)) return true; e.g.gain.setTargetAtTime(0, ctx.currentTime, 0.12); setTimeout(() => { e.s.stop(); e.r?.stop(); e.p.disconnect() }, 700); return false })
        for (const v of near) if (!pool.some((e) => e.v === v)) { const g = ctx.createGain(), p = panner(v.x, 0.8, v.z, 6, 1.25); g.gain.value = 0; g.connect(p); p.connect(master); const e = { v, g, p, s: loop('L_' + LOOP[v.kind], g, v.pitch) }; if (v.kind !== 'rick') { e.rg = ctx.createGain(); e.rg.gain.value = 0; e.rg.connect(p); e.r = loop('L_tyre', e.rg) } pool.push(e) }
      }
      for (const e of pool) { const v = e.v, r = v.s / v.vmax; put(e.p, v.x, 0.8, v.z); const load = Math.max(0, v.a) * 0.22; let rate, vol
        if (v.kind === 'rick') { rate = 0.55 + r * 0.75; vol = Math.min(1, r * 1.6) } else if (v.kind === 'easy') { rate = 0.35 + r * 1.05; vol = Math.min(1, 0.05 + r * 1.3 + load) } else { rate = 0.82 + r * 0.95 + load * 0.5; vol = 0.42 + r * 0.38 + load }
        e.s.playbackRate.setTargetAtTime(rate * v.pitch, ctx.currentTime, 0.14); e.g.gain.setTargetAtTime(vol * GAIN[v.kind] * 0.85, ctx.currentTime, 0.12); e.rg?.gain.setTargetAtTime(r * r * 0.35, ctx.currentTime, 0.15) }
    },
  }
  return S
}
