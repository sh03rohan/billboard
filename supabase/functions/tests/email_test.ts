import { assert, assertEquals, assertFalse, assertStringIncludes } from 'jsr:@std/assert@1'
import { isValidEmail, normalizeEmail } from '../_shared/adRules.ts'
import { renderEmail, type EmailKind } from '../_shared/emailTemplates.ts'

Deno.test('notification address rules', () => {
  assertEquals(normalizeEmail('  Rohan.Test@Gmail.COM '), 'rohan.test@gmail.com')
  assertEquals(normalizeEmail(undefined), '')
  for (const ok of ['a.b@gmail.com', 'x+tag@sub.example.co', 'name@bd-mail.com.bd']) assert(isValidEmail(ok), ok)
  for (const bad of ['a@b', 'no-at.example.com', 'a@@b.com', 'a b@c.com', 'a@b..com', 'a@-b.com', 'a@b.c', `${'x'.repeat(250)}@a.com`]) assertFalse(isValidEmail(bad), bad)
})

const base = { reference: 'VB12AB34', title: 'Cafe <Sunrise> & Co', siteUrl: 'https://viceboard.vercel.app' }

Deno.test('every kind renders Bangla + English, escapes HTML, keeps the reference', () => {
  const kinds: EmailKind[] = ['received', 'payment_verified', 'payment_rejected', 'published', 'rejected', 'removed', 'superseded']
  for (const kind of kinds) {
    const m = renderEmail({ kind, ...base, trackingUrl: 'https://viceboard.vercel.app/track/x#tok', note: 'n', transactionId: 'ABC12345' })
    assertStringIncludes(m.subject, 'VB12AB34')
    assert(/[\u0980-\u09FF]/.test(m.text), `${kind}: has Bangla`)
    assert(/[A-Za-z]{4}/.test(m.text), `${kind}: has English`)
    assertFalse(m.html.includes('<Sunrise>'), `${kind}: title is escaped`)
    assertStringIncludes(m.html, 'lang="bn"')
  }
})

Deno.test('only the received email carries the private tracking link', () => {
  const link = 'https://viceboard.vercel.app/track/abc#SECRETTOKEN123456789012'
  assertStringIncludes(renderEmail({ kind: 'received', ...base, trackingUrl: link }).html, link)
  for (const kind of ['payment_rejected', 'published', 'rejected'] as EmailKind[]) {
    const m = renderEmail({ kind, ...base, trackingUrl: link })
    assertFalse(m.text.includes('SECRETTOKEN'), kind)
    assertFalse(m.html.includes('SECRETTOKEN'), kind)
  }
})

Deno.test('reasons appear when given and are omitted otherwise', () => {
  assertStringIncludes(renderEmail({ kind: 'rejected', ...base, note: 'Image is blurry' }).text, 'Reason: Image is blurry')
  assertFalse(renderEmail({ kind: 'rejected', ...base, note: null }).text.includes('Reason:'))
  assertStringIncludes(renderEmail({ kind: 'payment_rejected', ...base, transactionId: 'TRX9988' }).text, 'TRX9988')
})
