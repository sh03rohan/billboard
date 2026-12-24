// Phones write where and when a picture or video was taken (GPS), and with what
// device, into the file. The billboard is public, so that is removed from the
// public copy. The picture itself is not touched or compressed again.
import { sniffType } from './mediaInspect.ts'

const text = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n))
const join = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

/** Which way up the photo is (1 = as stored): the only EXIF value worth keeping. */
function orientation(tiff: Uint8Array): number {
  const v = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength)
  try {
    const le = v.getUint16(0) === 0x4949
    const dir = v.getUint32(4, le)
    for (let i = 0; i < v.getUint16(dir, le); i++) {
      const at = dir + 2 + i * 12
      if (v.getUint16(at, le) === 0x0112) return v.getUint16(at + 8, le)
    }
  } catch {
    /* damaged EXIF */
  }
  return 1
}

function jpeg(b: Uint8Array): Uint8Array {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const parts: Uint8Array[] = []
  let turn = 1
  let at = 2
  while (at < b.length) {
    if (b[at] !== 0xff) throw new Error('bad JPEG')
    const m = b[at + 1]
    if (m === 0xff) {
      at++ // padding
      continue
    }
    // the end: phones may append a second picture or a clip (with its own GPS) after it
    if (m === 0xd9) {
      parts.push(b.subarray(at, at + 2))
      const exif = new Uint8Array([
        0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, turn, 0, 0, 0, 0, 0, 0,
      ])
      return join([b.subarray(0, 2), ...(turn > 1 && turn < 9 ? [exif] : []), ...parts])
    }
    let end = at + 2 + v.getUint16(at + 2)
    if (m === 0xe1 && text(b, at + 4, 4) === 'Exif') turn = orientation(b.subarray(at + 10, end))
    const drop = m === 0xfe || m === 0xe1 || (m > 0xe2 && m < 0xee) || m === 0xef || (m === 0xe2 && text(b, at + 4, 11) !== 'ICC_PROFILE')
    if (m === 0xda) while (end < b.length && !(b[end] === 0xff && b[end + 1] !== 0 && !(b[end + 1] >= 0xd0 && b[end + 1] <= 0xd7))) end++
    if (!drop) parts.push(b.subarray(at, end))
    at = end
  }
  throw new Error('unfinished JPEG')
}

function png(b: Uint8Array): Uint8Array {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const parts = [b.subarray(0, 8)]
  for (let at = 8; at + 12 <= b.length; ) {
    const type = text(b, at + 4, 4)
    const end = at + 12 + v.getUint32(at)
    if (!['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME'].includes(type)) parts.push(b.subarray(at, end))
    if (type === 'IEND') return join(parts)
    at = end
  }
  throw new Error('unfinished PNG')
}

function webp(b: Uint8Array): Uint8Array {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const parts = [b.slice(0, 12)]
  const total = Math.min(b.length, 8 + v.getUint32(4, true))
  for (let at = 12; at + 8 <= total; ) {
    const type = text(b, at, 4)
    const size = v.getUint32(at + 4, true)
    const chunk = b.slice(at, at + 8 + size + (size & 1))
    if (type === 'VP8X') chunk[8] &= ~0x0c // no longer has EXIF or XMP
    if (type !== 'EXIF' && type !== 'XMP ') parts.push(chunk)
    at += 8 + size + (size & 1)
  }
  const out = join(parts)
  new DataView(out.buffer).setUint32(4, out.length - 8, true)
  return out
}

/** Blanks the boxes in place, so everything else stays where the index says it is. */
function mp4(b: Uint8Array): Uint8Array {
  const out = b.slice()
  const v = new DataView(out.buffer)
  const walk = (from: number, to: number) => {
    for (let at = from; at + 8 <= to; ) {
      const type = text(out, at + 4, 4)
      let size = v.getUint32(at)
      const head = size === 1 ? 16 : 8
      if (size === 1) size = Number(v.getBigUint64(at + 8))
      if (size === 0) size = to - at
      if (size < head || at + size > to) throw new Error('bad MP4')
      if (type === 'udta' || type === 'meta' || type === 'uuid') {
        out.set([0x66, 0x72, 0x65, 0x65], at + 4) // "free"
        out.fill(0, at + head, at + size)
      } else if (type === 'moov' || type === 'trak' || type === 'mdia' || type === 'minf') walk(at + head, at + size)
      at += size
    }
  }
  walk(0, out.length)
  return out
}

export function stripMetadata(b: Uint8Array): Uint8Array {
  const type = sniffType(b.subarray(0, 16))
  return type === 'image/jpeg' ? jpeg(b) : type === 'image/png' ? png(b) : type === 'image/webp' ? webp(b) : type === 'video/mp4' ? mp4(b) : b
}
