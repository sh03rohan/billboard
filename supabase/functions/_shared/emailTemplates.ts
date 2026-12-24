// Bangla + English notification emails. Pure functions (unit-tested).

export type EmailKind = 'received' | 'payment_verified' | 'payment_rejected' | 'published' | 'rejected' | 'removed' | 'superseded'

export interface EmailData {
  kind: EmailKind
  reference: string
  title: string
  siteUrl: string
  /** only for "received": the private tracking link */
  trackingUrl?: string | null
  /** moderator's note / reason, if any */
  note?: string | null
  transactionId?: string | null
  /** submitted while ads were free (no payment step) */
  free?: boolean
  /** the ad takes turns with others (rotation mode) */
  rotation?: boolean
}

export interface RenderedEmail {
  subject: string
  text: string
  html: string
}

interface Copy {
  subject: string
  bn: string[]
  en: string[]
  button?: { label: string; url: string }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

function copy(d: EmailData): Copy {
  const t = `“${d.title}”`
  const reason = d.note?.trim()
  const trackingHint = {
    bn: 'আপনার প্রাইভেট ট্র্যাকিং লিংক প্রথম ইমেইলে (বা জমা দেওয়ার পরের পেজে) আছে।',
    en: 'Your private tracking link is in the first email (and on the page you saw after submitting).',
  }
  switch (d.kind) {
    case 'received':
      if (d.free)
        return {
          subject: `Submission received ${d.reference} · বিজ্ঞাপন জমা হয়েছে`,
          bn: [
            `আপনার বিজ্ঞাপন ${t} জমা হয়েছে। রেফারেন্স কোড: ${d.reference}`,
            'এখন KisuMisu-এ বিজ্ঞাপন দেওয়া ফ্রি — কোনো পেমেন্ট লাগবে না। নিচের প্রাইভেট লিংকে আপনার বিজ্ঞাপনের অবস্থা দেখতে পাবেন।',
            'লিংকটি কারো সাথে শেয়ার করবেন না।',
          ],
          en: [
            `Your ad ${t} has been submitted. Reference: ${d.reference}`,
            'Ads on KisuMisu are free right now, so there is nothing to pay. The private link below shows where your ad stands.',
            'Do not share this link.',
          ],
          button: d.trackingUrl ? { label: 'Track your ad · অবস্থা দেখুন', url: d.trackingUrl } : undefined,
        }
      return {
        subject: `Submission received ${d.reference} · বিজ্ঞাপন জমা হয়েছে`,
        bn: [
          `আপনার বিজ্ঞাপন ${t} জমা হয়েছে। রেফারেন্স কোড: ${d.reference}`,
          'পরের ধাপ: bKash-এ ৳20 পাঠিয়ে Transaction ID দিন। নিচের প্রাইভেট লিংকে পেমেন্টের নিয়ম আর আপনার বিজ্ঞাপনের অবস্থা দেখতে পাবেন।',
          'লিংকটি কারো সাথে শেয়ার করবেন না — যার কাছে লিংক থাকবে সে এই বিজ্ঞাপনের পেমেন্ট দিতে ও অবস্থা দেখতে পারবে।',
        ],
        en: [
          `Your ad ${t} has been submitted. Reference: ${d.reference}`,
          'Next step: send ৳20 by bKash and enter the Transaction ID. The private link below shows how to pay and where your ad stands.',
          'Do not share this link: anyone who has it can pay for and follow this submission.',
        ],
        button: d.trackingUrl ? { label: 'Track & pay · ট্র্যাক ও পেমেন্ট', url: d.trackingUrl } : undefined,
      }
    case 'payment_verified':
      return {
        subject: `Payment confirmed ${d.reference} · পেমেন্ট নিশ্চিত হয়েছে`,
        bn: [`${d.reference} — আপনার ৳20 পেমেন্ট নিশ্চিত হয়েছে। এখন বিজ্ঞাপনটি রিভিউ করা হচ্ছে; অনুমোদন পেলেই বিলবোর্ডে চলে যাবে।`],
        en: [`${d.reference}: your ৳20 payment is confirmed. Your ad is now being reviewed and goes live as soon as it is approved.`],
      }
    case 'payment_rejected':
      return {
        subject: `Payment could not be verified ${d.reference} · পেমেন্ট যাচাই হয়নি`,
        bn: [
          `${d.reference} — আপনার দেওয়া পেমেন্ট${d.transactionId ? ` (TrxID ${d.transactionId})` : ''} যাচাই করা যায়নি।`,
          ...(reason ? [`কারণ: ${reason}`] : []),
          `ট্র্যাকিং লিংক থেকে সঠিক Transaction ID আবার দিন। ${trackingHint.bn}`,
        ],
        en: [
          `${d.reference}: the payment you entered${d.transactionId ? ` (TrxID ${d.transactionId})` : ''} could not be verified.`,
          ...(reason ? [`Reason: ${reason}`] : []),
          `Please enter the correct Transaction ID from your tracking link. ${trackingHint.en}`,
        ],
      }
    case 'published':
      return {
        subject: `Your ad is LIVE ${d.reference} · আপনার বিজ্ঞাপন এখন লাইভ`,
        bn: [`অভিনন্দন! আপনার বিজ্ঞাপন ${t} এখন KisuMisu বিলবোর্ডে চলছে। ${d.rotation ? 'অন্য বিজ্ঞাপনের সাথে পালা করে এটি দেখানো হবে।' : 'নতুন কেউ বিজ্ঞাপন দেওয়া পর্যন্ত এটি চলবে।'}`],
        en: [`Congratulations! Your ad ${t} is now live on the KisuMisu billboard. ${d.rotation ? 'It takes turns with the other ads.' : 'It stays up until someone else takes the spot.'}`],
        button: { label: 'See it live · লাইভ দেখুন', url: d.siteUrl },
      }
    case 'rejected':
      return {
        subject: `Ad not approved ${d.reference} · বিজ্ঞাপন অনুমোদিত হয়নি`,
        bn: [`দুঃখিত, আপনার বিজ্ঞাপন ${t} (${d.reference}) অনুমোদন পায়নি।`, ...(reason ? [`কারণ: ${reason}`] : [])],
        en: [`Sorry, your ad ${t} (${d.reference}) was not approved.`, ...(reason ? [`Reason: ${reason}`] : [])],
      }
    case 'removed':
      return {
        subject: `Ad removed ${d.reference} · বিজ্ঞাপন সরানো হয়েছে`,
        bn: [`আপনার বিজ্ঞাপন ${t} (${d.reference}) বিলবোর্ড থেকে সরানো হয়েছে।`, ...(reason ? [`কারণ: ${reason}`] : [])],
        en: [`Your ad ${t} (${d.reference}) has been taken down from the billboard.`, ...(reason ? [`Reason: ${reason}`] : [])],
      }
    case 'superseded':
      return {
        subject: `Your billboard moment has ended ${d.reference} · আপনার সময় শেষ`,
        bn: [`${d.rotation ? 'বিলবোর্ডে আপনার সময় শেষ হয়েছে, তাই' : 'নতুন একটি বিজ্ঞাপন বিলবোর্ডে এসেছে, তাই'} আপনার বিজ্ঞাপন ${t} এখন আর দেখানো হচ্ছে না। KisuMisu ব্যবহারের জন্য ধন্যবাদ! যেকোনো সময় নতুন বিজ্ঞাপন দিতে পারেন।`],
        en: [`${d.rotation ? 'Its time on the billboard is over, so' : 'A newer ad has taken the billboard, so'} ${t} is no longer showing. Thanks for using KisuMisu! Want the spot back? Put up a new ad any time.`],
        button: { label: 'Open KisuMisu', url: d.siteUrl },
      }
  }
}

function footer(d: EmailData) {
  return {
    bn: `আপনি এই ইমেইল পাচ্ছেন কারণ KisuMisu-এ বিজ্ঞাপন ${d.reference} জমা দেওয়ার সময় এই ঠিকানা দেওয়া হয়েছিল। শুধু এই বিজ্ঞাপন নিয়েই আমরা ইমেইল করি।`,
    en: `You get this email because this address was entered when submitting ad ${d.reference} on KisuMisu. We only email about this ad.`,
  }
}

export function renderEmail(d: EmailData): RenderedEmail {
  const c = copy(d)
  const f = footer(d)
  const text = [
    ...c.bn,
    ...(c.button ? [`${c.button.url}`] : []),
    '',
    '—',
    '',
    ...c.en,
    ...(c.button ? [`${c.button.url}`] : []),
    '',
    f.bn,
    f.en,
  ].join('\n')

  const para = (s: string, lang: string) =>
    `<p lang="${lang}" style="margin:0 0 12px;font-size:15px;line-height:1.55;color:#f4ece4">${esc(s)}</p>`
  const button = c.button
    ? `<p style="margin:18px 0 22px"><a href="${esc(c.button.url)}" style="display:inline-block;background:#ff8a3d;color:#1a0d12;font-weight:700;text-decoration:none;padding:12px 20px;border-radius:999px">${esc(c.button.label)}</a></p>`
    : ''
  const html = `<!doctype html><html><body style="margin:0;background:#140c14;font-family:'Hind Siliguri','Segoe UI',Roboto,Arial,sans-serif">
<div style="max-width:560px;margin:0 auto;padding:28px 22px">
<p style="margin:0 0 22px;font:700 22px/1 Arial,sans-serif;letter-spacing:.04em;color:#fff">Kisu<span style="color:#ff8a3d">Misu</span></p>
<div style="background:#22141f;border:1px solid #3a2333;border-radius:16px;padding:22px">
${c.bn.map((s) => para(s, 'bn')).join('\n')}
${button}
<hr style="border:0;border-top:1px solid #3a2333;margin:18px 0">
${c.en.map((s) => para(s, 'en')).join('\n')}
</div>
<p lang="bn" style="margin:18px 4px 6px;font-size:12px;line-height:1.5;color:#9c8a96">${esc(f.bn)}</p>
<p lang="en" style="margin:0 4px;font-size:12px;line-height:1.5;color:#9c8a96">${esc(f.en)}</p>
</div></body></html>`
  return { subject: c.subject, text, html }
}
