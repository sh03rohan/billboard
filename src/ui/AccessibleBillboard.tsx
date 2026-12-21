import type { BillboardAd } from '../lib/types'

/** Screen-reader rendition of what is on the billboard. */
export function AccessibleBillboard({ ad, updatedAt }: { ad: BillboardAd | null; updatedAt: string | null }) {
  return (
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
          {ad.website_url && (
            <a href={ad.website_url} target="_blank" rel="noopener noreferrer nofollow ugc">
              {ad.cta_text || 'Visit website'}
            </a>
          )}
          {ad.contact_info && <p>Contact: {ad.contact_info}</p>}
        </>
      ) : (
        <p>The billboard is available. Use the Edit banner button to submit an advertisement for 20 taka.</p>
      )}
      {updatedAt && <p>Last updated {new Date(updatedAt).toLocaleString()}.</p>}
    </section>
  )
}
