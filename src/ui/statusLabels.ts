/** Visitor-facing names and colours for submission statuses. */
export const STATUS_LABELS: Record<string, { text: string; tone: string }> = {
  awaiting_media: { text: 'Upload incomplete', tone: 'bg-white/10 text-white/70' },
  pending_payment: { text: 'Awaiting payment', tone: 'bg-ember-400/20 text-ember-300' },
  pending_review: { text: 'In review', tone: 'bg-neon-violet/20 text-[#c9adff]' },
  published: { text: 'Live now', tone: 'bg-emerald-400/20 text-emerald-300' },
  superseded: { text: 'Was live · replaced', tone: 'bg-white/10 text-white/60' },
  rejected: { text: 'Rejected', tone: 'bg-rose-500/20 text-rose-300' },
  removed: { text: 'Removed', tone: 'bg-rose-500/20 text-rose-300' },
}
