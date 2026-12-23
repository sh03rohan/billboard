import type { BillboardContent } from './constants'
import type { BillboardAd } from '../lib/types'

/** The system screen shown when no advertisement is live. */
export function houseContent(price = 20, backendReady = true, free = false): BillboardContent {
  return {
    key: `house:${backendReady}:${free}`,
    house: true,
    title: 'This space is yours',
    description: backendReady
      ? free
        ? 'Put your advertisement on this billboard — free right now. Tap EDIT BANNER to create yours.'
        : `Put your advertisement on this billboard for ৳${price}. Tap EDIT BANNER to create yours — it goes live for everyone after approval.`
      : 'The billboard is waiting for its first advertisement.',
    custom_fields: [
      { label: 'Price', value: free ? 'Free right now' : `৳${price} per update` },
      { label: 'Formats', value: 'Image or MP4 video' },
    ],
    cta_text: 'Edit banner',
    website_url: null,
    contact_info: null,
    info_display_seconds: 7,
    media: null,
  }
}

export function adToContent(ad: BillboardAd): BillboardContent {
  return {
    key: `ad:${ad.id}:${ad.media_url}`,
    title: ad.title,
    description: ad.description ?? '',
    custom_fields: Array.isArray(ad.custom_fields) ? ad.custom_fields.slice(0, 4) : [],
    cta_text: ad.cta_text ?? '',
    website_url: ad.website_url,
    contact_info: ad.contact_info,
    info_display_seconds: ad.info_display_seconds || 6,
    info_position: ad.info_position === 'before' ? 'before' : 'after',
    media: ad.media_url ? { type: ad.media_type, url: ad.media_url, posterUrl: ad.poster_url } : null,
  }
}
