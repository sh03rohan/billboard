import { PencilIcon, ShareIcon } from './icons'

const FIRE = 'linear-gradient(135deg, #ffd08c 0%, #ff9a2e 48%, #f26a0c 100%)'

/** The two main actions, side by side bottom-right: share the billboard, or put an ad on it. */
export function MainActions({ onShare, onEdit, free }: { onShare: () => void; onEdit: () => void; free: boolean }) {
  return (
    <div className="fixed z-30 flex items-stretch gap-2 sm:gap-3" style={{ right: 'max(1rem, env(safe-area-inset-right))', bottom: 'max(1rem, env(safe-area-inset-bottom))' }}>
      <button
        type="button"
        onClick={onShare}
        aria-label="Share the billboard"
        title="Share"
        className="grid w-14 place-items-center rounded-full text-[#1d0c02] transition-transform duration-200 hover:-translate-y-0.5 active:translate-y-0 animate-glow sm:w-[3.75rem]"
        style={{ background: FIRE }}
      >
        <ShareIcon width={22} height={22} strokeWidth={2.5} />
      </button>
      <EditButton onClick={onEdit} free={free} />
    </div>
  )
}

function EditButton({ onClick, free = false }: { onClick: () => void; free?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex items-center gap-2.5 rounded-full px-5 py-3.5 text-[0.8rem] font-extrabold tracking-[0.16em] text-[#1d0c02] transition-transform duration-200 hover:-translate-y-0.5 active:translate-y-0 animate-glow sm:px-6 sm:py-4 sm:text-[0.85rem]"
      style={{
        background: FIRE,
      }}
    >
      <span className="grid h-7 w-7 place-items-center rounded-full bg-black/15 transition-transform duration-300 group-hover:rotate-[-12deg]">
        <PencilIcon width={15} height={15} strokeWidth={2.4} />
      </span>
      EDIT BANNER
      <span className="hidden rounded-full bg-black/15 px-2 py-0.5 text-[0.7rem] tracking-normal sm:inline">{free ? 'FREE' : '৳20'}</span>
      <span className="sr-only">{free ? ' — put your advertisement on the billboard, free right now' : ' — put your advertisement on the billboard for 20 taka'}</span>
    </button>
  )
}
