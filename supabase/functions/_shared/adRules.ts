// Advertisement content rules shared by the browser editor and the Edge
// Functions, so client-side validation and server-side validation can never
// drift apart. Pure TypeScript: no Deno or DOM APIs.

export const LIMITS = {
  titleMax: 60,
  descriptionMax: 220,
  fieldsMax: 4,
  fieldLabelMax: 24,
  fieldValueMax: 48,
  ctaMax: 24,
  websiteMax: 200,
  contactMax: 80,
  infoSecondsMin: 3,
  infoSecondsMax: 15,
} as const

export const PRICE_BDT = 20

export const ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/webp', 'video/mp4'] as const
export type AllowedMime = (typeof ALLOWED_MIME)[number]

export interface CustomField {
  label: string
  value: string
}

export interface AdContentInput {
  title: string
  description: string
  custom_fields: CustomField[]
  cta_text: string
  website_url: string
  contact_info: string
  info_display_seconds: number
  /** Video ads: show the text after the video (default) or before it. */
  info_position?: InfoPosition
}

export type InfoPosition = 'after' | 'before'

export interface MediaInput {
  mime: string
  bytes: number
  duration_s?: number | null
  width?: number | null
  height?: number | null
}

export interface UploadLimits {
  max_image_mb: number
  max_video_mb: number
  max_video_seconds: number
  min_video_seconds: number
}

export type FieldErrors = Partial<Record<string, string>>

// Strip control characters and collapse whitespace.
export function clean(value: unknown, keepNewlines = false): string {
  if (typeof value !== 'string') return ''
  // deno-lint-ignore no-control-regex
  let s = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, '')
  s = keepNewlines ? s.replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n') : s.replace(/\s+/g, ' ')
  return s.trim()
}

export function normalizeUrl(raw: string): string {
  const s = clean(raw)
  if (!s) return ''
  return /^https?:\/\//i.test(s) ? s : `https://${s}`
}

export function isValidHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw)
    // every hostname label must be non-empty (rejects "www..example.com"),
    // and there must be a dot-separated TLD of letters
    const host = u.hostname
    const labelsOk = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(host) || /^xn--/i.test(host.split('.').pop() ?? '')
    return (u.protocol === 'http:' || u.protocol === 'https:') &&
      // "https://bkash.com@evil.example" looks like one site and opens another
      !u.username &&
      !u.password &&
      labelsOk && !/\s/.test(raw)
  } catch {
    return false
  }
}

/** Optional notification address: trimmed, lower-cased; '' when empty. */
export function normalizeEmail(raw: unknown): string {
  return clean(raw).toLowerCase()
}

/** Same rule as the ad_contacts check constraint in the database. */
export function isValidEmail(email: string): boolean {
  return (
    email.length >= 6 &&
    email.length <= 254 &&
    !email.includes('..') &&
    /^[^@\s]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,63}$/i.test(email)
  )
}

export function mediaKind(mime: string): 'image' | 'video' | null {
  if (mime === 'video/mp4') return 'video'
  if (mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp') return 'image'
  return null
}

/** Normalizes user content. Returns the cleaned content and any errors. */
export function validateContent(input: Partial<AdContentInput>, defaultInfoSeconds = 6): {
  value: AdContentInput
  errors: FieldErrors
} {
  const errors: FieldErrors = {}
  const title = clean(input.title)
  const description = clean(input.description, true)
  const cta_text = clean(input.cta_text)
  const contact_info = clean(input.contact_info)
  const website_url = normalizeUrl(input.website_url ?? '')

  if (!title) errors.title = 'A title is required.'
  else if ([...title].length > LIMITS.titleMax) errors.title = `Keep the title under ${LIMITS.titleMax} characters.`
  if ([...description].length > LIMITS.descriptionMax)
    errors.description = `Keep the description under ${LIMITS.descriptionMax} characters.`
  if ([...cta_text].length > LIMITS.ctaMax) errors.cta_text = `Keep the CTA under ${LIMITS.ctaMax} characters.`
  if ([...contact_info].length > LIMITS.contactMax)
    errors.contact_info = `Keep contact info under ${LIMITS.contactMax} characters.`
  if (website_url) {
    if (website_url.length > LIMITS.websiteMax) errors.website_url = 'This URL is too long.'
    else if (!isValidHttpUrl(website_url)) errors.website_url = 'Enter a valid website address.'
  }

  const rawFields = Array.isArray(input.custom_fields) ? input.custom_fields : []
  if (rawFields.length > LIMITS.fieldsMax) errors.custom_fields = `Up to ${LIMITS.fieldsMax} custom fields.`
  const custom_fields: CustomField[] = []
  rawFields.slice(0, LIMITS.fieldsMax).forEach((f, i) => {
    const label = clean(f?.label)
    const value = clean(f?.value)
    if (!label && !value) return
    if (!label) errors[`field_${i}_label`] = 'Add a label.'
    else if ([...label].length > LIMITS.fieldLabelMax) errors[`field_${i}_label`] = `Max ${LIMITS.fieldLabelMax} characters.`
    if (!value) errors[`field_${i}_value`] = 'Add a value.'
    else if ([...value].length > LIMITS.fieldValueMax) errors[`field_${i}_value`] = `Max ${LIMITS.fieldValueMax} characters.`
    custom_fields.push({ label, value })
  })

  let info = Math.round(Number(input.info_display_seconds))
  if (!Number.isFinite(info)) info = defaultInfoSeconds
  info = Math.min(LIMITS.infoSecondsMax, Math.max(LIMITS.infoSecondsMin, info))

  return {
    value: {
      title,
      description,
      custom_fields,
      cta_text,
      website_url,
      contact_info,
      info_display_seconds: info,
      info_position: input.info_position === 'before' ? 'before' : 'after',
    },
    errors,
  }
}

export function validateMedia(media: MediaInput, limits: UploadLimits): string | null {
  const kind = mediaKind(media.mime)
  if (!kind) return 'Unsupported file type. Use JPG, PNG, WEBP or MP4.'
  if (!Number.isFinite(media.bytes) || media.bytes <= 0) return 'The file is empty.'
  const maxMb = kind === 'image' ? limits.max_image_mb : limits.max_video_mb
  if (media.bytes > maxMb * 1024 * 1024) return `The file is larger than ${maxMb} MB.`
  if (kind === 'video') {
    const d = Number(media.duration_s)
    if (!Number.isFinite(d) || d <= 0) return 'Could not read the video duration.'
    if (d < limits.min_video_seconds) return `The video must be at least ${limits.min_video_seconds} seconds long.`
    if (d > limits.max_video_seconds + 0.5) return `The video must be ${limits.max_video_seconds} seconds or shorter.`
  }
  return null
}
