import type { BillboardAd } from '../lib/types'

/** Screen-reader rendition of what is on the billboard. */
export function AccessibleBillboard({ ad, updatedAt }: { ad: BillboardAd | null; updatedAt: string | null }) {
  return (
    <>
    {/* Keyboard route to the advertiser's website: hidden until focused, then
        shown as a visible chip, so it is never an invisible tab stop. */}
    {ad?.website_url && (
      <a
        href={ad.website_url}
        target="_blank"
        rel="noopener noreferrer nofollow ugc"
        className="sr-only focus:not-sr-only focus:fixed focus:bottom-24 focus:left-1/2 focus:z-40 focus:-translate-x-1/2 focus:rounded-full focus:bg-ink-900 focus:px-5 focus:py-2.5 focus:text-sm focus:font-bold focus:text-white focus:shadow-lg"
      >
        {ad.cta_text || 'Visit website'}: {ad.title} (opens the advertiser's website)
      </a>
    )}
    <section className="sr-only" aria-live="polite" aria-label="Billboard content">
      {ad ? (
        <>
          <h2>{ad.title}</h2>
          {ad.description && <p>{ad.description}</p>}
          {ad.custom_fields.length > 0 && (
            <dl>
              {ad.custom_fields.map((f, i) => (
                <div key={i}>
                  <dt>{f.label}</dt>
                  <dd>{f.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {ad.contact_info && <p>Contact: {ad.contact_info}</p>}
        </>
      ) : (
        <p>The billboard is available. Use the Edit banner button to submit an advertisement for 20 taka.</p>
      )}
      {updatedAt && <p>Last updated {new Date(updatedAt).toLocaleString()}.</p>}
    </section>
    </>
  )
}
