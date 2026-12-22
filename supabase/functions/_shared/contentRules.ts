// Word-list screening of an ad's text (no AI). Shared by the submit-ad
// function (authoritative) and its tests.
//
// It looks for sexual words, abusive language (gali) and violence in English,
// Bangla and Banglish, including common disguises: "f.u.c.k", "f u c k",
// "fuuuck", "fvck", "phuck", "b1tch", "$ex". A match never rejects an ad; it
// only sends the ad to an administrator instead of straight to the billboard.
//
// Images and videos are NOT checked by this; see the admin setting
// "Review every free ad before it goes live".

export type ScreenCategory = 'sexual' | 'abusive' | 'violence'

export interface ScreenFinding {
  category: ScreenCategory
  field: string
  term: string
}

export const CATEGORY_LABELS: Record<ScreenCategory, { en: string; bn: string }> = {
  sexual: { en: 'Sexual or adult content', bn: 'যৌন বা প্রাপ্তবয়স্ক বিষয়' },
  abusive: { en: 'Abusive language', bn: 'গালি বা অশালীন ভাষা' },
  violence: { en: 'Violence or threats', bn: 'সহিংসতা বা হুমকি' },
}

export const FIELD_LABELS: Record<string, string> = {
  title: 'Title',
  description: 'Description',
  custom_fields: 'Extra fields',
  cta_text: 'CTA text',
  website_url: 'Website URL',
  contact_info: 'Contact information',
}

// Latin-script terms (English + Banglish). `stem` matches word beginnings
// ("fuck" → "fucking"); `word` only whole words ("dick" but not "dickens").
// Each token is compared as written and with repeated letters collapsed
// ("fuuuck" → "fuck"), so terms keep their normal spelling.
type Rule = { category: ScreenCategory; stem?: string[]; word?: string[]; phrase?: string[] }
const LATIN: Rule[] = [
  {
    category: 'sexual',
    stem: ['porn', 'pornhub', 'xvideo', 'xnx', 'nude', 'nudit', 'naked', 'sex', 'horny', 'blowjob', 'handjob', 'orgasm', 'erotic', 'onlyfan', 'hentai', 'boob', 'condom', 'masturb', 'escort', 'stripclub'],
    word: ['xxx', 'tits', 'dick', 'dicks', 'pussy', 'pussies', 'milf', 'cum', 'nsfw', 'nipple', 'nipples', 'vagina', 'penis', 'anal', 'bdsm', 'chodachudi', 'choti', 'chotigolpo'],
    phrase: ['choti golpo', 'adult video', 'hot video'],
  },
  {
    category: 'abusive',
    stem: ['fuck', 'fuk', 'fck', 'phuck', 'motherfuck', 'shit', 'bitch', 'bastard', 'cunt', 'asshole', 'whore', 'slut', 'chod', 'chud', 'khanki', 'magir', 'madarchod', 'bokachod', 'bainchod', 'benchod', 'bhenchod', 'gandu', 'haramjad', 'haramzad', 'harami', 'beshya', 'beshsha', 'bessha', 'lauda', 'randi'],
    word: ['magi', 'baal', 'baler', 'lund', 'chut', 'kutta', 'suar', 'shuor', 'wtf', 'stfu'],
    phrase: ['kutar bacha', 'kuttar bacha', 'shuorer bacha', 'suorer bacha', 'shuorer baca', 'tor ma', 'tor maa', 'your mom', 'son of a bitch'],
  },
  {
    category: 'violence',
    stem: ['murder', 'bomb', 'rape', 'terroris', 'behead', 'jobai', 'massacr'],
    word: ['kill', 'kills', 'killed', 'killing', 'gun', 'guns', 'stab', 'khun', 'boma'],
    phrase: ['mere felbo', 'mere fel', 'kete felbo', 'kupiye', 'i will kill', 'kill you'],
  },
]

// Bangla-script terms, matched as substrings (Bangla has no \b in JS regexes).
// Kept specific enough not to appear inside ordinary words.
const BANGLA: { category: ScreenCategory; terms: string[] }[] = [
  { category: 'sexual', terms: ['সেক্স', 'যৌন', 'নগ্ন', 'উলঙ্গ', 'পর্ন', 'চটি গল্প', 'চোদাচুদি'] },
  {
    category: 'abusive',
    terms: ['চোদ', 'চুদ', 'খানকি', 'মাগি', 'মাগী', 'মাদারচোদ', 'বোকাচোদা', 'গান্ডু', 'হারামি', 'হারামজাদা', 'হারামখোর', 'কুত্তার বাচ্চা', 'শুয়োরের বাচ্চা', 'শুয়োরের বাচ্চা', 'শুওরের বাচ্চা', 'বেশ্যা', 'বাইনচোদ', 'তোর মা'],
  },
  { category: 'violence', terms: ['খুন', 'হত্যা', 'বোমা', 'জবাই', 'ধর্ষণ', 'ধর্ষ', 'মেরে ফেল', 'কুপিয়ে', 'কেটে ফেল'] },
]

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '!': 'i', '|': 'i', '3': 'e', '4': 'a', '@': 'a', '5': 's', $: 's', '7': 't', '8': 'b', '+': 't', '9': 'g' }

/** Collapse runs of the same letter: "fuuuck" → "fuck", "kill" → "kil". */
const squash = (s: string) => s.replace(/(.)\1+/g, '$1')

function latinTokens(text: string): string[] {
  let s = text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u200b-\u200f\u2060\ufeff]/g, '')
  s = s.replace(/[0-9!|@$+]/g, (c) => LEET[c] ?? c)
  s = s.replace(/ph/g, 'f').replace(/(?<=f)v(?=c)/g, 'u') // phuck, fvck
  const raw = s.split(/[^a-z.*_-]+/).filter(Boolean)
  // "f.u.c.k" / "f-u-c-k" / "f*ck" inside one token: drop the separators
  const tokens = raw.map((t) => t.replace(/[.*_-]+/g, '')).filter(Boolean)
  // "f u c k": runs of single letters are joined into one extra token
  const joined: string[] = []
  let run = ''
  for (const t of tokens) {
    if (t.length === 1) run += t
    else {
      if (run.length >= 3) joined.push(run)
      run = ''
    }
  }
  if (run.length >= 3) joined.push(run)
  return [...tokens, ...joined]
}

export function screenText(fields: Record<string, string | null | undefined>): ScreenFinding[] {
  const found: ScreenFinding[] = []
  const seen = new Set<string>()
  const add = (category: ScreenCategory, field: string, term: string) => {
    const key = `${category}|${field}`
    if (seen.has(key)) return
    seen.add(key)
    found.push({ category, field, term })
  }
  for (const [field, value] of Object.entries(fields)) {
    if (!value) continue
    const raw = latinTokens(value)
    const forms = [...new Set([...raw, ...raw.map(squash)])]
    const texts = [` ${raw.join(' ')} `, ` ${raw.map(squash).join(' ')} `]
    for (const rule of LATIN) {
      for (const t of forms) {
        const stem = rule.stem?.find((st) => t.startsWith(st))
        if (stem) add(rule.category, field, stem)
        else if (rule.word?.includes(t)) add(rule.category, field, t)
      }
      for (const p of rule.phrase ?? []) {
        if (texts.some((x) => x.includes(` ${p} `) || x.includes(` ${squash(p)} `))) add(rule.category, field, p)
      }
    }
    const bn = value.normalize('NFC').replace(/[\u200b-\u200d\u2060\ufeff]/g, '').replace(/\s+/g, ' ')
    for (const rule of BANGLA) {
      const hit = rule.terms.find((term) => bn.includes(term))
      if (hit) add(rule.category, field, hit)
    }
  }
  return found
}

/** The text fields of an ad, in the shape screenText() expects. */
export function adTextFields(v: {
  title?: string
  description?: string
  custom_fields?: { label: string; value: string }[]
  cta_text?: string
  website_url?: string | null
  contact_info?: string | null
}): Record<string, string> {
  return {
    title: v.title ?? '',
    description: v.description ?? '',
    custom_fields: (v.custom_fields ?? []).map((f) => `${f.label} ${f.value}`).join(' \n '),
    cta_text: v.cta_text ?? '',
    website_url: v.website_url ?? '',
    contact_info: v.contact_info ?? '',
  }
}
