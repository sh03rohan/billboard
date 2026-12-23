import { PencilIcon, ShareIcon } from './icons'
import { FacebookIcon, InstagramIcon, WhatsAppIcon } from './share/brandIcons'

/** The two main actions, side by side bottom-right: share the billboard, or put an ad on it. */
export function MainActions({ onShare, onEdit, free }: { onShare: () => void; onEdit: () => void; free: boolean }) {
  return (
    <div className="fixed z-30 flex items-stretch gap-2 sm:gap-3" style={{ right: 'max(1rem, env(safe-area-inset-right))', bottom: 'max(1rem, env(safe-area-inset-bottom))' }}>
      <button
        type="button"
        onClick={onShare}
        aria-label="Share the billboard"
        className="flex min-w-12 items-center justify-center gap-2 rounded-full bg-white px-3 text-[0.8rem] font-extrabold tracking-[0.12em] text-[#1d0c02] shadow-[0_10px_34px_-8px_rgba(255,255,255,0.55)] transition-transform duration-200 hover:-translate-y-0.5 active:translate-y-0 sm:px-6 sm:text-[0.85rem]"
      >
        <ShareIcon width={17} height={17} strokeWidth={2.6} />
        <span className="max-[374px]:hidden">SHARE</span>
        <span className="ml-1 hidden items-center gap-1.5 border-l border-black/15 pl-3 lg:flex">
          <FacebookIcon width={18} height={18} className="text-[#0866ff]" />
          <InstagramIcon width={18} height={18} className="text-[#d62976]" />
          <WhatsAppIcon width={18} height={18} className="text-[#12a150]" />
        </span>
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
        background: 'linear-gradient(135deg, #ffd08c 0%, #ff9a2e 48%, #f26a0c 100%)',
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
