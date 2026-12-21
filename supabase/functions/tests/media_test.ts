// deno test --allow-env --allow-read supabase/functions/tests
import { assert, assertEquals } from 'jsr:@std/assert@1'
import { inspectMp4, sniffType, videoProblem } from '../_shared/mediaInspect.ts'

const fixtures = new URL('./fixtures/', import.meta.url)
const limits = { min_video_seconds: 3, max_video_seconds: 60, max_video_kbps: 4000 }

Deno.test('sniffType recognises real content, not names', () => {
  assertEquals(sniffType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg')
  assertEquals(sniffType(new TextEncoder().encode('not an image at all')), null)
})

Deno.test('inspectMp4 reads a small H.264 MP4', async () => {
  const data = await Deno.readFile(new URL('small-h264.mp4', fixtures))
  const f = inspectMp4(data.buffer)
  assert(f)
  assertEquals(f.codec.startsWith('avc1'), true)
  assertEquals(Math.round(f.durationS), 4)
  assertEquals([f.width, f.height], [320, 100])
  assertEquals(f.fragmented, false)
  assertEquals(videoProblem(f, limits), null)
})

Deno.test('inspectMp4 reads a fragmented MP4 and enforces limits', async () => {
  const data = await Deno.readFile(new URL('small-fragmented.mp4', fixtures))
  const f = inspectMp4(data.buffer)
  assert(f)
  assertEquals(f.fragmented, true)
  assertEquals(Math.round(f.durationS), 4)
  assert(videoProblem(f, { ...limits, max_video_seconds: 2 })?.includes('2 seconds or shorter'))
  assert(videoProblem(f, { ...limits, max_video_kbps: 1 })?.includes('bitrate is too high'))
})

Deno.test('inspectMp4 rejects garbage', () => {
  assertEquals(inspectMp4(new TextEncoder().encode('garbage').buffer), null)
  assert(videoProblem(null, limits))
})
