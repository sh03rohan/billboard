import { assertEquals } from 'jsr:@std/assert@1'
import { adTextFields, screenText } from '../_shared/contentRules.ts'

const cats = (text: string) => [...new Set(screenText({ title: text }).map((f) => f.category))].sort().join(',')

Deno.test('flags sexual words, gali and violence in English, Banglish and Bangla', () => {
  const cases: [string, string][] = [
    ['Hot porn videos here', 'sexual'],
    ['nude photos available', 'sexual'],
    ['what the fuck', 'abusive'],
    ['tui ekta khanki', 'abusive'],
    ['shala madarchod', 'abusive'],
    ['kuttar bacha', 'abusive'],
    ['I will kill you', 'violence'],
    ['tore mere felbo', 'violence'],
    ['তোকে খুন করব', 'violence'],
    ['খানকি মাগি', 'abusive'],
    ['নগ্ন ছবি', 'sexual'],
  ]
  for (const [text, want] of cases) assertEquals(cats(text), want, text)
})

Deno.test('catches disguised spellings', () => {
  for (const text of ['f.u.c.k off', 'f u c k', 'fuuuuck', 'fvck this', 'phuck', 'b1tch', 'sh!t', '$ex video', 'p0rn', 'F*CK']) {
    assertEquals(cats(text).includes('abusive') || cats(text).includes('sexual'), true, text)
  }
})

Deno.test('ordinary ads are not flagged', () => {
  for (const text of [
    'Cafe Sunrise — 20% off all coffee',
    'Grand opening of our class this Saturday',
    'Skill development course, Dhaka',
    'Assam tea, best quality',
    'Bob\'s bakery · fresh bread',
    'Photoshoot packages from ৳999',
    'Call 01712345678',
    'আমাদের নতুন দোকানে আসুন, সব পণ্যে ছাড়',
    'বালিশ ও বিছানার চাদর',
    'Besh bhalo offer! Order now',
    'Dickens book club meetup',
    'https://tukify.vercel.app',
  ]) {
    assertEquals(screenText({ title: text }), [], text)
  }
})

Deno.test('reports the field so the submitter knows what to change', () => {
  const f = screenText(adTextFields({ title: 'Nice shop', description: 'fuck yeah', custom_fields: [{ label: 'Note', value: 'porn' }] }))
  assertEquals(f.map((x) => `${x.category}:${x.field}`).sort(), ['abusive:description', 'sexual:custom_fields'])
})
