import '@fontsource/anton/400.css'
import '@fontsource-variable/manrope'
import '@fontsource-variable/jetbrains-mono'
import '@fontsource/hind-siliguri/bengali-600.css'
import '@fontsource/hind-siliguri/bengali-700.css'

let ready: Promise<void> | null = null

/** Resolves once the billboard's canvas fonts are usable (or after a timeout). */
export function fontsReady(): Promise<void> {
  if (!ready) {
    const loads = [
      '400 100px "Anton"',
      '600 30px "Manrope Variable"',
      '800 30px "Manrope Variable"',
      '800 90px "JetBrains Mono Variable"',
    ]
      .map((f) => document.fonts.load(f).catch(() => []))
      .concat(document.fonts.load('600 30px "VB Taka"', '৳').catch(() => []))
    ready = Promise.race([
      Promise.all(loads).then(() => undefined),
      new Promise<void>((r) => setTimeout(r, 4000)),
    ])
  }
  return ready
}

const BENGALI = /[\u0980-\u09FF]/

/**
 * Loads the Bengali font only when the given text needs it (the canvas does
 * not trigger font downloads by itself). Resolves true if a load happened, so
 * the caller can re-layout text that was measured with a fallback font.
 */
export async function ensureFontsFor(text: string): Promise<boolean> {
  if (!BENGALI.test(text.replace(/\u09F3/g, ''))) return false
  if (document.fonts.check('600 30px "Hind Siliguri"', text)) return false
  await Promise.all([
    document.fonts.load('600 30px "Hind Siliguri"', text),
    document.fonts.load('700 30px "Hind Siliguri"', text),
  ]).catch(() => [])
  return true
}
