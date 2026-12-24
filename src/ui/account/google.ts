interface GoogleId {
  initialize(o: { client_id: string; nonce: string; callback: (r: { credential: string }) => void; use_fedcm_for_button?: boolean; itp_support?: boolean; context?: string }): void
  renderButton(el: HTMLElement, o: Record<string, string | number>): void
}
type GoogleWindow = Window & { google?: { accounts?: { id?: GoogleId } } }

let loading: Promise<GoogleId> | null = null
/** Google's script is only loaded when someone is about to sign in. */
export function loadGoogle(): Promise<GoogleId> {
  loading ??= new Promise<GoogleId>((resolve, reject) => {
    const s = document.createElement('script')
    s.src = 'https://accounts.google.com/gsi/client'
    s.async = true
    s.onload = () => {
      const id = (window as GoogleWindow).google?.accounts?.id
      if (id) resolve(id)
      else reject(new Error('google script'))
    }
    s.onerror = () => {
      s.remove()
      reject(new Error('google script'))
    }
    document.head.append(s)
  }).catch((e) => {
    loading = null // e.g. offline: the next try loads it again
    throw e
  })
  return loading
}

/** Google signs the hash into the ID token; Supabase compares it with the raw value. */
export async function makeNonce(): Promise<{ raw: string; hashed: string }> {
  const raw = [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, '0')).join('')
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw))
  return { raw, hashed: [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('') }
}

/** Google refuses to sign people in inside the browsers of these apps. */
export function insideApp(ua = navigator.userAgent): boolean {
  return /FBAN|FBAV|FB_IAB|Instagram|Messenger|Line\/|TikTok|musical_ly|; wv\)/i.test(ua)
}
/** Opens this page in Chrome on Android; iPhones have no such link. */
export function chromeLink(ua = navigator.userAgent): string | null {
  if (!/Android/i.test(ua)) return null
  return `intent://${window.location.host}${window.location.pathname}#Intent;scheme=https;package=com.android.chrome;end`
}
