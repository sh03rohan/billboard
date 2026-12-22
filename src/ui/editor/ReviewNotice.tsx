import { useRef } from 'react'
import { CATEGORY_LABELS, FIELD_LABELS, type ScreenCategory } from '../../../supabase/functions/_shared/contentRules.ts'
import { useDialogFocus } from '../../hooks/useDialogFocus'
import type { ReviewInfo } from '../../lib/api'

/** Popup telling the submitter why their ad waits for an administrator. */
export function ReviewNotice({ review, paid, onClose }: { review: ReviewInfo; paid: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useDialogFocus(ref, 'button')
  const byCategory = new Map<string, string[]>()
  for (const r of review.reasons) byCategory.set(r.category, [...(byCategory.get(r.category) ?? []), FIELD_LABELS[r.field] ?? r.field])
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-ink-950/70 p-4 backdrop-blur-sm" role="alertdialog" aria-modal="true" aria-labelledby="review-title" aria-describedby="review-body" ref={ref}>
      <div className="glass w-full max-w-md space-y-4 rounded-3xl p-5 animate-rise">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-amber-400/15 text-xl" aria-hidden>⏳</span>
          <div>
            <h3 id="review-title" className="text-lg font-extrabold text-white">Your ad needs a quick review</h3>
            <p lang="bn" className="text-sm text-white/60">আপনার বিজ্ঞাপনটি রিভিউয়ের জন্য অপেক্ষায় আছে</p>
          </div>
        </div>
        <div id="review-body" className="space-y-3 text-sm text-white/75">
          {review.reasons.length > 0 ? (
            <>
              <p>
                It contains words our team has to check before it can go on the billboard
                {paid ? ', so after your payment is verified an admin will look at it' : ''}:
              </p>
              <ul className="space-y-2">
                {[...byCategory.entries()].map(([cat, fields]) => {
                  const l = CATEGORY_LABELS[cat as ScreenCategory]
                  return (
                    <li key={cat} className="rounded-xl border border-amber-300/20 bg-amber-400/10 p-3">
                      <b className="text-amber-100">{l?.en ?? cat}</b> <span lang="bn" className="text-amber-100/80">· {l?.bn}</span>
                      <span className="block text-xs text-white/55">Found in: {[...new Set(fields)].join(', ')}</span>
                    </li>
                  )
                })}
              </ul>
              <p className="text-xs text-white/50">
                If an admin approves it, it goes live; otherwise it is rejected. Used those words by mistake? Create a new ad without them and it
                goes through normally.
              </p>
            </>
          ) : (
            <p>Right now every free ad is checked by our team before it goes live. Yours is in the queue and goes on the billboard once approved.</p>
          )}
          <p lang="bn" className="text-xs text-white/45">
            {review.reasons.length > 0
              ? 'বিজ্ঞাপনে এমন কিছু শব্দ আছে যা বিলবোর্ডে দেখানোর আগে আমাদের টিম যাচাই করবে। অনুমোদন পেলে এটি লাইভ হবে।'
              : 'এখন প্রতিটি ফ্রি বিজ্ঞাপন লাইভ হওয়ার আগে আমাদের টিম যাচাই করে।'}
          </p>
        </div>
        <button className="btn-primary w-full" onClick={onClose}>
          OK, got it
        </button>
      </div>
    </div>
  )
}
