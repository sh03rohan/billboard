const q = encodeURIComponent

export const shareLinks = {
  facebook: (url: string) => `https://www.facebook.com/sharer/sharer.php?u=${q(url)}`,
  x: (url: string, text: string) => `https://x.com/intent/post?text=${q(text)}&url=${q(url)}`,
  whatsapp: (url: string, text: string) => `https://wa.me/?text=${q(`${text} ${url}`)}`,
  /** opens the phone app; browsers on computers have no Messenger share page without a Facebook app id */
  messengerApp: (url: string) => `fb-messenger://share/?link=${q(url)}`,
  messengerWeb: 'https://www.facebook.com/messages/t/',
}

/** iPads report themselves as a Mac with a touch screen. */
export const isPhone = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
