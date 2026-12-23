// Unit tests for the shared validation rules and the bKash success check.
//   deno test --allow-env supabase/functions/tests
import { assert, assertEquals } from 'jsr:@std/assert@1'
import { validateContent, validateMedia, normalizeUrl, isValidHttpUrl } from '../_shared/adRules.ts'
import { isCompletedSale } from '../_shared/bkash.ts'

const limits = { max_image_mb: 8, max_video_mb: 40, max_video_seconds: 60, min_video_seconds: 3 }

Deno.test('content: cleans, normalises and accepts a valid ad', () => {
  const { value, errors } = validateContent({
    title: '  Grand \u0007Opening  ',
    description: 'Line one\n\n\nLine two',
    custom_fields: [{ label: 'Price', value: '৳249' }, { label: '', value: '' }],
    cta_text: 'Order now',
    website_url: 'example.com',
    contact_info: '01712345678',
    info_display_seconds: 99,
  })
  assertEquals(errors, {})
  assertEquals(value.title, 'Grand Opening')
  assertEquals(value.description, 'Line one\nLine two')
  assertEquals(value.custom_fields, [{ label: 'Price', value: '৳249' }])
  assertEquals(value.website_url, 'https://example.com')
  assertEquals(value.info_display_seconds, 15)
})

Deno.test('content: rejects missing title, long text, bad URLs and javascript: links', () => {
  const { errors } = validateContent({ title: '', description: 'x'.repeat(221), website_url: 'javascript:alert(1)', cta_text: 'x'.repeat(30) })
  assert(errors.title && errors.description && errors.website_url && errors.cta_text)
  assert(!isValidHttpUrl(normalizeUrl('javascript:alert(1)')))
  assert(!isValidHttpUrl('https://localhost'))
  assert(!isValidHttpUrl('https://www..example.com'))
  assert(!isValidHttpUrl('https://-bad.example.com'))
  assert(!isValidHttpUrl('https://example.'))
  assert(isValidHttpUrl('https://shop.example.com.bd/offer?x=1'))
  assert(isValidHttpUrl('http://my-brand.vercel.app'))
})

Deno.test('content: half-filled custom fields are flagged', () => {
  const { errors } = validateContent({ title: 'x', custom_fields: [{ label: 'Only label', value: '' }] })
  assert(errors.field_0_value)
})

Deno.test('media: type, size and duration limits', () => {
  assertEquals(validateMedia({ mime: 'image/png', bytes: 1000 }, limits), null)
  assert(validateMedia({ mime: 'image/gif', bytes: 1000 }, limits))
  assert(validateMedia({ mime: 'image/jpeg', bytes: 9 * 1024 * 1024 }, limits))
  assert(validateMedia({ mime: 'video/mp4', bytes: 1000, duration_s: 2 }, limits))
  assert(validateMedia({ mime: 'video/mp4', bytes: 1000, duration_s: 61 }, limits))
  assert(validateMedia({ mime: 'video/mp4', bytes: 1000 }, limits))
  assertEquals(validateMedia({ mime: 'video/mp4', bytes: 1000, duration_s: 12 }, limits), null)
})

Deno.test('bKash: only a completed 20 BDT sale counts as paid', () => {
  const ok = { transactionStatus: 'Completed', trxID: 'ABC123XYZ9', amount: '20', currency: 'BDT', merchantInvoiceNumber: 'INV1' }
  assert(isCompletedSale(ok, 'INV1'))
  assert(!isCompletedSale({ ...ok, transactionStatus: 'Initiated' }, 'INV1'))
  assert(!isCompletedSale({ ...ok, amount: '2' }, 'INV1'))
  assert(!isCompletedSale({ ...ok, trxID: undefined }, 'INV1'))
  assert(!isCompletedSale({ ...ok, merchantInvoiceNumber: 'OTHER' }, 'INV1'))
})

Deno.test('content: info position defaults to after and only accepts before/after', () => {
  const base = { title: 'Hello' }
  assertEquals(validateContent(base).value.info_position, 'after')
  assertEquals(validateContent({ ...base, info_position: 'before' }).value.info_position, 'before')
  assertEquals(validateContent({ ...base, info_position: 'sideways' as never }).value.info_position, 'after')
})
