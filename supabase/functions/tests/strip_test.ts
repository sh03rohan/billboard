import { stripMetadata } from '../_shared/stripMetadata.ts'
import { inspectMp4 } from '../_shared/mediaInspect.ts'
import { isValidHttpUrl } from '../_shared/adRules.ts'
import { readJson } from '../_shared/http.ts'
const assert = (v: unknown, m = 'assertion failed') => { if (!v) throw new Error(m) }
const dir = Deno.env.get('STRIP_FIXTURES')
const has = (b: Uint8Array, s: string) => new TextDecoder('latin1').decode(b).includes(s)

Deno.test('links that disguise their target are refused', () => {
  assert(!isValidHttpUrl('https://bkash.com@evil.example.com/'))
  assert(isValidHttpUrl('https://bkash.com/@shop'))
})
Deno.test('a body larger than announced is refused', async () => {
  const body = new ReadableStream({ start(c) { for (let i = 0; i < 9; i++) c.enqueue(new Uint8Array(10_000).fill(32)); c.close() } })
  let status = 0
  await readJson(new Request('http://x', { method: 'POST', body })).catch((e) => (status = e.status))
  assert(status === 413, String(status))
})
Deno.test({ name: 'GPS and device data are removed from every type', ignore: !dir, fn: async () => {
  for (const f of ['a.jpg', 'a.png', 'a.webp', 'a.mp4']) {
    const b = await Deno.readFile(`${dir}/${f}`)
    assert(has(b, 'SECRETPLACE'), `${f}: fixture has no metadata`)
    const out = stripMetadata(b)
    assert(!has(out, 'SECRETPLACE'), `${f}: still there`)
    await Deno.writeFile(`${dir}/out-${f}`, out)
    if (f === 'a.mp4') assert(inspectMp4(out.slice().buffer)!.width === 640 && out.length === b.length)
  }
} })
